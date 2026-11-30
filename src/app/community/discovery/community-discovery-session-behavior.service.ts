// src/app/community/discovery/community-discovery-session-behavior.service.ts
import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import {
  BehaviorSubject,
  distinctUntilChanged,
  EMPTY,
  filter,
  map,
  merge,
  Observable,
  of,
  switchMap,
  tap,
  timer,
} from 'rxjs';

import { NotificationSessionLifecycleService } from 'src/app/core/services/error-handler/notification-session-lifecycle.service';

export interface CommunityDiscoverySessionSignal {
  readonly meaningfulOpenCount: number;
  readonly lastMeaningfulOpenAt: number | null;
  readonly memberActive: boolean;
}

export interface CommunityDiscoverySessionBehaviorState {
  readonly hiddenCommunityIds: readonly string[];
  readonly signals: Readonly<Record<string, CommunityDiscoverySessionSignal>>;
}

const MEANINGFUL_OPEN_DELAY_MS = 4_000;
const OPEN_DEDUP_MS = 5 * 60 * 1_000;
const MAX_SESSION_OPENS = 5;
const INITIAL_SIGNAL: CommunityDiscoverySessionSignal = Object.freeze({
  meaningfulOpenCount: 0,
  lastMeaningfulOpenAt: null,
  memberActive: false,
});
const INITIAL_STATE: CommunityDiscoverySessionBehaviorState = Object.freeze({
  hiddenCommunityIds: [],
  signals: Object.freeze({}),
});

function normalizeCommunityId(value: unknown): string {
  const normalized = String(value ?? '').trim();
  return /^[A-Za-z0-9:_-]{1,128}$/.test(normalized) ? normalized : '';
}

function normalizeViewerUid(value: unknown): string | null {
  const normalized = String(value ?? '').trim();
  return normalized || null;
}

function communityIdFromUrl(rawUrl: unknown): string {
  const path = String(rawUrl ?? '').split('?')[0].split('#')[0];
  const segments = path.split('/').filter(Boolean);
  if (segments[0] !== 'dashboard' || segments[1] !== 'comunidades') return '';

  const third = segments[2] ?? '';
  if (third === 'minhas') return normalizeCommunityId(segments[3]);
  if (!third || third === 'convites' || third === 'nova') return '';
  return normalizeCommunityId(third);
}

@Injectable({ providedIn: 'root' })
export class CommunityDiscoverySessionBehaviorService {
  private readonly router = inject(Router, { optional: true });
  private readonly lifecycle = inject(NotificationSessionLifecycleService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly stateSubject =
    new BehaviorSubject<CommunityDiscoverySessionBehaviorState>(INITIAL_STATE);
  private activeViewerUid: string | null | undefined = undefined;

  readonly state$: Observable<CommunityDiscoverySessionBehaviorState> =
    this.stateSubject.asObservable();

  constructor() {
    /**
     * Este estado é exclusivamente comportamental e válido apenas dentro da
     * sessão atual. Ele nunca pode atravessar logout ou troca de conta.
     *
     * A identidade operacional é revogada também sem signOut do Firebase;
     * o reset acontece antes de eventual restauração da sessão.
     */
    const viewerChanges$ = this.lifecycle.observeOperationalUser$().pipe(
      distinctUntilChanged(),
      tap(user => this.handleViewerUid(normalizeViewerUid(user?.uid))),
      // A session transition cancels any pending route timer. Never restart
      // dwell tracking for the previous account's route without navigation.
      map(() => '')
    );

    const routeChanges$ = this.router
      ? merge(
          of(this.router.url),
          this.router.events.pipe(
            filter((event): event is NavigationEnd => event instanceof NavigationEnd),
            map((event) => event.urlAfterRedirects)
          )
        ).pipe(
          map((url) => this.activeViewerUid ? communityIdFromUrl(url) : '')
        )
      : EMPTY;

    merge(viewerChanges$, routeChanges$).pipe(
      distinctUntilChanged(),
      switchMap((communityId) =>
        communityId
          ? timer(MEANINGFUL_OPEN_DELAY_MS).pipe(map(() => communityId))
          : of('')
      ),
      filter((communityId) => communityId.length > 0),
      tap((communityId) => this.recordMeaningfulOpen(communityId)),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe();
  }

  recordMeaningfulOpen(communityId: string, now = Date.now()): void {
    if (!this.activeViewerUid) return;
    const id = normalizeCommunityId(communityId);
    if (!id) return;

    const state = this.stateSubject.value;
    const current = state.signals[id] ?? INITIAL_SIGNAL;
    if (
      current.lastMeaningfulOpenAt !== null
      && now - current.lastMeaningfulOpenAt < OPEN_DEDUP_MS
    ) {
      return;
    }

    this.patchSignal(id, {
      ...current,
      meaningfulOpenCount: Math.min(
        current.meaningfulOpenCount + 1,
        MAX_SESSION_OPENS
      ),
      lastMeaningfulOpenAt: now,
    });
  }

  setMembershipActive(communityId: string, memberActive: boolean): void {
    if (!this.activeViewerUid) return;
    const id = normalizeCommunityId(communityId);
    if (!id) return;

    const state = this.stateSubject.value;
    const current = state.signals[id] ?? INITIAL_SIGNAL;
    if (current.memberActive === memberActive) return;

    this.patchSignal(id, { ...current, memberActive });
  }

  hideCommunity(communityId: string): void {
    if (!this.activeViewerUid) return;
    const id = normalizeCommunityId(communityId);
    if (!id) return;

    const state = this.stateSubject.value;
    if (state.hiddenCommunityIds.includes(id)) return;

    this.stateSubject.next({
      ...state,
      hiddenCommunityIds: [...state.hiddenCommunityIds, id],
    });
  }

  restoreCommunity(communityId: string): void {
    if (!this.activeViewerUid) return;
    const id = normalizeCommunityId(communityId);
    if (!id) return;

    const state = this.stateSubject.value;
    if (!state.hiddenCommunityIds.includes(id)) return;

    this.stateSubject.next({
      ...state,
      hiddenCommunityIds: state.hiddenCommunityIds.filter(
        (hiddenId) => hiddenId !== id
      ),
    });
  }

  signalFor$(communityId: string): Observable<CommunityDiscoverySessionSignal> {
    const id = normalizeCommunityId(communityId);
    return this.state$.pipe(
      map((state) => state.signals[id] ?? INITIAL_SIGNAL),
      distinctUntilChanged(
        (previous, current) =>
          previous.meaningfulOpenCount === current.meaningfulOpenCount
          && previous.lastMeaningfulOpenAt === current.lastMeaningfulOpenAt
          && previous.memberActive === current.memberActive
      )
    );
  }

  private handleViewerUid(uid: string | null): void {
    if (this.activeViewerUid === undefined) {
      this.activeViewerUid = uid;
      return;
    }

    this.activeViewerUid = uid;
    this.stateSubject.next(INITIAL_STATE);
  }

  private patchSignal(
    communityId: string,
    signal: CommunityDiscoverySessionSignal
  ): void {
    const state = this.stateSubject.value;
    this.stateSubject.next({
      ...state,
      signals: {
        ...state.signals,
        [communityId]: Object.freeze(signal),
      },
    });
  }
}
