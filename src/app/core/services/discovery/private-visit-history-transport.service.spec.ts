import { TestBed } from '@angular/core/testing';
import { Functions } from '@angular/fire/functions';
import { BehaviorSubject, firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';
import { PRIVATE_VISIT_HISTORY_PREVIEW, PrivateVisitHistoryTransportService } from './private-visit-history-transport.service';

const empty = { version: 1, generation: 0, entries: [] };
const get = vi.fn();
const record = vi.fn();
const clear = vi.fn();

describe('PrivateVisitHistoryTransportService', () => {
  let user$: BehaviorSubject<{ uid: string } | null>;
  let uid$: BehaviorSubject<string | null>;
  let termination: number;
  let terminating: boolean;
  beforeEach(() => {
    user$ = new BehaviorSubject<{ uid: string } | null>({ uid: 'viewer' });
    uid$ = new BehaviorSubject<string | null>('viewer');
    termination = 0; terminating = false;
    get.mockReset(); record.mockReset(); clear.mockReset();
    TestBed.configureTestingModule({ providers: [
      { provide: PRIVATE_VISIT_HISTORY_PREVIEW, useValue: true },
      { provide: Functions, useValue: {} },
      { provide: AuthSessionService, useValue: {
        authUser$: user$, uid$,
        get currentAuthUser() { return user$.value; },
        get terminationVersionSnapshot() { return termination; },
        get isTerminatingSnapshot() { return terminating; },
      } },
    ] });
  });
  afterEach(() => TestBed.resetTestingModule());
  function service() {
    const value = TestBed.inject(PrivateVisitHistoryTransportService);
    Reflect.set(value, 'getCallable', get);
    Reflect.set(value, 'recordCallable', record);
    Reflect.set(value, 'clearCallable', clear);
    return value;
  }
  it('does not send any request when preview is disabled', async () => {
    TestBed.overrideProvider(PRIVATE_VISIT_HISTORY_PREVIEW, { useValue: false });
    const transport = service();
    await expect(firstValueFrom(transport.get$('viewer'))).rejects.toMatchObject({ code: 'functions/unimplemented' });
    await expect(firstValueFrom(transport.record$('viewer', 'target', 0))).rejects.toMatchObject({ code: 'functions/unimplemented' });
    await expect(firstValueFrom(transport.clear$('viewer', 0))).rejects.toMatchObject({ code: 'functions/unimplemented' });
    expect(get).not.toHaveBeenCalled(); expect(record).not.toHaveBeenCalled(); expect(clear).not.toHaveBeenCalled();
  });
  it('shares simultaneous reads but does not cache completed history', async () => {
    let finish!: (response: unknown) => void;
    get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const transport = service();
    const a = firstValueFrom(transport.get$('viewer'));
    const b = firstValueFrom(transport.get$('viewer'));
    expect(get.mock.calls).toEqual([[{ expectedUid: 'viewer' }]]);
    finish({ data: { history: empty } });
    await expect(a).resolves.toEqual(empty); await expect(b).resolves.toEqual(empty);
    get.mockResolvedValueOnce({ data: { history: empty } });
    await firstValueFrom(transport.get$('viewer'));
    expect(get).toHaveBeenCalledTimes(2);
  });
  it('preserves expected UID and generation; does not retry stale mutation', async () => {
    const response = { history: { ...empty, generation: 2 }, applied: false };
    record.mockResolvedValueOnce({ data: response });
    clear.mockResolvedValueOnce({ data: response });
    const transport = service();
    await expect(firstValueFrom(transport.record$('viewer', 'target', 1))).resolves.toEqual(response);
    await expect(firstValueFrom(transport.clear$('viewer', 1))).resolves.toEqual(response);
    expect(record.mock.calls).toEqual([[{ expectedUid: 'viewer', targetUid: 'target', expectedGeneration: 1 }]]);
    expect(clear.mock.calls).toEqual([[{ expectedUid: 'viewer', expectedGeneration: 1 }]]);
  });
  it('refuses a queued write after SDK User replacement even with same UID', async () => {
    const transport = service();
    const queued = transport.record$('viewer', 'target', 0);
    user$.next({ uid: 'viewer' });
    await expect(firstValueFrom(queued)).rejects.toMatchObject({ code: 'functions/failed-precondition' });
    expect(record).not.toHaveBeenCalled();
  });
  it('discards a late result after logout without publishing to another account', async () => {
    let finish!: (response: unknown) => void;
    record.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const received = vi.fn();
    const onError = vi.fn();
    const transport = service();
    const subscription = transport.record$('viewer', 'target', 0).subscribe({ next: received, error: onError });
    termination++; terminating = true; user$.next(null); uid$.next(null);
    expect(subscription.closed).toBe(true);
    finish({ data: { history: empty, applied: true } });
    await Promise.resolve();
    expect(received).not.toHaveBeenCalled(); expect(onError).not.toHaveBeenCalled();
  });
  it('rejects malformed responses instead of declaring empty history', async () => {
    get.mockResolvedValueOnce({ data: {} });
    await expect(firstValueFrom(service().get$('viewer'))).rejects.toMatchObject({ code: 'functions/data-loss' });
  });
});
