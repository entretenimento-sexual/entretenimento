import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AuthSessionService } from '../autentication/auth/auth-session.service';
import { AuthAppBlockService } from '../autentication/auth/auth-app-block.service';
import { ErrorNotificationService } from './error-notification.service';
import { NotificationSessionLifecycleService } from './notification-session-lifecycle.service';

function setup(initial: { uid: string } | null = null) {
  const ready$ = new BehaviorSubject(false);
  const authUser$ = new BehaviorSubject(initial);
  const isTerminating$ = new BehaviorSubject(false);
  const reason$ = new BehaviorSubject<string | null>(null);
  const invalidation$ = new BehaviorSubject<{ uid: string } | null>(null);
  const invalidate = vi.fn();
  TestBed.configureTestingModule({
    providers: [
      { provide: AuthSessionService, useValue: {
        ready$, authUser$, isTerminating$,
        get isTerminatingSnapshot() { return isTerminating$.value; },
        get currentAuthUser() { return authUser$.value; },
        terminationVersionSnapshot: 0,
      } },
      { provide: AuthAppBlockService, useValue: { reason$, invalidation$,
        get snapshot() { return reason$.value; },
        get invalidationSnapshot() { return invalidation$.value; },
      } },
      { provide: ErrorNotificationService, useValue: { invalidateSessionPresentations: invalidate } },
    ],
  });
  const lifecycle = TestBed.inject(NotificationSessionLifecycleService);
  lifecycle.start();
  return { lifecycle, ready$, authUser$, isTerminating$, reason$, invalidation$, invalidate };
}

