import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { PRIVATE_VISIT_HISTORY_PREVIEW, PrivateVisitHistoryTransportService } from './private-visit-history-transport.service';
import { ApplicationErrorService } from 'src/app/core/services/error-handler/application-error.service';
import type { PrivateVisitHistory, PrivateVisitHistoryMutation } from './private-visit-history-transport.policy';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';
import {
  DiscoverySessionVisitHistoryService,
  DISCOVERY_VISIT_MAX_AGE_MS,
  DISCOVERY_VISIT_MAX_ENTRIES,
  discoveryRecentVisitRankBoost,
  isDiscoveryVisitCurrent,
  discoveryVisitHistoryCapacity,
  type DiscoverySessionVisitSnapshot,
} from './discovery-session-visit-history.service';

describe('DiscoverySessionVisitHistoryService', () => {
  let session$: BehaviorSubject<{ uid: string } | null>;
  let terminating: boolean;
  let service: DiscoverySessionVisitHistoryService;
  let snapshot: DiscoverySessionVisitSnapshot;

  beforeEach(() => {
    session$ = new BehaviorSubject<{ uid: string } | null>({ uid: 'viewer' });
    terminating = false;
    TestBed.configureTestingModule({ providers: [
      { provide: PRIVATE_VISIT_HISTORY_PREVIEW, useValue: false },
      { provide: AuthSessionService, useValue: {
        authUser$: session$.asObservable(),
        get currentAuthUser() { return session$.value; },
        get isTerminatingSnapshot() { return terminating; },
      } },
    ] });
    service = TestBed.inject(DiscoverySessionVisitHistoryService);
    service.snapshot$.subscribe(value => snapshot = value);
  });

  afterEach(() => { vi.restoreAllMocks(); TestBed.resetTestingModule(); });

  it('limita autorização à sessão e preserva Visitados ao redefinir ou desligar', () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1000);
    const generation = service.captureSession('viewer');
    service.recordLoadedVisit('viewer', 'a', generation);
    expect(snapshot.rankingSince).toBeUndefined();
    expect(service.setVisitRanking('other', true)).toBe(false);
    expect(service.setVisitRanking('viewer', true)).toBe(true);
    clock.mockReturnValue(1100);
    service.recordLoadedVisit('viewer', 'b', generation);
    expect(snapshot.rankingSince).toBe(1000);
    expect(service.resetVisitRanking('viewer')).toBe(true);
    expect(snapshot.rankingSince).toBe(1100);
    expect(service.setVisitRanking('viewer', false)).toBe(true);
    expect(service.resetVisitRanking('viewer')).toBe(false);
    expect(snapshot.rankingSince).toBeNull();
    expect([...snapshot.visits.keys()]).toEqual(['a', 'b']);
    service.setVisitRanking('viewer', true);
    session$.next({ uid: 'viewer' });
    expect(snapshot.rankingSince).toBeUndefined();
    session$.next({ uid: 'other' });
    expect(service.setVisitRanking('viewer', true)).toBe(false);
    expect(snapshot.visits.size).toBe(0);
  });

  it('deduplica por UID, limita a memória e descarta visitas vencidas em nova gravação', () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(100_000);
    const session = service.captureSession('viewer');
    for (let i = 0; i <= DISCOVERY_VISIT_MAX_ENTRIES; i++) {
      service.recordLoadedVisit('viewer', `target-${i}`, session);
    }
    expect(snapshot.visits.size).toBe(DISCOVERY_VISIT_MAX_ENTRIES);
    expect(snapshot.visits.has('target-0')).toBe(false);
    clock.mockReturnValue(100_001);
    service.recordLoadedVisit('viewer', 'target-1', session);
    expect(snapshot.visits.size).toBe(DISCOVERY_VISIT_MAX_ENTRIES);
    expect(snapshot.visits.get('target-1')).toBe(100_001);
    clock.mockReturnValue(100_001 + DISCOVERY_VISIT_MAX_AGE_MS);
    service.recordLoadedVisit('viewer', 'fresh', session);
    expect([...snapshot.visits.keys()]).toEqual(['fresh']);
  });

  it('limpa ao sair e impede conclusão tardia inclusive após retorno ao mesmo UID', () => {
    const old = service.captureSession('viewer');
    service.recordLoadedVisit('viewer', 'old', old);
    session$.next(null);
    expect(snapshot.viewerUid).toBeNull();
    expect(snapshot.visits.size).toBe(0);
    session$.next({ uid: 'other-viewer' });
    service.recordLoadedVisit('viewer', 'late', old);
    expect(snapshot.visits.size).toBe(0);
    session$.next({ uid: 'viewer' });
    service.recordLoadedVisit('viewer', 'late', old);
    expect(snapshot.visits.size).toBe(0);
    service.recordLoadedVisit('viewer', 'fresh', service.captureSession('viewer'));
    expect([...snapshot.visits.keys()]).toEqual(['fresh']);
  });

  it('rejeita próprio perfil, UID inválido, sessão encerrando e substituição do User', () => {
    const old = service.captureSession('viewer');
    service.recordLoadedVisit('viewer', 'viewer', old);
    service.recordLoadedVisit('viewer', 'bad/uid', old);
    service.recordLoadedVisit('other', 'target', old);
    terminating = true;
    service.recordLoadedVisit('viewer', 'target', old);
    expect(snapshot.visits.size).toBe(0);
    terminating = false;
    service.recordLoadedVisit('viewer', 'allowed', old);
    expect(snapshot.visits.size).toBe(1);
    session$.next({ uid: 'viewer' });
    expect(snapshot.visits.size).toBe(0);
    service.recordLoadedVisit('viewer', 'late', old);
    expect(snapshot.visits.size).toBe(0);
  });

  it('reduz a relevância com a idade e não aceita timestamp futuro ou vencido', () => {
    const now = DISCOVERY_VISIT_MAX_AGE_MS + 100;
    expect(discoveryRecentVisitRankBoost(now, now)).toBe(3);
    expect(discoveryRecentVisitRankBoost(now - 9 * 60 * 60 * 1000, now)).toBe(2);
    expect(discoveryRecentVisitRankBoost(now - 17 * 60 * 60 * 1000, now)).toBe(1);
    expect(discoveryRecentVisitRankBoost(now - DISCOVERY_VISIT_MAX_AGE_MS, now)).toBe(0);
    expect(discoveryRecentVisitRankBoost(now + 1, now)).toBe(0);
    expect(discoveryRecentVisitRankBoost(undefined, now)).toBe(0);
  });
});


