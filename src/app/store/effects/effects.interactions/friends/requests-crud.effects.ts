// src/app/store/effects/effects.interactions/friends/requests-crud.effects.ts
import { Injectable, InjectionToken, inject } from '@angular/core';
import type { Action } from '@ngrx/store';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { EMPTY, concat, defer, merge, of, type Observable } from 'rxjs';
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
  skip,
  takeWhile,
  takeUntil,
  withLatestFrom,
} from 'rxjs/operators';

import * as A from '../../../actions/actions.interactions/actions.friends';

import { FriendshipService } from 'src/app/core/services/interactions/friendship/friendship.service';
import { ApplicationErrorService } from 'src/app/core/services/error-handler/application-error.service';
import {
  createFriendshipCommand,
  createTerminalFriendshipCommand,
  type FriendshipCommandReceipt,
  type FriendshipSendCommand,
  type FriendshipTerminalCommand,
} from 'src/app/core/services/interactions/friendship/friendship-command-contract';

import {
  FriendshipCommandVerificationJournal,
  type VerificationEntry,
  type VerificationStorage,
} from 'src/app/core/services/interactions/friendship/friendship-command-verification-journal';

export const FRIENDSHIP_COMMAND_JOURNAL_STORAGE = new InjectionToken<() => VerificationStorage>(
  'FRIENDSHIP_COMMAND_JOURNAL_STORAGE', { providedIn: 'root', factory: () => () => globalThis.sessionStorage }
);

// Test-only opt-in until deployment governance and reconciliation are certified.
// No runtime environment or document flag may enable this path.
export const FRIENDSHIP_COMMAND_V2 = new InjectionToken<boolean>('FRIENDSHIP_COMMAND_V2', {
  providedIn: 'root', factory: () => false,
});

type VersionedRequestAction =
  | ReturnType<typeof A.sendFriendRequest>
  | ReturnType<typeof A.acceptFriendRequest>
  | ReturnType<typeof A.declineFriendRequest>
  | ReturnType<typeof A.cancelFriendRequest>;

