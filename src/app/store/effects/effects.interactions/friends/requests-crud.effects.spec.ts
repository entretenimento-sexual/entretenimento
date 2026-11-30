import { TestBed } from '@angular/core/testing';
import { Actions, getEffectsMetadata } from '@ngrx/effects';
import { Action } from '@ngrx/store';
import { BehaviorSubject, Subject, of, filter, take } from 'rxjs';
import { NotificationSessionLifecycleService, type ErrorSessionOrigin } from 'src/app/core/services/error-handler/notification-session-lifecycle.service';
import { vi } from 'vitest';
import { FriendshipService } from 'src/app/core/services/interactions/friendship/friendship.service';
import { ErrorNotificationService } from 'src/app/core/services/error-handler/error-notification.service';
import * as A from '../../../actions/actions.interactions/actions.friends';
import { FriendsRequestsCrudEffects } from './requests-crud.effects';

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
      { provide: ErrorNotificationService, useValue: {} },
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
    const notify = { showError: vi.fn() };
    TestBed.configureTestingModule({ providers: [
      FriendsRequestsCrudEffects,
      { provide: Actions, useValue: new Actions(actions) },
      { provide: FriendshipService, useValue: { acceptRequest: accept } },
      { provide: ErrorNotificationService, useValue: notify },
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
    expect(notify.showError).not.toHaveBeenCalled();
    sub.unsubscribe();
  });
});
