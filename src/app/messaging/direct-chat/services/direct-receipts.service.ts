// src/app/messaging/direct-chat/services/direct-receipts.service.ts
// ============================================================================
// DIRECT RECEIPTS SERVICE
//
// Responsabilidade:
// - avançar recibos de leitura de mensagens diretas 1:1;
// - respeitar as Firestore Rules:
//   sent      -> delivered
//   delivered -> read
//
// Importante:
// - o cliente NÃO pode fazer sent -> read diretamente;
// - por isso o avanço precisa ser progressivo;
// - falha de receipts é best-effort e não deve quebrar a thread.
// ============================================================================

import { DestroyRef, Injectable } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { combineLatest, defer, from, Observable, of, Subject } from 'rxjs';
import { catchError, defaultIfEmpty, finalize, map, mergeMap, switchMap, take, takeUntil, tap, toArray } from 'rxjs/operators';
import { DirectReceiptWriteQueue } from './direct-receipt-write-queue';

import { Message } from 'src/app/core/interfaces/interfaces-chat/message.interface';

import { AccessControlService } from '@core/services/autentication/auth/access-control.service';
import { ChatService } from '@core/services/batepapo/chat-service/chat.service';
import { PrivacyDebugLoggerService } from '@core/services/privacy/privacy-debug-logger.service';
import { ApplicationErrorService } from '@core/services/error-handler/application-error.service';

type ReceiptTransitionTarget = 'delivered' | 'read';

type ReceiptTransition = {
  messageId: string;
  nextStatus: ReceiptTransitionTarget;
};

@Injectable({ providedIn: 'root' })
export class DirectReceiptsService {
  private readonly maxUpdatesPerTick = 50;
  private readonly maxConcurrentUpdates = 5;
  private readonly writeQueue = new DirectReceiptWriteQueue(this.maxConcurrentUpdates, 250);
  private readonly pendingTransitions = new Set<string>();
  private readonly confirmedTransitions = new Map<string, number>();
  private readonly confirmationTtlMs = 30_000;
  private readonly maxConfirmedEntries = 512;
  private receiptSessionUid: string | null = null;
  private receiptSessionEpoch = 0;
  private readonly sessionInvalidated$ = new Subject<void>();
  private destroyed = false;

  private rememberConfirmed(key: string): void {
    const now = Date.now();
    for (const [entry, time] of this.confirmedTransitions) {
      if (now - time >= this.confirmationTtlMs) this.confirmedTransitions.delete(entry);
    }
    this.confirmedTransitions.delete(key);
    if (this.confirmedTransitions.size >= this.maxConfirmedEntries) {
      const oldest = this.confirmedTransitions.keys().next().value;
      if (oldest !== undefined) this.confirmedTransitions.delete(oldest);
    }
    this.confirmedTransitions.set(key, now);
  }

  constructor(
    private readonly chatService: ChatService,
    private readonly applicationError: ApplicationErrorService,
    private readonly privacyDebug: PrivacyDebugLoggerService,
    private readonly accessControl: AccessControlService,
    private readonly destroyRef: DestroyRef
  ) {
    // Limpa confirmações mesmo sem novas chamadas após logout/revogação.
    combineLatest([
      this.accessControl.authUid$,
      this.accessControl.canListenRealtime$,
    ]).pipe(takeUntilDestroyed(destroyRef)).subscribe(([uid, allowed]) => {
      const activeUid = allowed ? uid : null;
      if (this.receiptSessionUid !== activeUid) {
        this.receiptSessionUid = activeUid;
        this.invalidateReceiptSession();
      }
    });
    // Operational session replacement can keep the same UID and access gate.
    // Reuse the canonical in-memory lifecycle, not another Firebase listener.
    this.applicationError.observeSessionChanges$().pipe(takeUntilDestroyed(destroyRef))
      .subscribe(() => this.invalidateReceiptSession());
    destroyRef.onDestroy(() => {
      this.destroyed = true;
      this.receiptSessionUid = null;
      this.invalidateReceiptSession();
      this.sessionInvalidated$.complete();
    });
  }

