// src/app/messaging/direct-chat/services/direct-thread.service.ts
// ============================================================================
// DIRECT THREAD SERVICE
//
// Responsabilidade deste service:
// - observar mensagens de um chat direto 1:1
// - enviar mensagem para um chat direto 1:1
// - excluir mensagem de um chat direto 1:1
//
// Observação arquitetural:
// - nesta fase, o transporte/infra ainda usa ChatService como adapter legado
// - a sessão é a fonte primária de identidade
// - o perfil runtime é usado como enriquecimento (nickname), não como verdade de sessão
//
// Restrições e participação:
// - leitura e envio continuam condicionados aos gates de acesso
// - ownership/participação real deve continuar reforçada nas rules/backend
// - este service já prepara a camada 1:1 para futura troca do adapter legado
// ============================================================================
import { Injectable } from '@angular/core';
import { Functions, httpsCallable } from '@angular/fire/functions';

import { Observable, combineLatest, defer, from, of, throwError } from 'rxjs';
import {
  catchError,
  distinctUntilChanged,
  filter,
  map,
  switchMap,
  take,
  takeUntil,
  tap,
} from 'rxjs/operators';

import { Message } from 'src/app/core/interfaces/interfaces-chat/message.interface';
import { Timestamp } from 'firebase/firestore';

import { ChatService } from '@core/services/batepapo/chat-service/chat.service';
import { AccessControlService } from '@core/services/autentication/auth/access-control.service';
import { ApplicationErrorService } from '@core/services/error-handler/application-error.service';
import type { ErrorSessionOrigin } from '@core/services/error-handler/notification-session-lifecycle.service';
import { ErrorNotificationService } from '@core/services/error-handler/error-notification.service';
import { PrivacyDebugLoggerService } from 'src/app/core/services/privacy/privacy-debug-logger.service';

interface SendDirectMessagePayload {
  chatId: string;
  content: string;
  clientRequestId: string;
}

interface DeleteDirectMessagePayload {
  chatId: string;
  messageId: string;
}

interface DeleteDirectMessageResponse {
  chatId: string;
  messageId: string;
  deleted: true;
}

interface SendDirectMessageResponse {
  chatId: string;
  messageId: string;
  deduplicated: boolean;
}

@Injectable({ providedIn: 'root' })
export class DirectThreadService {
  private readonly sendDirectMessageCallable: ReturnType<
    typeof httpsCallable<SendDirectMessagePayload, SendDirectMessageResponse>
  >;

  private readonly deleteDirectMessageCallable: ReturnType<
    typeof httpsCallable<DeleteDirectMessagePayload, DeleteDirectMessageResponse>
  >;

  constructor(
    private readonly functions: Functions,
    private readonly chatService: ChatService,
    private readonly accessControl: AccessControlService,
    private readonly applicationError: ApplicationErrorService,
    private readonly errorNotifier: ErrorNotificationService,
    private readonly privacyDebug: PrivacyDebugLoggerService,
  ) {
    this.sendDirectMessageCallable = httpsCallable<
      SendDirectMessagePayload,
      SendDirectMessageResponse
    >(this.functions, 'sendDirectMessage');
    this.deleteDirectMessageCallable = httpsCallable<
      DeleteDirectMessagePayload, DeleteDirectMessageResponse
    >(this.functions, 'deleteDirectMessage');
  }

  // ---------------------------------------------------------------------------
  // Observe
  // ---------------------------------------------------------------------------

  /**
   * Observa mensagens do chat direto.
   *
   * Observação:
   * - nesta fase ainda delega o stream para ChatService.monitorChat(...)
   * - o gate de acesso é reativo, não congelado
   */
  observeMessages$(chatId: string): Observable<Message[]> {
    const safeChatId = (chatId ?? '').trim();
    if (!safeChatId) {
      return of([]);
    }

    return combineLatest([
      this.accessControl.authUid$,
      this.accessControl.canListenRealtime$,
    ]).pipe(
      distinctUntilChanged(
        ([previousUid, previousCanListen], [uid, canListen]) =>
          previousUid === uid && previousCanListen === canListen
      ),
      switchMap(([uid, canListen]) => {
        if (!uid || !canListen) {
          this.dbg('observeMessages$ blocked', { chatId: safeChatId });
          return of([] as Message[]);
        }

        // A camada legada já registra a falha técnica. A facade é responsável
        // pelo estado seguro da thread, sem converter erro em snapshot vazio aqui.
        return this.chatService.monitorChat(safeChatId);
      }),
      tap((messages) => {
        this.dbg('observeMessages$', {
          chatId: safeChatId,
          count: Array.isArray(messages) ? messages.length : 0,
        });
      })
      // Erros seguem para a facade; não os transformar em mensagens vazias aqui.
    );
  }

