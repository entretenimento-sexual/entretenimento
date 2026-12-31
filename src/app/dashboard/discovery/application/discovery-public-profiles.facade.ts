import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, InjectionToken, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Store } from '@ngrx/store';
import { BehaviorSubject, Observable, Subject, combineLatest, fromEvent, of, timer } from 'rxjs';
import {
  catchError,
  concatMap,
  defaultIfEmpty,
  distinctUntilChanged,
  filter,
  map,
  shareReplay,
  startWith,
  switchMap,
  take,
  tap,
} from 'rxjs/operators';

import type { IUserDados } from 'src/app/core/interfaces/iuser-dados';
import type { GeoCoordinates } from 'src/app/core/interfaces/geolocation.interface';
import type { DiscoveryPreferenceRejectionReason } from 'src/app/core/utils/discovery/profile-type-preference-filter.util';
import { AccessControlService } from 'src/app/core/services/autentication/auth/access-control.service';
import { CurrentUserStoreService } from 'src/app/core/services/autentication/auth/current-user-store.service';
import { UserPresenceQueryService } from 'src/app/core/services/data-handling/queries/user-presence.query.service';
import {
  type IUserIntentStatusCardVm,
} from 'src/app/core/interfaces/discovery/user-intent-status.interface';
import { UserIntentStatusService } from 'src/app/core/services/discovery/user-intent-status.service';
import { ApplicationErrorService } from 'src/app/core/services/error-handler/application-error.service';
import { FriendshipService } from 'src/app/core/services/interactions/friendship/friendship.service';
import { GeolocationTrackingService } from 'src/app/core/services/geolocation/geolocation-tracking.service';
import * as DiscoveryActions from 'src/app/store/actions/actions.discovery/discovery-feed.actions';
import { selectDiscoveryFeedSlice } from 'src/app/store/selectors/selectors.discovery/discovery-feed.selectors';
import { selectAllFriends } from 'src/app/store/selectors/selectors.interactions/friends/friends.selectors';
import { selectFriendsStateSafe } from 'src/app/store/selectors/selectors.interactions/friends/feature';
import { DiscoverySessionVisitHistoryService, discoveryVisitHistoryCapacity, isDiscoveryVisitCurrent } from 'src/app/core/services/discovery/discovery-session-visit-history.service';
import type { DiscoveryContextualFilter } from '../models/discovery-mode.model';
import type { AppState } from 'src/app/store/states/app.state';
import {
  DiscoveryFeedSlice,
  emptyDiscoveryFeedSlice,
} from 'src/app/store/states/states.discovery/discovery-feed.state';

import {
  DEFAULT_DISCOVERY_PAGE_SIZE,
  DiscoveryFeedRequest,
  buildDiscoveryFeedQueryKey,
} from '../models/discovery-feed-page.model';
import type { PublicProfileCard } from '../models/public-profile-card.model';
import {
  DiscoveryCardEnrichmentService,
  type DiscoveryCardEnrichmentResult,
} from './discovery-card-enrichment.service';
import { DiscoveryPublicProfilesRepository } from '../data-access/discovery-public-profiles.repository';
import {
  DiscoveryVisibleProfileLocationRepository,
  type DiscoveryVisibleProfileLocation,
} from '../data-access/discovery-visible-profile-location.repository';

// No default provider. Only a synthetic Angular fixture supplies this observer.
export interface VisitOrderSample {
  readonly score: number;
  readonly currentIndex: number;
  readonly fixed: boolean;
  readonly ageMs: number | null;
}
export const DISCOVERY_VISIT_ORDER_OBSERVER = new InjectionToken<
  (rows: readonly VisitOrderSample[], pageSize: number) => void
>('Discovery visit order observer');

export interface DiscoveryPublicProfilesState {
  readonly profiles: readonly PublicProfileCard[];
  readonly loading: boolean;
  readonly loadingMore: boolean;
  readonly refreshing: boolean;
  readonly hasMore: boolean;
  readonly retryMore?: boolean;
  readonly errorMessage: string | null;
  readonly emptyMessage: string;
  readonly filteredByPreferences: boolean;
}

export interface DiscoveryNicknameSearchState {
  readonly term: string;
  readonly phase: 'idle' | 'short' | 'loading' | 'ready' | 'error';
  readonly profiles: readonly PublicProfileCard[];
  readonly errorMessage: string | null;
}

function nicknameSearchState(
  term: string,
  phase: DiscoveryNicknameSearchState['phase'],
  profiles: readonly PublicProfileCard[] = [],
  errorMessage: string | null = null
): DiscoveryNicknameSearchState {
  return { term, phase, profiles, errorMessage };
}

interface DiscoveryOwnBlockSnapshot {
  readonly request: DiscoveryFeedRequest | null;
  readonly refreshVersion: number;
  readonly visibilityRevision?: number;
  readonly viewerUid: string | null;
  readonly uids: readonly string[];
  readonly phase: 'inactive' | 'loading' | 'ready' | 'error';
}

const EMPTY_STATE: DiscoveryPublicProfilesState = {
  profiles: [],
  loading: false,
  loadingMore: false,
  refreshing: false,
  hasMore: false,
  errorMessage: null,
  emptyMessage: 'Nenhum perfil disponível agora.',
  filteredByPreferences: false,
};

const PREFERENCE_REJECTION_REASONS = new Set<DiscoveryPreferenceRejectionReason>([
  'couples_disabled',
  'singles_disabled',
  'trans_profiles_disabled',
  'profile_type_not_selected',
  'age_missing',
  'age_out_of_range',
  'location_required',
  'outside_max_distance',
  'relationship_intent_missing',
  'relationship_intent_mismatch',
  'sexual_practice_missing',
  'sexual_practice_mismatch',
  'body_trait_missing',
  'body_trait_mismatch',
  'reciprocal_mismatch',
]);

