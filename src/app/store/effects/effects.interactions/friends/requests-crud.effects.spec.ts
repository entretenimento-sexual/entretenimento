import { TestBed } from '@angular/core/testing';
import { Actions, getEffectsMetadata } from '@ngrx/effects';
import { Action } from '@ngrx/store';
import { BehaviorSubject, Subject, of, filter, take, throwError, type Observable } from 'rxjs';
import { NotificationSessionLifecycleService } from 'src/app/core/services/error-handler/notification-session-lifecycle.service';
import { vi } from 'vitest';
import { FriendshipService } from 'src/app/core/services/interactions/friendship/friendship.service';
import { ApplicationErrorService } from 'src/app/core/services/error-handler/application-error.service';
import * as A from '../../../actions/actions.interactions/actions.friends';
import {
  FriendsRequestsCrudEffects, FRIENDSHIP_COMMAND_V2, FRIENDSHIP_COMMAND_JOURNAL_STORAGE,
} from './requests-crud.effects';
import { FRIENDSHIP_VERIFICATION_KEY, type VerificationStorage } from
  'src/app/core/services/interactions/friendship/friendship-command-verification-journal';
import type { FriendshipCommandReceipt } from 'src/app/core/services/interactions/friendship/friendship-command-contract';

describe('FriendsRequestsCrudEffects / aceite reativo', () => {
  it('aceita sem effect redundante de recarga de amigos ou solicitações', () => {
    const actions = new Subject<Action>();
    const accept = vi.fn(() => of(undefined));
    const listFriends = vi.fn();
    const origin = {};
    const operationalUser$ = new BehaviorSubject({ uid: 'receiver' });
    TestBed.configureTestingModule({ providers: [
      FriendsRequestsCrudEffects,
      { provide: Actions, useValue: new Actions(actions) },
      { provide: FriendshipService, useValue: { acceptRequest: accept, listFriends } },
      { provide: ApplicationErrorService, useValue: { report: vi.fn() } },
      { provide: NotificationSessionLifecycleService, useValue: {
        observeOperationalUser$: () => operationalUser$, captureSessionOrigin: () => origin,
        isCurrentOrigin: (candidate: object) => candidate === origin,
        observeOriginRevocation$: () => new Subject<void>(),
      } },
    ] });
    const effects = TestBed.inject(FriendsRequestsCrudEffects);
    const output: Action[] = [];
    const sub = effects.acceptRequest$.subscribe(action => output.push(action));
    try {
      actions.next(A.acceptFriendRequest({ requestId: 'req', requesterUid: 'sender', targetUid: 'receiver' }));
      expect(accept).toHaveBeenCalledWith('req', 'sender', 'receiver');
      expect(output).toEqual([A.acceptFriendRequestSuccess({ requestId: 'req' })]);
      expect(listFriends).not.toHaveBeenCalled();
      expect(Object.keys(getEffectsMetadata(effects))).not.toContain('syncAfterRequestMutation$');
    } finally { sub.unsubscribe(); }
  });
  it('descarta operações em fila da origem revogada sem executá-las na sessão restaurada', () => {
    const actions = new Subject<Action>();
    const user = { uid: 'receiver' };
    const active$ = new BehaviorSubject<typeof user | null>(user);
    const generation$ = new BehaviorSubject<object>({});
    const pending = new Subject<void>();
    const accept = vi.fn().mockReturnValueOnce(pending).mockReturnValue(of(undefined));
    const notify = { report: vi.fn() };
    TestBed.configureTestingModule({ providers: [
      FriendsRequestsCrudEffects,
      { provide: Actions, useValue: new Actions(actions) },
      { provide: FriendshipService, useValue: { acceptRequest: accept } },
      { provide: ApplicationErrorService, useValue: notify },
      { provide: NotificationSessionLifecycleService, useValue: {
        observeOperationalUser$: () => active$,
        captureSessionOrigin: () => active$.value ? generation$.value : null,
        isCurrentOrigin: (origin: object) => !!active$.value && origin === generation$.value,
        observeOriginRevocation$: (origin: object) => generation$.pipe(filter(value => value !== origin), take(1)),
      } },
    ] });
    const effects = TestBed.inject(FriendsRequestsCrudEffects);
    const output: Action[] = [];
    const sub = effects.acceptRequest$.subscribe(action => output.push(action));
    const request = (requestId: string) => A.acceptFriendRequest({ requestId, requesterUid: 'sender', targetUid: user.uid });
    actions.next(request('first'));
    actions.next(request('queued'));
    expect(accept).toHaveBeenCalledTimes(1);
    active$.next(null);
    generation$.next({});
    actions.next(request('blocked'));
    active$.next(user);
    pending.next();
    pending.complete();
    expect(accept).toHaveBeenCalledTimes(1);
    expect(output).toEqual([]);
    actions.next(request('new'));
    expect(accept).toHaveBeenCalledTimes(2);
    expect(output).toEqual([A.acceptFriendRequestSuccess({ requestId: 'new' })]);
    expect(notify.report).not.toHaveBeenCalled();
    sub.unsubscribe();
  });
  it('normaliza falhas dos quatro comandos sem repetir mutações ou expor mensagens brutas', () => {
    const actions = new Subject<Action>();
    const origin = {};
    const operationalUser$ = new BehaviorSubject({ uid: 'actor' });
    const definitive = { code: 'functions/permission-denied', message: 'private diagnostic' };
    const ambiguous = { code: 'functions/deadline-exceeded', message: 'private transport diagnostic' };
    const safe = 'Sua conta não tem permissão para realizar esta ação.';
    const unknown = 'Não foi possível confirmar o resultado. Confira o estado atualizado da solicitação antes de agir novamente.';
    const send = vi.fn(() => throwError(() => definitive));
    const accept = vi.fn(() => throwError(() => ambiguous));
    const decline = vi.fn(() => throwError(() => definitive));
    const cancel = vi.fn(() => throwError(() => ambiguous));
    const report = vi.fn(() => ({ userMessage: safe }));
    TestBed.configureTestingModule({ providers: [
      FriendsRequestsCrudEffects,
      { provide: Actions, useValue: new Actions(actions) },
      { provide: FriendshipService, useValue: {
        sendRequest: send, acceptRequest: accept, declineRequest: decline, cancelOutboundRequest: cancel,
      } },
      { provide: ApplicationErrorService, useValue: { report } },
      { provide: NotificationSessionLifecycleService, useValue: {
        observeOperationalUser$: () => operationalUser$, captureSessionOrigin: () => origin,
        isCurrentOrigin: (candidate: object) => candidate === origin,
        observeOriginRevocation$: () => new Subject<void>(),
      } },
    ] });
    const effects = TestBed.inject(FriendsRequestsCrudEffects);
    const output: Action[] = [];
    const streams: Observable<Action>[] = [
      effects.sendFriendRequest$, effects.acceptRequest$, effects.declineRequest$, effects.cancelOutbound$,
    ];
    const subscriptions = streams.map(stream => stream.subscribe(action => output.push(action)));
    try {
      actions.next(A.sendFriendRequest({ requesterUid: 'actor', targetUid: 'target' }));
      actions.next(A.acceptFriendRequest({ requestId: 'a', requesterUid: 'sender', targetUid: 'actor' }));
      actions.next(A.declineFriendRequest({ requestId: 'b' }));
      actions.next(A.cancelFriendRequest({ requestId: 'c' }));
      expect(output).toEqual([
        A.sendFriendRequestFailure({ error: safe }),
        A.acceptFriendRequestFailure({ error: unknown }),
        A.declineFriendRequestFailure({ error: safe }),
        A.cancelFriendRequestFailure({ requestId: 'c', error: unknown }),
      ]);
      for (const invoke of [send, accept, decline, cancel]) expect(invoke).toHaveBeenCalledTimes(1);
      expect(report).toHaveBeenCalledTimes(4);
      expect(report).toHaveBeenCalledWith(definitive, expect.objectContaining({ sessionOrigin: origin }));
      expect(report).toHaveBeenCalledWith(expect.objectContaining({
        reason: 'friendship-command-outcome-unknown',
      }), expect.objectContaining({ sessionOrigin: origin, presentation: { surface: 'snackbar', severity: 'warning' } }));
      expect(JSON.stringify(output)).not.toContain('private');
    } finally { subscriptions.forEach(sub => sub.unsubscribe()); }
  });
  it('ignora erro tardio de comando após revogação da origem', () => {
    const actions = new Subject<Action>();
    const origin = {};
    const pending = new Subject<void>();
    const revoked = new Subject<void>();
    const report = vi.fn();
    let active = true;
    TestBed.configureTestingModule({ providers: [
      FriendsRequestsCrudEffects,
      { provide: Actions, useValue: new Actions(actions) },
      { provide: FriendshipService, useValue: { cancelOutboundRequest: () => pending } },
      { provide: ApplicationErrorService, useValue: { report } },
      { provide: NotificationSessionLifecycleService, useValue: {
        observeOperationalUser$: () => new BehaviorSubject({ uid: 'actor' }),
        captureSessionOrigin: () => origin,
        isCurrentOrigin: () => active,
        observeOriginRevocation$: () => revoked,
      } },
    ] });
    const effects = TestBed.inject(FriendsRequestsCrudEffects);
    const output: Action[] = [];
    const sub = effects.cancelOutbound$.subscribe(action => output.push(action));
    try {
      actions.next(A.cancelFriendRequest({ requestId: 'request' }));
      active = false;
      revoked.next();
      pending.error(new Error('late failure'));
      expect(output).toEqual([]);
      expect(report).not.toHaveBeenCalled();
    } finally { sub.unsubscribe(); }
  });

  it('preserva a instância original nas confirmações dos comandos terminais', () => {
    const actions = new Subject<Action>();
    const origin = {};
    const incarnationId = '01234567-0000-4000-8000-000000000001';
    const pending = new Subject<void>();
    TestBed.configureTestingModule({ providers: [
      FriendsRequestsCrudEffects,
      { provide: Actions, useValue: new Actions(actions) },
      { provide: FriendshipService, useValue: {
        acceptRequest: () => pending, declineRequest: () => of(undefined), cancelOutboundRequest: () => of(undefined),
      } },
      { provide: ApplicationErrorService, useValue: { report: vi.fn() } },
      { provide: NotificationSessionLifecycleService, useValue: {
        observeOperationalUser$: () => new BehaviorSubject({ uid: 'actor' }),
        captureSessionOrigin: () => origin,
        isCurrentOrigin: (candidate: object) => candidate === origin,
        observeOriginRevocation$: () => new Subject<void>(),
      } },
    ] });
    const effects = TestBed.inject(FriendsRequestsCrudEffects);
    const output: Action[] = [];
    const streams: Observable<Action>[] = [effects.acceptRequest$, effects.declineRequest$, effects.cancelOutbound$];
    const subscriptions = streams.map(stream => stream.subscribe(action => output.push(action)));
    try {
      actions.next(A.acceptFriendRequest({ requestId: 'a', requesterUid: 'sender', targetUid: 'actor', incarnationId }));
      actions.next(A.declineFriendRequest({ requestId: 'b', incarnationId }));
      actions.next(A.cancelFriendRequest({ requestId: 'c', incarnationId }));
      pending.next();
      pending.complete();
      expect(output).toEqual([
        A.declineFriendRequestSuccess({ requestId: 'b', incarnationId }),
        A.cancelFriendRequestSuccess({ requestId: 'c', incarnationId }),
        A.acceptFriendRequestSuccess({ requestId: 'a', incarnationId }),
      ]);
    } finally { subscriptions.forEach(sub => sub.unsubscribe()); }
  });

});