  /** Página histórica única; acesso e sessão são verificados antes e durante a leitura. */
  loadOlderMessages$(
    chatId: string,
    lastMessageTimestamp: Timestamp,
    lastMessageId: string
  ): Observable<Message[]> {
    const safeChatId = String(chatId ?? '').trim();
    const safeMessageId = String(lastMessageId ?? '').trim();
    if (!safeChatId || !lastMessageTimestamp || !safeMessageId) {
      return throwError(() => new Error('Cursor histórico inválido.'));
    }

    const origin = this.applicationError.captureSessionOrigin();
    return defer(() => combineLatest([
      this.accessControl.authUid$,
      this.accessControl.canListenRealtime$,
    ]).pipe(
      take(1),
      switchMap(([ownerUid, allowed]) => {
        if (!ownerUid || !allowed || !origin || !this.applicationError.isCurrentSessionOrigin(origin)) {
          return of([] as Message[]);
        }
        return defer(() => this.chatService.getMessages(safeChatId, lastMessageTimestamp, safeMessageId)).pipe(
          takeUntil(this.applicationError.observeSessionOriginRevocation$(origin)),
          takeUntil(combineLatest([
            this.accessControl.authUid$,
            this.accessControl.canListenRealtime$,
          ]).pipe(filter(([uid, canListen]) => uid !== ownerUid || !canListen)))
        );
      })
    ));
  }

  // ---------------------------------------------------------------------------
  // Send
  // ---------------------------------------------------------------------------

  /**
   * Envia mensagem para um chat direto.
   *
   * Fonte de verdade da identidade:
   * - AuthSessionService
   *
   * O perfil runtime é usado apenas para nickname.
   */
  sendMessage$(
    chatId: string,
    content: string,
    clientRequestId = this.createClientRequestId()
  ): Observable<string | null> {
    const safeChatId = (chatId ?? '').trim();
    const safeContent = (content ?? '').trim();
    const safeClientRequestId = (clientRequestId ?? '').trim();

    if (!safeChatId || !safeContent) {
      return of(null);
    }

    if (safeContent.length > 1000) {
      this.errorNotifier.showWarning(
        'A mensagem deve ter no máximo 1000 caracteres.'
      );
      return of(null);
    }

    if (!safeClientRequestId) {
      this.errorNotifier.showError(
        'Não foi possível preparar o envio da mensagem.'
      );
      return of(null);
    }

    const origin = this.applicationError.captureSessionOrigin();
    return defer(() => combineLatest([
      this.accessControl.authUid$,
      this.accessControl.canListenRealtime$,
    ]).pipe(
      take(1),
      switchMap(([ownerUid, canSend]) => {
        if (!ownerUid || !canSend || !origin || !this.applicationError.isCurrentSessionOrigin(origin)) {
          return of(null);
        }

        return defer(() => from(this.sendDirectMessageCallable({
          chatId: safeChatId,
          content: safeContent,
          clientRequestId: safeClientRequestId,
        }))).pipe(
          map((result) => {
            if (!this.applicationError.isCurrentSessionOrigin(origin)) return null;
            const messageId = String(result.data?.messageId ?? '').trim();
            if (!messageId) {
              throw new Error('Resposta inválida ao enviar mensagem direta.');
            }
            this.dbg('sendMessage$ callable ok', {
              chatId: safeChatId,
              messageId,
              deduplicated: result.data?.deduplicated === true,
            });
            return messageId;
          }),
          catchError((error) => {
            if (!this.applicationError.isCurrentSessionOrigin(origin)) return of(null);
            this.reportSendMessageError(error, safeChatId, origin);
            return throwError(() => error);
          }),
          // Cancelamento lógico: a callable já enviada pode continuar no
          // backend, mas resposta/erro da sessão antiga não chegam à UI.
          takeUntil(this.applicationError.observeSessionOriginRevocation$(origin)),
          takeUntil(combineLatest([
            this.accessControl.authUid$,
            this.accessControl.canListenRealtime$,
          ]).pipe(
            filter(([uid, allowed]) => uid !== ownerUid || !allowed)
          ))
        );
      })
    )) ;
  }

  // ---------------------------------------------------------------------------
  // Delete
  // ---------------------------------------------------------------------------