/**
 * Facade reativo da página /dashboard/explorar.
 *
 * O provider pertence ao componente da página, não ao injector da rota
 * (que pode ser reutilizado). DestroyRef encerra os observadores na saída
 * e o retorno cria uma nova facade, revalidando as páginas do NgRx.
 */
@Injectable()
export class DiscoveryPublicProfilesFacade {
  private readonly destroyRef = inject(DestroyRef);
  private readonly store = inject(Store<AppState>);
  private readonly accessControl = inject(AccessControlService);
  private readonly currentUserStore = inject(CurrentUserStoreService);
  private readonly presenceQuery = inject(UserPresenceQueryService);
  private readonly intentStatus = inject(UserIntentStatusService);
  private readonly observeOrder = inject(DISCOVERY_VISIT_ORDER_OBSERVER, { optional: true });
  private readonly cardEnrichment = inject(DiscoveryCardEnrichmentService);
  private readonly geolocationTracking = inject(GeolocationTrackingService);
  private readonly visibleLocationRepository = inject(
    DiscoveryVisibleProfileLocationRepository
  );
  private readonly applicationError = inject(ApplicationErrorService);
  private readonly friendshipService = inject(FriendshipService);
  private readonly repository = inject(DiscoveryPublicProfilesRepository);
  private readonly visitHistory = inject(DiscoverySessionVisitHistoryService);
  // Escolha de apresentação: não integra a chave da consulta.
  private readonly exploreModeSubject = new BehaviorSubject(false);
  private readonly contextualFilterSubject = new BehaviorSubject<DiscoveryContextualFilter>('recommended');
  readonly contextualFilter$ = this.contextualFilterSubject.pipe(distinctUntilChanged());
  private readonly onlineOnlySubject = new BehaviorSubject(false);
  readonly onlineOnly$ = this.onlineOnlySubject.pipe(distinctUntilChanged());
  private readonly blockedRefreshSubject = new BehaviorSubject(0);
  private feedRefreshVersion = 0;
  private readonly searchTermSubject = new Subject<string>();
  private readonly searchRetrySubject = new Subject<void>();