describe('NotificationSessionLifecycleService', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('preserva o bootstrap e feedback público, e invalida ao trocar de contexto', () => {
    const t = setup();
    t.ready$.next(true);
    t.lifecycle.start();
    t.authUser$.next(null);
    expect(t.invalidate).not.toHaveBeenCalled();
    const a = { uid: 'a' };
    t.authUser$.next(a);
    t.authUser$.next(a);
    expect(t.invalidate).toHaveBeenCalledTimes(1);
    t.authUser$.next({ uid: 'b' });
    expect(t.invalidate).toHaveBeenCalledTimes(2);
    t.authUser$.next(null);
    expect(t.invalidate).toHaveBeenCalledTimes(3);
  });

  it('distingue nova identidade operacional do mesmo UID e restauração após logout falho', () => {
    const a = { uid: 'a' };
    const t = setup(a);
    t.ready$.next(true);
    t.authUser$.next(a);
    expect(t.invalidate).not.toHaveBeenCalled();
    const replacement = { uid: 'a' };
    t.authUser$.next(replacement);
    expect(t.invalidate).toHaveBeenCalledTimes(1);
    t.isTerminating$.next(true);
    t.authUser$.next(null);
    expect(t.invalidate).toHaveBeenCalledTimes(2);
    t.authUser$.next(replacement);
    t.isTerminating$.next(false);
    expect(t.invalidate).toHaveBeenCalledTimes(3);
  });

  it('invalida apenas a sessão tecnicamente bloqueada e não repete no null subsequente', () => {
    const t = setup({ uid: 'b' });
    t.ready$.next(true);
    t.invalidation$.next({ uid: 'a' });
    t.reason$.next('auth-invalid');
    expect(t.invalidate).not.toHaveBeenCalled();
    t.invalidation$.next({ uid: 'b' });
    expect(t.invalidate).toHaveBeenCalledOnce();
    t.authUser$.next(null);
    expect(t.invalidate).toHaveBeenCalledOnce();
  });

  it('captura origem somente em contexto autenticado pronto e mantém token opaco', () => {
    const a = { uid: 'a' };
    const t = setup(a);
    expect(t.lifecycle.captureSessionOrigin()).toBeNull();
    t.ready$.next(true);
    const origin = t.lifecycle.captureSessionOrigin();
    expect(origin).not.toBeNull();
    expect(JSON.stringify(origin)).toBe('{}');
    expect(t.lifecycle.isCurrentOrigin(origin)).toBe(true);
    t.authUser$.next(a);
    expect(t.lifecycle.isCurrentOrigin(origin)).toBe(true);
    t.authUser$.next({ uid: 'a' });
    expect(t.lifecycle.isCurrentOrigin(origin)).toBe(false);
    expect(t.lifecycle.isCurrentOrigin(t.lifecycle.captureSessionOrigin())).toBe(true);
  });

  it('não revalida origem anterior após retorno da mesma identidade ou logout falho', () => {
    const a = { uid: 'a' };
    const t = setup(a);
    t.ready$.next(true);
    const origin = t.lifecycle.captureSessionOrigin();
    t.authUser$.next({ uid: 'b' });
    t.authUser$.next(a);
    expect(t.lifecycle.isCurrentOrigin(origin)).toBe(false);
    const next = t.lifecycle.captureSessionOrigin();
    t.isTerminating$.next(true);
    expect(t.lifecycle.captureSessionOrigin()).toBeNull();
    t.isTerminating$.next(false);
    expect(t.lifecycle.isCurrentOrigin(next)).toBe(false);
    expect(t.lifecycle.isCurrentOrigin(t.lifecycle.captureSessionOrigin())).toBe(true);
  });

  it('revoga origem na invalidação técnica e rejeita tokens não emitidos', () => {
    const t = setup({ uid: 'a' });
    t.ready$.next(true);
    const origin = t.lifecycle.captureSessionOrigin();
    t.invalidation$.next({ uid: 'a' });
    t.reason$.next('auth-invalid');
    expect(t.lifecycle.isCurrentOrigin(origin)).toBe(false);
    expect(t.lifecycle.captureSessionOrigin()).toBeNull();
    expect(t.lifecycle.isCurrentOrigin({} as NonNullable<typeof origin>)).toBe(false);
  });

  it('emite transições de sessão sem reproduzir baseline e sem novo listener Firebase', () => {
    const t = setup({ uid: 'a' });
    const change = vi.fn();
    const sub = t.lifecycle.observeSessionChanges$().subscribe(change);
    t.ready$.next(true);
    expect(change).not.toHaveBeenCalled();
    t.authUser$.next({ uid: 'a' });
    expect(change).toHaveBeenCalledOnce();
    t.isTerminating$.next(true);
    expect(change).toHaveBeenCalledTimes(2);
    sub.unsubscribe();
  });

  it('revoga o token antes da limpeza e publica a transição depois dos overlays', () => {
    const t = setup({ uid: 'a' });
    t.ready$.next(true);
    const origin = t.lifecycle.captureSessionOrigin()!;
    const order: string[] = [];
    t.invalidate.mockImplementation(() => {
      expect(t.lifecycle.isCurrentOrigin(origin)).toBe(false);
      order.push('cleanup');
    });
    const revocation = t.lifecycle.observeOriginRevocation$(origin)
      .subscribe(() => order.push('revoked'));
    const changes = t.lifecycle.observeSessionChanges$()
      .subscribe(() => order.push('changed'));
    t.authUser$.next({ uid: 'b' });
    expect(order).toEqual(['cleanup', 'revoked', 'changed']);
    expect(t.lifecycle.isCurrentOrigin(t.lifecycle.captureSessionOrigin())).toBe(true);
    revocation.unsubscribe();
    changes.unsubscribe();
  });

  it('não republica geração anterior após uma transição síncrona aninhada', () => {
    const t = setup({ uid: 'a' });
    t.ready$.next(true);
    const changes = vi.fn();
    const sub = t.lifecycle.observeSessionChanges$().subscribe(changes);
    t.invalidate.mockImplementationOnce(() => t.authUser$.next({ uid: 'c' }));
    t.authUser$.next({ uid: 'b' });
    expect(t.invalidate).toHaveBeenCalledTimes(2);
    expect(changes).toHaveBeenCalledOnce();
    expect(t.lifecycle.isCurrentOrigin(t.lifecycle.captureSessionOrigin())).toBe(true);
    sub.unsubscribe();
  });

  it('encerra a observação na destruição do injetor', () => {
    const t = setup({ uid: 'a' });
    t.ready$.next(true);
    TestBed.resetTestingModule();
    t.authUser$.next({ uid: 'b' });
    expect(t.invalidate).not.toHaveBeenCalled();
  });
});
