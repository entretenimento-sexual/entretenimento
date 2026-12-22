import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, of, Subject } from 'rxjs';
import { vi } from 'vitest';

import { AccessControlService } from '@core/services/autentication/auth/access-control.service';
import { CacheService } from 'src/app/core/services/general/cache/cache.service';
import { PublicProfileReadBoundaryService } from 'src/app/core/services/discovery/public-profile-read-boundary.service';
import { DiscoveryPublicProfilesRepository } from './discovery-public-profiles.repository';

describe('DiscoveryPublicProfilesRepository / sessão e paginação pelo servidor', () => {
  const request = { viewerUid: 'user-a', mode: 'all' as const, pageSize: 24 };

  it('hidrata amigos em lote sem cache e omite perfis ocultos ou não solicitados', () => {
    const uid = new BehaviorSubject<string | null>('user-a');
    const cache = { get: vi.fn(), set: vi.fn() };
    const backend = { read$: vi.fn(() => of({ items: [
      { uid: 'friend', nickname: 'Amigo', viewerCompatibilityAllowed: true },
      { uid: 'hidden', nickname: 'Oculto', viewerCompatibilityAllowed: true, hideFromDiscovery: true },
      { uid: 'invisible', nickname: 'Oculto online', viewerCompatibilityAllowed: true, hideFromOnline: true },
      { uid: 'unrequested', nickname: 'Não solicitado', viewerCompatibilityAllowed: true },
    ] })) };
    TestBed.configureTestingModule({ providers: [
      DiscoveryPublicProfilesRepository,
      { provide: AccessControlService, useValue: { authUid$: uid.asObservable() } },
      { provide: CacheService, useValue: cache },
      { provide: PublicProfileReadBoundaryService, useValue: backend },
    ] });
    const repository = TestBed.inject(DiscoveryPublicProfilesRepository);
    const output: unknown[] = [];
    repository.readContextualFriends$(request, ['friend', 'hidden', 'invisible', 'friend', 'user-a']).subscribe(items => output.push(items.map(card => card.uid)));
    expect(backend.read$).toHaveBeenCalledExactlyOnceWith({ uids: ['friend', 'hidden', 'invisible'], mode: 'compatible' }, undefined, undefined);
    expect(output).toEqual([['friend']]);
    expect(cache.get).not.toHaveBeenCalled();
    expect(cache.set).not.toHaveBeenCalled();
    repository.readContextualFriends$(request, ['user-a', '', 'bad/uid']).subscribe();
    expect(backend.read$).toHaveBeenCalledTimes(1);
  });

  it('separa recomendações e visitados para os mesmos UIDs mesmo com resposta antiga', () => {
    const backend = { read$: vi.fn(() => of({ items: [
      { uid: 'denied', nickname: 'Visitado', viewerCompatibilityAllowed: false },
      { uid: 'unknown', nickname: 'Sem decisão' },
      { uid: 'ok', nickname: 'Permitido', viewerCompatibilityAllowed: true },
    ] })) };
    TestBed.configureTestingModule({ providers: [
      DiscoveryPublicProfilesRepository,
      { provide: AccessControlService, useValue: { authUid$: of(request.viewerUid) } },
      { provide: CacheService, useValue: {} },
      { provide: PublicProfileReadBoundaryService, useValue: backend },
    ] });
    const repo = TestBed.inject(DiscoveryPublicProfilesRepository);
    const uids = ['denied', 'unknown', 'ok'];
    const output: string[][] = [];
    repo.readContextualFriends$(request, uids).subscribe(items => output.push(items.map(card => card.uid)));
    repo.readContextualProfiles$(request, uids).subscribe(items => output.push(items.map(card => card.uid)));
    expect(backend.read$).toHaveBeenNthCalledWith(1, { uids, mode: 'compatible' }, undefined, undefined);
    expect(backend.read$).toHaveBeenNthCalledWith(2, { uids }, undefined, undefined);
    expect(output).toEqual([['ok'], uids]);
  });

  it('descarta hidratação de amigos após troca de sessão', () => {
    const uid = new BehaviorSubject<string | null>('user-a');
    const pending = new Subject<any>();
    const backend = { read$: vi.fn(() => pending.asObservable()) };
    TestBed.configureTestingModule({ providers: [
      DiscoveryPublicProfilesRepository,
      { provide: AccessControlService, useValue: { authUid$: uid.asObservable() } },
      { provide: CacheService, useValue: {} },
      { provide: PublicProfileReadBoundaryService, useValue: backend },
    ] });
    const repository = TestBed.inject(DiscoveryPublicProfilesRepository);
    const output: unknown[] = [];
    const sub = repository.readContextualFriends$(request, ['friend']).subscribe(items => output.push(items));
    expect(backend.read$).toHaveBeenCalledTimes(1);
    uid.next('user-b');
    pending.next({ items: [{ uid: 'friend', nickname: 'Amigo', viewerCompatibilityAllowed: true }] });
    expect(output).toEqual([]);
    repository.readContextualFriends$(request, ['friend']).subscribe();
    expect(backend.read$).toHaveBeenCalledTimes(1);
    sub.unsubscribe();
  });

  it('pesquisa por apelido na fronteira sem persistir e exclui o próprio perfil', () => {
    const uid = new BehaviorSubject<string | null>('user-a');
    const cache = { get: vi.fn(), set: vi.fn() };
    const backend = { read$: vi.fn(() => of({
      items: [{ uid: 'user-a', nickname: 'Ana' }, { uid: 'other', nickname: 'Anabel' }],
      nextCursor: null, reachedEnd: true, fetchedAt: 1,
    })) };
    TestBed.configureTestingModule({ providers: [
      DiscoveryPublicProfilesRepository,
      { provide: AccessControlService, useValue: { authUid$: uid.asObservable() } },
      { provide: CacheService, useValue: cache },
      { provide: PublicProfileReadBoundaryService, useValue: backend },
    ] });
    const repository = TestBed.inject(DiscoveryPublicProfilesRepository);
    const output: string[][] = [];
    repository.searchByNickname$('user-a', ' Ana ').subscribe(items => output.push(items.map(item => item.uid)));
    expect(backend.read$).toHaveBeenCalledWith({
      mode: 'all', pageSize: 24, filters: { nicknamePrefix: 'ana' },
    }, undefined, undefined);
    expect(output).toEqual([['other']]);
    expect(cache.get).not.toHaveBeenCalled();
    expect(cache.set).not.toHaveBeenCalled();
    uid.next('user-b');
    repository.searchByNickname$('user-a', 'Ana').subscribe();
    expect(backend.read$).toHaveBeenCalledTimes(1);
  });

  it('não compartilha busca anterior à invalidação com a aba reativada', () => {
    const pending = new Subject<any>();
    const backend = { read$: vi.fn().mockReturnValueOnce(pending).mockReturnValue(of({ items: [] })) };
    TestBed.configureTestingModule({ providers: [
      DiscoveryPublicProfilesRepository,
      { provide: AccessControlService, useValue: { authUid$: of('user-a') } },
      { provide: CacheService, useValue: { deleteByPrefix$: () => of(void 0) } },
      { provide: PublicProfileReadBoundaryService, useValue: backend },
    ] });
    const repository = TestBed.inject(DiscoveryPublicProfilesRepository);
    const results: unknown[] = [];
    const lookup = repository.searchByNickname$('user-a', 'Ana');
    lookup.subscribe(items => results.push(items));
    repository.invalidateViewerCache$('user-a').subscribe();
    expect(pending.observed).toBe(false);
    lookup.subscribe(items => results.push(items));
    expect(backend.read$.mock.calls.map(args => args[2])).toEqual([undefined, 1]);
    expect(results).toEqual([[]]);
  });

  it.each([null, { uid: 'last', updatedAtMs: 1700000000000 }])(
    'consulta somente o servidor sem persistir a página com cursor %j', cursor => {
      const uid = new BehaviorSubject<string | null>('user-a');
      const cache = {
        get: vi.fn(() => of({ items: [{ uid: 'old-card' }], nextCursor: null, reachedEnd: true, fetchedAt: 1 })),
        set: vi.fn(),
        deleteByPrefix$: vi.fn(() => of(void 0)),
      };
      const backend = {
        read$: vi.fn(() => of({
          items: [{ uid: 'one', nickname: 'One' }, { uid: 'two', nickname: 'Two' }],
          suggestedOrder: ['two', 'unknown', 'one'],
          nextCursor: null, reachedEnd: true, fetchedAt: 2,
        })),
      };
      TestBed.configureTestingModule({ providers: [
        DiscoveryPublicProfilesRepository,
        { provide: AccessControlService, useValue: { authUid$: uid.asObservable() } },
        { provide: CacheService, useValue: cache },
        { provide: PublicProfileReadBoundaryService, useValue: backend },
      ] });
      const repository = TestBed.inject(DiscoveryPublicProfilesRepository);
      const output: any[] = [];
      repository.loadPage$(request, cursor).subscribe((page) => output.push(page));
      expect(cache.get).not.toHaveBeenCalled();
      expect(output).toHaveLength(1);
      expect(output[0].source).toBe('server');
      expect(output[0].suggestedOrder).toEqual(['two', 'one']);
      expect(cache.set).not.toHaveBeenCalled();
      expect(backend.read$).toHaveBeenCalledExactlyOnceWith(
        { mode: 'all', pageSize: 24, cursor, suggestByIntimateInterests: true },
        undefined, undefined
      );

      repository.invalidateViewerCache$('user-a').subscribe();
      expect(cache.deleteByPrefix$).toHaveBeenCalledWith(
        expect.stringContaining('viewer=user-a|')
      );
    }
  );

  it('isola leituras após invalidação e impede resposta antiga de repovoar o cache', () => {
    const uid = new BehaviorSubject<string | null>('user-a');
    const oldRead = new Subject<any>();
    const newRead = new Subject<any>();
    const cache = { get: vi.fn(() => of(null)), set: vi.fn(), deleteByPrefix$: vi.fn(() => of(void 0)) };
    const backend = { read$: vi.fn()
      .mockReturnValueOnce(oldRead.asObservable())
      .mockReturnValue(newRead.asObservable()) };
    TestBed.configureTestingModule({ providers: [
      DiscoveryPublicProfilesRepository,
      { provide: AccessControlService, useValue: { authUid$: uid.asObservable() } },
      { provide: CacheService, useValue: cache },
      { provide: PublicProfileReadBoundaryService, useValue: backend },
    ] });
    const repository = TestBed.inject(DiscoveryPublicProfilesRepository);
    const oldOutput: unknown[] = [], newOutput: string[][] = [];
    const oldSub = repository.loadPage$(request).subscribe(page => oldOutput.push(page));
    repository.invalidateViewerCache$('user-a').subscribe();
    const newSub = repository.loadPage$(request).subscribe(page => newOutput.push(page.items.map(item => item.uid)));
    expect(backend.read$.mock.calls.map(args => args[2])).toEqual([undefined, 1]);
    oldRead.next({ items: [{ uid: 'revoked', nickname: 'Revoked' }], nextCursor: null, reachedEnd: true, fetchedAt: 1 });
    expect(oldOutput).toEqual([]);
    expect(cache.set).not.toHaveBeenCalled();
    newRead.next({ items: [{ uid: 'allowed', nickname: 'Allowed' }], nextCursor: null, reachedEnd: true, fetchedAt: 2 });
    expect(newOutput).toEqual([['allowed']]);
    expect(cache.get).not.toHaveBeenCalled();
    expect(cache.set).not.toHaveBeenCalled();
    oldSub.unsubscribe();
    newSub.unsubscribe();
  });

  it('não consulta cache nem servidor para UID diferente da sessão', () => {
    const uid = new BehaviorSubject<string | null>('user-b');
    const cache = { get: vi.fn(() => of(null)), set: vi.fn() };
    const backend = { read$: vi.fn(() => of({ items: [], nextCursor: null, reachedEnd: true, fetchedAt: 1 })) };
    TestBed.configureTestingModule({ providers: [
      DiscoveryPublicProfilesRepository,
      { provide: AccessControlService, useValue: { authUid$: uid.asObservable() } },
      { provide: CacheService, useValue: cache },
      { provide: PublicProfileReadBoundaryService, useValue: backend },
    ] });
    const output: unknown[] = [];
    TestBed.inject(DiscoveryPublicProfilesRepository).loadPage$(request).subscribe(x => output.push(x));
    expect(output).toEqual([]);
    expect(cache.get).not.toHaveBeenCalled();
    expect(cache.set).not.toHaveBeenCalled();
    expect(backend.read$).not.toHaveBeenCalled();
  });

  it('descarta resposta tardia do backend e não ressuscita cache após troca de UID', () => {
    const uid = new BehaviorSubject<string | null>('user-a');
    const pending = new Subject<{ items: never[]; nextCursor: null; reachedEnd: boolean; fetchedAt: number }>();
    const cache = { get: vi.fn(() => of(null)), set: vi.fn() };
    const backend = { read$: vi.fn(() => pending.asObservable()) };
    TestBed.configureTestingModule({ providers: [
      DiscoveryPublicProfilesRepository,
      { provide: AccessControlService, useValue: { authUid$: uid.asObservable() } },
      { provide: CacheService, useValue: cache },
      { provide: PublicProfileReadBoundaryService, useValue: backend },
    ] });
    const output: unknown[] = [];
    const sub = TestBed.inject(DiscoveryPublicProfilesRepository).loadPage$(request).subscribe(x => output.push(x));
    expect(backend.read$).toHaveBeenCalledTimes(1);
    uid.next('user-b');
    pending.next({ items: [], nextCursor: null, reachedEnd: true, fetchedAt: 1 });
    expect(output).toEqual([]);
    expect(cache.set).not.toHaveBeenCalled();
    sub.unsubscribe();
  });
});
