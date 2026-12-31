import { createEnvironmentInjector, EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Store, type Action } from '@ngrx/store';
import { Actions } from '@ngrx/effects';
import { BehaviorSubject, firstValueFrom, map, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AccessControlService } from 'src/app/core/services/autentication/auth/access-control.service';
import { CurrentUserStoreService } from 'src/app/core/services/autentication/auth/current-user-store.service';
import { UserPresenceQueryService } from 'src/app/core/services/data-handling/queries/user-presence.query.service';
import { ApplicationErrorService } from 'src/app/core/services/error-handler/application-error.service';
import { FriendshipService } from 'src/app/core/services/interactions/friendship/friendship.service';
import { GeolocationTrackingService } from 'src/app/core/services/geolocation/geolocation-tracking.service';
import { UserIntentStatusService } from 'src/app/core/services/discovery/user-intent-status.service';
import { DiscoverySessionVisitHistoryService, type DiscoverySessionVisitSnapshot } from 'src/app/core/services/discovery/discovery-session-visit-history.service';
import { emptyDiscoveryFeedSlice, type DiscoveryFeedSlice, type DiscoveryFeedState } from 'src/app/store/states/states.discovery/discovery-feed.state';
import { DiscoveryFeedEffects } from 'src/app/store/effects/effects.discovery/discovery-feed.effects';
import { discoveryFeedReducer } from 'src/app/store/reducers/reducers.discovery/discovery-feed.reducer';
import { GlobalErrorHandlerService } from 'src/app/core/services/error-handler/global-error-handler.service';
import { evaluateProfileCompatibility } from 'src/app/scoring/profile/profile-compatibility.util';
import { buildDiscoveryFeedQueryKey, type DiscoveryFeedPage } from '../models/discovery-feed-page.model';
import { selectAllFriends } from 'src/app/store/selectors/selectors.interactions/friends/friends.selectors';
import { selectFriendsStateSafe } from 'src/app/store/selectors/selectors.interactions/friends/feature';
import type { FriendRequest } from 'src/app/core/interfaces/friendship/friend-request.interface';
import type { Friend } from 'src/app/core/interfaces/friendship/friend.interface';

import {
  DiscoveryVisibleProfileLocation,
  DiscoveryVisibleProfileLocationRepository,
} from '../data-access/discovery-visible-profile-location.repository';
import { DiscoveryCardEnrichmentService, type DiscoveryCardEnrichmentResult } from './discovery-card-enrichment.service';
import { DiscoveryPublicProfilesFacade, DISCOVERY_VISIT_ORDER_OBSERVER, type VisitOrderSample } from './discovery-public-profiles.facade';
import { visitSimulation } from '../../../../../scripts/quality/discovery-visit-ranking.simulation.mjs';
import { DistanceCalculationService } from 'src/app/core/services/geolocation/distance-calculation.service';
import { mapPublicProfileCard } from '../data-access/public-profile-card.mapper';
import { DiscoveryPublicProfilesRepository } from '../data-access/discovery-public-profiles.repository';
import * as DiscoveryActions from 'src/app/store/actions/actions.discovery/discovery-feed.actions';

