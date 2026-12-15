import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';
import {
  DiscoverySessionVisitHistoryService,
  DISCOVERY_VISIT_MAX_AGE_MS,
  DISCOVERY_VISIT_MAX_ENTRIES,
  discoveryRecentVisitRankBoost,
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
