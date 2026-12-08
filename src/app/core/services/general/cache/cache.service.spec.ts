import { TestBed } from '@angular/core/testing';
import { firstValueFrom, Observable, of, Subject } from 'rxjs';
import { afterEach, vi } from 'vitest';

import { GlobalErrorHandlerService } from '../../error-handler/global-error-handler.service';
import { PrivacyDebugLoggerService } from '../../privacy/privacy-debug-logger.service';
import {
  CachePersistentEnvelope,
  CachePersistenceService,
} from './cache-persistence.service';
import {
  CACHE_MEMORY_MAX_ENTRIES,
  CacheService,
} from './cache.service';

describe('CacheService', () => {
  let service: CacheService;

  const getPersistentEntry = vi.fn(
    (): Observable<CachePersistentEnvelope<unknown> | null> => of(null)
  );
  const setPersistentEntry = vi.fn(() => of(void 0));
  const deletePersistent = vi.fn(() => of(void 0));
  const deletePersistentMany = vi.fn(() => of(0));
  const deletePersistentByPrefix = vi.fn(() => of(0));
  const purgeSensitiveSessionEntries = vi.fn(() => of(void 0));
  const handleError = vi.fn();
  const log = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();

    TestBed.configureTestingModule({
      providers: [
        {
          provide: CACHE_MEMORY_MAX_ENTRIES,
          useValue: 3,
        },
        {
          provide: CachePersistenceService,
          useValue: {
            getPersistentEntry,
            setPersistentEntry,
            deletePersistent,
            deletePersistentMany,
            deletePersistentByPrefix,
            purgeSensitiveSessionEntries,
          },
        },
        {
          provide: GlobalErrorHandlerService,
          useValue: {
            handleError,
          },
        },
        {
          provide: PrivacyDebugLoggerService,
          useValue: {
            canLog: () => false,
            log,
          },
        },
      ],
    });

    // A inicialização deve remover resíduos do espelho legado.
    localStorage.setItem('currentUser', JSON.stringify({ uid: 'legacy-user', email: 'private@example.test' }));
    localStorage.setItem('currentUserUid', JSON.stringify('legacy-user'));
    service = TestBed.inject(CacheService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('invalida apenas as páginas de um viewer em memória e persistência', async () => {
    const prefix = 'discovery:public_profiles:uids:v3|viewer=viewer-1|';
    service.set(prefix + 'mode=all|cursor=first', { uid: 'a' }, 10_000, { persist: false });
    service.set(prefix + 'mode=compatible|cursor=next', { uid: 'b' }, 10_000, { persist: false });
    service.set('unrelated:other-viewer', { uid: 'c' }, 10_000, { persist: false });

    await firstValueFrom(service.deleteByPrefix$(prefix));

    expect(deletePersistentByPrefix).toHaveBeenCalledWith(prefix);
    expect(service.has(prefix + 'mode=all|cursor=first')).toBe(false);
    expect(service.has(prefix + 'mode=compatible|cursor=next')).toBe(false);
    expect(service.has('unrelated:other-viewer')).toBe(true);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('remove resíduos legados e não reidrata identidade do LocalStorage nem IndexedDB', async () => {
    expect(localStorage.getItem('currentUser')).toBeNull();
    expect(localStorage.getItem('currentUserUid')).toBeNull();

    // Uma aba antiga pode ainda escrever no LocalStorage: jamais consumir.
    localStorage.setItem('currentUser', JSON.stringify({ uid: 'legacy-user' }));
    localStorage.setItem('currentUserUid', JSON.stringify('legacy-user'));
    expect(service.getSync('currentUser')).toBeNull();
    expect(service.getSync('currentUserUid')).toBeNull();
    await expect(firstValueFrom(service.get('currentUser'))).resolves.toBeNull();
    await expect(firstValueFrom(service.get('currentUserUid'))).resolves.toBeNull();
    expect(getPersistentEntry).not.toHaveBeenCalled();
    await firstValueFrom(service.clearSensitiveSessionCache$());
    expect(localStorage.getItem('currentUser')).toBeNull();
    expect(localStorage.getItem('currentUserUid')).toBeNull();
    expect(purgeSensitiveSessionEntries).toHaveBeenCalledWith(
      expect.arrayContaining(['currentUser', 'currentUserUid']), expect.any(Array)
    );
  });

  it('mantém snapshots runtime em memória mesmo quando o chamador pede persistência', async () => {
    const initial = { uid: 'user-a', email: 'private@example.test' };
    const updated = { ...initial, nickname: 'updated' };
    service.set('currentUser', initial, undefined, { persist: true });
    service.set('currentUserUid', 'user-a', undefined, { persist: true });
    service.update('currentUser', updated, undefined, { persist: true });
    service.update('currentUserUid', 'user-b', undefined, { persist: true });
    expect(service.getSync('currentUser')).toEqual(updated);
    await expect(firstValueFrom(service.get('currentUserUid'))).resolves.toBe('user-b');
    expect(localStorage.getItem('currentUser')).toBeNull();
    expect(localStorage.getItem('currentUserUid')).toBeNull();
    expect(setPersistentEntry).not.toHaveBeenCalled();
  });

  it.each(['user:user-1', 'preferences:user-1'])(
    'mantém %s em memória e ignora valores legados em IndexedDB', async (key) => {
      // Ausência de cache runtime não pode chamar o adaptador persistente.
      await expect(firstValueFrom(service.get(key))).resolves.toBeNull();
      expect(getPersistentEntry).not.toHaveBeenCalled();

      service.set(key, { privateValue: 'initial' }, 60_000, { persist: true });
      service.update(key, { privateValue: 'updated' }, 60_000, { persist: true });
      expect(setPersistentEntry).not.toHaveBeenCalled();
      await expect(firstValueFrom(service.get(key))).resolves.toEqual({ privateValue: 'updated' });

      await firstValueFrom(service.clearSensitiveSessionCache$());
      expect(purgeSensitiveSessionEntries).toHaveBeenCalledWith(
        expect.any(Array), expect.arrayContaining(['user:', 'preferences:'])
      );
      await expect(firstValueFrom(service.get(key))).resolves.toBeNull();
      expect(getPersistentEntry).not.toHaveBeenCalled();
    }
  );

  it('retorna null quando memória e IndexedDB não possuem a chave', async () => {
    await expect(
      firstValueFrom(service.get('cache:missing'))
    ).resolves.toBeNull();

    expect(getPersistentEntry).toHaveBeenCalledWith('cache:missing');
    expect(service.metricsSnapshot().misses).toBe(1);
  });

  it('não retém leituras sem assinatura', () => {
    const reads = (service as unknown as { inFlightGets: Map<string, unknown> }).inFlightGets;
    for (let index = 0; index < 1_000; index += 1) {
      service.get(`cache:unused:${index}`);
    }
    expect(reads.size).toBe(0);
    expect(getPersistentEntry).not.toHaveBeenCalled();
    expect(service.metricsSnapshot().misses).toBe(0);
  });

  it('compartilha leitura ativa e não reutiliza replay após delete', async () => {
    const pending$ = new Subject<CachePersistentEnvelope<string> | null>();
    getPersistentEntry.mockReturnValueOnce(pending$);
    const retained$ = service.get<string>('cache:shared');
    const first = firstValueFrom(retained$);
    const second = firstValueFrom(service.get<string>('cache:shared'));
    expect(getPersistentEntry).toHaveBeenCalledTimes(1);
    pending$.next({
      schemaVersion: 2, value: 'old', createdAt: 100, updatedAt: 100,
      expiresAt: null, writeVersion: 1,
    });
    pending$.complete();
    await expect(first).resolves.toBe('old');
    await expect(second).resolves.toBe('old');
    service.delete('cache:shared');
    await expect(firstValueFrom(retained$)).resolves.toBeNull();
    expect(getPersistentEntry).toHaveBeenCalledTimes(2);
  });

  it('resolve hits na assinatura e descarta Observable da geração anterior', async () => {
    service.set('currentUser', 'old', undefined, { persist: false });
    const retained$ = service.get<string>('currentUser');
    service.set('currentUser', 'updated', undefined, { persist: false });
    await expect(firstValueFrom(retained$)).resolves.toBe('updated');
    await firstValueFrom(service.clearSensitiveSessionCache$());
    service.set('currentUser', 'new-session', undefined, { persist: false });
    await expect(firstValueFrom(retained$)).resolves.toBeNull();
    await expect(firstValueFrom(service.get('currentUser'))).resolves.toBe('new-session');
  });

  it('não entrega leitura pendente da geração anterior após reset', async () => {
    const pending$ = new Subject<CachePersistentEnvelope<string> | null>();
    getPersistentEntry.mockReturnValueOnce(pending$);
    const oldRead = firstValueFrom(service.get<string>('cache:pending'));
    await firstValueFrom(service.clearSensitiveSessionCache$());
    service.set('cache:pending', 'new', undefined, { persist: false });
    pending$.next({
      schemaVersion: 2, value: 'old', createdAt: 100, updatedAt: 100,
      expiresAt: null, writeVersion: 1,
    });
    pending$.complete();
    await expect(oldRead).resolves.toBeNull();
    expect(service.getSync('cache:pending')).toBe('new');
  });

  it('invalida leituras pendentes por prefixo sem afetar outras chaves', async () => {
    const stale$ = new Subject<CachePersistentEnvelope<string> | null>();
    const other$ = new Subject<CachePersistentEnvelope<string> | null>();
    getPersistentEntry.mockReturnValueOnce(stale$).mockReturnValueOnce(other$);
    const stale = firstValueFrom(service.get<string>('cache:prefix:pending'));
    const other = firstValueFrom(service.get<string>('cache:other'));
    await firstValueFrom(service.deleteByPrefix$('cache:prefix:'));
    const entry: CachePersistentEnvelope<string> = {
      schemaVersion: 2, value: 'value', createdAt: 100, updatedAt: 100,
      expiresAt: null, writeVersion: 1,
    };
    stale$.next(entry);
    other$.next(entry);
    stale$.complete();
    other$.complete();
    await expect(stale).resolves.toBeNull();
    await expect(other).resolves.toBe('value');
    expect(service.getSync('cache:prefix:pending')).toBeNull();
    expect(service.getSync('cache:other')).toBe('value');
  });

  it('libera referências ao cancelar ou falhar uma leitura', async () => {
    const pending$ = new Subject<CachePersistentEnvelope<string> | null>();
    const failed$ = new Subject<CachePersistentEnvelope<string> | null>();
    getPersistentEntry.mockReturnValueOnce(pending$).mockReturnValueOnce(failed$);
    const reads = (service as unknown as { inFlightGets: Map<string, unknown> }).inFlightGets;
    const subscription = service.get('cache:cleanup').subscribe();
    expect(reads.size).toBe(1);
    subscription.unsubscribe();
    expect(reads.size).toBe(0);
    const result = firstValueFrom(service.get('cache:cleanup'));
    failed$.error(new Error('read failed'));
    await expect(result).resolves.toBeNull();
    expect(reads.size).toBe(0);
    await expect(firstValueFrom(service.get('cache:cleanup'))).resolves.toBeNull();
    expect(getPersistentEntry).toHaveBeenCalledTimes(3);
  });

  it('persiste a expiração absoluta calculada pelo TTL explícito', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000);

    service.set('profile:user-1', { nickname: 'perfil' }, 5_000);

    expect(setPersistentEntry).toHaveBeenCalledWith(
      'profile:user-1',
      { nickname: 'perfil' },
      6_000
    );
  });

  it('aplica política de busca somente quando TTL e persistência são omitidos', () => {
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_000);

    service.set('search:user-1:term', ['user-2']);

    expect(setPersistentEntry).not.toHaveBeenCalled();
    expect(service.has('search:user-1:term')).toBe(true);

    nowSpy.mockReturnValue(301_001);
    expect(service.has('search:user-1:term')).toBe(false);
  });

  it('reidrata a memória usando a expiração original do IndexedDB', async () => {
    const entry: CachePersistentEnvelope<{ value: string }> = {
      schemaVersion: 2,
      value: { value: 'cached' },
      createdAt: 500,
      updatedAt: 500,
      expiresAt: 2_000,
      writeVersion: 1,
    };

    getPersistentEntry.mockReturnValueOnce(of(entry));
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_000);

    await expect(
      firstValueFrom(service.get<{ value: string }>('cache:item'))
    ).resolves.toEqual({ value: 'cached' });
    expect(service.has('cache:item')).toBe(true);
    expect(service.metricsSnapshot().indexedDbHits).toBe(1);
    expect(service.metricsSnapshot().rehydrationCount).toBe(1);

    nowSpy.mockReturnValue(2_001);
    expect(service.has('cache:item')).toBe(false);
  });

  it('registra hit em memória sem armazenar chaves nas métricas', async () => {
    service.set('cache:metric', { enabled: true }, undefined, { persist: false });

    await expect(firstValueFrom(service.get('cache:metric'))).resolves.toEqual({
      enabled: true,
    });

    const metrics = service.metricsSnapshot();
    expect(metrics.memoryHits).toBe(1);
    expect(metrics.writes).toBe(1);
    expect(Object.keys(metrics)).not.toContain('keys');
  });

  it('não permite que leitura persistente antiga sobrescreva escrita nova', async () => {
    const persisted$ = new Subject<CachePersistentEnvelope<string> | null>();
    getPersistentEntry.mockReturnValueOnce(persisted$.asObservable());
    vi.spyOn(Date, 'now').mockReturnValue(1_000);

    const resultPromise = firstValueFrom(service.get<string>('cache:race'));

    service.set('cache:race', 'new-value', 10_000, { persist: false });

    persisted$.next({
      schemaVersion: 2,
      value: 'old-value',
      createdAt: 100,
      updatedAt: 100,
      expiresAt: 20_000,
      writeVersion: 1,
    });
    persisted$.complete();

    await expect(resultPromise).resolves.toBe('new-value');
    expect(service.getSync<string>('cache:race')).toBe('new-value');
  });

  it('mantém somente as entradas mais recentes na memória sem apagar o IndexedDB', () => {
    service.set('cache:a', 'a', undefined, { persist: false });
    service.set('cache:b', 'b', undefined, { persist: false });
    service.set('cache:c', 'c', undefined, { persist: false });

    expect(service.getSync('cache:a')).toBe('a');

    service.set('cache:d', 'd', undefined, { persist: false });

    expect(service.size()).toBe(3);
    expect(service.getSync('cache:a')).toBe('a');
    expect(service.getSync('cache:b')).toBeNull();
    expect(service.getSync('cache:c')).toBe('c');
    expect(service.getSync('cache:d')).toBe('d');
    expect(deletePersistent).not.toHaveBeenCalled();
    expect(service.metricsSnapshot().lruEvictions).toBe(1);
  });

  it('impede reidratação após delete e libera a revisão ao finalizar a leitura', async () => {
    const persisted$ = new Subject<CachePersistentEnvelope<string> | null>();
    getPersistentEntry.mockReturnValueOnce(persisted$.asObservable());

    const resultPromise = firstValueFrom(
      service.get<string>('cache:deleted-during-read')
    );

    service.delete('cache:deleted-during-read');

    persisted$.next({
      schemaVersion: 2,
      value: 'stale-value',
      createdAt: 100,
      updatedAt: 100,
      expiresAt: null,
      writeVersion: 1,
    });
    persisted$.complete();

    await expect(resultPromise).resolves.toBeNull();
    expect(service.getSync('cache:deleted-during-read')).toBeNull();
    expect(
      (service as unknown as { keyRevisions: Map<string, number> })
        .keyRevisions.size
    ).toBe(0);
  });

  it('limpa formatos privados atuais e legados ao encerrar a sessão', async () => {
    service.set('preferences:user-1', { genero: ['x'] }, 60_000, {
      persist: false,
    });
    service.set('friendSettings:user-1', { receiveRequests: true }, 60_000, {
      persist: false,
    });
    service.set('search:user-1:hash', [{ uid: 'user-2' }], 60_000, {
      persist: false,
    });
    service.set(
      'media:public:snapshot:uid:user-1:top-photos',
      [{ id: 'photo-1', ownerUid: 'user-2' }],
      60_000,
      { persist: false }
    );

    await firstValueFrom(service.clearSensitiveSessionCache$());

    expect(service.has('preferences:user-1')).toBe(false);
    expect(service.has('friendSettings:user-1')).toBe(false);
    expect(service.has('search:user-1:hash')).toBe(false);
    expect(
      service.has('media:public:snapshot:uid:user-1:top-photos')
    ).toBe(false);

    expect(purgeSensitiveSessionEntries).toHaveBeenCalledTimes(1);
    expect(purgeSensitiveSessionEntries).toHaveBeenCalledWith(
      expect.arrayContaining([
        'friendSettings',
        'loadingSearch',
        'loadingSettings',
      ]),
      expect.arrayContaining([
        'preferences:',
        'friendSettings:',
        'search:',
        'media:public:snapshot:',
      ])
    );
  });
});
