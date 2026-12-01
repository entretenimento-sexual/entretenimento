// src/app/store/effects/effects.interactions/friends/requests-crud.effects.ts
import { Injectable, inject } from '@angular/core';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { EMPTY, defer, of, type Observable } from 'rxjs';
import { NotificationSessionLifecycleService, type ErrorSessionOrigin } from 'src/app/core/services/error-handler/notification-session-lifecycle.service';
import {
  catchError,
  concatMap,
  exhaustMap,
  filter,
  finalize,
  map,
  mergeMap,
  switchMap,
  takeUntil,
  withLatestFrom,
} from 'rxjs/operators';

import * as A from '../../../actions/actions.interactions/actions.friends';

import { FriendshipService } from 'src/app/core/services/interactions/friendship/friendship.service';
import { ApplicationErrorService } from 'src/app/core/services/error-handler/application-error.service';

const DEFINITIVE_COMMAND_REJECTIONS = new Set([
  'unauthenticated', 'permission-denied', 'invalid-argument',
  'not-found', 'already-exists', 'failed-precondition', 'resource-exhausted',
  'out-of-range', 'unimplemented',
]);

const UNKNOWN_COMMAND_OUTCOME_MESSAGE =
  'Não foi possível confirmar o resultado. Confira o estado atualizado da solicitação antes de agir novamente.';

@Injectable()
export class FriendsRequestsCrudEffects {
  private readonly actions$ = inject(Actions);
  private readonly svc = inject(FriendshipService);
  private readonly applicationError = inject(ApplicationErrorService);
  private readonly lifecycle = inject(NotificationSessionLifecycleService);
  private readonly operationalUser$ = this.lifecycle.observeOperationalUser$();

  private runInOrigin$<T>(origin: ErrorSessionOrigin | null, work: () => Observable<T>): Observable<T> {
    return defer(() => {
      if (!origin || !this.lifecycle.isCurrentOrigin(origin)) return EMPTY;
      return defer(work).pipe(takeUntil(this.lifecycle.observeOriginRevocation$(origin)));
    });
  }