describe('DiscoveryPublicProfilesFacade', () => {
  const runtimeLocation = {
    latitude: -22.9309,
    longitude: -43.3536,
    accuracy: 50,
  } as any;

  const viewer = {
    uid: 'viewer',
    nickname: 'viewer',
    email: null,
    photoURL: null,
    role: 'free',
    emailVerified: true,
    lastLogin: 0,
    descricao: '',
    isSubscriber: false,
    latitude: 0,
    longitude: 0,
  } as any;

  const storeMock = {
    select: vi.fn((_selector?: unknown) => of(emptyDiscoveryFeedSlice)),
    dispatch: vi.fn(),
  };

  const emptyDebugSummary: DiscoveryCardEnrichmentResult['debugSummary'] = {
    mode: 'all',
    sourceTotal: 0,
    candidateTotal: 0,
    acceptedTotal: 0,
    rejectedTotal: 0,
    onlineTotal: 0,
    withDistanceTotal: 0,
    withMediaTotal: 0,
    withVideoTotal: 0,
    rejectedByReason: {},
    topScores: [],
  };

  const cardEnrichmentMock = {
    buildCardsResult: vi.fn(
      (): DiscoveryCardEnrichmentResult => ({
        profiles: [],
        rejected: [],
        scores: [],
        debugSummary: emptyDebugSummary,
      })
    ),
  };

  const geolocationTrackingMock = {
    snapshot$: of(runtimeLocation),
    getLastSnapshot: vi.fn(() => runtimeLocation),
  };

  const visibleLocationRepositoryMock = {
    watchByUids$: vi.fn(() =>
      of<readonly DiscoveryVisibleProfileLocation[]>([])
    ),
  };

  const currentUser$ = new BehaviorSubject(viewer);
  const ownBlockedUids$ = new BehaviorSubject<readonly string[]>([]);
  const visitSnapshot$ = new BehaviorSubject<DiscoverySessionVisitSnapshot>({
    viewerUid: 'viewer', visits: new Map(),
  });
  const visibilityRevision$ = new BehaviorSubject(0);
  const friendshipMock = {
    watchVisibilityRevision: vi.fn(() => visibilityRevision$.asObservable()),
    watchBlockedUids: vi.fn(() => ownBlockedUids$.asObservable()),
  };

  const repoMock = {
    searchByNickname$: vi.fn(() => of<any[]>([])),
    invalidateViewerCache$: vi.fn(() => of<void>(void 0)),
    readContextualFriends$: vi.fn((_request: unknown, _uids: readonly string[]) => of<any[]>([])),
    readContextualProfiles$: vi.fn((_request: unknown, _uids: readonly string[]) => of<any[]>([])),
  };

  const applicationErrorMock = { report: vi.fn() };
  const onlineUsers$ = new BehaviorSubject<any[]>([]);

  const intentStatusMock = {
    watchActiveStatusesForUserRegion$: vi.fn(() => of([])),
    watchActiveStatusesForRegion$: vi.fn(() => of([])),
    watchCurrentStatus$: vi.fn(() => of(null)),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    onlineUsers$.next([]);
    currentUser$.next(viewer);
    visibilityRevision$.next(0);
    ownBlockedUids$.next([]);
    visitSnapshot$.next({ viewerUid: 'viewer', rankingSince: 0, visits: new Map() });
    friendshipMock.watchBlockedUids.mockReturnValue(ownBlockedUids$.asObservable());
    repoMock.invalidateViewerCache$.mockReset().mockReturnValue(of(void 0));
    repoMock.readContextualFriends$.mockReturnValue(of([]));
    repoMock.readContextualProfiles$.mockReturnValue(of([]));
    storeMock.select.mockReturnValue(of(emptyDiscoveryFeedSlice));
    visibleLocationRepositoryMock.watchByUids$.mockReturnValue(of([]));
    intentStatusMock.watchActiveStatusesForUserRegion$.mockReturnValue(of([]));
    intentStatusMock.watchActiveStatusesForRegion$.mockReturnValue(of([]));
    intentStatusMock.watchCurrentStatus$.mockReturnValue(of(null));
    cardEnrichmentMock.buildCardsResult.mockReturnValue({
      profiles: [],
      rejected: [],
      scores: [],
      debugSummary: emptyDebugSummary,
    });

    TestBed.configureTestingModule({
      providers: [
        DiscoveryPublicProfilesFacade,
        { provide: DiscoverySessionVisitHistoryService, useValue: { snapshot$: visitSnapshot$, refreshPersistentHistory: vi.fn(() => false) } },
        { provide: Store, useValue: storeMock },
        {
          provide: AccessControlService,
          useValue: {
            authUid$: of('viewer'),
            canRunApp$: of(true),
          },
        },
        {
          provide: CurrentUserStoreService,
          useValue: { user$: currentUser$ },
        },
        {
          provide: UserPresenceQueryService,
          useValue: { getOnlineUsers$: vi.fn(() => onlineUsers$.asObservable()) },
        },
        {
          provide: DiscoveryCardEnrichmentService,
          useValue: cardEnrichmentMock,
        },
        {
          provide: GeolocationTrackingService,
          useValue: geolocationTrackingMock,
        },
        {
          provide: UserIntentStatusService,
          useValue: intentStatusMock,
        },
        {
          provide: DiscoveryVisibleProfileLocationRepository,
          useValue: visibleLocationRepositoryMock,
        },
        {
          provide: FriendshipService,
          useValue: friendshipMock,
        },
        {
          provide: DiscoveryPublicProfilesRepository,
          useValue: repoMock,
        },
        {
          provide: ApplicationErrorService,
          useValue: applicationErrorMock,
        },
      ],
    });
  });


  it('R4.27 retoma apenas a paginação quando a leitura adicional falha', () => {
    const failed = { ...emptyDiscoveryFeedSlice, error: 'indisponível', retryMore: true,
      nextCursor: { uid: 'cursor', updatedAtMs: 10 } };
    storeMock.select.mockImplementation(selector => selector === selectAllFriends
      ? of([]) as any : of(failed));
    const facade = TestBed.inject(DiscoveryPublicProfilesFacade);
    const sub = facade.state$.subscribe();
    try {
      storeMock.dispatch.mockClear();
      facade.retry();
      expect(storeMock.dispatch).toHaveBeenCalledTimes(1);
      expect(storeMock.dispatch).toHaveBeenCalledWith(expect.objectContaining({
        type: DiscoveryActions.loadDiscoveryNextPage.type,
      }));
    } finally {
      sub.unsubscribe();
    }
  });

  it('adia a entrada oculta e usa só a conta vigente no retorno', () => {
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const uid = new BehaviorSubject<string | null>('viewer');
    TestBed.overrideProvider(AccessControlService, {
      useValue: { authUid$: uid.asObservable(), canRunApp$: of(true) },
    });
    try {
      const facade = TestBed.inject(DiscoveryPublicProfilesFacade);
      const loads = () => storeMock.dispatch.mock.calls.map(([action]) => action)
        .filter(action => action.type === DiscoveryActions.loadDiscoveryFirstPage.type);
      uid.next('new-viewer');
      currentUser$.next({ ...viewer, uid: 'new-viewer', discoveryPreferencesUpdatedAt: 321 });
      expect(friendshipMock.watchBlockedUids).not.toHaveBeenCalled();
      expect(loads()).toEqual([]);
      visibility.mockReturnValue('visible');
      document.dispatchEvent(new Event('visibilitychange'));
      facade.refresh();
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(100);
      expect(loads()).toEqual([DiscoveryActions.loadDiscoveryFirstPage({
        request: { viewerUid: 'new-viewer', mode: 'all', pageSize: 24, preferencesRevision: 321 },
      })]);
      expect(friendshipMock.watchBlockedUids).toHaveBeenCalledExactlyOnceWith('new-viewer');
    } finally {
      visibility.mockRestore();
      vi.useRealTimers();
    }
  });

  it('limpa o resultado oculto e revalida o mesmo apelido ao retornar', () => {
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const oldRead = new Subject<any[]>();
    repoMock.searchByNickname$.mockReturnValueOnce(oldRead).mockReturnValueOnce(of([]));
    const facade = TestBed.inject(DiscoveryPublicProfilesFacade);
    const results: string[][] = [];
    const sub = facade.searchState$.subscribe(state => results.push(state.profiles.map(card => card.uid)));
    try {
      facade.setSearchTerm('Ana');
      vi.advanceTimersByTime(400);
      oldRead.next([{ uid: 'old', nickname: 'Ana' }]);
      expect(results.at(-1)).toEqual(['old']);
      visibility.mockReturnValue('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      expect(results.at(-1)).toEqual([]);
      expect(oldRead.observed).toBe(false);
      visibility.mockReturnValue('visible');
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(500);
      expect(repoMock.searchByNickname$).toHaveBeenCalledTimes(2);
      expect(repoMock.searchByNickname$).toHaveBeenLastCalledWith('viewer', 'ana');
      expect(results.at(-1)).toEqual([]);
    } finally {
      sub.unsubscribe();
      visibility.mockRestore();
      vi.useRealTimers();
    }
  });

  it('pesquisa apenas com termo suficiente e descarta resultados anteriores imediatamente', () => {
    vi.useFakeTimers();
    const facade = TestBed.inject(DiscoveryPublicProfilesFacade);
    const oldRead = new Subject<any[]>();
    const newRead = new Subject<any[]>();
    repoMock.searchByNickname$.mockReturnValueOnce(oldRead.asObservable())
      .mockReturnValueOnce(newRead.asObservable());
    const states: any[] = [];
    const sub = facade.searchState$.subscribe((state) => states.push(state));
    try {
      facade.setSearchTerm('a');
      vi.advanceTimersByTime(500);
      expect(repoMock.searchByNickname$).not.toHaveBeenCalled();
      facade.setSearchTerm('Ana');
      vi.advanceTimersByTime(400);
      expect(repoMock.searchByNickname$).toHaveBeenCalledWith('viewer', 'ana');
      facade.setSearchTerm('Bruno');
      expect(states.at(-1).phase).toBe('loading');
      oldRead.next([{ uid: 'old', nickname: 'Ana' }]);
      expect(states.at(-1).profiles).toEqual([]);
      vi.advanceTimersByTime(400);
      newRead.next([{ uid: 'new', nickname: 'Bruno' }]);
      expect(states.at(-1).profiles).toEqual([{ uid: 'new', nickname: 'Bruno' }]);
      facade.setSearchTerm('');
      expect(states.at(-1).phase).toBe('idle');
      expect(states.at(-1).profiles).toEqual([]);
    } finally {
      sub.unsubscribe();
      vi.useRealTimers();
    }
  });

  it('reage às amizades da store sem recarregar o feed nem inserir novos candidatos', () => {
    const friends$ = new BehaviorSubject<Friend[]>([]);
    const slice = {
      ...emptyDiscoveryFeedSlice,
      items: [{ uid: 'friend', nickname: 'Conexão' }],
      reachedEnd: true,
    } as any;
    storeMock.select.mockImplementation((selector) => selector === selectAllFriends
      ? friends$.asObservable() as any
      : of(slice));
    const facade = TestBed.inject(DiscoveryPublicProfilesFacade);
    const sub = facade.state$.subscribe();
    try {
      storeMock.dispatch.mockClear();
      friends$.next([{ friendUid: 'friend' }, { friendUid: 'outside-feed' }]);
      expect(cardEnrichmentMock.buildCardsResult).toHaveBeenLastCalledWith(
        expect.objectContaining({
          contextualFriendUids: new Set(['friend', 'outside-feed']),
          profiles: [expect.objectContaining({ uid: 'friend' })],
        })
      );
      expect(storeMock.dispatch).not.toHaveBeenCalled();
      friends$.next([]);
      expect(cardEnrichmentMock.buildCardsResult).toHaveBeenLastCalledWith(
        expect.objectContaining({ contextualFriendUids: new Set() })
      );
      expect(storeMock.dispatch).not.toHaveBeenCalled();
    } finally {
      sub.unsubscribe();
    }
  });

  it('hidrata somente amigos ausentes em lote e deduplica sem consultar a cada paginação', () => {
    const friends$ = new BehaviorSubject<Friend[]>([{ friendUid: 'one' }, { friendUid: 'two' }, { friendUid: 'two' }]);
    const slice$ = new BehaviorSubject<any>({ ...emptyDiscoveryFeedSlice, items: [{ uid: 'one', nickname: 'Um' }] });
    storeMock.select.mockImplementation(selector => selector === selectAllFriends ? friends$.asObservable() as any : slice$.asObservable());
    repoMock.readContextualFriends$.mockReturnValue(of([{ uid: 'two', nickname: 'Dois' }]));
    const facade = TestBed.inject(DiscoveryPublicProfilesFacade);
    const sub = facade.state$.subscribe();
    try {
      expect(repoMock.readContextualFriends$).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ viewerUid: 'viewer' }), ['two']);
      expect(cardEnrichmentMock.buildCardsResult).toHaveBeenLastCalledWith(expect.objectContaining({
        profiles: [expect.objectContaining({ uid: 'one' }), expect.objectContaining({ uid: 'two' })],
      }));
      slice$.next({ ...emptyDiscoveryFeedSlice, items: [{ uid: 'one', nickname: 'Um' }, { uid: 'two', nickname: 'Dois no feed' }], reachedEnd: true });
      expect(repoMock.readContextualFriends$).toHaveBeenCalledTimes(1);
      expect(cardEnrichmentMock.buildCardsResult).toHaveBeenLastCalledWith(expect.objectContaining({
        profiles: [expect.objectContaining({ uid: 'one' }), expect.objectContaining({ uid: 'two', nickname: 'Dois no feed' })],
      }));
    } finally { sub.unsubscribe(); }
  });

  it('descarta hidratação tardia quando a amizade termina', () => {
    const friends$ = new BehaviorSubject<Friend[]>([{ friendUid: 'outside' }]);
    const pending = new Subject<any[]>();
    storeMock.select.mockImplementation(selector => selector === selectAllFriends ? friends$.asObservable() as any : of(emptyDiscoveryFeedSlice));
    repoMock.readContextualFriends$.mockReturnValue(pending.asObservable());
    const sub = TestBed.inject(DiscoveryPublicProfilesFacade).state$.subscribe();
    try {
      expect(repoMock.readContextualFriends$).toHaveBeenCalledTimes(1);
      friends$.next([]);
      pending.next([{ uid: 'outside', nickname: 'Antigo' }]);
      expect(cardEnrichmentMock.buildCardsResult).toHaveBeenLastCalledWith(expect.objectContaining({ profiles: [], contextualFriendUids: new Set() }));
    } finally { sub.unsubscribe(); }
  });

  it('não recupera amigo bloqueado e remove o candidato adicional ao bloquear', () => {
    const friends$ = new BehaviorSubject<Friend[]>([{ friendUid: 'outside' }]);
    storeMock.select.mockImplementation(selector => selector === selectAllFriends ? friends$.asObservable() as any : of(emptyDiscoveryFeedSlice));
    repoMock.readContextualFriends$.mockReturnValue(of([{ uid: 'outside', nickname: 'Conexão' }]));
    const sub = TestBed.inject(DiscoveryPublicProfilesFacade).state$.subscribe();
    try {
      expect(cardEnrichmentMock.buildCardsResult).toHaveBeenLastCalledWith(expect.objectContaining({ profiles: [expect.objectContaining({ uid: 'outside' })] }));
      ownBlockedUids$.next(['outside']);
      expect(repoMock.readContextualFriends$).toHaveBeenCalledTimes(1);
      expect(cardEnrichmentMock.buildCardsResult).toHaveBeenLastCalledWith(expect.objectContaining({ profiles: [], contextualFriendUids: new Set() }));
    } finally { sub.unsubscribe(); }
  });

  it('deriva somente interesses pendentes do viewer e retira prioridade sem novas leituras', () => {
    const outgoing = (targetUid: string, patch: Partial<FriendRequest> = {}): FriendRequest => ({
      requesterUid: 'viewer', targetUid, status: 'pending', createdAt: Date.now(), ...patch,
    });
    const social$ = new BehaviorSubject({ outboundRequests: [] as FriendRequest[] });
    const friends$ = new BehaviorSubject<Friend[]>([]);
    const slice = { ...emptyDiscoveryFeedSlice, items: ['one', 'two', 'old', 'foreign', 'expired', 'viewer'].map(uid => ({ uid, nickname: uid })) };
    storeMock.select.mockImplementation(selector => selector === selectAllFriends
      ? friends$.asObservable() as any
      : selector === selectFriendsStateSafe ? social$.asObservable() as any : of(slice) as any);
    const sub = TestBed.inject(DiscoveryPublicProfilesFacade).state$.subscribe();
    const expectInterest = (uids: string[]) => expect(cardEnrichmentMock.buildCardsResult)
      .toHaveBeenLastCalledWith(expect.objectContaining({ contextualInterestUids: new Set(uids) }));
    try {
      storeMock.dispatch.mockClear();
      social$.next({ outboundRequests: [outgoing('one'), outgoing('one'), outgoing('two'),
        outgoing('old', { status: 'declined' }), outgoing('foreign', { requesterUid: 'another' }),
        outgoing('expired', { expiresAt: Date.now() - 1 }), outgoing('viewer'), outgoing('absent')] });
      expectInterest(['one', 'two']);
      friends$.next([{ friendUid: 'one' }]);
      expectInterest(['two']);
      social$.next({ outboundRequests: [outgoing('two', { status: 'canceled' })] });
      expectInterest([]);
      expect(repoMock.readContextualFriends$).not.toHaveBeenCalled();
      expect(storeMock.dispatch).not.toHaveBeenCalled();
      ownBlockedUids$.next(['two']);
      social$.next({ outboundRequests: [outgoing('two')] });
      expectInterest([]);
    } finally { sub.unsubscribe(); }
  });

  it('reavalia visitas da sessão sem recuperar ausentes nem contornar bloqueios', () => {
    const slice = { ...emptyDiscoveryFeedSlice, items: ['one', 'two'].map(uid => ({ uid, nickname: uid })) };
    storeMock.select.mockImplementation(selector => selector === selectAllFriends
      ? of([]) as any : selector === selectFriendsStateSafe
        ? of({ outboundRequests: [] }) as any : of(slice) as any);
    const sub = TestBed.inject(DiscoveryPublicProfilesFacade).state$.subscribe();
    const now = Date.now();
    const expectVisits = (visits: ReadonlyMap<string, number> | undefined) => expect(cardEnrichmentMock.buildCardsResult)
      .toHaveBeenLastCalledWith(expect.objectContaining({ recentVisitTimestamps: visits }));
    try {
      storeMock.dispatch.mockClear();
      visitSnapshot$.next({ viewerUid: 'viewer', rankingSince: 0, visits: new Map([['one', now], ['absent', now], ['viewer', now]]) });
      expectVisits(new Map([['one', now]]));
      expect(repoMock.readContextualFriends$).not.toHaveBeenCalled();
      expect(storeMock.dispatch).not.toHaveBeenCalled();
      const history = new Map([['one', now]]);
      visitSnapshot$.next({ viewerUid: 'viewer', visits: history });
      expectVisits(undefined);
      visitSnapshot$.next({ viewerUid: 'viewer', visits: history, rankingSince: now });
      expectVisits(new Map());
      visitSnapshot$.next({ viewerUid: 'viewer', visits: history, rankingSince: now - 1 });
      expectVisits(history);
      visitSnapshot$.next({ viewerUid: 'viewer', visits: history, rankingSince: null });
      expectVisits(undefined);
      visitSnapshot$.next({ viewerUid: 'viewer', visits: history, rankingSince: 0 });
      ownBlockedUids$.next(['one']);
      expectVisits(new Map());
      visitSnapshot$.next({ viewerUid: 'other', visits: new Map([['two', now]]) });
      expectVisits(undefined);
      visitSnapshot$.next({ viewerUid: 'viewer', rankingSince: 0, visits: new Map() });
      expectVisits(new Map());
      expect(repoMock.readContextualFriends$).not.toHaveBeenCalled();
      // O bloqueio canônico pode invalidar o feed; visita não cria leitura própria.
    } finally { sub.unsubscribe(); }
  });

  it('alterna Explorar e Para você sem consultar outra página ou recuperar novos candidatos', () => {
    const slice = { ...emptyDiscoveryFeedSlice, items: ['one', 'two'].map(uid => ({ uid, nickname: uid })) };
    storeMock.select.mockImplementation(selector => selector === selectAllFriends
      ? of([{ friendUid: 'outside' }]) as any : selector === selectFriendsStateSafe
        ? of({ outboundRequests: [{ requesterUid: 'viewer', targetUid: 'one', status: 'pending' }] }) as any
        : of(slice) as any);
    repoMock.readContextualFriends$.mockReturnValue(of([{ uid: 'outside', nickname: 'Amigo' }]));
    visitSnapshot$.next({ viewerUid: 'viewer', rankingSince: 0, visits: new Map([['two', Date.now()]]) });
    const facade = TestBed.inject(DiscoveryPublicProfilesFacade);
    const sub = facade.state$.subscribe();
    try {
      expect(cardEnrichmentMock.buildCardsResult).toHaveBeenLastCalledWith(expect.objectContaining({
        contextualFriendUids: new Set(['outside']), contextualInterestUids: new Set(['one']),
        recentVisitTimestamps: expect.any(Map),
      }));
      storeMock.dispatch.mockClear();
      const reads = repoMock.readContextualFriends$.mock.calls.length;
      facade.setExploreMode(true);
      expect(cardEnrichmentMock.buildCardsResult).toHaveBeenLastCalledWith(expect.objectContaining({
        mode: 'all', profiles: [expect.objectContaining({ uid: 'one' }), expect.objectContaining({ uid: 'two' })],
        contextualFriendUids: new Set(), contextualInterestUids: new Set(), recentVisitTimestamps: undefined,
      }));
      facade.setExploreMode(false);
      expect(cardEnrichmentMock.buildCardsResult).toHaveBeenLastCalledWith(expect.objectContaining({
        contextualFriendUids: new Set(['outside']), contextualInterestUids: new Set(['one']),
        recentVisitTimestamps: expect.any(Map),
      }));
      expect(repoMock.readContextualFriends$).toHaveBeenCalledTimes(reads);
      expect(storeMock.dispatch).not.toHaveBeenCalled();
    } finally { sub.unsubscribe(); }
  });

  it.each(['block', 'retry', 'retry-after-empty', 'expire', 'expire-after-empty',
    'mixed', 'mixed-after-empty', 'in-flight', 'in-flight-after-empty',
    'in-flight-recent', 'in-flight-recent-after-empty',
    'in-flight-renew', 'in-flight-renew-after-empty', 'disable-pending', 'incoming-block', 'bilateral-revision'] as const)(
    'R4 verifica a integridade das páginas acumuladas: %s', scenario => {
      const request = { viewerUid: 'viewer', mode: 'all' as const, pageSize: 24 };
      const key = buildDiscoveryFeedQueryKey(request);
      const slices = new BehaviorSubject<DiscoveryFeedSlice>(emptyDiscoveryFeedSlice);
      let state: DiscoveryFeedState = { byQuery: {} };
      const feeds = new BehaviorSubject<DiscoveryFeedState>(state);
      const actions = new Subject<Action>();
      const reads: Subject<DiscoveryFeedPage>[] = [];
      const loadPage$ = vi.fn((_request: unknown, _cursor: unknown) => {
        const read = new Subject<DiscoveryFeedPage>();
        reads.push(read);
        return read.asObservable();
      });
      const card = (uid: string) => ({
        uid, nickname: uid, gender: 'mulher', identityCode: 'mulher',
        orientation: 'bissexual', estado: 'RJ', municipio: 'Rio de Janeiro',
        viewerCompatibilityAllowed: true, viewerCompatibilityScore: 0.8,
        viewerCompatibilityReason: 'compatible' as const,
      });
      const profiles = Array.from({ length: 30 }, (_, i) => card('p' + String(i).padStart(2, '0')));
      const samples: Array<{ rows: readonly VisitOrderSample[]; order: number[] }> = [];
      const observe = (rows: readonly VisitOrderSample[], size: number) => {
        const sim = visitSimulation(undefined, size);
        const entries: [string, number][] = [];
        const input = rows.map((row, i) => {
          if (row.ageMs !== null) entries.push([String(i), sim.now - row.ageMs]);
          return { id: String(i), score: row.score, fixed: row.fixed, eligible: true, blocked: false };
        });
        const order = sim.rank(input, 'two', { ...sim.session, entries }, sim.session);
        samples.push({ rows, order: order.map(row => Number(row.id)) });
      };
      const handleError = vi.fn();
      TestBed.configureTestingModule({ providers: [
        DiscoveryFeedEffects,
        { provide: DISCOVERY_VISIT_ORDER_OBSERVER, useValue: observe },
        { provide: Actions, useValue: new Actions(actions) },
        { provide: GlobalErrorHandlerService, useValue: { handleError } },
        { provide: DistanceCalculationService, useValue: { calculateDistanceInKm: vi.fn(() => 10) } },
      ] });
      TestBed.overrideProvider(DiscoveryPublicProfilesRepository, {
        useValue: { ...repoMock, loadPage$ },
      });
      TestBed.overrideProvider(DiscoveryCardEnrichmentService, {
        useFactory: () => new DiscoveryCardEnrichmentService(),
      });
      if (scenario === 'bilateral-revision') {
        // Use the actual query-key selector across both revisions.
        storeMock.select.mockImplementation(selector => {
          if (selector === selectAllFriends) return of([]) as any;
          if (selector === selectFriendsStateSafe) return of({ outboundRequests: [] }) as any;
          const select = selector as (root: { discoveryFeeds: DiscoveryFeedState }) => DiscoveryFeedSlice;
          return feeds.pipe(map(discoveryFeeds => select({ discoveryFeeds })));
        });
      } else {
        storeMock.select.mockImplementation(selector => selector === selectAllFriends
          ? of([{ friendUid: 'p01' }]) as any : selector === selectFriendsStateSafe
            ? of({ outboundRequests: [
              { requesterUid: 'viewer', targetUid: 'p00', status: 'pending' },
            ] }) as any : slices.asObservable());
      }
      storeMock.dispatch.mockImplementation((action: Action) => {
        state = discoveryFeedReducer(state, action);
        feeds.next(state);
        slices.next(state.byQuery[key] ?? emptyDiscoveryFeedSlice);
        actions.next(action);
      });
      const effectSub = TestBed.inject(DiscoveryFeedEffects).loadFirstOrRefresh$.subscribe(action =>
        storeMock.dispatch(action)
      );
      effectSub.add(TestBed.inject(DiscoveryFeedEffects).loadNext$.subscribe(action =>
        storeMock.dispatch(action)
      ));
      const facade = TestBed.inject(DiscoveryPublicProfilesFacade);
      const frames: string[][] = [];
      const sub = facade.profiles$.subscribe(cards => frames.push(cards.map(c => c.uid)));
      const visible = () => frames.at(-1) ?? [];
      const answer = (i: number, items: DiscoveryFeedPage['items'], last: string | null) => {
        reads[i].next({ items, source: 'server', fetchedAt: i + 1, reachedEnd: !last,
          nextCursor: last ? { uid: last, updatedAtMs: 100 - i } : null });
        reads[i].complete();
      };
      try {
        if (scenario === 'bilateral-revision') {
          const account = (type: string) => ({
            ...viewer, gender: 'mulher', identityCode: 'mulher', orientation: 'bissexual',
            discoveryPreferences: { genderInterests: [type] },
          });
          const population = Array.from({ length: 60 }, (_, i) => ({
            ...card('r' + String(i).padStart(2, '0')),
            gender: i % 2 ? 'homem' : 'mulher',
            identityCode: i % 2 ? 'homem' : 'mulher',
            discoveryPreferences: { genderInterests: [i % 4 < 2 ? 'women' : 'men'] },
          }));
          const project = (type: string) => population.map(person => {
            const match = evaluateProfileCompatibility(account(type), person);
            const { uid, nickname, gender, identityCode, orientation, estado, municipio } = person;
            return { uid, nickname, gender, identityCode, orientation, estado, municipio,
              viewerCompatibilityAllowed: match.compatible, viewerCompatibilityScore: match.score,
              viewerCompatibilityReason: match.compatible ? 'compatible' as const : 'incompatible' as const };
          });
          // Every group of four contains one eligible woman, one eligible man
          // and two candidates who reject the viewer. Derive the oracle independently.
          const check = (offset: number, end: number) => {
            const expected = population.slice(0, end).filter((_, i) => i % 4 === offset).map(p => p.uid);
            expect([...visible()].sort()).toEqual(expected);
          };
          const runPages = (start: number, type: string, offset: number) => {
            const cards = project(type);
            answer(start, cards.slice(0, 24), 'r23');
            check(offset, 24);
            facade.loadMore();
            answer(start + 1, cards.slice(23, 47), 'r46');
            check(offset, 47);
            facade.loadMore();
            answer(start + 2, cards.slice(46), start ? null : 'r59');
            check(offset, 60);
          };
          currentUser$.next(account('women'));
          runPages(0, 'women', 0);
          facade.loadMore();
          expect(reads[3].observed).toBe(true);
          currentUser$.next({ ...account('men'), discoveryPreferencesUpdatedAt: 123 });
          expect(loadPage$).toHaveBeenLastCalledWith({ ...request, preferencesRevision: 123 }, null);
          expect(visible()).toEqual([]);
          frames.length = 0;
          answer(3, [card('late')], null);
          runPages(4, 'men', 1);
          const allowed = new Set(population.filter((_, i) => i % 4 === 1).map(p => p.uid));
          for (const frame of frames) expect(frame.every(uid => allowed.has(uid))).toBe(true);
          facade.loadMore();
          expect(loadPage$).toHaveBeenCalledTimes(7);
          expect(handleError).not.toHaveBeenCalled();
          return;
        }
        answer(0, profiles.slice(0, 24), 'p23');
        expect(visible()).toHaveLength(24);
        facade.loadMore();
        facade.loadMore();
        expect(loadPage$).toHaveBeenCalledTimes(2);
        expect(loadPage$).toHaveBeenLastCalledWith(request, { uid: 'p23', updatedAtMs: 100 });
        answer(1, profiles.slice(23), 'p29');
        const baseline = [...visible()];
        expect(new Set(baseline).size).toBe(30);
        expect(baseline).toHaveLength(30);
        const target = baseline[24];
        const other = baseline[25];
        const visitedAt = Date.now();
        const visits = new Map([target, other, 'p00', 'p01'].map(uid => [uid, visitedAt] as const));
        visitSnapshot$.next({ viewerUid: 'viewer', rankingSince: 0, visits });
        const { rows, order } = samples.at(-1)!;
        expect(order).toHaveLength(30);
        expect(order.slice(0, 24).filter(i => i >= 24)).toEqual([24]);
        expect(order.indexOf(24)).toBe(22);
        expect(visible().indexOf(target)).toBe(21);
        expect([...visible()].sort()).toEqual([...baseline].sort());
        for (const uid of ['p00', 'p01']) {
          const slot = baseline.indexOf(uid);
          expect(rows[slot].fixed).toBe(true);
          expect(order[slot]).toBe(slot);
          expect(visible()[slot]).toBe(uid);
        }
        expect(loadPage$).toHaveBeenCalledTimes(2);
        if (scenario === 'incoming-block') {
          facade.loadMore();
          expect(reads[2].observed).toBe(true);
          expect(ownBlockedUids$.value).toEqual([]);
          // The other account blocks the viewer. Only the private revision changes.
          visibilityRevision$.next(1);
          expect(visible()).not.toContain(target);
          expect(reads[2].observed).toBe(false);
          expect(loadPage$).toHaveBeenLastCalledWith(request, null);
          frames.length = 0;
          answer(2, [card(target)], null);
          answer(3, [card(other), card('p00'), card('p01')], null);
          expect(visible()).toContain(other);
          expect(frames.every(frame => !frame.includes(target))).toBe(true);
          visibilityRevision$.next(1);
          expect(loadPage$).toHaveBeenCalledTimes(4);
          expect(handleError).not.toHaveBeenCalled();
          return;
        }
        if (scenario === 'disable-pending') {
          facade.loadMore();
          expect(reads[2].observed).toBe(true);
          visitSnapshot$.next({ viewerUid: 'viewer', visits, rankingSince: null });
          expect(visible()).toEqual(baseline);
          frames.length = 0;
          samples.length = 0;
          answer(2, [card(target), card(other)], null);
          expect(visible()).toEqual(baseline);
          for (const frame of frames) expect(frame).toEqual(baseline);
          expect(samples).toHaveLength(0);
          expect(loadPage$).toHaveBeenCalledTimes(3);
          return;
        }
        if (scenario.startsWith('in-flight')) {
          const expiresAt = visitedAt + 86_400_000;
          const recent = scenario.includes('recent');
          const sentAt = recent ? visitedAt + 1000 : expiresAt - 1;
          const clock = vi.spyOn(Date, 'now').mockReturnValue(sentAt);
          try {
            facade.loadMore();
            expect(loadPage$).toHaveBeenLastCalledWith(request, { uid: 'p29', updatedAtMs: 99 });
            const afterEmpty = scenario.endsWith('-after-empty');
            if (afterEmpty) {
              answer(2, [], 'p35');
              expect(loadPage$).toHaveBeenLastCalledWith(request, { uid: 'p35', updatedAtMs: 98 });
            }
            const pending = afterEmpty ? 3 : 2;
            expect(reads[pending].observed).toBe(true);
            expect(visible().slice(0, 24)).toContain(target);
            const pendingSample = samples.at(-1)!;
            expect(pendingSample.rows[24].ageMs).toBe(sentAt - visitedAt);
            if (recent) expect(pendingSample.order.slice(0, 24)).toContain(24);
            const renew = scenario.includes('renew');
            if (renew) {
              clock.mockReturnValue(expiresAt);
              visitSnapshot$.next({ viewerUid: 'viewer', rankingSince: 0, visits: new Map(visits).set(target, expiresAt) });
              expect(reads[pending].observed).toBe(true);
              expect(loadPage$).toHaveBeenCalledTimes(pending + 1);
              expect(visible().indexOf(target)).toBe(21);
              expect(samples.at(-1)!.order.indexOf(24)).toBe(22);
            }
            const expectedFrame = renew ? [...visible()] : baseline;
            const renewedSample = samples.at(-1)!;
            frames.length = 0;
            samples.length = 0;
            clock.mockReturnValue(renew ? expiresAt + 1 : expiresAt);
            answer(pending, [card(target), card(other)], null);
            const natural = baseline.map((_, index) => index);
            expect(frames.length).toBeGreaterThan(0);
            const expectedIndices = renew ? renewedSample.rows.map(row => row.currentIndex) : natural;
            for (const frame of frames) expect(frame).toEqual(expectedFrame);
            expect(samples.length).toBeGreaterThan(0);
            for (const sample of samples) {
              expect(sample.order).toEqual(renew ? renewedSample.order : natural);
              expect(sample.rows.map(row => row.currentIndex)).toEqual(expectedIndices);
              if (renew) expect(sample.rows[24].ageMs).toBe(1);
            }
            facade.loadMore();
            expect(loadPage$).toHaveBeenCalledTimes(pending + 1);
            expect(handleError).not.toHaveBeenCalled();
          } finally {
            clock.mockRestore();
          }
          return;
        }
        facade.loadMore();
        expect(loadPage$).toHaveBeenLastCalledWith(request, { uid: 'p29', updatedAtMs: 99 });
        if (scenario !== 'block') {
          const displayed = [...visible()];
          frames.length = 0;
          samples.length = 0;
          const afterEmpty = scenario.endsWith('-after-empty');
          if (afterEmpty) answer(2, [], 'p35');
          const failed = afterEmpty ? 3 : 2;
          const resume = afterEmpty
            ? { uid: 'p35', updatedAtMs: 98 }
            : { uid: 'p29', updatedAtMs: 99 };
          expect(loadPage$).toHaveBeenLastCalledWith(request, resume);
          reads[failed].error(new Error('Falha simulada de continuação'));
          expect(handleError).toHaveBeenCalledTimes(1);
          expect(loadPage$).toHaveBeenCalledTimes(failed + 1);
          expect(slices.value.retryMore).toBe(true);
          expect(slices.value.nextCursor).toEqual(resume);
          expect(visible()).toEqual(displayed);

          const mixed = scenario.startsWith('mixed');
          if (mixed || scenario.startsWith('expire')) {
            const expiresAt = visitedAt + 86_400_000;
            const clock = vi.spyOn(Date, 'now').mockReturnValue(expiresAt);
            try {
              const renewedAt = expiresAt - 3_600_000;
              if (mixed) {
                clock.mockReturnValue(renewedAt);
                visitSnapshot$.next({ viewerUid: 'viewer', rankingSince: 0, visits: new Map(visits).set(other, renewedAt) });
                expect(slices.value.retryMore).toBe(true);
                expect(loadPage$).toHaveBeenCalledTimes(failed + 1);
                clock.mockReturnValue(expiresAt);
              }
              frames.length = 0;
              samples.length = 0;
              facade.retry();
              facade.loadMore();
              expect(loadPage$).toHaveBeenCalledTimes(failed + 2);
              expect(loadPage$).toHaveBeenLastCalledWith(request, resume);
              answer(failed + 1, [card(target), card(other)], null);
              expect(slices.value.error).toBeNull();
              expect(slices.value.retryMore).toBe(false);
              if (mixed) {
                const screen = [...visible()];
                const candidate = samples.at(-1)!.order;
                const proposed = candidate.map(index => baseline[index]);
                for (const ranking of [screen, proposed]) {
                  expect([...ranking].sort()).toEqual([...baseline].sort());
                  expect(ranking.slice(0, 24).filter(uid => !baseline.slice(0, 24).includes(uid)))
                    .toEqual([other]);
                  for (const uid of ['p00', 'p01']) expect(ranking.indexOf(uid)).toBe(baseline.indexOf(uid));
                }
                // Compare identities: the active card can displace the expired one.
                visitSnapshot$.next({ viewerUid: 'viewer', rankingSince: 0, visits: new Map([[other, renewedAt]]) });
                expect(visible()).toEqual(screen);
                expect(samples.at(-1)?.order).toEqual(candidate);
                clock.mockReturnValue(renewedAt + 86_400_000);
                visitSnapshot$.next({ viewerUid: 'viewer', rankingSince: 0, visits: new Map(visits).set(other, renewedAt) });
                expect(visible()).toEqual(baseline);
                expect(samples.at(-1)?.order).toEqual(baseline.map((_, index) => index));
                facade.loadMore();
                expect(loadPage$).toHaveBeenCalledTimes(failed + 2);
                expect(handleError).toHaveBeenCalledTimes(1);
                return;
              }
              const natural = baseline.map((_, index) => index);
              expect(visible()).toEqual(baseline);
              expect(samples.at(-1)?.order).toEqual(natural);
              expect(samples.at(-1)?.rows.map(row => row.currentIndex)).toEqual(natural);

              clock.mockReturnValue(expiresAt + 1);
              visitSnapshot$.next({ viewerUid: 'viewer', rankingSince: 0, visits: new Map(visits) });
              expect(visible()).toEqual(baseline);
              expect(samples.at(-1)?.order).toEqual(natural);
              const renewed = new Map([...visits.keys()].map(uid => [uid, Date.now()] as const));
              visitSnapshot$.next({ viewerUid: 'viewer', rankingSince: 0, visits: renewed });
              expect(visible()).toEqual(displayed);
              expect(samples.at(-1)?.order).toEqual(order);
              facade.loadMore();
              expect(loadPage$).toHaveBeenCalledTimes(failed + 2);
              expect(handleError).toHaveBeenCalledTimes(1);
            } finally {
              clock.mockRestore();
            }
            return;
          }

          facade.retry();
          facade.loadMore();
          expect(loadPage$).toHaveBeenCalledTimes(failed + 2);
          expect(loadPage$).toHaveBeenLastCalledWith(request, resume);
          // Overlap only: a retry cannot compound either ranking.
          answer(failed + 1, [card(target), card(other)], 'p36');
          expect(slices.value.error).toBeNull();
          expect(slices.value.retryMore).toBe(false);
          expect(frames.length).toBeGreaterThan(0);
          for (const frame of frames) expect(frame).toEqual(displayed);
          expect(samples.length).toBeGreaterThan(0);
          for (const sample of samples) {
            expect(sample.order).toEqual(order);
            expect(sample.rows.map(row => row.currentIndex)).toEqual(rows.map(row => row.currentIndex));
          }

          facade.loadMore();
          expect(loadPage$).toHaveBeenLastCalledWith(request, {
            uid: 'p36', updatedAtMs: 100 - (failed + 1),
          });
          answer(failed + 2, [card(other), card('p37')], null);
          expect(visible()).toHaveLength(31);
          expect(new Set(visible()).size).toBe(31);
          expect(visible().filter(uid => uid !== 'p37')).toEqual(displayed);
          // The new card may sort ahead of the target. Compare identities
          // against the same 31-card population, not the old numeric slot.
          const final = samples.at(-1)!;
          const displayedFinal = [...visible()];
          expect(final.rows).toHaveLength(31);
          visitSnapshot$.next({ viewerUid: 'viewer', rankingSince: 0, visits: new Map() });
          const reference = [...visible()];
          expect(reference).toHaveLength(31);
          expect(final.rows.map(row => displayedFinal[row.currentIndex])).toEqual(reference);
          const proposed = final.order.map(index => reference[index]);
          expect([...proposed].sort()).toEqual([...reference].sort());
          const entering = proposed.slice(0, 24).filter(uid => !reference.slice(0, 24).includes(uid));
          expect(entering).toEqual([target]);
          expect(reference.indexOf(target) - proposed.indexOf(target)).toBe(2);
          visitSnapshot$.next({ viewerUid: 'viewer', rankingSince: 0, visits });
          expect(visible()).toEqual(displayedFinal);
          expect(samples.at(-1)?.order).toEqual(final.order);
          facade.loadMore();
          expect(loadPage$).toHaveBeenCalledTimes(failed + 3);
          return;
        }
        frames.length = 0;
        ownBlockedUids$.next([target]);
        expect(reads[2].observed).toBe(false);
        expect(loadPage$).toHaveBeenCalledTimes(4);
        expect(loadPage$).toHaveBeenLastCalledWith(request, null);
        answer(2, [card('late'), card(target)], null);
        samples.length = 0;
        answer(3, [card(other), card('p00'), card('p01')], null);
        expect(frames.every(ids => !ids.includes(target) && !ids.includes('late'))).toBe(true);
        expect([...visible()].sort()).toEqual([other, 'p00', 'p01'].sort());
        expect(samples.at(-1)?.rows.filter(row => row.ageMs !== null)).toHaveLength(1);
        facade.loadMore();
        expect(loadPage$).toHaveBeenCalledTimes(4);
      } finally {
        sub.unsubscribe();
        effectSub.unsubscribe();
        storeMock.dispatch.mockReset();
      }
    }
  );

  it('R4.32 compara 2% na fachada sem substituir cartões nem consultar outro lote', () => {
    const comparisons: number[][] = [];
    const observe = vi.fn((rows: readonly VisitOrderSample[], size: number) => {
      const sim = visitSimulation(undefined, size);
      const input = rows.map((row, i) => ({ id: String(i), score: row.score,
        fixed: row.fixed, eligible: true, blocked: false }));
      const entries: [string, number][] = [];
      rows.forEach((row, i) => {
        if (row.ageMs !== null) entries.push([String(i), sim.now - row.ageMs]);
      });
      const candidate = sim.rank(input, 'two', { ...sim.session, entries }, sim.session);
      const index = Number(entries[0][0]);
      comparisons.push([size, rows.length, index, rows[index].currentIndex,
        candidate.findIndex(row => row.id === String(index))]);
    });
    TestBed.overrideProvider(DiscoveryCardEnrichmentService, { useFactory: () => new DiscoveryCardEnrichmentService() });
    TestBed.configureTestingModule({ providers: [
      { provide: DistanceCalculationService, useValue: { calculateDistanceInKm: () => 10 } },
      { provide: DISCOVERY_VISIT_ORDER_OBSERVER, useValue: observe },
    ] });
    const items = Array.from({ length: 26 }, (_, i) => ({
      uid: 'row-' + i, nickname: 'row-' + i, gender: 'mulher', estado: 'RJ',
      municipio: 'Rio de Janeiro', viewerCompatibilityAllowed: i !== 25,
      viewerCompatibilityScore: 0.83, viewerCompatibilityReason: i === 25 ? 'incompatible' : 'compatible',
    }));
    storeMock.select.mockImplementation(selector => selector === selectAllFriends
      ? of([]) as any : selector === selectFriendsStateSafe
        ? of({ outboundRequests: [] }) as any
        : of({ ...emptyDiscoveryFeedSlice, items }) as any);
    const facade = TestBed.inject(DiscoveryPublicProfilesFacade);
    let visible: string[] = [];
    const sub = facade.profiles$.subscribe(cards => { visible = cards.map(card => card.uid); });
    try {
      const baseline = [...visible];
      expect(baseline).toHaveLength(25);
      expect(observe).not.toHaveBeenCalled();
      const target = baseline[24];
      const visits = new Map([[target, Date.now()], ['row-25', Date.now()]]);
      storeMock.dispatch.mockClear();
      visitSnapshot$.next({ viewerUid: 'viewer', rankingSince: 0, visits });
      expect(comparisons.at(-1)).toEqual([24, 25, 24, 21, 22]);
      const expected = [...baseline];
      expected.splice(24, 1);
      expected.splice(21, 0, target);
      expect(visible).toEqual(expected);
      const last = observe.mock.calls.at(-1)![0];
      expect(JSON.stringify(last)).not.toContain('row-');
      observe.mockClear();
      facade.setExploreMode(true);
      visitSnapshot$.next({ viewerUid: 'other', visits });
      facade.setExploreMode(false);
      expect(observe).not.toHaveBeenCalled();
      expect(visible).toEqual(baseline);
      expect(storeMock.dispatch).not.toHaveBeenCalled();
      expect(repoMock.readContextualProfiles$).not.toHaveBeenCalled();
      expect(repoMock.readContextualFriends$).not.toHaveBeenCalled();
    } finally { sub.unsubscribe(); }
  });

  it('R4.31 isola presença, filtros e bloqueios na troca direta de conta', async () => {
    const auth = new BehaviorSubject<string | null>('viewer');
    const first = new Subject<any[]>();
    const second = new Subject<any[]>();
    const blocks = new Subject<readonly string[]>();
    const read = vi.fn(() => auth.value === 'viewer' ? first.asObservable() : second.asObservable());
    TestBed.overrideProvider(AccessControlService, {
      useValue: { authUid$: auth.asObservable(), canRunApp$: of(true) },
    });
    TestBed.overrideProvider(UserPresenceQueryService, {
      useFactory: () => new UserPresenceQueryService(
        { getDocumentsLive: read } as any, {} as any,
        { uid$: auth.asObservable(), whenReady: () => Promise.resolve() } as any
      ),
    });
    friendshipMock.watchBlockedUids.mockReturnValueOnce(ownBlockedUids$.asObservable())
      .mockReturnValue(blocks.asObservable());
    const cards = ['shared', 'other'].map(uid => ({ uid, nickname: uid, isOnline: true }));
    storeMock.select.mockImplementation(selector => selector === selectAllFriends
      ? of([]) as any : selector === selectFriendsStateSafe
        ? of({ outboundRequests: [] }) as any
        : of({ ...emptyDiscoveryFeedSlice, items: cards }) as any);
    cardEnrichmentMock.buildCardsResult.mockImplementation((...args: any[]) => ({
      profiles: args[0].profiles, rejected: [], scores: [], debugSummary: emptyDebugSummary,
    }));
    const facade = TestBed.inject(DiscoveryPublicProfilesFacade);
    facade.setOnlineOnly(true);
    const frames: string[][] = [];
    const sub = facade.profiles$.subscribe(profiles => frames.push(profiles.map(p => p.uid)));
    const present = (uid: string) => ({ uid, isOnline: true, lastSeen: Date.now() });
    try {
      await Promise.resolve();
      expect(read).toHaveBeenCalledTimes(1);
      first.next([present('shared'), present('outside')]);
      expect(frames.at(-1)).toEqual(['shared']);
      frames.length = 0;
      auth.next('second');
      blocks.next(['other']);
      first.next([present('shared')]);
      expect(frames.at(-1)).toEqual([]);
      currentUser$.next({ ...viewer, uid: 'second' });
      expect(read).toHaveBeenCalledTimes(2);
      expect(frames.every(frame => !frame.length)).toBe(true);
      second.next([present('other'), present('outside')]);
      expect(frames.at(-1)).toEqual([]);
      second.next([present('shared'), present('other')]);
      expect(frames.at(-1)).toEqual(['shared']);
      storeMock.dispatch.mockClear();
      second.next([]);
      expect(frames.at(-1)).toEqual([]);
      facade.setOnlineOnly(false);
      expect(frames.at(-1)).toEqual(['shared']);
      facade.setOnlineOnly(true);
      expect(frames.at(-1)).toEqual([]);
      expect(storeMock.dispatch).not.toHaveBeenCalled();
      expect(read).toHaveBeenCalledTimes(2);
      auth.next(null);
      second.next([present('shared')]);
      expect(frames.at(-1)).toEqual([]);
    } finally {
      sub.unsubscribe();
    }
  });

  it('filtra somente cards elegíveis por amizade, visitas válidas e interesses pendentes', () => {
    const cards = ['friend', 'visited', 'interest', 'ordinary', 'expired', 'blocked', 'future']
      .map(uid => ({ uid, nickname: uid, isOnline: uid === 'ordinary' }));
    repoMock.readContextualProfiles$.mockImplementation((_request, uids) =>
      of(cards.filter(card => uids.includes(card.uid))));
    const slice = { ...emptyDiscoveryFeedSlice, items: cards, reachedEnd: false };
    storeMock.select.mockImplementation(selector => selector === selectAllFriends
      ? of([{ friendUid: 'friend' }]) as any : selector === selectFriendsStateSafe
        ? of({ outboundRequests: [
            { requesterUid: 'viewer', targetUid: 'interest', status: 'pending' },
            { requesterUid: 'other', targetUid: 'ordinary', status: 'pending' },
            { requesterUid: 'viewer', targetUid: 'expired', status: 'pending', expiresAt: 1 },
          ] }) as any : of(slice) as any);
    ownBlockedUids$.next(['blocked']);
    const now = Date.now();
    visitSnapshot$.next({ viewerUid: 'viewer', rankingSince: 0, visits: new Map([
      ['friend', now], ['visited', now], ['expired', now - 86400000],
      ['blocked', now], ['absent', now], ['future', now + 86400000],
    ]) });
    cardEnrichmentMock.buildCardsResult.mockReturnValue({
      profiles: cards as any, rejected: [], scores: [], debugSummary: emptyDebugSummary,
    });
    const facade = TestBed.inject(DiscoveryPublicProfilesFacade);
    const states: Array<{ profiles: readonly { uid: string }[]; hasMore: boolean }> = [];
    const sub = facade.state$.subscribe(state => states.push(state));
    const uids = () => states.at(-1)?.profiles.map(card => card.uid);
    try {
      storeMock.dispatch.mockClear();
      const reads = repoMock.readContextualFriends$.mock.calls.length;
      facade.setContextualFilter('friends');
      expect(uids()).toEqual(['friend']);
      facade.setContextualFilter('visited');
      expect(uids()).toEqual(['friend', 'visited']);
      visitSnapshot$.next({ viewerUid: 'other', visits: new Map([['visited', now]]) });
      expect(uids()).toEqual([]);
      expect(states.at(-1)?.hasMore).toBe(false);
      facade.setContextualFilter('interests');
      expect(uids()).toEqual(['interest']);
      // Presence is an intersection over every selection, including Explorar.
      onlineUsers$.next([{ uid: 'interest', isOnline: true }, { uid: 'blocked', isOnline: true }] as any);
      facade.setOnlineOnly(true);
      expect(uids()).toEqual(['interest']);
      facade.setContextualFilter('friends');
      expect(uids()).toEqual([]);
      onlineUsers$.next([{ uid: 'friend', isOnline: true }] as any);
      expect(uids()).toEqual(['friend']);
      facade.setContextualFilter('visited');
      expect(uids()).toEqual([]); // visit owner was switched above
      visitSnapshot$.next({ viewerUid: 'viewer', rankingSince: 0, visits: new Map([['friend', now], ['visited', now]]) });
      expect(uids()).toEqual(['friend']);
      onlineUsers$.next([{ uid: 'visited', isOnline: true }] as any);
      expect(uids()).toEqual(['visited']);
      facade.setContextualFilter('recommended');
      expect(uids()).toEqual(['visited']); // ordinary has stale isOnline=true
      facade.setContextualFilter('visited');
      onlineUsers$.next([{ uid: 'friend', isOnline: true }] as any);
      facade.setExploreMode(true);
      expect(uids()).toEqual(['friend']);
      facade.setOnlineOnly(false);
      facade.setExploreMode(false);
      facade.setContextualFilter('interests');
      facade.setExploreMode(true);
      expect(uids()).toEqual(cards.filter(card => card.uid !== 'blocked').map(card => card.uid));
      facade.setExploreMode(false);
      facade.setContextualFilter('recommended');
      expect(uids()).toEqual(cards.filter(card => card.uid !== 'blocked').map(card => card.uid));
      expect(storeMock.dispatch).not.toHaveBeenCalled();
      expect(repoMock.readContextualFriends$).toHaveBeenCalledTimes(reads);
    } finally { sub.unsubscribe(); }
  });

  it('revalida todos os visitados apenas na seleção ativa e preserva ordem e ranking externo', () => {
    const loaded = { uid: 'loaded', nickname: 'Carregado' };
    const extra = { uid: 'extra', nickname: 'Visitado' };
    const slice = { ...emptyDiscoveryFeedSlice, items: [loaded], reachedEnd: false };
    storeMock.select.mockImplementation(selector => selector === selectAllFriends
      ? of([]) as any : selector === selectFriendsStateSafe
        ? of({ outboundRequests: [] }) as any : of(slice) as any);
    cardEnrichmentMock.buildCardsResult.mockImplementation((...args: any[]) => ({
      profiles: args[0].profiles, rejected: [], scores: [], debugSummary: emptyDebugSummary,
    }));
    repoMock.readContextualProfiles$.mockReturnValue(of([loaded, extra]));
    const now = Date.now();
    visitSnapshot$.next({ viewerUid: 'viewer', rankingSince: 0, visits: new Map([['loaded', now - 1000], ['extra', now], ['expired', now - 86400000], ['future', now + 1000], ['viewer', now]]) });
    const facade = TestBed.inject(DiscoveryPublicProfilesFacade);
    const states: Array<{ profiles: readonly { uid: string }[]; hasMore: boolean }> = [];
    const sub = facade.state$.subscribe(state => states.push(state));
    try {
      expect(repoMock.readContextualProfiles$).not.toHaveBeenCalled();
      facade.setContextualFilter('visited');
      expect(repoMock.readContextualProfiles$).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ viewerUid: 'viewer' }), ['extra', 'loaded']);
      expect(states.at(-1)?.profiles.map(card => card.uid)).toEqual(['extra', 'loaded']);
      expect(states.at(-1)?.hasMore).toBe(false);
      storeMock.dispatch.mockClear();
      facade.loadMore();
      expect(storeMock.dispatch).not.toHaveBeenCalled();
      facade.setOnlineOnly(true);
      expect(repoMock.readContextualProfiles$).toHaveBeenCalledTimes(1);
      facade.setOnlineOnly(false);
      facade.setContextualFilter('recommended');
      expect(states.at(-1)?.profiles.map(card => card.uid)).toEqual(['loaded']);
      facade.setExploreMode(true);
      expect(repoMock.readContextualProfiles$).toHaveBeenCalledTimes(1);
    } finally { sub.unsubscribe(); }
  });


  it('mantém histórico persistente de até 50 perfis por 30 dias sem mudar o ranking', () => {
    const now = Date.now();
    const visits = new Map<string, number>(Array.from({ length: 50 }, (_, i) => [`target-${i}`, now - (i + 1) * 86400000 / 2] as const));
    visits.set('expired', now - 30 * 86400000);
    visits.set('future', now + 60000);
    const cards = [...visits.keys()].map(uid => ({ uid, nickname: uid }));
    repoMock.readContextualProfiles$.mockReturnValue(of(cards));
    cardEnrichmentMock.buildCardsResult.mockImplementation((...args: any[]) => ({
      profiles: args[0].profiles, rejected: [], scores: [], debugSummary: emptyDebugSummary,
    }));
    visitSnapshot$.next({ viewerUid: 'viewer', rankingSince: 0, persistent: true, phase: 'ready', revision: 1, visits });
    const facade = TestBed.inject(DiscoveryPublicProfilesFacade);
    const states: Array<{ profiles: readonly { uid: string }[] }> = [];
    const sub = facade.state$.subscribe(state => states.push(state));
    try {
      facade.setContextualFilter('visited');
      expect(repoMock.readContextualProfiles$).toHaveBeenLastCalledWith(expect.objectContaining({ viewerUid: 'viewer' }),
        [...visits.keys()].filter(uid => uid !== 'expired' && uid !== 'future').sort(), 50);
      expect(states.at(-1)?.profiles.map(card => card.uid)).toEqual(Array.from({ length: 50 }, (_, i) => `target-${i}`));
    } finally { sub.unsubscribe(); }
  });

  it('usa enriquecimento real: histórico não exige compatibilidade de recomendação nem reutiliza feed obsoleto', () => {
    TestBed.overrideProvider(DiscoveryCardEnrichmentService, { useFactory: () => new DiscoveryCardEnrichmentService() });
    TestBed.configureTestingModule({ providers: [{ provide: DistanceCalculationService,
      useValue: { calculateDistanceInKm: vi.fn(() => 10) } }] });
    currentUser$.next({ ...viewer, discoveryPreferences: { ageRange: { min: 25, max: 40 } } });
    const card = (uid: string, allowed: boolean) => ({ uid, nickname: uid, gender: 'mulher',
      estado: 'RJ', municipio: 'Rio de Janeiro', age: null,
      viewerCompatibilityAllowed: allowed, viewerCompatibilityScore: allowed ? 0.8 : 0,
      viewerCompatibilityReason: allowed ? 'compatible' : 'incompatible' });
    const allowed = card('allowed', true);
    const incompatible = card('incompatible', false);
    const stale = card('stale', true);
    const slice = { ...emptyDiscoveryFeedSlice, items: [allowed, stale] };
    storeMock.select.mockImplementation(selector => selector === selectAllFriends
      ? of([]) as any : selector === selectFriendsStateSafe
        ? of({ outboundRequests: [] }) as any : of(slice) as any);
    repoMock.readContextualProfiles$.mockReturnValue(of([allowed, incompatible]));
    const now = Date.now();
    visitSnapshot$.next({ viewerUid: 'viewer', rankingSince: 0, visits: new Map([
      ['allowed', now], ['incompatible', now - 1], ['stale', now],
    ]) });
    const facade = TestBed.inject(DiscoveryPublicProfilesFacade);
    const states: Array<{ profiles: readonly { uid: string }[]; filteredByPreferences: boolean }> = [];
    const sub = facade.state$.subscribe(state => states.push(state));
    try {
      expect(states.at(-1)?.profiles).toEqual([]);
      facade.setContextualFilter('visited');
      expect(repoMock.readContextualProfiles$).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ viewerUid: 'viewer' }), ['allowed', 'incompatible', 'stale']);
      expect(states.at(-1)?.profiles.map(card => card.uid)).toEqual(['allowed', 'incompatible']);
      expect(states.at(-1)?.filteredByPreferences).toBe(false);
      facade.setContextualFilter('recommended');
      expect(states.at(-1)?.profiles).toEqual([]);
    } finally { sub.unsubscribe(); }
  });

  it('descarta leitura pendente de visitados ao bloquear e trocar sessão', () => {
    const pending = new Subject<any[]>();
    storeMock.select.mockImplementation(selector => selector === selectAllFriends
      ? of([]) as any : selector === selectFriendsStateSafe
        ? of({ outboundRequests: [] }) as any : of(emptyDiscoveryFeedSlice) as any);
    repoMock.readContextualProfiles$.mockReturnValue(pending.asObservable());
    cardEnrichmentMock.buildCardsResult.mockImplementation((...args: any[]) => ({
      profiles: args[0].profiles, rejected: [], scores: [], debugSummary: emptyDebugSummary,
    }));
    visitSnapshot$.next({ viewerUid: 'viewer', rankingSince: 0, visits: new Map([['extra', Date.now()]]) });
    const facade = TestBed.inject(DiscoveryPublicProfilesFacade);
    const states: Array<{ profiles: readonly { uid: string }[] }> = [];
    const sub = facade.state$.subscribe(state => states.push(state));
    try {
      facade.setContextualFilter('visited');
      expect(repoMock.readContextualProfiles$).toHaveBeenCalledTimes(1);
      ownBlockedUids$.next(['extra']);
      pending.next([{ uid: 'extra', nickname: 'Bloqueado' }]);
      expect(states.at(-1)?.profiles).toEqual([]);
      visitSnapshot$.next({ viewerUid: 'other', visits: new Map([['extra', Date.now()]]) });
      pending.next([{ uid: 'extra', nickname: 'Antigo' }]);
      expect(states.at(-1)?.profiles).toEqual([]);
    } finally { sub.unsubscribe(); }
  });

  it('não reapresenta a página anterior enquanto aguarda o seletor da nova revisão', () => {
    const oldCard = mapPublicProfileCard({ uid: 'old', nickname: 'Anterior' });
    const newCard = mapPublicProfileCard({ uid: 'new', nickname: 'Atual' });
    if (!oldCard || !newCard) throw new Error('Cartões de teste inválidos');
    const previous = new BehaviorSubject<DiscoveryFeedSlice>({
      ...emptyDiscoveryFeedSlice, items: [oldCard],
    });
    const next = new Subject<DiscoveryFeedSlice>();
    storeMock.select.mockReturnValue(previous.asObservable());
    const facade = TestBed.inject(DiscoveryPublicProfilesFacade);
    const sub = facade.state$.subscribe();
    try {
      const enrich = cardEnrichmentMock.buildCardsResult;
      expect(enrich).toHaveBeenCalledWith(expect.objectContaining({
        profiles: [expect.objectContaining({ uid: 'old' })],
      }));
      enrich.mockClear();
      storeMock.select.mockReturnValue(next.asObservable());
      currentUser$.next({ ...viewer, discoveryPreferencesUpdatedAt: 123 });
      previous.next(previous.value);
      onlineUsers$.next([]);
      expect(enrich).not.toHaveBeenCalledWith(expect.objectContaining({
        profiles: expect.arrayContaining([expect.objectContaining({ uid: 'old' })]),
      }));
      next.next(emptyDiscoveryFeedSlice);
      expect(enrich).toHaveBeenLastCalledWith(expect.objectContaining({ profiles: [] }));
      next.next({ ...emptyDiscoveryFeedSlice, items: [newCard] });
      previous.next(previous.value);
      expect(enrich).toHaveBeenLastCalledWith(expect.objectContaining({
        profiles: [expect.objectContaining({ uid: 'new' })],
      }));
    } finally { sub.unsubscribe(); }
  });

  it('recarrega a compatibilidade quando a revisão salva do visitante muda', () => {
    TestBed.inject(DiscoveryPublicProfilesFacade);
    storeMock.dispatch.mockClear();

    currentUser$.next({ ...viewer, nickname: 'outro apelido' });
    expect(storeMock.dispatch).not.toHaveBeenCalled();

    currentUser$.next({ ...viewer, discoveryPreferencesUpdatedAt: 123 });
    expect(storeMock.dispatch).toHaveBeenCalledExactlyOnceWith(
      DiscoveryActions.loadDiscoveryFirstPage({
        request: { viewerUid: 'viewer', mode: 'all', pageSize: 24, preferencesRevision: 123 },
      })
    );
  });

  it('oculta imediatamente card bloqueado e invalida NgRx + cache somente do viewer', async () => {
    storeMock.select.mockReturnValue(of({
      ...emptyDiscoveryFeedSlice,
      items: [{ uid: 'profile-1', nickname: 'Primeiro' }, { uid: 'profile-2', nickname: 'Segundo' }],
      reachedEnd: true,
    } as any));
    cardEnrichmentMock.buildCardsResult.mockReturnValue({
      profiles: [{ uid: 'profile-1', nickname: 'Primeiro' }, { uid: 'profile-2', nickname: 'Segundo' }],
      rejected: [],
      scores: [],
      debugSummary: emptyDebugSummary,
    });

    const facade = TestBed.inject(DiscoveryPublicProfilesFacade);
    const observed: string[][] = [];
    const sub = facade.state$.subscribe((state) => {
      observed.push(state.profiles.map((card) => card.uid));
    });
    expect(observed.at(-1)).toEqual(['profile-1', 'profile-2']);
    expect(friendshipMock.watchBlockedUids).toHaveBeenCalledTimes(1);

    expect(repoMock.invalidateViewerCache$).toHaveBeenCalledExactlyOnceWith('viewer');
    repoMock.invalidateViewerCache$.mockClear();
    storeMock.dispatch.mockClear();
    ownBlockedUids$.next(['profile-2']);
    expect(observed.at(-1)).toEqual(['profile-1']);
    expect(storeMock.dispatch).toHaveBeenCalledWith(DiscoveryActions.clearDiscoveryFeeds());
    expect(repoMock.invalidateViewerCache$).toHaveBeenCalledWith('viewer');
    expect(storeMock.dispatch).toHaveBeenCalledWith(DiscoveryActions.loadDiscoveryFirstPage({
      request: { viewerUid: 'viewer', mode: 'all', pageSize: 24 },
    }));

    ownBlockedUids$.next(['profile-2']);
    expect(repoMock.invalidateViewerCache$).toHaveBeenCalledTimes(1);
    expect(friendshipMock.watchBlockedUids).toHaveBeenCalledTimes(1);
    sub.unsubscribe();
  });


  it('só admite a leitura do servidor após a primeira confirmação do listener', () => {
    const delayed = new Subject<readonly string[]>();
    friendshipMock.watchBlockedUids.mockReturnValue(delayed.asObservable());
    storeMock.select.mockReturnValue(of({
      ...emptyDiscoveryFeedSlice,
      items: [{ uid: 'profile-1', nickname: 'Primeiro' }],
    } as any));
    cardEnrichmentMock.buildCardsResult.mockReturnValue({
      profiles: [{ uid: 'profile-1', nickname: 'Primeiro' }],
      rejected: [],
      scores: [],
      debugSummary: emptyDebugSummary,
    });

    const facade = TestBed.inject(DiscoveryPublicProfilesFacade);
    const states: Array<{ loading: boolean; visible: number }> = [];
    const sub = facade.state$.subscribe((state) => states.push({
      loading: state.loading,
      visible: state.profiles.length,
    }));

    expect(states.at(-1)).toEqual({ loading: true, visible: 0 });
    expect(storeMock.dispatch).not.toHaveBeenCalled();
    delayed.next([]);
    expect(storeMock.dispatch.mock.calls.map(([action]) => action)).toEqual([
      DiscoveryActions.clearDiscoveryFeeds(),
      DiscoveryActions.loadDiscoveryFirstPage({
        request: { viewerUid: 'viewer', mode: 'all', pageSize: 24 },
      }),
    ]);
    expect(repoMock.invalidateViewerCache$).toHaveBeenCalledExactlyOnceWith('viewer');
    expect(states.at(-1)).toEqual({ loading: false, visible: 1 });
    sub.unsubscribe();
  });

  it('não expõe cards em falha de leitura e permite retentar o observador', async () => {
    friendshipMock.watchBlockedUids
      .mockImplementationOnce(() => throwError(() => new Error('offline')))
      .mockImplementation(() => ownBlockedUids$.asObservable());
    storeMock.select.mockReturnValue(of({
      ...emptyDiscoveryFeedSlice,
      items: [{ uid: 'profile-1', nickname: 'Primeiro' }],
    } as any));
    cardEnrichmentMock.buildCardsResult.mockReturnValue({
      profiles: [{ uid: 'profile-1', nickname: 'Primeiro' }],
      rejected: [],
      scores: [],
      debugSummary: emptyDebugSummary,
    });

    const facade = TestBed.inject(DiscoveryPublicProfilesFacade);
    const state = await firstValueFrom(facade.state$);
    expect(state.profiles).toEqual([]);
    expect(state.errorMessage).toContain('Não foi possível verificar');
    expect(applicationErrorMock.report).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        operation: 'DiscoveryPublicProfilesFacade.watchBlockedUids',
      })
    );
    facade.retry();
    const next = await firstValueFrom(facade.state$);
    expect(next.profiles.map((card) => card.uid)).toEqual(['profile-1']);
    expect(friendshipMock.watchBlockedUids).toHaveBeenCalledTimes(2);
  });

  it('bloqueio já ativo na entrada também descarta páginas persistidas antigas', () => {
    ownBlockedUids$.next(['profile-1']);
    TestBed.inject(DiscoveryPublicProfilesFacade);

    expect(repoMock.invalidateViewerCache$).toHaveBeenCalledOnce();
    expect(storeMock.dispatch).toHaveBeenCalledWith(
      DiscoveryActions.clearDiscoveryFeeds()
    );
  });

  it.each([
    { direction: 'feito', outgoing: ['blocked'] },
    { direction: 'recebido durante a ausência', outgoing: [] },
  ])('revalida a página anterior na entrada com bloqueio $direction', ({ outgoing }) => {
    const invalidation = new Subject<void>();
    const slices = new BehaviorSubject<DiscoveryFeedSlice>({
      ...emptyDiscoveryFeedSlice,
      items: [{ uid: 'blocked', nickname: 'Bloqueado' }, { uid: 'control', nickname: 'Controle' }],
    });
    const request = { viewerUid: 'viewer', mode: 'all' as const, pageSize: 24 };
    const key = buildDiscoveryFeedQueryKey(request);
    let state: DiscoveryFeedState = { byQuery: { [key]: slices.value } };
    const actions = new Subject<Action>();
    const stale = new Subject<DiscoveryFeedPage>();
    const fresh = new Subject<DiscoveryFeedPage>();
    const loadPage$ = vi.fn(() => fresh.asObservable())
      .mockReturnValueOnce(stale.asObservable());
    TestBed.configureTestingModule({
      providers: [
        DiscoveryFeedEffects,
        { provide: Actions, useValue: new Actions(actions) },
        { provide: GlobalErrorHandlerService, useValue: { handleError: vi.fn() } },
      ],
    });
    TestBed.overrideProvider(DiscoveryPublicProfilesRepository, {
      useValue: { ...repoMock, loadPage$ },
    });
    storeMock.select.mockImplementation(selector => selector === selectAllFriends
      ? of([]) as any : selector === selectFriendsStateSafe
        ? of({ outboundRequests: [] }) as any : slices.asObservable());
    storeMock.dispatch.mockImplementation((action: Action) => {
      state = discoveryFeedReducer(state, action);
      slices.next(state.byQuery[key] ?? emptyDiscoveryFeedSlice);
      actions.next(action);
    });
    cardEnrichmentMock.buildCardsResult.mockImplementation((...args: any[]) => ({
      profiles: args[0].profiles, rejected: [], scores: [], debugSummary: emptyDebugSummary,
    }));
    const confirmed = new Subject<readonly string[]>();
    friendshipMock.watchBlockedUids.mockReturnValue(confirmed.asObservable());
    repoMock.invalidateViewerCache$.mockReturnValue(invalidation.asObservable());

    const effectSub = TestBed.inject(DiscoveryFeedEffects).loadFirstOrRefresh$.subscribe(action =>
      storeMock.dispatch(action)
    );
    // Keep an old transport pending across remount and verify cancellation.
    actions.next(DiscoveryActions.loadDiscoveryFirstPage({ request }));
    expect(stale.observers).toHaveLength(1);
    loadPage$.mockClear();
    const facade = TestBed.inject(DiscoveryPublicProfilesFacade);
    const observed: string[][] = [];
    const sub = facade.state$.subscribe(value => observed.push(value.profiles.map(card => card.uid)));
    try {
      expect(observed.at(-1)).toEqual([]);
      expect(state.byQuery[key]?.items).toHaveLength(2);
      confirmed.next(outgoing);
      expect(state.byQuery[key]).toBeUndefined();
      expect(loadPage$).not.toHaveBeenCalled();
      expect(stale.observers).toHaveLength(0);
      expect(repoMock.invalidateViewerCache$).toHaveBeenCalledExactlyOnceWith('viewer');
      stale.next({
        items: [{ uid: 'blocked', nickname: 'Bloqueado' }],
        nextCursor: null, reachedEnd: true, source: 'server', fetchedAt: 1,
      });
      expect(observed.at(-1)).toEqual([]);

      invalidation.next();
      invalidation.complete();
      expect(loadPage$).toHaveBeenLastCalledWith(request, null);
      expect(loadPage$).toHaveBeenCalledTimes(1);
      fresh.next({
        items: [{ uid: 'blocked', nickname: 'Bloqueado' }],
        nextCursor: null, reachedEnd: true, source: 'cache', fetchedAt: 1,
      });
      expect(observed.at(-1)).toEqual([]);
      fresh.next({
        items: [{ uid: 'control', nickname: 'Controle' }],
        nextCursor: null, reachedEnd: true, source: 'server', fetchedAt: 2,
      });
      expect(state.byQuery[key]?.items.map(card => card.uid)).toEqual(['control']);
      expect(observed.at(-1)).toEqual(['control']);
      expect(observed.every(uids => !uids.includes('blocked'))).toBe(true);
      expect(friendshipMock.watchBlockedUids).toHaveBeenCalledTimes(1);
    } finally {
      sub.unsubscribe();
      effectSub.unsubscribe();
      storeMock.dispatch.mockReset();
    }
  });

  // SCORING-R1.4.15.2.12: exercise the page-scoped lifetime with a shared
  // reducer/effect and real enrichment. HTTP and block delivery are controlled
  // independently; no browser timing, new listener, or production hook.
  it.each(['before-block-snapshot', 'after-block-snapshot', 'foreground'] as const)(
    'preserva perfil autorizado ao remontar a descoberta: %s', (arrival) => {
      const firstPurge = new Subject<void>();
      const returnPurge = new Subject<void>();
      const returnBlocks = new Subject<readonly string[]>();
      const request = { viewerUid: 'viewer', mode: 'all' as const, pageSize: 24 };
      const key = buildDiscoveryFeedQueryKey(request);
      const slices = new BehaviorSubject<DiscoveryFeedSlice>(emptyDiscoveryFeedSlice);
      let state: DiscoveryFeedState = { byQuery: {} };
      const actions = new Subject<Action>();
      const reads: Subject<DiscoveryFeedPage>[] = [];
      const loadPage$ = vi.fn((_request: unknown, _cursor: unknown) => {
        const read = new Subject<DiscoveryFeedPage>();
        reads.push(read);
        return read.asObservable();
      });
      const card = (uid: string) => ({
        uid, nickname: uid, gender: 'mulher', identityCode: 'mulher',
        orientation: 'bissexual', estado: 'RJ', municipio: 'Rio de Janeiro',
        viewerCompatibilityAllowed: true, viewerCompatibilityScore: 0.8,
        viewerCompatibilityReason: 'compatible' as const,
      });
      const blocked = card('blocked');
      const control = card('control');
      const page = (items: DiscoveryFeedPage['items'], fetchedAt: number): DiscoveryFeedPage => ({
        items, fetchedAt, nextCursor: null, reachedEnd: true, source: 'server',
      });
      currentUser$.next({ ...viewer, gender: 'mulher', identityCode: 'mulher', orientation: 'bissexual' });
      friendshipMock.watchBlockedUids
        .mockReturnValueOnce(ownBlockedUids$.asObservable())
        .mockReturnValueOnce(returnBlocks.asObservable());
      repoMock.invalidateViewerCache$
        .mockReturnValueOnce(of(void 0))
        .mockReturnValueOnce(firstPurge.asObservable());
      if (arrival !== 'foreground') {
        repoMock.invalidateViewerCache$.mockReturnValueOnce(returnPurge.asObservable());
      }
      TestBed.configureTestingModule({ providers: [
        DiscoveryFeedEffects,
        { provide: Actions, useValue: new Actions(actions) },
        { provide: GlobalErrorHandlerService, useValue: { handleError: vi.fn() } },
        { provide: DistanceCalculationService, useValue: { calculateDistanceInKm: vi.fn(() => 10) } },
      ] });
      TestBed.overrideProvider(DiscoveryPublicProfilesRepository, {
        useValue: { ...repoMock, loadPage$ },
      });
      TestBed.overrideProvider(DiscoveryCardEnrichmentService, {
        useFactory: () => new DiscoveryCardEnrichmentService(),
      });
      storeMock.select.mockImplementation(selector => selector === selectAllFriends
        ? of([]) as any : selector === selectFriendsStateSafe
          ? of({ outboundRequests: [] }) as any : slices.asObservable());
      storeMock.dispatch.mockImplementation((action: Action) => {
        state = discoveryFeedReducer(state, action);
        slices.next(state.byQuery[key] ?? emptyDiscoveryFeedSlice);
        actions.next(action);
      });
      const effectSub = TestBed.inject(DiscoveryFeedEffects).loadFirstOrRefresh$.subscribe(action =>
        storeMock.dispatch(action)
      );
      const enrichment = vi.spyOn(TestBed.inject(DiscoveryCardEnrichmentService), 'buildCardsResult');
      const parent = TestBed.inject(EnvironmentInjector);
      const mount = () => {
        const injector = createEnvironmentInjector([DiscoveryPublicProfilesFacade], parent);
        const observed: string[][] = [];
        const sub = injector.get(DiscoveryPublicProfilesFacade).profiles$.subscribe(profiles =>
          observed.push(profiles.map(profile => profile.uid))
        );
        return { injector, observed, sub };
      };
      let mounted: ReturnType<typeof mount> | undefined;
      try {
        mounted = mount();
        expect(loadPage$).toHaveBeenCalledTimes(1);
        reads[0].next(page([blocked, control], 1));
        expect(mounted.observed.at(-1)).toEqual(expect.arrayContaining(['blocked', 'control']));
        if (arrival === 'foreground') {
          vi.useFakeTimers();
          const visibility = vi.spyOn(document, 'visibilityState', 'get');
          try {
            visibility.mockReturnValue('hidden');
            document.dispatchEvent(new Event('visibilitychange'));
            expect(mounted.observed.at(-1)).toEqual([]);
            expect(reads[0].observed).toBe(false);
            expect(ownBlockedUids$.observed).toBe(false);
            mounted.observed.length = 0;
            reads[0].next(page([blocked], 2));
            visibility.mockReturnValue('visible');
            document.dispatchEvent(new Event('visibilitychange'));
            document.dispatchEvent(new Event('visibilitychange'));
            vi.advanceTimersByTime(100);
            expect(loadPage$).toHaveBeenCalledTimes(1);
            // An incoming block never appears in the viewer's own list.
            returnBlocks.next([]);
            firstPurge.next();
            firstPurge.complete();
            expect(loadPage$).toHaveBeenCalledTimes(2);
            expect(mounted.observed.at(-1)).toEqual([]);
            reads[1].next(page([control], 3));
            expect(mounted.observed.at(-1)).toEqual(['control']);
            expect(mounted.observed.every(uids => !uids.includes('blocked'))).toBe(true);
            expect(friendshipMock.watchBlockedUids).toHaveBeenCalledTimes(2);
          } finally {
            visibility.mockRestore();
            vi.useRealTimers();
          }
          return;
        }
        ownBlockedUids$.next(['blocked']);
        firstPurge.next();
        firstPurge.complete();
        expect(loadPage$).toHaveBeenCalledTimes(2);
        reads[1].next(page([control], 2));
        expect(mounted.observed.at(-1)).toEqual(['control']);
        mounted.sub.unsubscribe();
        mounted.injector.destroy();
        mounted = undefined;
        expect(ownBlockedUids$.observers).toHaveLength(0);

        mounted = mount();
        expect(loadPage$).toHaveBeenCalledTimes(2);
        // Inject a late emission from the previous transport, not a new read
        // from the remounted facade. The pending block snapshot must hide it.
        if (arrival === 'before-block-snapshot') {
          reads[1].next(page([blocked, control], 3));
          expect(state.byQuery[key]?.items.map(item => item.uid)).toEqual(['blocked', 'control']);
        }
        expect(mounted.observed.at(-1), 'authorization pending must hide the feed').toEqual([]);
        returnBlocks.next(['blocked']);
        expect(loadPage$).toHaveBeenCalledTimes(2);
        if (arrival === 'after-block-snapshot') {
          reads[1].next(page([blocked, control], 3));
          expect(state.byQuery[key]?.items ?? [], 'invalidated HTTP must not repopulate NgRx').toEqual([]);
        }
        expect(mounted.observed.at(-1)).toEqual([]);
        returnPurge.next();
        returnPurge.complete();
        expect(loadPage$).toHaveBeenCalledTimes(3);
        expect(loadPage$).toHaveBeenLastCalledWith(request, null);
        reads[2].next(page([control], 4));
        expect(state.byQuery[key]?.items.map(item => item.uid), 'fresh HTTP must reach NgRx').toEqual(['control']);
        const result = enrichment.mock.results.at(-1);
        expect(result?.type).toBe('return');
        expect(result?.value.profiles.map((item: { uid: string }) => item.uid), 'enrichment must retain the authorized fixture').toEqual(['control']);
        expect(mounted.observed.at(-1), 'facade must emit the authorized fixture').toEqual(['control']);
        expect(mounted.observed.every(uids => !uids.includes('blocked'))).toBe(true);
        expect(friendshipMock.watchBlockedUids).toHaveBeenCalledTimes(2);
        expect(repoMock.invalidateViewerCache$).toHaveBeenCalledTimes(3);
      } finally {
        mounted?.sub.unsubscribe();
        mounted?.injector.destroy();
        effectSub.unsubscribe();
        enrichment.mockRestore();
        storeMock.dispatch.mockReset();
        reads.forEach(read => read.complete());
        firstPurge.complete();
        returnPurge.complete();
        returnBlocks.complete();
        actions.complete();
        slices.complete();
      }
    }
  );

  // A preference revision during a mandatory purge must not open a parallel
  // load; the latest confirmed request inherits the server-only admission.
  it('coordena revisão de preferências com invalidação pendente sem duplicar leitura', () => {
    const purge = new Subject<void>();
    ownBlockedUids$.next(['blocked']);
    repoMock.invalidateViewerCache$.mockReturnValue(purge.asObservable());
    TestBed.inject(DiscoveryPublicProfilesFacade);
    expect(storeMock.dispatch).toHaveBeenCalledExactlyOnceWith(DiscoveryActions.clearDiscoveryFeeds());
    currentUser$.next({ ...viewer, discoveryPreferencesUpdatedAt: 123 });
    expect(storeMock.dispatch).toHaveBeenCalledTimes(1);
    purge.next();
    purge.complete();
    expect(repoMock.invalidateViewerCache$).toHaveBeenCalledExactlyOnceWith('viewer');
    expect(storeMock.dispatch).toHaveBeenCalledTimes(2);
    expect(storeMock.dispatch).toHaveBeenLastCalledWith(DiscoveryActions.loadDiscoveryFirstPage({
      request: { viewerUid: 'viewer', mode: 'all', pageSize: 24, preferencesRevision: 123 },
    }));
  });

  it('serializa bloqueios sucessivos e admite somente a última leitura autorizada', () => {
    const first = new Subject<void>();
    const second = new Subject<void>();
    TestBed.inject(DiscoveryPublicProfilesFacade);
    repoMock.invalidateViewerCache$.mockClear()
      .mockReturnValueOnce(first.asObservable())
      .mockReturnValueOnce(second.asObservable());
    storeMock.dispatch.mockClear();
    ownBlockedUids$.next(['blocked']);
    ownBlockedUids$.next(['blocked', 'other']);
    expect(storeMock.dispatch.mock.calls.map(([action]) => action)).toEqual([
      DiscoveryActions.clearDiscoveryFeeds(), DiscoveryActions.clearDiscoveryFeeds(),
    ]);
    first.next();
    first.complete();
    expect(repoMock.invalidateViewerCache$).toHaveBeenCalledTimes(2);
    expect(storeMock.dispatch).toHaveBeenCalledTimes(2);
    second.next();
    second.complete();
    expect(storeMock.dispatch).toHaveBeenCalledTimes(3);
    expect(storeMock.dispatch).toHaveBeenLastCalledWith(DiscoveryActions.loadDiscoveryFirstPage({
      request: { viewerUid: 'viewer', mode: 'all', pageSize: 24 },
    }));
  });

  it('envia a localização runtime reativa do viewer para o enriquecimento dos cards', async () => {
    const facade = TestBed.inject(DiscoveryPublicProfilesFacade);

    await firstValueFrom(facade.state$);

    expect(cardEnrichmentMock.buildCardsResult).toHaveBeenCalledWith(
      expect.objectContaining({
        currentUid: 'viewer',
        currentUser: viewer,
        fallbackLocation: runtimeLocation,
      })
    );
  });

  it('não tenta persistir projeção pública pelo cliente', async () => {
    const facade = TestBed.inject(DiscoveryPublicProfilesFacade);

    await firstValueFrom(facade.state$);

    expect('persistPublicLocation$' in geolocationTrackingMock).toBe(false);
  });

  it('não reavalia assurance etário dos cards já autorizados pelo backend', async () => {
    storeMock.select.mockReturnValue(
      of({
        ...emptyDiscoveryFeedSlice,
        items: [
          {
            uid: 'profile-legacy-age',
            nickname: 'Perfil ativo',
            ageEligibilityValidUntil: Date.now() - 1,
            ageEligibilityVerifiedAdult: false,
          },
        ],
        reachedEnd: true,
      } as any)
    );

    cardEnrichmentMock.buildCardsResult.mockReturnValue({
      profiles: [{ uid: 'profile-legacy-age', nickname: 'Perfil ativo' }],
      rejected: [],
      scores: [],
      debugSummary: emptyDebugSummary,
    });

    const facade = TestBed.inject(DiscoveryPublicProfilesFacade);
    const state = await firstValueFrom(facade.state$);

    expect(state.profiles[0]).toMatchObject({ uid: 'profile-legacy-age' });
  });

  it('sobrepõe disponibilidade temporária sem alterar o ranking do card', async () => {
    storeMock.select.mockReturnValue(
      of({
        ...emptyDiscoveryFeedSlice,
        items: [
          {
            uid: 'profile-1',
            nickname: 'Profile 1',
          },
        ],
        reachedEnd: true,
      } as any)
    );

    cardEnrichmentMock.buildCardsResult.mockReturnValue({
      profiles: [{ uid: 'profile-1', nickname: 'Profile 1' }],
      rejected: [],
      scores: [],
      debugSummary: emptyDebugSummary,
    });

    intentStatusMock.watchActiveStatusesForRegion$.mockReturnValue(
      of([
        {
          id: 'current_profile-1',
          uid: 'profile-1',
          profile: { uid: 'profile-1', nickname: 'Profile 1' },
          availability: 'available_now',
          visibility: 'public_discovery',
          destination: {
            kind: 'region',
            label: 'Rio de Janeiro',
            region: { uf: 'RJ', city: 'rio de janeiro' },
          },
          moderation: { state: 'active' },
          startsAt: Date.now() - 1_000,
          expiresAt: Date.now() + 60_000,
          destinationLabel: 'Rio de Janeiro',
          availabilityLabel: 'Disponível agora',
          expiresInLabel: 'Expira em até 1h',
          isActive: true,
        },
      ] as any)
    );
    intentStatusMock.watchCurrentStatus$.mockReturnValue(
      of({
        id: 'current_viewer',
        uid: 'viewer',
        profile: { uid: 'viewer', nickname: 'viewer' },
        availability: 'available_now',
        visibility: 'public_discovery',
        destination: {
          kind: 'region',
          label: 'Rio de Janeiro',
          region: { uf: 'RJ', city: 'rio de janeiro' },
        },
        moderation: { state: 'active' },
        startsAt: Date.now() - 1_000,
        expiresAt: Date.now() + 60_000,
        ageEligibilityValidUntil: Date.now() + 60_000,
        destinationLabel: 'Rio de Janeiro',
        availabilityLabel: 'Disponível agora',
        expiresInLabel: 'Expira em até 1h',
        isActive: true,
      } as any)
    );

    const facade = TestBed.inject(DiscoveryPublicProfilesFacade);
    const state = await firstValueFrom(facade.state$);

    expect(intentStatusMock.watchActiveStatusesForRegion$).toHaveBeenCalledWith(
      { uf: 'RJ', city: 'rio de janeiro' },
      expect.objectContaining({
        ownerUids: ['profile-1'],
      })
    );
    expect(state.profiles[0]).toMatchObject({
      uid: 'profile-1',
      intentAvailability: 'available_now',
      mutualAvailableNow: true,
    });
  });

  it('sobrepõe somente a localização pública dos perfis visíveis em tempo real', async () => {
    storeMock.select.mockReturnValue(
      of({
        ...emptyDiscoveryFeedSlice,
        items: [
          {
            uid: 'profile-1',
            nickname: 'Profile 1',
            latitude: null,
            longitude: null,
            geohash: null,
          },
        ],
        reachedEnd: true,
      } as any)
    );

    visibleLocationRepositoryMock.watchByUids$.mockReturnValue(
      of([
        {
          uid: 'profile-1',
          latitude: -22.93,
          longitude: -43.35,
          geohash: '75cm',
        },
      ])
    );

    const facade = TestBed.inject(DiscoveryPublicProfilesFacade);
    await firstValueFrom(facade.state$);

    expect(visibleLocationRepositoryMock.watchByUids$).toHaveBeenCalledWith([
      'profile-1',
    ]);
    expect(cardEnrichmentMock.buildCardsResult).toHaveBeenCalledWith(
      expect.objectContaining({
        profiles: [
          expect.objectContaining({
            uid: 'profile-1',
            latitude: -22.93,
            longitude: -43.35,
            geohash: '75cm',
          }),
        ],
      })
    );
  });
});