  /**
   * Cada revisão salva recarrega a decisão de compatibilidade do servidor.
   */
  private readonly sessionRequest$: Observable<DiscoveryFeedRequest | null> = combineLatest([
    this.accessControl.authUid$,
    this.accessControl.canRunApp$,
    this.currentUserStore.user$,
  ]).pipe(
    map(([uid, canRunApp, currentUser]) => {
      const viewerUid = this.toNullableText(uid);
      const preferencesRevision = currentUser?.uid === viewerUid
        ? currentUser.discoveryPreferencesUpdatedAt ?? currentUser.discoveryPreferences?.updatedAt
        : undefined;
      return viewerUid && canRunApp
        ? {
          viewerUid,
          mode: 'all' as const,
          pageSize: DEFAULT_DISCOVERY_PAGE_SIZE,
          ...(preferencesRevision ? { preferencesRevision } : {}),
        }
        : null;
    }),
    distinctUntilChanged((a, b) => this.requestKey(a) === this.requestKey(b)),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  private readonly document = inject(DOCUMENT);
  // Suspend immediately. Only resume after a short stable foreground interval
  // so a burst of visibility events and manual refresh share one admission.
  private readonly visible$ = fromEvent(this.document, 'visibilitychange').pipe(
    startWith(null),
    map(() => this.document.visibilityState !== 'hidden'),
    distinctUntilChanged(),
    switchMap((visible, index) => visible && index > 0
      ? timer(100).pipe(map(() => true))
      : of(visible))
  );

  private readonly request$ = combineLatest([this.sessionRequest$, this.visible$]).pipe(
    map(([request, visible]) => visible ? request : null),
    distinctUntilChanged((a, b) => this.requestKey(a) === this.requestKey(b)),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  // combineLatest can retain the previous slice while the next selector
  // starts. Keep its origin alongside the server data.
  private readonly feedSlice$: Observable<{
    key: string;
    slice: DiscoveryFeedSlice;
  }> = this.request$.pipe(
    switchMap(request => {
      const key = this.requestKey(request);
      return request
        ? this.store.select(selectDiscoveryFeedSlice(key)).pipe(map(slice => ({ key, slice })))
        : of({ key, slice: emptyDiscoveryFeedSlice });
    })
  );

  // Share one authorized selector and its revision across all card consumers.
  private readonly currentFeedSlice$ = this.feedSlice$.pipe(
    shareReplay({ bufferSize: 1, refCount: true })
  );

  /**
   * Owner-scoped blocks and one opaque revision while Discovery is visible.
   * No per-card block checks; incoming blocks are known only to the backend.
   * A failure leaves all cached cards hidden until an explicit retry.
   */
  private readonly ownBlockedUids$ = combineLatest([
    this.request$,
    this.blockedRefreshSubject,
  ]).pipe(
    switchMap(([request]): Observable<DiscoveryOwnBlockSnapshot> => {
      const refreshVersion = this.feedRefreshVersion;
      if (!request) {
        return of({ request, refreshVersion, viewerUid: null, uids: [], phase: 'inactive' });
      }

      let lastRevision: number | undefined;
      return combineLatest([
        this.friendshipService.watchBlockedUids(request.viewerUid),
        this.friendshipService.watchVisibilityRevision(request.viewerUid).pipe(distinctUntilChanged()),
      ]).pipe(
        switchMap(([uids, visibilityRevision]) => {
          const changed = lastRevision !== undefined && lastRevision !== visibilityRevision;
          lastRevision = visibilityRevision;
          const ready: DiscoveryOwnBlockSnapshot = {
            request, refreshVersion, visibilityRevision, viewerUid: request.viewerUid,
            uids: Array.from(new Set(uids)).sort(), phase: 'ready',
          };
          // Drop contextual cards and cancel pending searches before admitting a new page.
          if (!changed) return of(ready);
          const loading: DiscoveryOwnBlockSnapshot = { ...ready, phase: 'loading' };
          return of(loading, ready);
        }),
        startWith({
          request, refreshVersion,
          viewerUid: request.viewerUid,
          uids: [],
          phase: 'loading',
        } as DiscoveryOwnBlockSnapshot),
        catchError((error): Observable<DiscoveryOwnBlockSnapshot> => {
          this.applicationError.report(error, {
            feature: 'discovery',
            operation: 'DiscoveryPublicProfilesFacade.watchBlockedUids',
            fallbackMessage: 'Não foi possível validar a descoberta agora.',
            presentation: { surface: 'none', severity: 'error' },
            metadata: { scope: 'DiscoveryPublicProfilesFacade' },
          });
          return of({
            request, refreshVersion,
            viewerUid: request.viewerUid,
            uids: [],
            phase: 'error',
          });
        })
      );
    }),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  /**
   * Separate, explicit nickname lookup. The current authenticated viewer owns
   * the term; a new request/session starts empty. Never reuse recommendation
   * cache or expose old results during a new lookup or block revalidation.
   */
  // Keep the term within this session. The inactive block snapshot clears
  // results and cancels the previous lookup until visibility is confirmed.
  readonly searchState$: Observable<DiscoveryNicknameSearchState> = this.sessionRequest$.pipe(
    switchMap((request) => !request
      ? of(nicknameSearchState('', 'idle'))
      : this.searchTermSubject.pipe(
        startWith(''),
        distinctUntilChanged(),
        switchMap((term) => {
          const prefix = term.trim().toLocaleLowerCase('pt-BR');
          if (!prefix) return of(nicknameSearchState(term, 'idle'));
          if (prefix.length < 2) return of(nicknameSearchState(term, 'short'));

          return combineLatest([
            this.ownBlockedUids$,
            this.searchRetrySubject.pipe(startWith(void 0)),
          ]).pipe(
            switchMap(([blocks]) => {
              if (blocks.viewerUid !== request.viewerUid || blocks.phase !== 'ready') {
                return of(blocks.phase === 'error' && blocks.viewerUid === request.viewerUid
                  ? nicknameSearchState(term, 'error', [], 'Não foi possível verificar a disponibilidade dos perfis.')
                  : nicknameSearchState(term, 'loading'));
              }

              // Delay only dispatch, not cancellation or clearing stale results.
              return timer(400).pipe(
                switchMap(() => this.repository.searchByNickname$(request.viewerUid, prefix)),
                map((profiles) => nicknameSearchState(term, 'ready',
                  profiles.filter((profile) => profile.uid !== request.viewerUid && !blocks.uids.includes(profile.uid)))),
                catchError((error) => {
                  this.applicationError.report(error, {
                    feature: 'discovery',
                    operation: 'searchByNickname',
                    fallbackMessage: 'Não foi possível pesquisar pessoas agora.',
                    presentation: { surface: 'none', severity: 'error' },
                    metadata: { scope: 'DiscoveryPublicProfilesFacade' },
                  });
                  return of(nicknameSearchState(term, 'error', [], 'Não foi possível pesquisar pessoas agora. Tente novamente.'));
                }),
                startWith(nicknameSearchState(term, 'loading'))
              );
            }),
            startWith(nicknameSearchState(term, 'loading'))
          );
        })
      )
    ),
    startWith(nicknameSearchState('', 'idle')),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  setSearchTerm(term: string): void {
    this.searchTermSubject.next(term.slice(0, 80));
  }

  retrySearch(): void {
    this.blockedRefreshSubject.next(this.blockedRefreshSubject.value + 1);
    this.searchRetrySubject.next();
  }

  private readonly onlinePresenceByUid$ = this.getOnlinePresenceByUid$().pipe(
    shareReplay({ bufferSize: 1, refCount: true })
  );

  /**
   * Posição local do viewer em tempo real.
   *
   * O BehaviorSubject do tracking faz a descoberta recalcular as distâncias
   * imediatamente quando o navegador entrega uma nova posição, sem depender de
   * refresh do feed ou de outra emissão do NgRx.
   */
  private readonly viewerLocation$ = this.geolocationTracking.snapshot$.pipe(
    distinctUntilChanged((a, b) => this.sameCoordinates(a, b)),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  private readonly currentViewerIntentStatus$ = this.request$.pipe(
    switchMap((request) =>
      request
        ? this.intentStatus.watchCurrentStatus$(request.viewerUid)
        : of(null)
    ),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  private readonly visibleIntentStatusesByUid$ = combineLatest([
    this.request$,
    this.currentFeedSlice$,
    this.currentViewerIntentStatus$,
    this.ownBlockedUids$,
  ]).pipe(
    map(([request, { key, slice }, viewerStatus, ownBlocks]) => ({
      request,
      viewerStatus,
      uids: Array.from(
        new Set(
          (ownBlocks.phase === 'ready' && key === this.requestKey(request) &&
            key === this.requestKey(ownBlocks.request)
            ? (slice.items ?? [])
            : [])
            .map((item) => this.toNullableText(item?.uid))
            .filter((uid): uid is string =>
              !!uid && !ownBlocks.uids.includes(uid)
            )
        )
      ).sort(),
    })),
    distinctUntilChanged((a, b) =>
      this.requestKey(a.request) === this.requestKey(b.request) &&
      a.viewerStatus?.id === b.viewerStatus?.id &&
      a.viewerStatus?.updatedAt === b.viewerStatus?.updatedAt &&
      this.sameStringArray(a.uids, b.uids)
    ),
    switchMap(({ request, viewerStatus, uids }) => {
      if (!request || !uids.length) {
        return of([] as readonly IUserIntentStatusCardVm[]);
      }

      const options = {
        limit: Math.min(60, Math.max(1, uids.length)),
        ownerUids: uids,
      };

      return viewerStatus?.isActive
        ? this.intentStatus.watchActiveStatusesForRegion$(
            viewerStatus.destination.region,
            options
          )
        : this.intentStatus.watchActiveStatusesForUserRegion$(
            request.viewerUid,
            options
          );
    }),
    map(
      (items) =>
        new Map<string, IUserIntentStatusCardVm>(
          items.map((item) => [item.uid, item])
        )
    ),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  /**
   * Overlay realtime somente dos UIDs já carregados.
   *
   * Mantemos ranking/paginação one-shot, mas localização pública dos cards
   * visíveis acompanha alterações de public_profiles sem reordenar o feed.
   */
  private readonly liveLocationsByUid$ = combineLatest([
    this.currentFeedSlice$,
    this.ownBlockedUids$,
  ]).pipe(
    map(([{ key, slice }, ownBlocks]) =>
      Array.from(
        new Set(
          (ownBlocks.phase === 'ready' && key === this.requestKey(ownBlocks.request) ? (slice.items ?? []) : [])
            .map((item) => this.toNullableText(item?.uid))
            .filter((uid): uid is string =>
              !!uid && !ownBlocks.uids.includes(uid)
            )
        )
      ).sort()
    ),
    distinctUntilChanged((a, b) => this.sameStringArray(a, b)),
    switchMap((uids) =>
      uids.length
        ? this.visibleLocationRepository.watchByUids$(uids)
        : of([] as readonly DiscoveryVisibleProfileLocation[])
    ),
    map(
      (locations) =>
        new Map<string, DiscoveryVisibleProfileLocation>(
          locations.map((location) => [location.uid, location])
        )
    ),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  private readonly friends$ = this.store.select(selectAllFriends).pipe(
    shareReplay({ bufferSize: 1, refCount: true })
  );

  // Reutiliza o fluxo canônico da sessão, sem listener ou leitura adicional.
  private readonly outboundRequests$ = this.store.select(selectFriendsStateSafe).pipe(
    map(state => state?.outboundRequests ?? []),
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  /** Only the bounded, already observed first friends page is considered.
   * Rehydrate missing cards once per membership/access context, not per page,
   * heartbeat or location update. Never render a friendship snapshot as a card.
   */
  private readonly contextualFriendProfiles$ = combineLatest([
    this.request$,
    this.currentUserStore.user$,
    this.ownBlockedUids$,
    this.friends$,
  ]).pipe(
    map(([request, currentUser, blocks, friends]) => ({
      request,
      uids: request && currentUser?.uid === request.viewerUid &&
        blocks.phase === 'ready' && blocks.viewerUid === request.viewerUid && Array.isArray(friends)
        ? [...new Set(friends.map(friend => this.toNullableText(friend.friendUid))
          .filter((uid): uid is string => !!uid && uid !== request.viewerUid && !blocks.uids.includes(uid)))].slice(0, 24).sort()
        : [],
    })),
    distinctUntilChanged((a, b) => this.requestKey(a.request) === this.requestKey(b.request) &&
      this.sameStringArray(a.uids, b.uids)),
    switchMap(({ request, uids }) => {
      const key = this.requestKey(request);
      const empty = { key, profiles: [] as readonly PublicProfileCard[], pending: false, failed: false };
      if (!request || !uids.length) return of(empty);
      return this.store.select(selectDiscoveryFeedSlice(buildDiscoveryFeedQueryKey(request))).pipe(
        take(1),
        switchMap(slice => {
          const loaded = new Set(slice.items.map(card => card.uid));
          const missing = uids.filter(uid => !loaded.has(uid));
          if (!missing.length) return of(empty);
          return this.repository.readContextualFriends$(request, missing).pipe(
            defaultIfEmpty([] as readonly PublicProfileCard[]),
            map(profiles => ({ ...empty, profiles })),
            startWith({ ...empty, pending: true }),
            catchError(error => {
              this.applicationError.report(error, {
                feature: 'discovery',
                operation: 'DiscoveryPublicProfilesFacade.readContextualFriends',
                fallbackMessage: 'Não foi possível atualizar suas conexões.',
                presentation: { surface: 'none', severity: 'error' },
                metadata: { scope: 'DiscoveryPublicProfilesFacade' },
              });
              return of({ ...empty, failed: true });
            })
          );
        }),
        startWith(empty)
      );
    }),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  private readonly visitedRefreshSubject = new BehaviorSubject(0);

  /** Only while Visitados is selected. Rehydrate authorized cards from the canonical visit history. */
  private readonly contextualVisitedProfiles$ = combineLatest([
    this.contextualFilter$,
    this.exploreModeSubject.pipe(distinctUntilChanged()),
  ]).pipe(
    map(([selection, exploring]) => selection === 'visited' && !exploring),
    distinctUntilChanged(),
    switchMap(active => active ? combineLatest([
      this.request$,
      this.currentUserStore.user$,
      this.ownBlockedUids$,
      this.visitHistory.snapshot$,
      this.visitedRefreshSubject,
      // Local expiration only; equal UID sets do not initiate another read.
      timer(60_000, 60_000).pipe(startWith(0)),
    ]).pipe(
      map(([request, user, blocks, snapshot, refresh]) => {
        const now = Date.now();
        const uids = request && user?.uid === request.viewerUid &&
          (!snapshot.persistent || snapshot.phase === 'ready') &&
          snapshot.viewerUid === request.viewerUid &&
          blocks.phase === 'ready' && blocks.viewerUid === request.viewerUid
          ? [...snapshot.visits].filter(([uid, time]) =>
              /^[A-Za-z0-9_-]{1,128}$/.test(uid) && uid !== request.viewerUid &&
              !blocks.uids.includes(uid) && isDiscoveryVisitCurrent(snapshot, time, now))
            .sort((a, b) => b[1] - a[1]).slice(0, discoveryVisitHistoryCapacity(snapshot)).map(([uid]) => uid).sort()
          : [];
        return { request, uids, refresh, revision: snapshot.revision ?? 0 };
      }),
      distinctUntilChanged((a, b) => this.requestKey(a.request) === this.requestKey(b.request) &&
        a.refresh === b.refresh && a.revision === b.revision && this.sameStringArray(a.uids, b.uids)),
      switchMap(({ request, uids }) => {
        const empty = { key: this.requestKey(request), profiles: [] as readonly PublicProfileCard[], pending: false, failed: false };
        if (!request || !uids.length) return of(empty);
        // History is not a projection of the recommendation feed. Revalidate
        // all recorded targets together, including targets already in the feed.
        const profiles$ = uids.length > 24
          ? this.repository.readContextualProfiles$(request, uids, 50)
          : this.repository.readContextualProfiles$(request, uids);
        return profiles$.pipe(
          defaultIfEmpty([] as readonly PublicProfileCard[]),
          map(profiles => ({ ...empty, profiles })),
          startWith({ ...empty, pending: true }),
          catchError(error => {
            this.applicationError.report(error, {
              feature: 'discovery',
              operation: 'DiscoveryPublicProfilesFacade.readContextualVisited',
              fallbackMessage: 'Não foi possível recuperar os perfis visitados.',
              presentation: { surface: 'none', severity: 'error' },
              metadata: { scope: 'DiscoveryPublicProfilesFacade' },
            });
            return of({ ...empty, failed: true });
          })
        );
      })
    ) : of({ key: this.requestKey(null), profiles: [] as readonly PublicProfileCard[], pending: false, failed: false })),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly state$: Observable<DiscoveryPublicProfilesState> = combineLatest([
    this.request$,
    this.currentFeedSlice$,
    this.currentUserStore.user$,
    this.onlinePresenceByUid$,
    this.viewerLocation$,
    // Subscribe before the streams derived from blocks. Their synchronous
    // resets must already see the new loading phase and request key.
    this.ownBlockedUids$,
    this.liveLocationsByUid$,
    this.visibleIntentStatusesByUid$,
    this.currentViewerIntentStatus$,
    this.friends$,
    this.contextualFriendProfiles$,
    this.outboundRequests$,
    this.visitHistory.snapshot$,
    this.exploreModeSubject.pipe(distinctUntilChanged()),
    this.contextualFilter$,
    this.onlineOnly$,
    this.contextualVisitedProfiles$,
  ]).pipe(
    map(([
      request,
      { key, slice },
      currentUser,
      onlinePresenceByUid,
      viewerLocation,
      ownBlocks,
      liveLocationsByUid,
      intentStatusesByUid,
      currentViewerIntentStatus,
      friends,
      contextualFriends,
      outboundRequests,
      visitSnapshot,
      exploring,
      contextualFilter,
      onlineOnly,
      contextualVisited,
    ]) => {
      if (!request) return EMPTY_STATE;
      // Auth and the user store can switch accounts in different emissions.
      if (currentUser?.uid !== request.viewerUid) return { ...EMPTY_STATE, loading: true };
      if (key !== this.requestKey(request) || key !== this.requestKey(ownBlocks.request)) {
        return { ...EMPTY_STATE, loading: true };
      }
      if (ownBlocks.phase !== 'ready' || ownBlocks.viewerUid !== request.viewerUid) {
        return {
          ...EMPTY_STATE,
          loading: ownBlocks.phase !== 'error',
          errorMessage: ownBlocks.phase === 'error'
            ? 'Não foi possível verificar a disponibilidade dos perfis. Tente novamente.'
            : null,
        };
      }

      // Own active blocks may only REMOVE a stale backend/cache card.
      // This never grants visibility or infers another user's private block.
      const hiddenByViewer = new Set(ownBlocks.uids);

      /**
       * A posição runtime pertence ao viewer e serve apenas como origem do
       * cálculo local. A projeção pública dos cards é derivada no backend.
       */
      const runtimeViewerLocation =
        viewerLocation ?? this.geolocationTracking.getLastSnapshot();

      // Membership is a relevance signal, never a substitute for backend exposure.
      const contextualFriendUids = new Set<string>(
        !exploring && currentUser?.uid === request.viewerUid && Array.isArray(friends)
          ? friends.map((friend) => this.toNullableText(friend.friendUid))
            .filter((uid): uid is string => !!uid && uid !== request.viewerUid && !hiddenByViewer.has(uid))
          : []
      );
      const selection = exploring ? 'recommended' : contextualFilter;
      const sameContext = selection !== 'visited' && !exploring &&
        contextualFriends.key === this.requestKey(request);
      const merged = new Map((selection === 'visited' ? [] : slice.items)
        .map(card => [card.uid, card] as const));
      if (sameContext) {
        for (const card of contextualFriends.profiles) {
          if (contextualFriendUids.has(card.uid) && !merged.has(card.uid)) {
            merged.set(card.uid, card);
          }
        }
      }
      const ownsVisits = currentUser?.uid === request.viewerUid &&
        visitSnapshot.viewerUid === request.viewerUid;
      const now = Date.now();
      const sameVisitedContext = selection === 'visited' && ownsVisits &&
        contextualVisited.key === this.requestKey(request);
      if (sameVisitedContext && (!visitSnapshot.persistent || visitSnapshot.phase === 'ready')) {
        for (const card of contextualVisited.profiles) {
          if (card.uid !== request.viewerUid && !hiddenByViewer.has(card.uid) &&
              isDiscoveryVisitCurrent(visitSnapshot, visitSnapshot.visits.get(card.uid), now) &&
              !merged.has(card.uid)) merged.set(card.uid, card);
        }
      }
      const profilesWithLiveLocations = ([...merged.values()] as unknown as readonly IUserDados[])
        .map(profile => this.overlayLivePublicLocation(profile, liveLocationsByUid));

      // Interesse unilateral ordena somente candidatos já autorizados.
      // Não é uma amizade, consentimento ou autorização para recuperar perfis.
      const contextualInterestUids = new Set<string>();
      if (!exploring && currentUser?.uid === request.viewerUid && Array.isArray(outboundRequests)) {
        for (const outbound of outboundRequests) {
          const uid = this.toNullableText(outbound.targetUid);
          if (outbound.requesterUid === request.viewerUid && outbound.status === 'pending'
              && (outbound.expiresAt == null || outbound.expiresAt > now)
              && uid && uid !== request.viewerUid && !hiddenByViewer.has(uid)
              && !contextualFriendUids.has(uid) && merged.has(uid)) {
            contextualInterestUids.add(uid);
          }
        }
      }

      // Visitados keeps the canonical history. Ranking uses only visits after opt-in/reset.
      const since = visitSnapshot.rankingSince;
      const recentVisitTimestamps = since != null && Number.isFinite(since) && since >= 0 &&
          !exploring && visitSnapshot.viewerUid === request.viewerUid &&
          currentUser?.uid === request.viewerUid
          ? new Map([...visitSnapshot.visits].filter(([uid, at]) => at > since && merged.has(uid) &&
            uid !== request.viewerUid && !hiddenByViewer.has(uid) &&
            !contextualFriendUids.has(uid) && !contextualInterestUids.has(uid)))
          : undefined;
      const capture = this.observeOrder && selection === 'recommended' && !exploring &&
        recentVisitTimestamps?.size && (!visitSnapshot.persistent || visitSnapshot.phase === 'ready');
      const result = this.cardEnrichment.buildCardsResult({
        profiles: profilesWithLiveLocations,
        currentUser: currentUser ?? null,
        currentUid: request.viewerUid,
        mode: request.mode,
        fallbackLocation: runtimeViewerLocation,
        onlinePresenceByUid,
        applyVisibility: true,
        suggestedOrders: slice.suggestedOrders,
        contextualFriendUids,
        contextualInterestUids,
        ...(sameVisitedContext ? { contextualVisitedUids: new Set(merged.keys()) } : {}),
        recentVisitTimestamps,
        ...(capture ? { captureVisitReference: true } : {}),
      });
      const filteredByPreferences = selection !== 'visited' && this.wasFilteredByPreferences(result);
      const profiles = result.profiles
        .filter((profile) => !hiddenByViewer.has(profile.uid))
        .map((profile) =>
          this.overlayIntentContext(
            profile,
            intentStatusesByUid.get(profile.uid) ?? null,
            currentViewerIntentStatus
          )
        );

      // Filtrar apenas cards já autorizados, enriquecidos e não bloqueados.
      // O histórico bruto é usado somente para pertencimento: um amigo visitado
      // pode aparecer em ambos os filtros sem acumular prioridade no ranking.
      const contextualProfiles = selection === 'recommended' ? profiles : profiles.filter(profile => {
        switch (selection) {
          case 'friends': return contextualFriendUids.has(profile.uid);
          case 'interests': return contextualInterestUids.has(profile.uid);
          case 'visited': return sameVisitedContext && merged.has(profile.uid) &&
            isDiscoveryVisitCurrent(visitSnapshot, visitSnapshot.visits.get(profile.uid), now);
        }
      });
      // Visited is a chronological history, not a recommendation ranking.
      const orderedProfiles = selection === 'visited'
        ? [...contextualProfiles].sort((a, b) =>
            (visitSnapshot.visits.get(b.uid) ?? 0) - (visitSnapshot.visits.get(a.uid) ?? 0))
        : contextualProfiles;
      // Presença efetiva: não aceitar o isOnline persistido no card como fallback.
      const visibleProfiles = onlineOnly ? orderedProfiles.filter(profile =>
        onlinePresenceByUid.get(profile.uid)?.isOnline === true) : orderedProfiles;
      if (capture && this.observeOrder && result.visitReference && recentVisitTimestamps) {
        try {
          const positions = new Map(visibleProfiles.map((card, i) => [card.uid, i]));
          const scores = new Map(result.scores.map(row => [row.uid, row.score.total]));
          const rows: VisitOrderSample[] = [];
          for (const uid of result.visitReference) {
            const currentIndex = positions.get(uid);
            const score = scores.get(uid);
            if (currentIndex === undefined || score === undefined || !Number.isFinite(score)) continue;
            const at = recentVisitTimestamps.get(uid);
            rows.push({ currentIndex, score,
              fixed: contextualFriendUids.has(uid) || contextualInterestUids.has(uid),
              ageMs: at !== undefined && Number.isFinite(at) && at <= now ? now - at : null });
          }
          if (rows.length === visibleProfiles.length && rows.some(row => row.ageMs !== null)) {
            this.observeOrder(rows, request.pageSize);
          }
        } catch (error) {
          this.applicationError.report(error, {
            feature: 'profile-discovery', operation: 'observeVisitOrder',
            fallbackMessage: 'Falha ao comparar a ordenação.', notification: 'none',
            metadata: { scope: 'DiscoveryPublicProfilesFacade' },
          });
        }
      }
      const contextualEmptyMessage = {
        recommended: 'Nenhum perfil disponível agora.',
        friends: 'Nenhum amigo disponível entre os perfis carregados.',
        visited: 'Nenhum perfil visitado recentemente disponível.',
        interests: 'Nenhum interesse pendente entre os perfis carregados.',
      }[selection];

      return {
        profiles: visibleProfiles,
        loading: selection === 'visited'
          ? sameVisitedContext && (contextualVisited.pending || (visitSnapshot.persistent === true &&
            (visitSnapshot.phase === 'idle' || visitSnapshot.phase === 'loading')))
          : (slice.loadingInitial && slice.items.length === 0) ||
            (sameContext && contextualFriends.pending && visibleProfiles.length === 0),
        loadingMore: selection !== 'visited' && slice.loadingMore,
        refreshing: selection !== 'visited' && slice.refreshing,
        hasMore: selection !== 'visited' && !slice.reachedEnd && slice.nextCursor != null,
        retryMore: selection !== 'visited' && !!slice.error && !!slice.retryMore &&
          !slice.reachedEnd && slice.nextCursor != null,
        errorMessage: selection === 'visited'
          ? sameVisitedContext && (contextualVisited.failed || visitSnapshot.phase === 'error')
            ? 'Não foi possível recuperar os perfis visitados. Tente novamente.' : null
          : slice.error ? 'Não foi possível carregar os perfis agora.'
          : sameContext && contextualFriends.failed && visibleProfiles.length === 0
            ? 'Não foi possível atualizar suas conexões. Tente novamente.' : null,
        emptyMessage: onlineOnly ? 'Nenhum perfil online entre os perfis carregados nesta seleção.'
          : selection !== 'recommended' ? contextualEmptyMessage : filteredByPreferences
          ? 'Nenhum perfil corresponde aos filtros desta página.'
          : contextualEmptyMessage,
        filteredByPreferences,
      };
    }),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly profiles$ = this.state$.pipe(map((state) => state.profiles));
  readonly loading$ = this.state$.pipe(map((state) => state.loading));
  readonly loadingMore$ = this.state$.pipe(map((state) => state.loadingMore));
  readonly refreshing$ = this.state$.pipe(map((state) => state.refreshing));
  readonly hasMore$ = this.state$.pipe(map((state) => state.hasMore));
  readonly errorMessage$ = this.state$.pipe(map((state) => state.errorMessage));
  readonly emptyMessage$ = this.state$.pipe(map((state) => state.emptyMessage));
  readonly filteredByPreferences$ = this.state$.pipe(
    map((state) => state.filteredByPreferences)
  );

  constructor() {
    this.observeOwnBlockChanges();
    combineLatest([this.sessionRequest$, this.contextualFilter$, this.exploreModeSubject, this.visitHistory.snapshot$]).pipe(
      map(([request, selection, exploring, snapshot]) => selection === 'visited' && !exploring &&
        request && snapshot.viewerUid === request.viewerUid && snapshot.persistent
        ? JSON.stringify([request.viewerUid, snapshot.sessionVersion ?? 0]) : null),
      distinctUntilChanged(),
      filter((key): key is string => key !== null),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => this.visitHistory.refreshPersistentHistory());
  }

  setContextualFilter(selection: DiscoveryContextualFilter): void {
    if (this.contextualFilterSubject.value !== selection) {
      this.contextualFilterSubject.next(selection);
    }
  }

  setOnlineOnly(onlineOnly: boolean): void {
    if (this.onlineOnlySubject.value !== onlineOnly) {
      this.onlineOnlySubject.next(onlineOnly);
    }
  }

  toggleOnlineOnly(): void {
    this.setOnlineOnly(!this.onlineOnlySubject.value);
  }

  setExploreMode(exploring: boolean): void {
    if (this.exploreModeSubject.value !== exploring) {
      this.exploreModeSubject.next(exploring);
    }
  }

  loadMore(): void {
    if (this.contextualFilterSubject.value === 'visited' && !this.exploreModeSubject.value) return;
    this.withCurrentRequest((request) =>
      this.store.dispatch(DiscoveryActions.loadDiscoveryNextPage({ request }))
    );
  }

  refresh(): void {
    // Reconfirm blocks before admitting a feed refresh. Search/history retries
    // share the listener but do not independently reload the recommendation feed.
    const visited = this.contextualFilterSubject.value === 'visited' && !this.exploreModeSubject.value;
    if (!visited) this.feedRefreshVersion++;
    this.blockedRefreshSubject.next(this.blockedRefreshSubject.value + 1);
    if (visited) {
      if (!this.visitHistory.refreshPersistentHistory()) this.visitedRefreshSubject.next(this.visitedRefreshSubject.value + 1);
    }
  }

  retry(): void {
    this.state$.pipe(take(1)).subscribe(state => {
      if (state.retryMore) this.loadMore();
      else this.refresh();
    });
  }

  /**
   * Canonical first-page admission (SCORING-R1.4.15.2.16).
   * An empty outgoing list cannot confirm the absence of incoming blocks.
   * On mount, foreground return or viewer change, require a fresh backend page.
   * Clear NgRx immediately on revocation; serialize persistence invalidations
   * and admit only the latest still-authorized request after they settle.
   */
  private observeOwnBlockChanges(): void {
    let latest: DiscoveryOwnBlockSnapshot | null = null;
    let previousReady: DiscoveryOwnBlockSnapshot | null = null;
    let lastAdmitted: { key: string; refreshVersion: number } | null = null;
    let sequence = 0;

    this.ownBlockedUids$.pipe(
      map((current) => {
        const previousPhase = latest?.phase;
        latest = current;
        const request = current.request;
        if (!request) {
          previousReady = null;
          lastAdmitted = null;
          sequence++;
          if (previousPhase !== 'inactive') {
            this.store.dispatch(DiscoveryActions.clearDiscoveryFeeds());
          }
          return null;
        }
        if (current.phase !== 'ready') return null;

        const previous = previousReady;
        previousReady = current;
        const key = this.requestKey(request);
        const invalidate = previous?.viewerUid !== request.viewerUid
          || previous.visibilityRevision !== current.visibilityRevision
          || !this.sameStringArray(previous.uids, current.uids);
        const requestChanged = this.requestKey(previous?.request ?? null) !== key;
        const refresh = current.refreshVersion !== (previous?.refreshVersion ?? 0);
        // If a purge ends while blocks are loading, resume on confirmation.
        const resume = previousPhase !== 'ready' && (
          lastAdmitted?.key !== key
          || lastAdmitted.refreshVersion !== current.refreshVersion
        );
        if (!invalidate && !requestChanged && !refresh && !resume) return null;

        if (invalidate) {
          lastAdmitted = null;
          this.store.dispatch(DiscoveryActions.clearDiscoveryFeeds());
        }
        return { request, key, invalidate, refreshVersion: current.refreshVersion, sequence: ++sequence };
      }),
      filter((plan) => plan !== null),
      concatMap((plan) => {
        const purge$ = plan.invalidate
          ? this.repository.invalidateViewerCache$(plan.request.viewerUid).pipe(
              catchError((error) => {
                this.applicationError.report(error, {
                  feature: 'discovery',
                  operation: 'DiscoveryPublicProfilesFacade.invalidateViewerCache',
                  fallbackMessage: 'Não foi possível limpar o cache de descoberta.',
                  presentation: { surface: 'none', severity: 'error' },
                  metadata: { scope: 'DiscoveryPublicProfilesFacade' },
                });
                // A failed persistence cleanup still requires a server-only read.
                return of(void 0);
              })
            )
          : of(void 0);
        return purge$.pipe(
          defaultIfEmpty(void 0),
          take(1),
          tap(() => {
            if (plan.sequence !== sequence || latest?.phase !== 'ready'
                || this.requestKey(latest.request) !== plan.key) return;
            const refresh = lastAdmitted?.key === plan.key
              && lastAdmitted.refreshVersion !== plan.refreshVersion;
            lastAdmitted = { key: plan.key, refreshVersion: plan.refreshVersion };
            if (refresh) {
              this.store.dispatch(DiscoveryActions.refreshDiscoveryFeed({ request: plan.request }));
            } else {
              this.store.dispatch(DiscoveryActions.loadDiscoveryFirstPage({ request: plan.request }));
            }
          })
        );
      }),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe();
  }

  private overlayLivePublicLocation(
    profile: IUserDados,
    locationsByUid: ReadonlyMap<string, DiscoveryVisibleProfileLocation>
  ): IUserDados {
    const uid = this.toNullableText(profile?.uid);
    if (!uid) return profile;

    const liveLocation = locationsByUid.get(uid);
    if (!liveLocation) return profile;

    return {
      ...profile,
      latitude: liveLocation.latitude,
      longitude: liveLocation.longitude,
      geohash: liveLocation.geohash,
    } as IUserDados;
  }

  private overlayIntentContext(
    profile: PublicProfileCard,
    targetStatus: IUserIntentStatusCardVm | null,
    viewerStatus: IUserIntentStatusCardVm | null
  ): PublicProfileCard {
    if (!targetStatus?.isActive) {
      return {
        ...profile,
        intentAvailability: null,
        intentExpiresAt: null,
        mutualAvailableNow: false,
      };
    }

    return {
      ...profile,
      intentAvailability: targetStatus.availability,
      intentExpiresAt: targetStatus.expiresAt,
      mutualAvailableNow:
        targetStatus.availability === 'available_now' &&
        viewerStatus?.isActive === true &&
        viewerStatus.availability === 'available_now',
    };
  }

  private wasFilteredByPreferences(
    result: DiscoveryCardEnrichmentResult
  ): boolean {
    if (result.profiles.length > 0 || result.rejected.length === 0) {
      return false;
    }

    return result.rejected.some((item) =>
      PREFERENCE_REJECTION_REASONS.has(
        item.reason as DiscoveryPreferenceRejectionReason
      )
    );
  }

  private withCurrentRequest(callback: (request: DiscoveryFeedRequest) => void): void {
    this.request$.pipe(take(1)).subscribe((request) => {
      if (request) callback(request);
    });
  }

  private getOnlinePresenceByUid$(): Observable<Map<string, IUserDados>> {
    return this.presenceQuery.getOnlineUsers$().pipe(
      startWith([] as IUserDados[]),
      map((users) => new Map(
        (users ?? [])
          .map((user) => [this.toNullableText(user?.uid), user] as const)
          .filter((entry): entry is readonly [string, IUserDados] => !!entry[0])
      )),
      catchError((error: unknown) => {
        this.applicationError.report(error, {
          feature: 'profile-discovery',
          operation: 'getOnlinePresenceByUid',
          fallbackMessage: 'Não foi possível atualizar a presença dos perfis agora.',
          notification: 'none',
          metadata: {
            scope: 'DiscoveryPublicProfilesFacade',
          },
        });
        return of(new Map<string, IUserDados>());
      })
    );
  }

  private sameCoordinates(
    a: GeoCoordinates | null,
    b: GeoCoordinates | null
  ): boolean {
    if (a === b) return true;
    if (!a || !b) return false;

    return (
      a.latitude === b.latitude &&
      a.longitude === b.longitude &&
      a.accuracy === b.accuracy
    );
  }

  private sameStringArray(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((value, index) => value === b[index]);
  }

  private requestKey(request: DiscoveryFeedRequest | null): string {
    return request ? buildDiscoveryFeedQueryKey(request) : 'none';
  }

  private toNullableText(value: unknown): string | null {
    return typeof value === 'string' && value.trim() ? value.trim() : null;
  }
}
