import { Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BehaviorSubject } from 'rxjs';
import { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';

// Contexto privado e efêmero: nunca serializar, persistir ou enviar ao backend.
export const DISCOVERY_VISIT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const DISCOVERY_VISIT_MAX_ENTRIES = 24;

export interface DiscoverySessionVisitSnapshot {
  readonly viewerUid: string | null;
  readonly visits: ReadonlyMap<string, number>;
}

/** Até três posições de relevância, decaindo em três faixas de oito horas. */
export function discoveryRecentVisitRankBoost(visitedAt: number | undefined, now: number): number {
  if (visitedAt === undefined || !Number.isFinite(visitedAt) || visitedAt > now) return 0;
  const age = now - visitedAt;
  return age >= DISCOVERY_VISIT_MAX_AGE_MS ? 0
    : Math.ceil(3 * (1 - age / DISCOVERY_VISIT_MAX_AGE_MS));
}

@Injectable({ providedIn: 'root' })
export class DiscoverySessionVisitHistoryService {
  private readonly auth = inject(AuthSessionService);
  private owner: AuthSessionService['currentAuthUser'] = null;
  private generation = 0;
  private readonly snapshotSubject = new BehaviorSubject<DiscoverySessionVisitSnapshot>({
    viewerUid: null, visits: new Map(),
  });
  readonly snapshot$ = this.snapshotSubject.asObservable();

  constructor() {
    // Reutiliza a sessão operacional canônica; null inclui início de logout.
    // Também elimina histórico quando o SDK substitui o objeto User do mesmo UID.
    this.auth.authUser$.pipe(takeUntilDestroyed()).subscribe(user => {
      if (this.owner === user) return;
      this.owner = user;
      this.generation++;
      this.snapshotSubject.next({ viewerUid: user?.uid ?? null, visits: new Map() });
    });
  }

  captureSession(viewerUid: string): number | null {
    return viewerUid && this.owner?.uid === viewerUid &&
      this.auth.currentAuthUser === this.owner && !this.auth.isTerminatingSnapshot
      ? this.generation : null;
  }

  recordLoadedVisit(viewerUid: string, targetUid: string, generation: number | null): void {
    if (generation === null || this.captureSession(viewerUid) !== generation ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(targetUid) || targetUid === viewerUid) return;

    const now = Date.now();
    const visits = new Map([...this.snapshotSubject.value.visits]
      .filter(([, visitedAt]) => discoveryRecentVisitRankBoost(visitedAt, now) > 0));
    visits.delete(targetUid);
    visits.set(targetUid, now);
    const bounded = new Map([...visits].slice(-DISCOVERY_VISIT_MAX_ENTRIES));
    this.snapshotSubject.next({ viewerUid, visits: bounded });
  }
}