describe('FriendsRequestsCrudEffects / admissão V2 isolada', () => {
  const incarnationId = '01234567-0000-4000-8000-000000000001';
  const origin = {};
  function memoryStorage(): VerificationStorage {
    const values = new Map<string, string>();
    return {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => { values.set(key, value); },
      removeItem: key => { values.delete(key); },
    };
  }
  function setup(enabled: boolean, storage = memoryStorage(), uid = 'actor') {
    const actions = new Subject<Action>();
    const revoked = new Subject<void>();
    const pending = new Subject<FriendshipCommandReceipt>();
    const accept = vi.fn(() => pending);
    const decline = vi.fn(() => of({ requestId: 'request', incarnationId, status: 'declined' as const }));
    const cancel = vi.fn(() => of({ requestId: 'request', incarnationId, status: 'canceled' as const }));
    const send = vi.fn(() => of({ requestId: 'actor_peer', incarnationId, status: 'pending' as const }));
    const report = vi.fn(() => ({ userMessage: 'Ação indisponível.' }));
    const verify = vi.fn<(...args: unknown[]) => Observable<FriendshipCommandReceipt | null>>(() => of(null));
    const review = vi.fn<(...args: unknown[]) => Observable<boolean>>(() => of(false));
    let active = true;
    const operationalUser$ = new BehaviorSubject<{ uid: string } | null>({ uid });
    TestBed.configureTestingModule({ providers: [
      FriendsRequestsCrudEffects, { provide: FRIENDSHIP_COMMAND_V2, useValue: enabled },
      { provide: FRIENDSHIP_COMMAND_JOURNAL_STORAGE, useValue: () => storage },
      { provide: Actions, useValue: new Actions(actions) },
      { provide: FriendshipService, useValue: {
        acceptRequest: accept, declineRequest: decline, cancelOutboundRequest: cancel, sendRequest: send,
        verifyCommandReceipt: verify, reviewCommandResolution: review,
      } },
      { provide: ApplicationErrorService, useValue: { report } },
      { provide: NotificationSessionLifecycleService, useValue: {
        observeOperationalUser$: () => operationalUser$,
        captureSessionOrigin: () => origin,
        isCurrentOrigin: () => active,
        observeOriginRevocation$: () => revoked,
      } },
    ] });
    const effects = TestBed.inject(FriendsRequestsCrudEffects);
    const output: Action[] = [];
    const streams: Observable<Action>[] = [
      effects.versionedCommands$, effects.acceptRequest$, effects.declineRequest$,
      effects.cancelOutbound$, effects.sendFriendRequest$,
    ];
    const subscriptions = streams.map(stream => stream.subscribe(action => output.push(action)));
    return { actions, pending, accept, decline, cancel, send, report, verify, review, output, storage, operationalUser$,
      revoke: () => { active = false; revoked.next(); },
      close: () => subscriptions.forEach(sub => sub.unsubscribe()) };
  }
  const acceptAction = () => A.acceptFriendRequest({
    requestId: 'request', requesterUid: 'peer', targetUid: 'actor', incarnationId,
  });
  it('mantém payload legado quando V2 está desativada', () => {
    const f = setup(false);
    try {
      f.actions.next(acceptAction());
      expect(f.accept).toHaveBeenCalledExactlyOnceWith('request', 'peer', 'actor');
    } finally { f.close(); }
  });
  it('admite uma intenção terminal e bloqueia duplicatas e comandos concorrentes', () => {
    const f = setup(true);
    try {
      f.actions.next(acceptAction());
      f.actions.next(acceptAction());
      f.actions.next(A.declineFriendRequest({ requestId: 'request', incarnationId }));
      expect(f.accept).toHaveBeenCalledExactlyOnceWith('request', 'peer', 'actor',
        expect.objectContaining({ commandVersion: 2, commandId: expect.stringMatching(/^\d{13}:/), incarnationId }));
      expect(f.decline).not.toHaveBeenCalled();
      f.pending.next({ requestId: 'request', incarnationId, status: 'accepted' });
      f.pending.complete();
      expect(f.output).toEqual([A.acceptFriendRequestSuccess({ requestId: 'request', incarnationId })]);
    } finally { f.close(); }
  });
  it('recusa instância legada no modo V2 sem chamar backend', () => {
    const f = setup(true);
    try {
      f.actions.next(A.declineFriendRequest({ requestId: 'request' }));
      expect(f.decline).not.toHaveBeenCalled();
      expect(f.output).toEqual([A.declineFriendRequestFailure({ error: 'Ação indisponível.' })]);
    } finally { f.close(); }
  });
  it('não reaproveita confirmação tardia de origem revogada', () => {
    const f = setup(true);
    try {
      f.actions.next(acceptAction());
      f.revoke();
      f.pending.next({ requestId: 'request', incarnationId, status: 'accepted' });
      f.pending.complete();
      expect(f.output).toEqual([]);
      expect(f.report).not.toHaveBeenCalled();
    } finally { f.close(); }
  });
  it('gera uma intenção de envio e não despacha pelo effect legado em paralelo', () => {
    const f = setup(true);
    try {
      f.actions.next(A.sendFriendRequest({ requesterUid: 'actor', targetUid: 'peer' }));
      expect(f.send).toHaveBeenCalledExactlyOnceWith('actor', 'peer', undefined,
        expect.objectContaining({ commandVersion: 2, commandId: expect.stringMatching(/^\d{13}:/) }));
      expect(f.output).toEqual([A.sendFriendRequestSuccess()]);
    } finally { f.close(); }
  });
  it('retém a intenção incerta até confirmação explícita do mesmo comprovante', () => {
    const f = setup(true);
    try {
      f.actions.next(acceptAction());
      const command = f.accept.mock.calls.length;
      expect(command).toBe(1);
      f.pending.error({ code: 'functions/deadline-exceeded' });
      expect(f.output).toContainEqual(A.friendshipCommandVerificationRequired({ requestId: 'request' }));
      expect(f.verify).not.toHaveBeenCalled();
      f.actions.next(A.declineFriendRequest({ requestId: 'request', incarnationId }));
      expect(f.decline).not.toHaveBeenCalled();
      f.actions.next(A.verifyFriendshipCommand({ requestId: 'other' }));
      expect(f.verify).not.toHaveBeenCalled();
      f.actions.next(A.verifyFriendshipCommand({ requestId: 'request' }));
      expect(f.output).toContainEqual(A.friendshipCommandVerificationFinished({ requestId: 'request', confirmed: false }));
      f.actions.next(A.declineFriendRequest({ requestId: 'request', incarnationId }));
      expect(f.decline).not.toHaveBeenCalled();
      f.verify.mockReturnValueOnce(of({ requestId: 'request', incarnationId, status: 'accepted' }));
      f.actions.next(A.verifyFriendshipCommand({ requestId: 'request' }));
      expect(f.output).toContainEqual(A.friendshipCommandVerificationFinished({ requestId: 'request', confirmed: true }));
      expect(f.output).not.toContainEqual(A.acceptFriendRequestSuccess({ requestId: 'request', incarnationId }));
      expect(f.verify).toHaveBeenCalledTimes(2);
      expect(f.verify).toHaveBeenNthCalledWith(1, expect.objectContaining({ incarnationId, commandVersion: 2 }),
        { requestId: 'request', incarnationId, status: 'accepted' });
      expect(f.verify.mock.calls[0]).toEqual(f.verify.mock.calls[1]);
      expect(f.accept).toHaveBeenCalledTimes(1);
      f.actions.next(A.declineFriendRequest({ requestId: 'request', incarnationId }));
      expect(f.decline).toHaveBeenCalledTimes(1);
    } finally { f.close(); }
  });

  it('descarta confirmação de verificação após revogação da origem', () => {
    const f = setup(true);
    const verification = new Subject<FriendshipCommandReceipt | null>();
    try {
      f.actions.next(acceptAction());
      f.pending.error({ code: 'functions/deadline-exceeded' });
      f.verify.mockReturnValueOnce(verification);
      f.actions.next(A.verifyFriendshipCommand({ requestId: 'request' }));
      f.revoke();
      verification.next({ requestId: 'request', incarnationId, status: 'accepted' });
      verification.complete();
      expect(f.output).not.toContainEqual(A.friendshipCommandVerificationFinished({ requestId: 'request', confirmed: true }));
    } finally { f.close(); }
  });

  it('restaura somente a verificação após reload antes do ACK, com a mesma identidade', () => {
    const storage = memoryStorage();
    const first = setup(true, storage);
    first.actions.next(acceptAction());
    const recorded = JSON.parse(storage.getItem(FRIENDSHIP_VERIFICATION_KEY)!);
    expect(recorded.entries).toHaveLength(1);
    const original = recorded.entries[0].command;
    first.close();
    TestBed.resetTestingModule();
    const restored = setup(true, storage);
    try {
      expect(restored.output).toContainEqual(A.friendshipCommandVerificationRequired({ requestId: 'request' }));
      expect(restored.accept).not.toHaveBeenCalled();
      expect(restored.verify).not.toHaveBeenCalled();
      restored.actions.next(A.declineFriendRequest({ requestId: 'request', incarnationId }));
      expect(restored.decline).not.toHaveBeenCalled();
      restored.verify.mockReturnValueOnce(of({ requestId: 'request', incarnationId, status: 'accepted' }));
      restored.actions.next(A.verifyFriendshipCommand({ requestId: 'request' }));
      expect(restored.verify).toHaveBeenCalledExactlyOnceWith(original, {
        requestId: 'request', incarnationId, status: 'accepted',
      });
      expect(restored.output).toContainEqual(A.friendshipCommandVerificationFinished({
        requestId: 'request', confirmed: true,
      }));
      expect(restored.output).not.toContainEqual(A.acceptFriendRequestSuccess({ requestId: 'request', incarnationId }));
      expect(storage.getItem(FRIENDSHIP_VERIFICATION_KEY)).toBeNull();
    } finally { restored.close(); }
  });

  it('não restaura registros de outra conta e remove o journal na troca de sessão', () => {
    const storage = memoryStorage();
    const first = setup(true, storage);
    first.actions.next(acceptAction());
    first.close();
    TestBed.resetTestingModule();
    const other = setup(true, storage, 'other');
    try {
      expect(storage.getItem(FRIENDSHIP_VERIFICATION_KEY)).toBeNull();
      expect(other.output).not.toContainEqual(A.friendshipCommandVerificationRequired({ requestId: 'request' }));
      expect(other.verify).not.toHaveBeenCalled();
      other.actions.next(A.sendFriendRequest({ requesterUid: 'other', targetUid: 'peer' }));
      // Synchronous success must also remove the journal.
      expect(storage.getItem(FRIENDSHIP_VERIFICATION_KEY)).toBeNull();
      other.actions.next(A.acceptFriendRequest({
        requestId: 'another', requesterUid: 'peer', targetUid: 'other', incarnationId,
      }));
      expect(storage.getItem(FRIENDSHIP_VERIFICATION_KEY)).not.toBeNull();
      other.operationalUser$.next(null);
      expect(storage.getItem(FRIENDSHIP_VERIFICATION_KEY)).toBeNull();
    } finally { other.close(); }
  });

  it('não chama a mutação se não for possível registrar a identidade antes do transporte', () => {
    const storage = memoryStorage();
    storage.setItem = () => { throw new Error('storage unavailable'); };
    const f = setup(true, storage);
    try {
      f.actions.next(acceptAction());
      expect(f.accept).not.toHaveBeenCalled();
      expect(f.verify).not.toHaveBeenCalled();
      expect(f.output.some(action => action.type === A.acceptFriendRequestFailure.type)).toBe(true);
    } finally { f.close(); }
  });

  it('libera somente após revisão explícita autorizada, sem confirmar a mutação', () => {
    const f = setup(true);
    try {
      f.actions.next(acceptAction());
      f.pending.error({ code: 'functions/deadline-exceeded' });
      f.actions.next(A.verifyFriendshipCommand({ requestId: 'request' }));
      expect(f.review).not.toHaveBeenCalled();
      f.actions.next(A.verifyFriendshipCommand({ requestId: 'request', review: true }));
      f.actions.next(A.declineFriendRequest({ requestId: 'request', incarnationId }));
      expect(f.decline).not.toHaveBeenCalled();
      expect(f.storage.getItem(FRIENDSHIP_VERIFICATION_KEY)).not.toBeNull();
      f.review.mockReturnValueOnce(of(true));
      f.actions.next(A.verifyFriendshipCommand({ requestId: 'request', review: true }));
      expect(f.output).toContainEqual(A.friendshipCommandVerificationFinished({
        requestId: 'request', confirmed: false, retired: true,
      }));
      expect(f.output).not.toContainEqual(A.acceptFriendRequestSuccess({ requestId: 'request', incarnationId }));
      expect(f.accept).toHaveBeenCalledTimes(1);
      expect(f.decline).not.toHaveBeenCalled();
      expect(f.storage.getItem(FRIENDSHIP_VERIFICATION_KEY)).toBeNull();
    } finally { f.close(); }
  });

});