  /**
   * Exclui mensagem de um chat direto.
   *
   * Observação:
   * - ownership real continua sendo responsabilidade das rules/backend
   * - aqui fazemos apenas validação mínima local
   */
  deleteMessage$(chatId: string, messageId: string): Observable<void> {
    const safeChatId = (chatId ?? '').trim();
    const safeMessageId = (messageId ?? '').trim();

    if (!safeChatId || !safeMessageId) {
      return of(void 0);
    }

    const origin = this.applicationError.captureSessionOrigin();
    return combineLatest([
      this.accessControl.authUid$,
      this.accessControl.canListenRealtime$,
    ]).pipe(
      take(1),
      switchMap(([ownerUid, canDelete]) => {
        if (!ownerUid || !canDelete || !origin || !this.applicationError.isCurrentSessionOrigin(origin)) {
          return of(void 0);
        }

        return defer(() => from(this.deleteDirectMessageCallable({
          chatId: safeChatId,
          messageId: safeMessageId,
        }))).pipe(
          map(() => void 0),
          takeUntil(this.applicationError.observeSessionOriginRevocation$(origin)),
          takeUntil(combineLatest([
            this.accessControl.authUid$,
            this.accessControl.canListenRealtime$,
          ]).pipe(
            filter(([uid, allowed]) => uid !== ownerUid || !allowed)
          )),
          tap(() => {
            this.dbg('deleteMessage$', {
              chatId: safeChatId,
              messageId: safeMessageId,
            });
          }),
          catchError((error) => {
            if (!this.applicationError.isCurrentSessionOrigin(origin)) return of(void 0);
            this.reportSilent(error, 'chat.delete', {
              chatId: safeChatId,
              messageId: safeMessageId,
            });
            this.notifyError('Não foi possível excluir a mensagem.');
            return of(void 0);
          })
        );
      }),
      catchError((error) => {
        this.reportSilent(error, 'DirectThreadService.deleteMessage$', {
          chatId: safeChatId,
          messageId: safeMessageId,
        });
        return of(void 0);
      })
    );
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private createClientRequestId(): string {
    const cryptoApi = globalThis.crypto;

    if (typeof cryptoApi?.randomUUID === 'function') {
      return cryptoApi.randomUUID();
    }

    return [
      'dm',
      Date.now().toString(36),
      Math.random().toString(36).slice(2),
      Math.random().toString(36).slice(2),
    ].join('_');
  }

  private getSendMessageUserMessage(error: unknown): string {
    const code = String(
      (error as { code?: unknown } | null)?.code ?? ''
    ).toLowerCase();

    const message = String(
      (error as { message?: unknown } | null)?.message ?? ''
    ).toLowerCase();

    if (code.includes('unauthenticated')) {
      return 'Entre novamente para enviar mensagens.';
    }

    if (code.includes('invalid-argument')) {
      if (message.includes('máximo') || message.includes('limite')) {
        return 'A mensagem deve ter no máximo 1000 caracteres.';
      }

      return 'Revise a mensagem antes de enviar.';
    }

    if (code.includes('failed-precondition')) {
      if (message.includes('verifique seu e-mail')) {
        return 'Verifique seu e-mail antes de enviar mensagens.';
      }

      if (message.includes('complete seu perfil')) {
        return 'Complete seu perfil antes de enviar mensagens.';
      }

      return 'Não foi possível enviar a mensagem nas condições atuais.';
    }

    if (code.includes('resource-exhausted')) {
      return 'Muitas mensagens em pouco tempo. Aguarde antes de enviar novamente.';
    }

    if (code.includes('permission-denied')) {
      return 'Esta conversa não está disponível para mensagens.';
    }

    return 'Não foi possível enviar a mensagem.';
  }

  /**
   * Debug seguro do chat direto.
   *
   * Canal:
   * localStorage.setItem('DEBUG_CHAT', '1');
   *
   * Regra:
   * - nunca logar conteúdo da mensagem;
   * - permitir apenas metadados operacionais, como chatId/messageId/count;
   * - o PrivacyDebugLoggerService mascara identificadores sensíveis.
   */
  private dbg(message: string, extra?: unknown): void {
    this.privacyDebug.log('chat', `DirectThreadService: ${message}`, extra);
  }

  private reportSendMessageError(
    error: unknown,
    chatId: string,
    origin: ErrorSessionOrigin
  ): void {
    const userMessage = this.getSendMessageUserMessage(error);

    try {
      this.applicationError.report(error, {
        feature: 'direct-thread',
        operation: 'DirectThreadService.sendMessage$',
        fallbackMessage: userMessage,
        codeMessages: {
          unauthenticated: userMessage,
          'invalid-argument': userMessage,
          'failed-precondition': userMessage,
          'permission-denied': userMessage,
          'resource-exhausted': userMessage,
        },
        presentation: { surface: 'snackbar', severity: 'error' },
        sessionOrigin: origin,
        metadata: {
          scope: 'DirectThreadService',
          context: 'DirectThreadService.sendMessage$',
          chatId,
        },
      });
    } catch {
      // Mantém a mensagem de UX se a própria camada canônica falhar.
      if (this.applicationError.isCurrentSessionOrigin(origin)) this.notifyError(userMessage);
    }
  }

  private reportSilent(
    error: unknown,
    context: string,
    extra?: Record<string, unknown>
  ): void {
    try {
      this.applicationError.report(error, {
        feature: 'direct-thread',
        operation: context,
        fallbackMessage:
          'Não foi possível concluir uma operação interna da conversa direta.',
        presentation: { surface: 'none', severity: 'error' },
        metadata: {
          scope: 'DirectThreadService',
          context,
          ...(extra ?? {}),
        },
      });
    } catch {
      // Diagnóstico secundário não pode interromper os fallbacks do thread.
    }
  }

  private notifyError(message: string): void {
    try {
      this.errorNotifier.showError(message);
    } catch {
      // Feedback visual não interfere no retorno seguro da operação.
    }
  }
}
