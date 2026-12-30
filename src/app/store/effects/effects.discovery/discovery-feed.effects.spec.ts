import { TestBed } from '@angular/core/testing';
import { Actions, provideEffects } from '@ngrx/effects';
import { Store, provideStore } from '@ngrx/store';
import { BehaviorSubject, Subject } from 'rxjs';
import { vi } from 'vitest';

import { AccessControlService } from '@core/services/autentication/auth/access-control.service';
import { GlobalErrorHandlerService } from 'src/app/core/services/error-handler/global-error-handler.service';
import { DiscoveryPublicProfilesRepository } from 'src/app/dashboard/discovery/data-access/discovery-public-profiles.repository';
import { buildDiscoveryFeedQueryKey, type DiscoveryFeedPage } from 'src/app/dashboard/discovery/models/discovery-feed-page.model';
import { discoveryFeedReducer } from '../../reducers/reducers.discovery/discovery-feed.reducer';
import type { DiscoveryFeedState } from '../../states/states.discovery/discovery-feed.state';
import * as D from '../../actions/actions.discovery/discovery-feed.actions';
import { DiscoveryFeedEffects } from './discovery-feed.effects';

describe('DiscoveryFeedEffects / isolamento por viewerUid', () => {
  const request = { viewerUid: 'user-a', mode: 'all' as const, pageSize: 24 };

  it('R4.27 atravessa um lote vazio, retoma o cursor após erro e limita leituras', () => {
    const handleError = vi.fn();
    const replies = Array.from({ length: 6 }, () => new Subject<DiscoveryFeedPage>());
    let index = 0;
    const repository = { loadPage$: vi.fn(() => replies[index++].asObservable()) };
    const uid = new BehaviorSubject<string | null>(request.viewerUid);
    TestBed.configureTestingModule({
      providers: [
        provideStore({ discoveryFeeds: discoveryFeedReducer }),
        provideEffects(DiscoveryFeedEffects),
        { provide: DiscoveryPublicProfilesRepository, useValue: repository },
        { provide: AccessControlService, useValue: { authUid$: uid.asObservable() } },
        { provide: GlobalErrorHandlerService, useValue: { handleError } },
      ],
    });
    const store = TestBed.inject(Store<{ discoveryFeeds: DiscoveryFeedState }>);
    const slice = store.selectSignal(state => state.discoveryFeeds.byQuery[buildDiscoveryFeedQueryKey(request)]!);
    const first = { uid: 'a', nickname: 'A', updatedAt: 20 };
    const cursor = (n: number) => ({ uid: 'p' + n, updatedAtMs: 20 - n });
    const empty = (n: number): DiscoveryFeedPage => ({
      items: [], nextCursor: cursor(n), reachedEnd: false, source: 'server', fetchedAt: n,
    });
    store.dispatch(D.loadDiscoveryPageSuccess({ request, append: false, page: { ...empty(1), items: [first] } }));
    const more = () => store.dispatch(D.loadDiscoveryNextPage({ request }));
    const answer = (i: number, page: DiscoveryFeedPage) => {
      replies[i].next(page);
      replies[i].complete();
    };
    more();
    answer(0, empty(2));
    more();
    expect(repository.loadPage$).toHaveBeenCalledTimes(2);
    expect(repository.loadPage$).toHaveBeenLastCalledWith(request, cursor(2));
    replies[1].error(new Error('indisponível'));
    expect(handleError).toHaveBeenCalledTimes(1);
    expect(slice().items).toEqual([first]);
    expect(slice().retryMore).toBe(true);
    expect(slice().loadingMore).toBe(false);
    more();
    expect(repository.loadPage$).toHaveBeenLastCalledWith(request, cursor(2));
    answer(2, empty(3));
    answer(3, empty(4));
    expect(repository.loadPage$).toHaveBeenCalledTimes(4);
    expect(slice().nextCursor).toEqual(cursor(4));
    expect(slice().loadingMore).toBe(false);
    more();
    answer(4, empty(4));
    expect(handleError).toHaveBeenCalledTimes(2);
    expect(repository.loadPage$).toHaveBeenCalledTimes(5);
    more();
    const second = { uid: 'b', nickname: 'B', updatedAt: 10 };
    answer(5, { ...empty(5), items: [second], nextCursor: null, reachedEnd: true });
    expect(slice().items).toEqual([first, second]);
    expect(slice().error).toBeNull();
    expect(slice().retryMore).toBe(false);
  });

  it('R4.26 admite a próxima página uma vez com Store real e encerra no último cursor', () => {
    const response = new Subject<DiscoveryFeedPage>();
    const repository = { loadPage$: vi.fn(() => response.asObservable()) };
    const uid = new BehaviorSubject<string | null>('other');
    TestBed.configureTestingModule({
      providers: [
        provideStore({ discoveryFeeds: discoveryFeedReducer }),
        provideEffects(DiscoveryFeedEffects),
        { provide: DiscoveryPublicProfilesRepository, useValue: repository },
        { provide: AccessControlService, useValue: { authUid$: uid.asObservable() } },
        { provide: GlobalErrorHandlerService, useValue: { handleError: vi.fn() } },
      ],
    });
    const store = TestBed.inject(Store<{ discoveryFeeds: DiscoveryFeedState }>);
    const slice = store.selectSignal(state => state.discoveryFeeds.byQuery[buildDiscoveryFeedQueryKey(request)]!);
    const first = { uid: 'a', nickname: 'A', updatedAt: 20 };
    const cursor = { uid: 'a', updatedAtMs: 20 };
    store.dispatch(D.loadDiscoveryPageSuccess({ request, append: false,
      page: { items: [first], nextCursor: cursor, reachedEnd: false, source: 'server', fetchedAt: 1 },
    }));
    const more = () => store.dispatch(D.loadDiscoveryNextPage({ request }));
    more();
    expect(repository.loadPage$).not.toHaveBeenCalled();
    expect(slice().loadingMore).toBe(false);
    uid.next(request.viewerUid);
    more();
    more();
    expect(repository.loadPage$).toHaveBeenCalledTimes(1);
    expect(repository.loadPage$).toHaveBeenCalledWith(request, cursor);
    expect(slice().loadingMore).toBe(true);
    const updated = { ...first, nickname: 'A2' };
    const second = { uid: 'b', nickname: 'B', updatedAt: 10 };
    response.next({ items: [updated, second], nextCursor: null, reachedEnd: true,
      source: 'server', fetchedAt: 2 });
    response.complete();
    expect(slice().items).toEqual([updated, second]);
    expect(slice().loadingMore).toBe(false);
    more();
    expect(repository.loadPage$).toHaveBeenCalledTimes(1);
    expect(slice().loadingMore).toBe(false);
  });

  it('invalidação da descoberta impede retorno atrasado do servidor', () => {
    const actions = new Subject<any>();
    const uid = new BehaviorSubject<string | null>('user-a');
    const response = new Subject<any>();
    const repository = { loadPage$: vi.fn(() => response.asObservable()) };
    TestBed.configureTestingModule({
      providers: [
        DiscoveryFeedEffects,
        { provide: Actions, useValue: new Actions(actions) },
        { provide: Store, useValue: { select: vi.fn() } },
        { provide: DiscoveryPublicProfilesRepository, useValue: repository },
        { provide: AccessControlService, useValue: { authUid$: uid.asObservable() } },
        { provide: GlobalErrorHandlerService, useValue: { handleError: vi.fn() } },
      ],
    });
    const effects = TestBed.inject(DiscoveryFeedEffects);
    const emitted: any[] = [];
    const sub = effects.loadFirstOrRefresh$.subscribe((value) => emitted.push(value));

    actions.next(D.loadDiscoveryFirstPage({ request }));
    expect(repository.loadPage$).toHaveBeenCalledWith(request, null);
    actions.next(D.clearDiscoveryFeeds());
    expect(response.observers).toHaveLength(0);
    response.next({ items: [{ uid: 'old' }], source: 'server', reachedEnd: true, nextCursor: null, fetchedAt: 1 });
    expect(emitted).toEqual([]);
    sub.unsubscribe();
  });

  it('cancela retorno de primeira página após mudança de conta', () => {
    const actions = new Subject<ReturnType<typeof D.loadDiscoveryFirstPage>>();
    const uid = new BehaviorSubject<string | null>('user-a');
    const response = new Subject<any>();
    const repository = { loadPage$: vi.fn(() => response.asObservable()) };
    TestBed.configureTestingModule({
      providers: [
        DiscoveryFeedEffects,
        { provide: Actions, useValue: new Actions(actions) },
        { provide: Store, useValue: { select: vi.fn() } },
        { provide: DiscoveryPublicProfilesRepository, useValue: repository },
        { provide: AccessControlService, useValue: { authUid$: uid.asObservable() } },
        { provide: GlobalErrorHandlerService, useValue: { handleError: vi.fn() } },
      ],
    });
    const effects = TestBed.inject(DiscoveryFeedEffects);
    const output: unknown[] = [];
    const sub = effects.loadFirstOrRefresh$.subscribe(value => output.push(value));

    actions.next(D.loadDiscoveryFirstPage({ request }));
    expect(repository.loadPage$).toHaveBeenCalledTimes(1);
    uid.next('user-b');
    response.next({ items: [], nextCursor: null, reachedEnd: true, source: 'server', fetchedAt: 1 });
    expect(output).toEqual([]);

    actions.next(D.loadDiscoveryFirstPage({ request }));
    expect(repository.loadPage$).toHaveBeenCalledTimes(1);
    sub.unsubscribe();
  });

  it('rejeita paginação iniciada por outra identidade', () => {
    const actions = new Subject<ReturnType<typeof D.loadDiscoveryNextPage>>();
    const uid = new BehaviorSubject<string | null>('user-b');
    const repository = { loadPage$: vi.fn() };
    const slice = {
      loadingInitial: false, loadingMore: false, refreshing: false,
      reachedEnd: false, nextCursor: { uid: 'cursor', updatedAtMs: 1 },
    };
    TestBed.configureTestingModule({
      providers: [
        DiscoveryFeedEffects,
        { provide: Actions, useValue: new Actions(actions) },
        { provide: Store, useValue: { select: vi.fn(() => new BehaviorSubject(slice)) } },
        { provide: DiscoveryPublicProfilesRepository, useValue: repository },
        { provide: AccessControlService, useValue: { authUid$: uid.asObservable() } },
        { provide: GlobalErrorHandlerService, useValue: { handleError: vi.fn() } },
      ],
    });
    const effects = TestBed.inject(DiscoveryFeedEffects);
    const sub = effects.loadNext$.subscribe();
    actions.next(D.loadDiscoveryNextPage({ request }));
    expect(repository.loadPage$).not.toHaveBeenCalled();
    sub.unsubscribe();
  });
});
