import { Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BehaviorSubject, EMPTY, Observable, Subject, catchError, concatMap, defer, distinctUntilChanged, finalize, map, of, switchMap, tap } from 'rxjs';
import { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';

import { ApplicationErrorService } from 'src/app/core/services/error-handler/application-error.service';
import { PRIVATE_VISIT_HISTORY_PREVIEW, PrivateVisitHistoryTransportService } from './private-visit-history-transport.service';
import { PRIVATE_VISIT_HISTORY_CAPACITY, PRIVATE_VISIT_HISTORY_RETENTION_MS, type PrivateVisitHistory } from './private-visit-history-transport.policy';

// Os limites de relevância e do fallback efêmero permanecem inalterados.
export const DISCOVERY_VISIT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const DISCOVERY_VISIT_MAX_ENTRIES = 24;

export interface DiscoverySessionVisitSnapshot {
  readonly viewerUid: string | null;
  /** Exclusive cutoff for recommendations only. Missing or null means off. */
  readonly rankingSince?: number | null;
  readonly visits: ReadonlyMap<string, number>;
  readonly persistent?: boolean;
  readonly phase?: 'idle' | 'loading' | 'ready' | 'error';
  readonly revision?: number;
  readonly sessionVersion?: number;
}

/** Até três posições de relevância, decaindo em três faixas de oito horas. */
export function discoveryRecentVisitRankBoost(visitedAt: number | undefined, now: number): number {
  if (visitedAt === undefined || !Number.isFinite(visitedAt) || visitedAt > now) return 0;
  const age = now - visitedAt;
  return age >= DISCOVERY_VISIT_MAX_AGE_MS ? 0
    : Math.ceil(3 * (1 - age / DISCOVERY_VISIT_MAX_AGE_MS));
}

/** History membership is independent of the short-lived recommendation boost. */
export function isDiscoveryVisitCurrent(snapshot: DiscoverySessionVisitSnapshot, visitedAt: number | undefined, now: number): boolean {
  return visitedAt !== undefined && Number.isFinite(visitedAt) && visitedAt <= now &&
    now - visitedAt < (snapshot.persistent ? PRIVATE_VISIT_HISTORY_RETENTION_MS : DISCOVERY_VISIT_MAX_AGE_MS);
}

export function discoveryVisitHistoryCapacity(snapshot: DiscoverySessionVisitSnapshot): number {
  return snapshot.persistent ? PRIVATE_VISIT_HISTORY_CAPACITY : DISCOVERY_VISIT_MAX_ENTRIES;
}

type VisitCommand = { kind: 'refresh' } | { kind: 'record'; targetUid: string };
type QueuedVisitCommand = VisitCommand & { readonly epoch: number };

@Injectable({ providedIn: 'root' })
export class DiscoverySessionVisitHistoryService {
  private readonly auth = inject(AuthSessionService);
  private readonly preview = inject(PRIVATE_VISIT_HISTORY_PREVIEW);
  private readonly transport = this.preview ? inject(PrivateVisitHistoryTransportService) : null;
  private readonly applicationError = this.preview ? inject(ApplicationErrorService) : null;
  private readonly commands = new Subject<QueuedVisitCommand>();
  private readonly pending = new Set<string>();
  private serverGeneration: number | null = null;
  private recordEpoch = 0;
  private cooldownUntil = 0;
  private owner: AuthSessionService['currentAuthUser'] = null;
  private generation = 0;
  private readonly snapshotSubject = new BehaviorSubject<DiscoverySessionVisitSnapshot>({
    viewerUid: null, visits: new Map(),
  });
  readonly snapshot$ = this.snapshotSubject.asObservable();

  constructor() {
    // Reutiliza a sessão operacional canônica; null inclui início de logout.
    // Também elimina histórico quando o SDK substitui o objeto User do mesmo UID.
    this.auth.authUser$.pipe(
      distinctUntilChanged(),
      switchMap(user => {
        this.owner = user;
        const generation = ++this.generation;
        this.serverGeneration = null;
        this.recordEpoch++;
        this.cooldownUntil = 0;
        this.pending.clear();
        const reset = () => this.snapshotSubject.next({ viewerUid: user?.uid ?? null, visits: new Map(),
          ...(this.preview ? { persistent: true, phase: 'idle' as const, revision: 0, sessionVersion: generation } : {}) });
        if (!user || !this.transport) { reset(); return EMPTY; }
        // Subscribe before publishing the new session: a reentrant refresh
        // from the active Visitados view must not be lost.
        return new Observable<void>(subscriber => {
          const subscription = this.commands.pipe(concatMap(command => this.execute$(user.uid, generation, command))).subscribe(subscriber);
          reset();
          return subscription;
        });
      }),
      takeUntilDestroyed()
    ).subscribe();
  }

  /** Lazy hydration on entry/retry of Visitados; no background polling. */
  refreshPersistentHistory(): boolean {
    if (!this.preview) return false;
    const uid = this.owner?.uid;
    if (uid && this.captureSession(uid) !== null) this.enqueue({ kind: 'refresh' });
    return true;
  }

  setVisitRanking(uid: string, enabled: boolean): boolean {
    const state = this.snapshotSubject.value;
    if (state.viewerUid !== uid || this.captureSession(uid) === null) return false;
    this.snapshotSubject.next({ ...state, rankingSince: enabled ? Date.now() : null });
    return true;
  }

  resetVisitRanking(uid: string): boolean {
    if (this.snapshotSubject.value.rankingSince == null) return false;
    return this.setVisitRanking(uid, true);
  }

  private commandKey(command: VisitCommand): string {
    return command.kind === 'refresh' ? 'refresh' : `record:${command.targetUid}`;
  }

  private enqueue(command: VisitCommand): void {
    const key = this.commandKey(command);
    if (this.pending.has(key) || (command.kind === 'record' && this.pending.size >= PRIVATE_VISIT_HISTORY_CAPACITY)) return;
    if (Date.now() < this.cooldownUntil) {
      if (command.kind === 'refresh') this.snapshotSubject.next({ ...this.snapshotSubject.value, visits: new Map(), phase: 'error' });
      return;
    }
    this.pending.add(key);
    this.commands.next({ ...command, epoch: this.recordEpoch });
  }

  private publish(uid: string, history: PrivateVisitHistory, refreshed: boolean): void {
    if (this.serverGeneration !== null && this.serverGeneration !== history.generation) this.recordEpoch++;
    this.serverGeneration = history.generation;
    const revision = (this.snapshotSubject.value.revision ?? 0) + (refreshed ? 1 : 0);
    this.snapshotSubject.next({ ...this.snapshotSubject.value, viewerUid: uid, persistent: true, phase: 'ready', revision, sessionVersion: this.generation,
      visits: new Map(history.entries.map(entry => [entry.targetUid, entry.visitedAtMs])) });
  }

  private execute$(uid: string, generation: number, command: QueuedVisitCommand): Observable<void> {
    const current = () => this.captureSession(uid) === generation;
    return defer(() => {
      if (!current() || !this.transport || (command.kind === 'record' && command.epoch !== this.recordEpoch)) return EMPTY;
      if (Date.now() < this.cooldownUntil) {
        if (command.kind === 'refresh') this.snapshotSubject.next({ ...this.snapshotSubject.value, visits: new Map(), phase: 'error' });
        return EMPTY;
      }
      const transport = this.transport;
      const origin = this.applicationError?.captureSessionOrigin() ?? null;
      const needsRead = command.kind === 'refresh' || this.serverGeneration === null;
      const hydrate$: Observable<void> = needsRead ? defer(() => {
        this.snapshotSubject.next({ ...this.snapshotSubject.value, phase: 'loading' });
        return transport.get$(uid).pipe(
          tap(history => {
            if (current()) this.publish(uid, history, true);
          }),
          map(() => void 0)
        );
      }) : of(void 0);
      return hydrate$.pipe(
        concatMap(() => {
          if (!current() || command.kind === 'refresh' || command.epoch !== this.recordEpoch || this.serverGeneration === null) return of(void 0);
          return transport.record$(uid, command.targetUid, this.serverGeneration).pipe(
            tap(result => {
              // A stale generation is authoritative reconciliation, not a retry.
              if (current()) {
                if (!result.applied && result.history.generation === this.serverGeneration) this.recordEpoch++;
                this.publish(uid, result.history, false);
              }
            }), map(() => void 0)
          );
        }),
        catchError((error: unknown) => {
          if (!current()) return EMPTY;
          const transportError = error as { code?: unknown; details?: { retryAfterMs?: unknown } } | null;
          if (transportError?.code === 'functions/resource-exhausted' || transportError?.code === 'resource-exhausted') {
            const delay = transportError.details?.retryAfterMs;
            this.cooldownUntil = Date.now() + (typeof delay === 'number' && Number.isFinite(delay)
              ? Math.max(1000, Math.min(600_000, Math.ceil(delay))) : 60_000);
          }
          this.serverGeneration = null;
          this.recordEpoch++;
          this.snapshotSubject.next({ ...this.snapshotSubject.value, visits: new Map(), phase: 'error' });
          this.applicationError?.report(error, { feature: 'discovery', operation: `privateVisitHistory.${command.kind}`,
            fallbackMessage: 'Não foi possível atualizar o histórico de visitas.',
            presentation: { surface: 'none', severity: 'error' }, sessionOrigin: origin });
          return EMPTY;
        })
      );
    }).pipe(finalize(() => {
      if (current()) this.pending.delete(this.commandKey(command));
    }));
  }

  captureSession(viewerUid: string): number | null {
    return viewerUid && this.owner?.uid === viewerUid &&
      this.auth.currentAuthUser === this.owner && !this.auth.isTerminatingSnapshot
      ? this.generation : null;
  }

  recordLoadedVisit(viewerUid: string, targetUid: string, generation: number | null): void {
    if (generation === null || this.captureSession(viewerUid) !== generation ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(targetUid) || targetUid === viewerUid) return;

    if (this.preview) {
      this.enqueue({ kind: 'record', targetUid });
      return;
    }

    const now = Date.now();
    const visits = new Map([...this.snapshotSubject.value.visits]
      .filter(([, visitedAt]) => discoveryRecentVisitRankBoost(visitedAt, now) > 0));
    visits.delete(targetUid);
    visits.set(targetUid, now);
    const bounded = new Map([...visits].slice(-DISCOVERY_VISIT_MAX_ENTRIES));
    this.snapshotSubject.next({ ...this.snapshotSubject.value, viewerUid, visits: bounded });
  }
}