  private invalidateReceiptSession(): void {
    this.receiptSessionEpoch++;
    this.confirmedTransitions.clear();
    this.sessionInvalidated$.next();
  }

  /**
   * Avança recibos das mensagens recebidas.
   *
   * Regras:
   * - mensagem minha: nunca altera;
   * - mensagem sem id: ignora;
   * - read: ignora;
   * - sent: avança para delivered;
   * - delivered: avança para read.
   *
   * Observação:
   * - uma mensagem sent não vira read diretamente por causa das Rules;
   * - depois que o snapshot atualizar para delivered, esta função pode avançar
   *   novamente para read.
   */
  markDeliveredAsRead$(
    chatId: string,
    currentUserUid: string,
    messages: Message[]
  ): Observable<number> {
    const safeChatId = (chatId ?? '').trim();
    const safeUid = (currentUserUid ?? '').trim();
    const safeMessages = Array.isArray(messages) ? messages : [];

    if (!safeChatId || !safeUid || !safeMessages.length) {
      return of(0);
    }

    const epoch = this.receiptSessionEpoch;
    const candidates = this.pickReceiptTransitions(safeUid, safeMessages);
    if (!candidates.length) {
      return of(0);
    }

    const access$ = combineLatest([
      this.accessControl.authUid$,
      this.accessControl.canListenRealtime$,
    ]);

    return access$.pipe(
      take(1),
      switchMap(([uid, canListen]) => {
        if (this.destroyed || uid !== safeUid || !canListen ||
            this.receiptSessionUid !== safeUid || epoch !== this.receiptSessionEpoch) return of(0);

        // Do not let already confirmed/in-flight entries consume the bounded
        // batch ahead of fresh receipts. Recheck again at actual dispatch.
        const transitions = candidates.filter(transition =>
          !this.isTransitionCovered(this.transitionKey(epoch, safeUid, safeChatId, transition))
        ).slice(0, this.maxUpdatesPerTick);
        if (!transitions.length) return of(0);

        return from(transitions.map((transition, index) => ({ transition, index }))).pipe(
          mergeMap(({ transition, index }) =>
            defer(() => {
              // Coalesce apenas a MESMA transição. delivered -> read deve
              // continuar possível quando o snapshot local avançar de status.
              const key = this.transitionKey(epoch, safeUid, safeChatId, transition);
              if (this.destroyed || epoch !== this.receiptSessionEpoch ||
                  this.receiptSessionUid !== safeUid || this.isTransitionCovered(key)) {
                return of({ index, confirmed: false });
              }
              this.pendingTransitions.add(key);

              return this.writeQueue.schedule$(() => {
                // A fila pode sobreviver a vários ticks. Nunca despachar com
                // o contexto de sessão obsoleto, mesmo durante teardown.
                if (this.destroyed || epoch !== this.receiptSessionEpoch ||
                    this.receiptSessionUid !== safeUid) return of({ index, confirmed: false });
                return this.chatService.updateMessageStatus(
                  safeChatId,
                  transition.messageId,
                  transition.nextStatus,
                  safeUid
                ).pipe(map(() => {
                  const confirmed = !this.destroyed && epoch === this.receiptSessionEpoch &&
                    this.receiptSessionUid === safeUid;
                  if (confirmed) this.rememberConfirmed(key);
                  return { index, confirmed };
                }));
              }).pipe(
                // Queue overflow or a write completing without acknowledgement
                // is not success. A later eligible snapshot may retry.
                defaultIfEmpty({ index, confirmed: false }),
                catchError((error) => {
                  this.reportIfUnreported(
                    error,
                    'DirectReceiptsService.markDeliveredAsRead$.updateMessageStatus',
                    {
                      chatId: safeChatId,
                      messageId: transition.messageId,
                      nextStatus: transition.nextStatus,
                    }
                  );
                  return of({ index, confirmed: false });
                }),
                finalize(() => this.pendingTransitions.delete(key))
              );
            }), this.maxConcurrentUpdates),
          toArray(),
          takeUntil(this.sessionInvalidated$),
          takeUntilDestroyed(this.destroyRef),
          tap((results) => {
            const confirmed = results
              .filter((result) => result.confirmed)
              .map((result) => transitions[result.index]);
            this.dbg('markDeliveredAsRead$', {
              chatId: safeChatId,
              attemptedCount: transitions.length,
              confirmedCount: confirmed.length,
              deliveredCount: confirmed.filter(
                (transition) => transition.nextStatus === 'delivered'
              ).length,
              readCount: confirmed.filter(
                (transition) => transition.nextStatus === 'read'
              ).length,
            });
          }),
          map((results) => results.filter((result) => result.confirmed).length),
          catchError((error) => {
            this.reportIfUnreported(
              error,
              'DirectReceiptsService.markDeliveredAsRead$',
              { chatId: safeChatId }
            );
            return of(0);
          })
        );
      })
    );
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private pickReceiptTransitions(
    currentUserUid: string,
    messages: Message[]
  ): ReceiptTransition[] {
    const seen = new Set<string>();
    return messages
      .map((message): ReceiptTransition | null => {
        const messageId = String(message?.id ?? '').trim();

        if (!messageId || message?.deleted === true) {
          return null;
        }

        // Compatibilidade com um único campo legado, sem aceitar autoria ambígua.
        const sender = message.senderId === undefined ? message.senderUid : message.senderId;
        if (typeof sender !== 'string' || !sender.trim() || sender === currentUserUid ||
            (message.senderUid !== undefined && message.senderUid !== sender) ||
            ((message as Message & { recipientUid?: unknown }).recipientUid !== undefined && (message as Message & { recipientUid?: unknown }).recipientUid !== currentUserUid)) {
          return null;
        }

        const status = message?.status;

        if (status === 'sent') {
          return {
            messageId,
            nextStatus: 'delivered',
          };
        }

        if (status === 'delivered') {
          return {
            messageId,
            nextStatus: 'read',
          };
        }

        return null;
      })
      .filter((transition): transition is ReceiptTransition => {
        if (!transition || seen.has(transition.messageId)) return false;
        seen.add(transition.messageId);
        return true;
      });
  }

  private transitionKey(epoch: number, uid: string, chatId: string, transition: ReceiptTransition): string {
    return JSON.stringify([epoch, uid, chatId, transition.messageId, transition.nextStatus]);
  }

  private isTransitionCovered(key: string): boolean {
    const confirmedAt = this.confirmedTransitions.get(key);
    return this.pendingTransitions.has(key) ||
      (confirmedAt !== undefined && Date.now() - confirmedAt < this.confirmationTtlMs);
  }

  private dbg(message: string, extra?: unknown): void {
    this.privacyDebug.log('chat', `DirectReceiptsService: ${message}`, extra);
  }

  private reportIfUnreported(
    error: unknown,
    context: string,
    extra?: Record<string, unknown>
  ): void {
    // ChatService já registra o erro canônico; não repetir o mesmo diagnóstico.
    if ((error as { chatApplicationErrorReported?: boolean } | null)
      ?.chatApplicationErrorReported === true) {
      return;
    }
    this.reportSilent(error, context, extra);
  }

  private reportSilent(
    error: unknown,
    context: string,
    extra?: Record<string, unknown>
  ): void {
    try {
      this.applicationError.report(error, {
        feature: 'direct-receipts',
        operation: context,
        fallbackMessage:
          'Não foi possível concluir uma atualização interna de recibo.',
        presentation: { surface: 'none', severity: 'error' },
        metadata: {
          scope: 'DirectReceiptsService',
          context,
          ...(extra ?? {}),
        },
      });
    } catch {
      // Receipts são best-effort e nunca podem quebrar a thread.
    }
  }
}