describe('DiscoverySessionVisitHistoryService: persistent preview', () => {
  let session$: BehaviorSubject<{ uid: string } | null>;
  let service: DiscoverySessionVisitHistoryService;
  let snapshot: DiscoverySessionVisitSnapshot;
  const history = (generation = 0, targets: string[] = []): PrivateVisitHistory => ({
    version: 1, generation, entries: targets.map((targetUid, i) => ({ targetUid, visitedAtMs: Date.now() - i })),
  });
  const transport = { get$: vi.fn(), record$: vi.fn() };
  const errors = { captureSessionOrigin: vi.fn(() => null), report: vi.fn() };
  beforeEach(() => {
    vi.resetAllMocks();
    session$ = new BehaviorSubject<{ uid: string } | null>({ uid: 'viewer' });
    transport.get$.mockReturnValue(of(history()));
    TestBed.configureTestingModule({ providers: [
      { provide: PRIVATE_VISIT_HISTORY_PREVIEW, useValue: true },
      { provide: PrivateVisitHistoryTransportService, useValue: transport },
      { provide: ApplicationErrorService, useValue: errors },
      { provide: AuthSessionService, useValue: { authUser$: session$,
        get currentAuthUser() { return session$.value; }, isTerminatingSnapshot: false } },
    ] });
    service = TestBed.inject(DiscoverySessionVisitHistoryService);
    service.snapshot$.subscribe(value => snapshot = value);
  });
  afterEach(() => TestBed.resetTestingModule());

  it('hydrates lazily and recovers the server history including entries older than 24h', () => {
    const older = Date.now() - 3 * DISCOVERY_VISIT_MAX_AGE_MS;
    transport.get$.mockReturnValue(of({ version: 1, generation: 3, entries: [{ targetUid: 'older', visitedAtMs: older }] }));
    expect(transport.get$).not.toHaveBeenCalled();
    expect(service.refreshPersistentHistory()).toBe(true);
    expect(snapshot.visits.get('older')).toBe(older);
    expect(snapshot.phase).toBe('ready');
    expect(snapshot.revision).toBe(1);
    expect(isDiscoveryVisitCurrent(snapshot, older, Date.now())).toBe(true);
    expect(discoveryRecentVisitRankBoost(older, Date.now())).toBe(0);
    expect(discoveryVisitHistoryCapacity(snapshot)).toBe(50);
  });

  it('serializes visits after hydration and coalesces pending duplicates', () => {
    const read = new Subject<PrivateVisitHistory>();
    const write = new Subject<PrivateVisitHistoryMutation>();
    transport.get$.mockReturnValue(read);
    transport.record$.mockReturnValueOnce(write).mockReturnValueOnce(of({ history: history(2, ['b', 'a']), applied: true }));
    const gen = service.captureSession('viewer');
    service.recordLoadedVisit('viewer', 'a', gen);
    service.recordLoadedVisit('viewer', 'a', gen);
    service.recordLoadedVisit('viewer', 'b', gen);
    expect(transport.get$).toHaveBeenCalledTimes(1);
    expect(transport.record$).not.toHaveBeenCalled();
    read.next(history(2)); read.complete();
    expect(transport.record$).toHaveBeenCalledExactlyOnceWith('viewer', 'a', 2);
    write.next({ history: history(2, ['a']), applied: true }); write.complete();
    expect(transport.record$).toHaveBeenNthCalledWith(2, 'viewer', 'b', 2);
    expect([...snapshot.visits.keys()]).toEqual(['b', 'a']);
  });

  it('reconciles a stale fence without retrying the rejected visit', () => {
    transport.get$.mockReturnValue(of(history(1)));
    transport.record$.mockReturnValue(of({ history: history(2), applied: false }));
    service.recordLoadedVisit('viewer', 'a', service.captureSession('viewer'));
    expect(transport.record$).toHaveBeenCalledTimes(1);
    expect(snapshot.visits.size).toBe(0);
    service.recordLoadedVisit('viewer', 'b', service.captureSession('viewer'));
    expect(transport.record$).toHaveBeenLastCalledWith('viewer', 'b', 2);
  });


  it('discards visits queued before a remote clear instead of replaying them with the new fence', () => {
    transport.get$.mockReturnValue(of(history(1)));
    const write = new Subject<PrivateVisitHistoryMutation>();
    transport.record$.mockReturnValueOnce(write).mockReturnValueOnce(of({ history: history(2, ['new']), applied: true }));
    const gen = service.captureSession('viewer');
    service.recordLoadedVisit('viewer', 'a', gen);
    service.recordLoadedVisit('viewer', 'queued', gen);
    write.next({ history: history(2), applied: false }); write.complete();
    expect(transport.record$).toHaveBeenCalledTimes(1);
    service.recordLoadedVisit('viewer', 'new', gen);
    expect(transport.record$).toHaveBeenLastCalledWith('viewer', 'new', 2);
    expect([...snapshot.visits.keys()]).toEqual(['new']);
  });

  it('discards pending reads and queued writes when the session changes even at the same UID', () => {
    const read = new Subject<PrivateVisitHistory>();
    transport.get$.mockReturnValueOnce(read).mockReturnValueOnce(of(history(5, ['fresh'])));
    const previous = service.captureSession('viewer');
    service.recordLoadedVisit('viewer', 'old', previous);
    service.recordLoadedVisit('viewer', 'queued', previous);
    session$.next({ uid: 'viewer' });
    read.next(history(1, ['old'])); read.complete();
    service.refreshPersistentHistory();
    expect(transport.record$).not.toHaveBeenCalled();
    expect([...snapshot.visits.keys()]).toEqual(['fresh']);
  });

  it('reports failed hydration through ApplicationErrorService and retries only on a later action', () => {
    transport.get$.mockReturnValueOnce(throwError(() => ({ code: 'functions/unavailable' }))).mockReturnValueOnce(of(history(1, ['fresh'])));
    service.refreshPersistentHistory();
    expect(snapshot.phase).toBe('error');
    expect(errors.report).toHaveBeenCalledTimes(1);
    expect(transport.get$).toHaveBeenCalledTimes(1);
    service.refreshPersistentHistory();
    expect(snapshot.phase).toBe('ready');
    expect([...snapshot.visits.keys()]).toEqual(['fresh']);
  });
});
