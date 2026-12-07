import { Observable, of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import type { IUserDados } from '@core/interfaces/iuser-dados';
import type { DocumentSnapshot } from '@angular/fire/firestore';
import { UsersReadRepository } from './users-read.repository';
import { UserRepositoryService } from './user-repository.service';

function user(uid: string): IUserDados {
  return {
    uid,
    email: uid + '@example.test',
    nickname: uid,
    role: 'basic',
    isSubscriber: false,
  } as IUserDados;
}

function harness() {
  const auth = {
    currentAuthUser: { uid: 'user-a' } as { uid: string } | null,
    isTerminatingSnapshot: false,
  };
  const once$ = new Subject<IUserDados | null>();
  const watch$ = new Subject<IUserDados | null>();
  const cache = {
    getCachedUser$: vi.fn(() => of(undefined)),
    upsertUser: vi.fn(),
  };
  const read = {
    getUserOnce$: vi.fn(() => once$.asObservable()),
    watchUser$: vi.fn(() => watch$.asObservable()),
  };
  const store = { select: vi.fn(() => of(null)) };
  const errors = { handleFirestoreErrorAndReturnNull: vi.fn(() => of(null)) };
  const repo = new UserRepositoryService(
    {} as never,
    store as never,
    errors as never,
    read as never,
    cache as never,
    auth as never
  );
  return { repo, auth, once$, watch$, cache, store };
}

describe('UserRepositoryService - cache privado vinculado à sessão', () => {
  it('não repovoa cache com resultado one-shot de A após troca para B', () => {
    const h = harness();
    const sub = h.repo.getUser$('user-a').subscribe();

    h.auth.currentAuthUser = { uid: 'user-b' };
    h.once$.next(user('user-a'));

    expect(h.cache.upsertUser).not.toHaveBeenCalled();
    sub.unsubscribe();
  });

  it('não repovoa cache com snapshot realtime antigo após logout', () => {
    const h = harness();
    const sub = h.repo.watchUser$('user-a').subscribe();

    h.auth.isTerminatingSnapshot = true;
    h.watch$.next(user('user-a'));

    expect(h.cache.upsertUser).not.toHaveBeenCalled();
    sub.unsubscribe();
  });

  it('mantém o cache de leitura privada quando o UID ainda é o mesmo', () => {
    const h = harness();
    const sub = h.repo.getUser$('user-a').subscribe();
    h.once$.next(user('user-a'));

    expect(h.cache.upsertUser).toHaveBeenCalledOnce();
    expect(h.cache.upsertUser).toHaveBeenCalledWith(expect.objectContaining({ uid: 'user-a' }));
    sub.unsubscribe();
  });

  it('não escreve documento com UID divergente mesmo em sessão válida', () => {
    const h = harness();
    const sub = h.repo.watchUser$('user-a').subscribe();
    h.watch$.next(user('user-b'));
    expect(h.cache.upsertUser).not.toHaveBeenCalled();
    sub.unsubscribe();
  });
});

describe('Verificação de ausência do perfil privado', () => {
  it('ignora ausência em cache e propaga falhas, aceitando ausência confirmada pelo servidor', () => {
    const repo = new UsersReadRepository({} as never, {} as never, {} as never);
    const snapshots = new Subject<DocumentSnapshot<IUserDados>>();
    vi.spyOn(repo as unknown as { watchUserSnapshots$: () => typeof snapshots }, 'watchUserSnapshots$')
      .mockReturnValue(snapshots);
    const values: Array<IUserDados | null> = [];
    const error = vi.fn();
    repo.watchUser$('user-a', true).subscribe({ next: (value) => values.push(value), error });
    const missing = (fromCache: boolean, hasPendingWrites = false) => ({
      exists: () => false,
      data: () => undefined,
      metadata: { fromCache, hasPendingWrites },
    }) as unknown as DocumentSnapshot<IUserDados>;

    snapshots.next(missing(true));
    snapshots.next(missing(false, true));
    expect(values).toEqual([]);
    snapshots.next(missing(false));
    expect(values).toEqual([null]);

    const offline = new Error('Firestore indisponível');
    snapshots.error(offline);
    expect(error).toHaveBeenCalledWith(offline);
    expect(values).toEqual([null]);
  });
});

describe('UsersReadRepository - compartilhamento de snapshots privados', () => {
  it('compartilha hidratação e ausência, libera no último consumidor e reutiliza na remontagem', () => {
    const repo = new UsersReadRepository({} as never, {} as never, {} as never);
    const cache = (repo as unknown as { userWatchCache: Map<string, unknown> }).userWatchCache;
    const snapshots = new Subject<DocumentSnapshot<IUserDados>>();
    const close = vi.fn();
    const load = vi.spyOn(repo as unknown as {
      createUserSnapshotSource$: (uid: string) => Observable<DocumentSnapshot<IUserDados>>;
    }, 'createUserSnapshotSource$').mockImplementation(() =>
      new Observable(sink => {
        const sub = snapshots.subscribe(sink);
        return () => { close(); sub.unsubscribe(); };
      })
    );
    const profile$ = repo.watchUser$('user-a', true);
    const absent$ = repo.watchUserDocDeleted$('user-a');
    expect(cache.size).toBe(0);
    const profiles: Array<IUserDados | null> = [];
    const absent: boolean[] = [];
    const a = profile$.subscribe(value => profiles.push(value));
    const b = absent$.subscribe(value => absent.push(value));
    expect(load).toHaveBeenCalledTimes(1);
    expect(cache.size).toBe(1);
    snapshots.next({
      exists: () => true, data: () => user('user-a'),
      metadata: { fromCache: false, hasPendingWrites: false },
    } as unknown as DocumentSnapshot<IUserDados>);
    snapshots.next({
      exists: () => false, data: () => undefined,
      metadata: { fromCache: false, hasPendingWrites: false },
    } as unknown as DocumentSnapshot<IUserDados>);
    expect(profiles).toEqual([user('user-a'), null]);
    expect(absent).toEqual([false, true]);
    a.unsubscribe();
    expect(close).not.toHaveBeenCalled();
    b.unsubscribe();
    expect(close).toHaveBeenCalledOnce();
    expect(cache.size).toBe(0);

    const c = absent$.subscribe();
    const d = repo.watchUser$('user-a', true).subscribe();
    expect(load).toHaveBeenCalledTimes(2);
    expect(cache.size).toBe(1);
    c.unsubscribe();
    d.unsubscribe();
    expect(close).toHaveBeenCalledTimes(2);
    expect(cache.size).toBe(0);
  });

  it('isola documentos distintos e libera a chave após erro', () => {
    const report = vi.fn();
    const repo = new UsersReadRepository({} as never, {} as never, { report } as never);
    const sources = new Map(['user-a', 'user-b'].map(uid =>
      [uid, new Subject<DocumentSnapshot<IUserDados>>()] as const));
    const load = vi.spyOn(repo as unknown as {
      createUserSnapshotSource$: (uid: string) => Observable<DocumentSnapshot<IUserDados>>;
    }, 'createUserSnapshotSource$').mockImplementation(uid => sources.get(uid)!);
    const a = repo.watchUserDocDeleted$('user-a').subscribe();
    const b = repo.watchUserDocDeleted$('user-b').subscribe();
    expect(load.mock.calls).toEqual([['user-a'], ['user-b']]);
    const failure = new Error('permission-denied');
    sources.get('user-a')!.error(failure);
    expect(report).toHaveBeenCalledWith(failure, {
      context: 'UsersReadRepository.watchUserDocDeleted$',
    });
    expect(a.closed).toBe(true);
    expect(b.closed).toBe(false);
    sources.set('user-a', new Subject<DocumentSnapshot<IUserDados>>());
    const renewed = repo.watchUserDocDeleted$('user-a').subscribe();
    expect(load.mock.calls).toEqual([['user-a'], ['user-b'], ['user-a']]);
    renewed.unsubscribe();
    b.unsubscribe();
  });
});