  private commandFailure(
    error: unknown,
    origin: ErrorSessionOrigin | null,
    operation: string,
    fallbackMessage: string
  ): string {
    const rawCode = (error as { code?: unknown } | null)?.code;
    const code = typeof rawCode === 'string' ? rawCode.replace(/^functions\//, '') : '';
    const definitive = DEFINITIVE_COMMAND_REJECTIONS.has(code);
    // A transport failure may follow a successful transaction. Never suggest
    // an automatic repeat, or pass untrusted backend messages to the store.
    const reported = definitive ? error : Object.assign(new Error('Friendship command outcome unknown'), {
      reason: 'friendship-command-outcome-unknown',
      original: error,
    });
    const descriptor = this.applicationError.report(reported, {
      feature: 'friends',
      operation,
      fallbackMessage,
      sessionOrigin: origin,
      reasonMessages: {
        'friendship-command-outcome-unknown': UNKNOWN_COMMAND_OUTCOME_MESSAGE,
        'friendship-command-upgrade-required': 'Atualize a página antes de alterar solicitações.',
      },
      presentation: { surface: 'snackbar', severity: definitive ? 'error' : 'warning' },
    });
    return definitive ? descriptor.userMessage : UNKNOWN_COMMAND_OUTCOME_MESSAGE;
  }

  /**
   * Trava local por requestId.
   *
   * Motivo:
   * - impede múltiplos cancelamentos simultâneos da mesma solicitação;
   * - protege contra clique duplo/triplo antes do Angular aplicar [disabled];
   * - evita chamadas repetidas ao Firestore/Emulator para o mesmo documento.
   */
  private readonly cancelingRequestIds = new Set<string>();

  private tryLockCancelRequest(requestId: string): boolean {
    const safeId = String(requestId ?? '').trim();

    if (!safeId || this.cancelingRequestIds.has(safeId)) {
      return false;
    }

    this.cancelingRequestIds.add(safeId);
    return true;
  }

  private unlockCancelRequest(requestId: string): void {
    const safeId = String(requestId ?? '').trim();

    if (safeId) {
      this.cancelingRequestIds.delete(safeId);
    }
  }

  /**
   * Envia solicitação de amizade.
   *
   * exhaustMap:
   * - evita spam de envio enquanto uma solicitação está em andamento;
   * - preserva comportamento mais seguro para ação social sensível.
   */
  sendFriendRequest$ = createEffect(() =>
    this.actions$.pipe(
      ofType(A.sendFriendRequest),
      withLatestFrom(this.operationalUser$),
      filter(([action, user]) => !!user && action.requesterUid === user.uid),
      map(([action]) => ({ action, origin: this.lifecycle.captureSessionOrigin() })),
      exhaustMap(({ action: { requesterUid, targetUid, message }, origin }) =>
        this.runInOrigin$(origin, () => this.svc.sendRequest(requesterUid, targetUid, message).pipe(
          map(() => A.sendFriendRequestSuccess()),
          catchError((err) => {
            const msg = this.commandFailure(err, origin, 'sendFriendRequest', 'Não foi possível enviar a solicitação.');

            return of(A.sendFriendRequestFailure({ error: msg }));
          })
        ))
      )
    )
  );

  /**
   * Carrega solicitações enviadas pendentes.
   */
  loadOutboundRequests$ = createEffect(() =>
    this.actions$.pipe(
      ofType(A.loadOutboundRequests),
      withLatestFrom(this.operationalUser$),
      filter(([action, user]) => !!user && action.uid === user.uid),
      map(([action]) => ({ action, origin: this.lifecycle.captureSessionOrigin() })),
      switchMap(({ action: { uid, source }, origin }) =>
        this.runInOrigin$(origin, () => (source ? this.svc.listOutboundRequests(uid, source) : this.svc.listOutboundRequests(uid)).pipe(
          map((requests) =>
            A.loadOutboundRequestsSuccess({ requests })
          ),
          catchError((err) =>
            of(
              A.loadOutboundRequestsFailure({
                error: String(err?.message ?? err),
              })
            )
          )
        ))
      )
    )
  );


  /**
 * Cancela solicitação enviada.
 *
 * Agora o cancelamento passa por Cloud Function:
 * - somente quem enviou pode cancelar;
 * - somente solicitação pending pode ser cancelada;
 * - o documento é preservado como "canceled" para auditoria;
 * - a UI remove o item localmente no success e sincroniza em seguida.
 *
 * Este effect:
 * - bloqueia repetição por requestId;
 * - libera o lock em success ou failure;
 * - apresenta erros pelo pipeline canônico ApplicationErrorService.
 */
  cancelOutbound$ = createEffect(() =>
    this.actions$.pipe(
      ofType(A.cancelFriendRequest),
      withLatestFrom(this.operationalUser$),
      filter(([, user]) => !!user),
      map(([action]) => ({ action, origin: this.lifecycle.captureSessionOrigin() })),

      /**
       * Se o mesmo requestId for disparado várias vezes,
       * apenas a primeira action passa.
       */
      mergeMap(({ action: { requestId, incarnationId }, origin }) =>
        this.runInOrigin$(origin, () => {
          if (!this.tryLockCancelRequest(requestId)) return EMPTY;
          return defer(() => this.svc.cancelOutboundRequest(requestId)).pipe(
          map(() => A.cancelFriendRequestSuccess({ requestId, ...(incarnationId ? { incarnationId } : {}) })),

          catchError((err) => {
            const msg = this.commandFailure(err, origin, 'cancelFriendRequest', 'Não foi possível cancelar a solicitação.');

            return of(
              A.cancelFriendRequestFailure({
                requestId,
                error: msg,
              })
            );
          }),

          finalize(() => {
            this.unlockCancelRequest(requestId);
          })
          );
        })
      )
    )
  );

   /**
   * Carrega solicitações recebidas pendentes.
   */
  loadInboundRequests$ = createEffect(() =>
    this.actions$.pipe(
      ofType(A.loadInboundRequests),
      withLatestFrom(this.operationalUser$),
      filter(([action, user]) => !!user && action.uid === user.uid),
      map(([action]) => ({ action, origin: this.lifecycle.captureSessionOrigin() })),
      switchMap(({ action: { uid, source }, origin }) =>
        this.runInOrigin$(origin, () => (source ? this.svc.listInboundRequests(uid, source) : this.svc.listInboundRequests(uid)).pipe(
          map((requests) =>
            A.loadInboundRequestsSuccess({ requests })
          ),
          catchError((err) =>
            of(
              A.loadInboundRequestsFailure({
                error: String(err?.message ?? err),
              })
            )
          )
        ))
      )
    )
  );

  /**
   * Aceita solicitação recebida.
   *
   * concatMap:
   * - preserva ordem;
   * - evita corrida entre múltiplas aceitações.
   */
  acceptRequest$ = createEffect(() =>
    this.actions$.pipe(
      ofType(A.acceptFriendRequest),
      withLatestFrom(this.operationalUser$),
      filter(([action, user]) => !!user && action.targetUid === user.uid),
      map(([action]) => ({ action, origin: this.lifecycle.captureSessionOrigin() })),
      concatMap(({ action: { requestId, requesterUid, targetUid, incarnationId }, origin }) =>
        this.runInOrigin$(origin, () => this.svc.acceptRequest(requestId, requesterUid, targetUid).pipe(
          map(() => A.acceptFriendRequestSuccess({ requestId, ...(incarnationId ? { incarnationId } : {}) })),
          catchError((err) =>
            of(
              A.acceptFriendRequestFailure({
                error: this.commandFailure(err, origin, 'acceptFriendRequest', 'Não foi possível aceitar a solicitação.'),
              })
            )
          )
        ))
      )
    )
  );

  /**
   * Recusa solicitação recebida.
   */
  declineRequest$ = createEffect(() =>
    this.actions$.pipe(
      ofType(A.declineFriendRequest),
      withLatestFrom(this.operationalUser$),
      filter(([, user]) => !!user),
      map(([action]) => ({ action, origin: this.lifecycle.captureSessionOrigin() })),
      concatMap(({ action: { requestId, incarnationId }, origin }) =>
        this.runInOrigin$(origin, () => this.svc.declineRequest(requestId).pipe(
          map(() => A.declineFriendRequestSuccess({ requestId, ...(incarnationId ? { incarnationId } : {}) })),
          catchError((err) =>
            of(
              A.declineFriendRequestFailure({
                error: this.commandFailure(err, origin, 'declineFriendRequest', 'Não foi possível recusar a solicitação.'),
              })
            )
          )
        ))
      )
    )
  );

  // O aceite cria as duas arestas no backend. O listener compartilhado
  // atualiza o estado principal e a primeira página; não iniciar getDocs
  // após o sucesso local da callable.
} // Linha 232, fim do arquivo