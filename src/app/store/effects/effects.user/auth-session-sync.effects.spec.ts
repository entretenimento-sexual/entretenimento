import { BehaviorSubject, Subject, combineLatest, map, distinctUntilChanged, of, throwError } from 'rxjs';
import { Actions } from '@ngrx/effects';
import type { Action } from '@ngrx/store';
import { describe, expect, it, vi } from 'vitest';

import { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';
import { CacheService } from 'src/app/core/services/general/cache/cache.service';
import { GlobalErrorHandlerService } from 'src/app/core/services/error-handler/global-error-handler.service';
import { NotificationSessionLifecycleService } from 'src/app/core/services/error-handler/notification-session-lifecycle.service';
import { observeUserChanges, stopObserveUserChanges } from 'src/app/store/actions/actions.user/user.actions';
import { PrivacyDebugLoggerService } from 'src/app/core/services/privacy/privacy-debug-logger.service';
import { authSessionChanged } from 'src/app/store/actions/actions.user/auth.actions';
import { AuthSessionSyncEffects } from './auth-session-sync.effects';

function harness() {
  const ready$ = new BehaviorSubject(false);
  const authUser$ = new BehaviorSubject<{ uid: string; emailVerified: boolean } | null>(null);
  const cache = {
    clearSensitiveSessionCache$: vi.fn(() => of(void 0)),
  };
  const errors = { handleError: vi.fn() };
  const privacy = { log: vi.fn() };
  const session = { ready$, authUser$ };
  const blocked$ = new BehaviorSubject(false);
  const actions$ = new Subject<Action>();
  const lifecycle = { observeOperationalUser$: () => combineLatest([authUser$, blocked$]).pipe(
    map(([user, blocked]) => blocked ? null : user), distinctUntilChanged()
  ) };
  const effects = new AuthSessionSyncEffects(
    session as unknown as AuthSessionService,
    errors as unknown as GlobalErrorHandlerService,
    privacy as unknown as PrivacyDebugLoggerService,
    cache as unknown as CacheService,
    lifecycle as unknown as NotificationSessionLifecycleService,
    new Actions(actions$)
  );
  return { effects, session, cache, errors, blocked$, actions$ };
}

describe('AuthSessionSyncEffects - limpeza canônica do cache auxiliar', () => {
  it('limpa no bootstrap, no logout e na troca A→B sem duplicar para o mesmo UID', () => {
    const { effects, session, cache } = harness();
    const actions: unknown[] = [];
    const subscription = effects.syncAuthSession$.subscribe((action) => actions.push(action));

    session.ready$.next(true);
    expect(cache.clearSensitiveSessionCache$).toHaveBeenCalledTimes(1);
    expect(actions.at(-1)).toEqual(authSessionChanged({ uid: null, emailVerified: false }));

    const user = { uid: 'user-a', emailVerified: true };
    session.authUser$.next(user);
    expect(cache.clearSensitiveSessionCache$).toHaveBeenCalledTimes(2);

    // A verificação de e-mail pode mudar no mesmo objeto User.
    user.emailVerified = false;
    session.authUser$.next(user);
    expect(cache.clearSensitiveSessionCache$).toHaveBeenCalledTimes(2);

    session.authUser$.next({ uid: 'user-b', emailVerified: true });
    expect(cache.clearSensitiveSessionCache$).toHaveBeenCalledTimes(3);
    expect(actions.at(-1)).toEqual(authSessionChanged({ uid: 'user-b', emailVerified: true }));

    session.authUser$.next(null);
    expect(cache.clearSensitiveSessionCache$).toHaveBeenCalledTimes(4);
    expect(actions.at(-1)).toEqual(authSessionChanged({ uid: null, emailVerified: false }));

    subscription.unsubscribe();
  });

  it('falha de IndexedDB não impede publicação da sessão nem mostra aviso duplicado', () => {
    const { effects, session, cache, errors } = harness();
    cache.clearSensitiveSessionCache$.mockImplementation(
      () => throwError(() => new Error('idb unavailable'))
    );
    const actions: unknown[] = [];
    const subscription = effects.syncAuthSession$.subscribe((action) => actions.push(action));

    session.ready$.next(true);
    session.authUser$.next({ uid: 'user-b', emailVerified: true });

    expect(actions.at(-1)).toEqual(authSessionChanged({ uid: 'user-b', emailVerified: true }));
    expect(errors.handleError).toHaveBeenCalled();
    expect(errors.handleError.mock.calls[0][0]).toMatchObject({
      silent: true,
      skipUserNotification: true,
    });

    subscription.unsubscribe();
  });

  it('purga cache auxiliar ao falhar stream autenticado antes da publicação de uid:null', () => {
    const { effects, session, cache } = harness();
    const actions: unknown[] = [];
    const subscription = effects.syncAuthSession$.subscribe((action) => actions.push(action));

    session.ready$.next(true);
    session.authUser$.next({ uid: 'user-a', emailVerified: true });
    expect(cache.clearSensitiveSessionCache$).toHaveBeenCalledTimes(2);

    // Falha do stream interrompe observação; fallback precisa invalidar
    // imediatamente tanto a projeção NgRx quanto caches fora do Store.
    session.authUser$.error(new Error('authentication observer crashed'));
    expect(actions.at(-1)).toEqual(
      authSessionChanged({ uid: null, emailVerified: false })
    );
    expect(cache.clearSensitiveSessionCache$).toHaveBeenCalledTimes(3);
    subscription.unsubscribe();
  });

  it('purga e publica substituição de sessão mesmo com UID e verificação iguais', () => {
    const { effects, session, cache } = harness();
    const actions: unknown[] = [];
    const sub = effects.syncAuthSession$.subscribe(action => actions.push(action));
    session.ready$.next(true);
    const original = { uid: 'user-a', emailVerified: true };
    session.authUser$.next(original);
    session.authUser$.next(original);
    expect(cache.clearSensitiveSessionCache$).toHaveBeenCalledTimes(2);
    session.authUser$.next({ ...original });
    expect(cache.clearSensitiveSessionCache$).toHaveBeenCalledTimes(3);
    expect(actions.at(-1)).toEqual(authSessionChanged({ uid: 'user-a', emailVerified: true, sessionReplaced: true }));
    sub.unsubscribe();
  });

  it('publica null e purga o cache ao revogar o mesmo User, sem rearmar antes da action canônica', () => {
    const { effects, session, cache, blocked$, actions$ } = harness();
    const canonical: Action[] = [];
    const listeners: Action[] = [];
    const sync = effects.syncAuthSession$.subscribe(action => canonical.push(action));
    const watch = effects.ensureCurrentUserListener$.subscribe(action => listeners.push(action));
    session.ready$.next(true);
    const user = { uid: 'user-a', emailVerified: true };
    session.authUser$.next(user);
    expect(listeners).toEqual([]);
    actions$.next(canonical.at(-1)!);
    expect(listeners).toEqual([observeUserChanges({ uid: 'user-a' })]);
    blocked$.next(true);
    expect(session.authUser$.value).toBe(user);
    expect(canonical.at(-1)).toEqual(authSessionChanged({ uid: null, emailVerified: false }));
    expect(cache.clearSensitiveSessionCache$).toHaveBeenCalledTimes(3);
    actions$.next(canonical.at(-1)!);
    expect(listeners.at(-1)).toEqual(stopObserveUserChanges());
    blocked$.next(false);
    expect(canonical.at(-1)).toEqual(authSessionChanged({ uid: 'user-a', emailVerified: true }));
    expect(cache.clearSensitiveSessionCache$).toHaveBeenCalledTimes(4);
    actions$.next(canonical.at(-1)!);
    actions$.next(canonical.at(-1)!);
    expect(listeners).toEqual([
      observeUserChanges({ uid: 'user-a' }), stopObserveUserChanges(), observeUserChanges({ uid: 'user-a' }),
    ]);
    sync.unsubscribe(); watch.unsubscribe();
  });

  it('religa o listener apenas após a action de substituição e não por mudança de e-mail', () => {
    const { effects, actions$ } = harness();
    const listeners: Action[] = [];
    const sub = effects.ensureCurrentUserListener$.subscribe(action => listeners.push(action));
    actions$.next(authSessionChanged({ uid: 'user-a', emailVerified: false }));
    actions$.next(authSessionChanged({ uid: 'user-a', emailVerified: true }));
    actions$.next(authSessionChanged({ uid: 'user-a', emailVerified: true, sessionReplaced: true }));
    expect(listeners).toEqual([observeUserChanges({ uid: 'user-a' }), observeUserChanges({ uid: 'user-a' })]);
    sub.unsubscribe();
  });
});