interface VersionedReservation {
  origin: ErrorSessionOrigin;
  operation: VersionedRequestAction['type'];
  uncertain?: boolean;
}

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
  private readonly commandV2 = inject(FRIENDSHIP_COMMAND_V2);
  private readonly journalStorage = inject(FRIENDSHIP_COMMAND_JOURNAL_STORAGE);
  private readonly versionedReservations = new Map<string, VersionedReservation>();

  private runInOrigin$<T>(origin: ErrorSessionOrigin | null, work: () => Observable<T>): Observable<T> {
    return defer(() => {
      if (!origin || !this.lifecycle.isCurrentOrigin(origin)) return EMPTY;
      return defer(work).pipe(takeUntil(this.lifecycle.observeOriginRevocation$(origin)));
    });
  }

  private isDefinitiveCommandRejection(error: unknown): boolean {
    const rawCode = (error as { code?: unknown } | null)?.code;
    const code = typeof rawCode === 'string' ? rawCode.replace(/^functions\//, '') : '';
    return DEFINITIVE_COMMAND_REJECTIONS.has(code);
  }

  private commandFailure(
    error: unknown,
    origin: ErrorSessionOrigin | null,
    operation: string,
    fallbackMessage: string
  ): string {
    const definitive = this.isDefinitiveCommandRejection(error);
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
      filter(() => !this.commandV2),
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
      filter(() => !this.commandV2),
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
      filter(() => !this.commandV2),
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
      filter(() => !this.commandV2),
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

  private versionedFailure(action: VersionedRequestAction, error: unknown, origin: ErrorSessionOrigin): Action {
    const message = this.commandFailure(error, origin, action.type, 'Não foi possível alterar a solicitação.');
    switch (action.type) {
      case A.sendFriendRequest.type: return A.sendFriendRequestFailure({ error: message });
      case A.acceptFriendRequest.type: return A.acceptFriendRequestFailure({ error: message });
      case A.declineFriendRequest.type: return A.declineFriendRequestFailure({ error: message });
      case A.cancelFriendRequest.type: return A.cancelFriendRequestFailure({ requestId: action.requestId, error: message });
    }
  }

  private executeVersioned$(
    action: VersionedRequestAction, command: FriendshipSendCommand | FriendshipTerminalCommand
  ): Observable<FriendshipCommandReceipt> {
    if (action.type === A.sendFriendRequest.type) {
      return this.svc.sendRequest(action.requesterUid, action.targetUid, action.message, command);
    }
    const terminal = command as FriendshipTerminalCommand;
    switch (action.type) {
      case A.acceptFriendRequest.type:
        return this.svc.acceptRequest(action.requestId, action.requesterUid, action.targetUid, terminal);
      case A.declineFriendRequest.type:
        return this.svc.declineRequest(action.requestId, terminal);
      case A.cancelFriendRequest.type:
        return this.svc.cancelOutboundRequest(action.requestId, terminal);
    }
  }

  private commandStatus(action: VersionedRequestAction): FriendshipCommandReceipt['status'] {
    return action.type === A.sendFriendRequest.type ? 'pending' :
      action.type === A.acceptFriendRequest.type ? 'accepted' :
        action.type === A.declineFriendRequest.type ? 'declined' : 'canceled';
  }

  private reservationKeys(requestId: string, send: boolean): string[] {
    return [JSON.stringify(['request', requestId]), ...(send ? [JSON.stringify(['send'])] : [])];
  }

  private releaseReservation(keys: string[], reservation: VersionedReservation): void {
    keys.forEach(key => {
      if (this.versionedReservations.get(key) === reservation) this.versionedReservations.delete(key);
    });
  }

  private verifyUncertainCommand$(
    entry: VerificationEntry, origin: ErrorSessionOrigin, journal: FriendshipCommandVerificationJournal
  ): Observable<Action> {
    const { requestId, status, command } = entry;
    const expected = { requestId, status,
      ...('incarnationId' in command ? { incarnationId: command.incarnationId } : {}) } as const;
    return concat(
      of(A.friendshipCommandVerificationRequired({ requestId })),
      this.actions$.pipe(
        ofType(A.verifyFriendshipCommand),
        filter(event => event.requestId === requestId),
        exhaustMap(event => concat(
          of(A.friendshipCommandVerificationStarted({ requestId })),
          defer(() => event.review === true
            ? this.svc.reviewCommandResolution(command, expected).pipe(map(retired => ({ confirmed: false, retired })))
            : this.svc.verifyCommandReceipt(command, expected).pipe(map(receipt => ({
              confirmed: receipt !== null, retired: false,
            })))).pipe(
            map(({ confirmed, retired }) => {
              if (confirmed || retired) journal.remove(command.commandId);
              return A.friendshipCommandVerificationFinished({
                requestId, confirmed, ...(retired ? { retired: true as const } : {}),
              });
            }),
            catchError(error => {
              this.commandFailure(error, origin, 'verifyFriendshipCommand', 'Não foi possível verificar a solicitação.');
              return of(A.friendshipCommandVerificationFinished({ requestId, confirmed: false }));
            })
          )
        )),
        // Historical receipt is never an optimistic mutation success.
        takeWhile(event => event.type !== A.friendshipCommandVerificationFinished.type ||
          (!event.confirmed && event.retired !== true), true)
      )
    );
  }

  private restoreVerification$(
    entry: VerificationEntry, origin: ErrorSessionOrigin, journal: FriendshipCommandVerificationJournal
  ): Observable<Action> {
    return defer(() => {
      const operation = entry.status === 'pending' ? A.sendFriendRequest.type :
        entry.status === 'accepted' ? A.acceptFriendRequest.type :
          entry.status === 'declined' ? A.declineFriendRequest.type : A.cancelFriendRequest.type;
      const keys = this.reservationKeys(entry.requestId, entry.status === 'pending');
      const reservation: VersionedReservation = { origin, operation, uncertain: true };
      keys.forEach(key => this.versionedReservations.set(key, reservation));
      return this.verifyUncertainCommand$(entry, origin, journal).pipe(
        finalize(() => this.releaseReservation(keys, reservation))
      );
    });
  }

  versionedVerificationReset$ = createEffect(() => this.operationalUser$.pipe(
    filter(() => this.commandV2),
    skip(1),
    map(() => A.resetFriendshipCommandVerification())
  ));

  private versionedSuccess(action: VersionedRequestAction, receipt: FriendshipCommandReceipt): Action {
    const identity = { requestId: receipt.requestId, incarnationId: receipt.incarnationId };
    switch (action.type) {
      case A.sendFriendRequest.type: return A.sendFriendRequestSuccess();
      case A.acceptFriendRequest.type: return A.acceptFriendRequestSuccess(identity);
      case A.declineFriendRequest.type: return A.declineFriendRequestSuccess(identity);
      case A.cancelFriendRequest.type: return A.cancelFriendRequestSuccess(identity);
    }
  }

  private reserveVersionedRequest$(
    action: VersionedRequestAction, origin: ErrorSessionOrigin, journal: FriendshipCommandVerificationJournal
  ): Observable<Action> {
    return defer(() => {
      const requestId = action.type === A.sendFriendRequest.type
        ? action.requesterUid + '_' + action.targetUid
        : action.requestId;
      // Use disjoint namespaces even if a request ID resembles a send lock.
      const keys = this.reservationKeys(requestId, action.type === A.sendFriendRequest.type);
      const active = keys.map(key => this.versionedReservations.get(key))
        .find(reservation => reservation && this.lifecycle.isCurrentOrigin(reservation.origin));
      if (active) {
        // A duplicate of the active operation shares its eventual settlement.
        // Cancel/send maintain reducer loading flags even on conflicting actions.
        if ((active.uncertain || active.operation !== action.type) &&
            (action.type === A.cancelFriendRequest.type || action.type === A.sendFriendRequest.type)) {
          return of(this.versionedFailure(action,
            { code: 'failed-precondition' }, origin));
        }
        return EMPTY;
      }
      const reservation: VersionedReservation = { origin, operation: action.type };
      keys.forEach(key => this.versionedReservations.set(key, reservation));
      let entry: VerificationEntry | undefined;
      let recorded = false;
      return defer(() => {
        const command = action.type === A.sendFriendRequest.type ? createFriendshipCommand() :
          createTerminalFriendshipCommand(action.incarnationId ?? '');
        entry = { requestId, status: this.commandStatus(action), command };
        // Record before transport, including reload before an ACK or error.
        journal.add(entry);
        recorded = true;
        return this.executeVersioned$(action, command);
      }).pipe(
        map(receipt => {
          journal.remove(entry!.command.commandId);
          return this.versionedSuccess(action, receipt);
        }),
        catchError(error => {
          let failure = this.versionedFailure(action, error, origin);
          if (entry && recorded) {
            if (this.isDefinitiveCommandRejection(error)) {
              try {
                journal.remove(entry.command.commandId);
                return of(failure);
              } catch (storageError) {
                failure = this.versionedFailure(action, storageError, origin);
              }
            }
            reservation.uncertain = true;
            return concat(of(failure), this.verifyUncertainCommand$(entry, origin, journal));
          }
          return of(failure);
        }),
        finalize(() => this.releaseReservation(keys, reservation))
      );
    });
  }

  // Restore only receipt verification, not the original action. The first
  // operational baseline may recover a reload; every subsequent generation
  // discards the prior account's journal. Legacy mode never touches storage.
  versionedCommands$ = createEffect(() => this.operationalUser$.pipe(
    filter(() => this.commandV2),
    switchMap((user, generation) => {
      const origin = this.lifecycle.captureSessionOrigin();
      let journal: FriendshipCommandVerificationJournal | undefined;
      try {
        journal = new FriendshipCommandVerificationJournal(this.journalStorage(), user?.uid ?? '', generation > 0);
      } catch (error) {
        if (origin) this.commandFailure(error, origin, 'restoreFriendshipCommandVerification',
          'Não foi possível recuperar a verificação da solicitação.');
      }
      if (!user || !origin) return EMPTY;
      const restored = journal?.read() ?? [];
      const sessionJournal = journal;
      return this.runInOrigin$(origin, () => merge(
        ...restored.map(entry => this.restoreVerification$(entry, origin, sessionJournal!)),
        this.actions$.pipe(
          ofType(A.sendFriendRequest, A.acceptFriendRequest, A.declineFriendRequest, A.cancelFriendRequest),
          filter(action => (action.type !== A.sendFriendRequest.type || action.requesterUid === user.uid) &&
            (action.type !== A.acceptFriendRequest.type || action.targetUid === user.uid)),
          mergeMap(action => sessionJournal
            ? this.reserveVersionedRequest$(action, origin, sessionJournal)
            : of(this.versionedFailure(action, { code: 'failed-precondition' }, origin)))
        )
      ));
    })
  ));

  // O aceite cria as duas arestas no backend. O listener compartilhado
  // atualiza o estado principal e a primeira página; não iniciar getDocs
  // após o sucesso local da callable.
} // Linha 232, fim do arquivo