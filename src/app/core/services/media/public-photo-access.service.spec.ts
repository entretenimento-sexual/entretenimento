import { TestBed } from '@angular/core/testing';
import { Functions } from '@angular/fire/functions';
import { BehaviorSubject, firstValueFrom, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { IPublicPhotoProjection } from 'src/app/core/interfaces/media/i-public-photo-item';
import { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';
import { FirestoreContextService } from 'src/app/core/services/data-handling/firestore/core/firestore-context.service';
import { ApplicationErrorService } from 'src/app/core/services/error-handler/application-error.service';
import { GlobalErrorHandlerService } from 'src/app/core/services/error-handler/global-error-handler.service';
import {
  PUBLIC_PHOTO_ACCESS_CACHE_MAX_ENTRIES,
  PublicPhotoAccessService,
} from './public-photo-access.service';
import { PublicPhotoOwnerEnrichmentService } from './public-photo-owner-enrichment.service';
import { PUBLIC_MEDIA_INVALIDATION_MAX_ENTRIES } from './public-media-access-cache-key';

interface TestAccessEntry {
  url: string;
  expiresAt: number;
}

interface PublicPhotoAccessInternals {
  pendingAccessByItem: ReadonlyMap<string, unknown>;
  accessCache: Map<string, TestAccessEntry>;
  buildCacheKey(projection: IPublicPhotoProjection): string;
  getCachedAccess(
    cacheKey: string,
    now: number
  ): TestAccessEntry | null;
  setCachedAccess(
    cacheKey: string,
    entry: TestAccessEntry
  ): void;
}

describe('PublicPhotoAccessService cache boundary', () => {
  function setup(initialUid: string | null = 'viewer-a') {
    const uid$ = new BehaviorSubject<string | null>(initialUid);
    const sessionChanges$ = new Subject<void>();
    let authUser = initialUid ? { uid: initialUid } : null;
    uid$.subscribe(uid => { authUser = uid ? { uid } : null; });

    TestBed.configureTestingModule({
      providers: [
        PublicPhotoAccessService,
        { provide: ApplicationErrorService, useValue: { observeSessionChanges$: () => sessionChanges$, report: vi.fn() } },
        { provide: Functions, useValue: {} },
        {
          provide: PublicPhotoOwnerEnrichmentService,
          useValue: {
            enrich$: vi.fn((items: readonly IPublicPhotoProjection[]) =>
              of([...items])
            ),
          },
        },
        {
          provide: FirestoreContextService,
          useValue: {
            deferPromise$: vi.fn(),
          },
        },
        {
          provide: AuthSessionService,
          useValue: {
            uid$,
            get currentAuthUser() { return authUser; },
            terminationVersionSnapshot: 0,
            isTerminatingSnapshot: false,
          },
        },
        {
          provide: GlobalErrorHandlerService,
          useValue: {
            handleError: vi.fn(),
          },
        },
      ],
    });

    const service = TestBed.inject(PublicPhotoAccessService);

    return {
      service,
      uid$,
      sessionChanges$,
      internals: service as unknown as PublicPhotoAccessInternals,
    };
  }

  it('preserva cache válido durante cooldown, isola usuários e retoma no vencimento', async () => {
    const { service, internals, uid$ } = setup();
    const request = vi.mocked(TestBed.inject(FirestoreContextService).deferPromise$);
    const clock = vi.spyOn(performance, 'now').mockReturnValue(100);
    const cached = projection();
    const fresh = { ...cached, id: 'photo-fresh' };
    const error = { code: 'functions/resource-exhausted', details: { retryAfterMs: 5000 } };
    const response = () => of({ items: [{
      ownerUid: fresh.ownerUid, photoId: fresh.id,
      url: 'https://signed.example.test/fresh', expiresAt: Date.now() + 120_000,
    }] });
    try {
      internals.setCachedAccess(internals.buildCacheKey(cached), {
        url: 'https://signed.example.test/cached', expiresAt: Date.now() + 120_000,
      });
      request.mockReturnValueOnce(throwError(() => error));
      await expect(firstValueFrom(service.hydratePublicPhotoUrls$([fresh]))).rejects.toBe(error);
      await expect(firstValueFrom(service.hydratePublicPhotoUrls$([cached]))).resolves.toEqual([
        expect.objectContaining({ id: cached.id, url: 'https://signed.example.test/cached' }),
      ]);
      service.invalidatePublicPhotoAccess(cached);
      await expect(firstValueFrom(service.hydratePublicPhotoUrls$([cached]))).rejects.toBe(error);
      expect(request).toHaveBeenCalledTimes(1);
      uid$.next('viewer-b');
      request.mockReturnValueOnce(response());
      await expect(firstValueFrom(service.hydratePublicPhotoUrls$([fresh]))).resolves.toHaveLength(1);
      uid$.next('viewer-a');
      clock.mockReturnValue(5099);
      await expect(firstValueFrom(service.hydratePublicPhotoUrls$([fresh]))).rejects.toBe(error);
      expect(request).toHaveBeenCalledTimes(2);
      clock.mockReturnValue(5100);
      request.mockReturnValueOnce(response());
      await expect(firstValueFrom(service.hydratePublicPhotoUrls$([fresh]))).resolves.toHaveLength(1);
      expect(request).toHaveBeenCalledTimes(3);
    } finally {
      clock.mockRestore();
    }
  });

  it('não transforma falha de autorização em cooldown de quota', async () => {
    const { service } = setup();
    const request = vi.mocked(TestBed.inject(FirestoreContextService).deferPromise$);
    const candidate = projection();
    const error = { code: 'functions/permission-denied' };
    request.mockReturnValueOnce(throwError(() => error));
    await expect(firstValueFrom(service.hydratePublicPhotoUrls$([candidate]))).rejects.toBe(error);
    request.mockReturnValueOnce(of({ items: [] }));
    await expect(firstValueFrom(service.hydratePublicPhotoUrls$([candidate]))).resolves.toEqual([]);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('compartilha autorização pendente idêntica sem reutilizar resposta após revogação', () => {
    const { service } = setup();
    const candidate = projection();
    const request = vi.mocked(TestBed.inject(FirestoreContextService).deferPromise$);
    const response = (marker: string) => ({ items: [{
      ownerUid: candidate.ownerUid, photoId: candidate.id,
      url: 'https://signed.example.test/' + marker, expiresAt: Date.now() + 120_000,
    }] });
    const old = new Subject<ReturnType<typeof response>>();
    const fresh = new Subject<ReturnType<typeof response>>();
    request.mockReturnValueOnce(old).mockReturnValueOnce(fresh);
    const first: unknown[][] = [];
    const second: unknown[][] = [];
    const third: unknown[][] = [];
    service.hydratePublicPhotoUrls$([candidate]).subscribe(items => first.push(items));
    service.hydratePublicPhotoUrls$([candidate]).subscribe(items => second.push(items));
    expect(request).toHaveBeenCalledTimes(1);
    service.invalidatePublicPhotoAccess(candidate);
    service.hydratePublicPhotoUrls$([candidate]).subscribe(items => third.push(items));
    expect(request).toHaveBeenCalledTimes(2);
    old.next(response('old'));
    old.complete();
    expect(first).toEqual([[]]);
    expect(second).toEqual([[]]);
    expect(third).toEqual([]);
    fresh.next(response('fresh'));
    fresh.complete();
    expect(third).toEqual([[expect.objectContaining({
      id: candidate.id, url: 'https://signed.example.test/fresh',
    })]]);
  });

  it('entrega uma única autorização simultânea a consumidores independentes', () => {
    const { service } = setup();
    const candidate = projection();
    const request = vi.mocked(TestBed.inject(FirestoreContextService).deferPromise$);
    const response = { items: [{
      ownerUid: candidate.ownerUid, photoId: candidate.id,
      url: 'https://signed.example.test/shared', expiresAt: Date.now() + 120_000,
    }] };
    const pending = new Subject<typeof response>();
    request.mockReturnValueOnce(pending);
    const received: unknown[][] = [];
    service.hydratePublicPhotoUrls$([candidate]).subscribe(items => received.push(items));
    service.hydratePublicPhotoUrls$([candidate]).subscribe(items => received.push(items));
    expect(request).toHaveBeenCalledTimes(1);
    pending.next(response);
    pending.complete();
    expect(received).toEqual(Array.from({ length: 2 }, () => [
      expect.objectContaining({ id: candidate.id, url: response.items[0].url }),
    ]));
  });

  it('compartilha lotes parcialmente coincidentes sem entregar itens de outro consumidor', () => {
    const { service } = setup();
    const a = projection();
    const b = { ...a, id: 'photo-b' };
    const c = { ...a, id: 'photo-c' };
    const response = (photos: IPublicPhotoProjection[]) => ({ items: photos.map(photo => ({
      ownerUid: photo.ownerUid, photoId: photo.id,
      url: 'https://signed.example.test/' + photo.id, expiresAt: Date.now() + 120_000,
    })) });
    const first = new Subject<ReturnType<typeof response>>();
    const second = new Subject<ReturnType<typeof response>>();
    const request = vi.mocked(TestBed.inject(FirestoreContextService).deferPromise$);
    request.mockReturnValueOnce(first).mockReturnValueOnce(second);
    const left: string[][] = [];
    const right: string[][] = [];
    service.hydratePublicPhotoUrls$([a, b]).subscribe(items => left.push(items.map(item => item.id)));
    service.hydratePublicPhotoUrls$([b, c]).subscribe(items => right.push(items.map(item => item.id)));
    expect(request).toHaveBeenCalledTimes(2);
    second.next(response([c]));
    second.complete();
    expect(right).toEqual([]);
    first.next(response([a, b]));
    first.complete();
    expect(left).toEqual([[a.id, b.id]]);
    expect(right).toEqual([[b.id, c.id]]);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('não retém lote novo quando lote compartilhado encerra sincronamente com erro', async () => {
    const { service, internals } = setup();
    const a = projection();
    const b = { ...a, id: 'photo-b' };
    const request = vi.mocked(TestBed.inject(FirestoreContextService).deferPromise$);
    const error = { code: 'functions/permission-denied' };
    const index = internals.pendingAccessByItem as Map<string, unknown>;
    const key = JSON.stringify([internals.buildCacheKey(a), 0]);
    // Simulate a shared batch that terminates during forkJoin subscription.
    index.set(key, throwError(() => error));
    await expect(firstValueFrom(service.hydratePublicPhotoUrls$([a, b]))).rejects.toBe(error);
    expect(index.has(JSON.stringify([internals.buildCacheKey(b), 0]))).toBe(false);
    expect(request).not.toHaveBeenCalled();
    index.delete(key);
    request.mockReturnValueOnce(of({ items: [] }));
    await expect(firstValueFrom(service.hydratePublicPhotoUrls$([b]))).resolves.toEqual([]);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('libera índice pendente após erro e permite nova autorização', async () => {
    const { service } = setup();
    const a = projection();
    const b = { ...a, id: 'photo-b' };
    const request = vi.mocked(TestBed.inject(FirestoreContextService).deferPromise$);
    const pending = new Subject<{ items: [] }>();
    const error = { code: 'functions/permission-denied' };
    request.mockReturnValueOnce(pending);
    const first = firstValueFrom(service.hydratePublicPhotoUrls$([a, b]));
    const second = firstValueFrom(service.hydratePublicPhotoUrls$([b]));
    const checks = Promise.all([expect(first).rejects.toBe(error), expect(second).rejects.toBe(error)]);
    expect(request).toHaveBeenCalledTimes(1);
    pending.error(error);
    await checks;
    request.mockReturnValueOnce(of({ items: [] }));
    await expect(firstValueFrom(service.hydratePublicPhotoUrls$([b]))).resolves.toEqual([]);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('retém autorização em voo após saída do consumidor e libera índice ao concluir', () => {
    const { service, internals } = setup();
    const a = projection();
    const b = { ...a, id: 'photo-b' };
    const response = { items: [a, b].map(photo => ({
      ownerUid: photo.ownerUid, photoId: photo.id,
      url: 'https://signed.example.test/' + photo.id, expiresAt: Date.now() + 120_000,
    })) };
    const pending = new Subject<typeof response>();
    const request = vi.mocked(TestBed.inject(FirestoreContextService).deferPromise$);
    request.mockReturnValueOnce(pending);
    const abandoned = vi.fn();
    const subscription = service.hydratePublicPhotoUrls$([a, b]).subscribe(abandoned);
    expect(internals.pendingAccessByItem.size).toBe(2);
    subscription.unsubscribe();
    expect(internals.pendingAccessByItem.size).toBe(2);
    const received: string[][] = [];
    service.hydratePublicPhotoUrls$([b]).subscribe(items => received.push(items.map(item => item.id)));
    expect(request).toHaveBeenCalledTimes(1);
    pending.next(response);
    pending.complete();
    expect(abandoned).not.toHaveBeenCalled();
    expect(received).toEqual([[b.id]]);
    expect(internals.pendingAccessByItem.size).toBe(0);
  });

  it('libera índice pendente na troca de conta sem entregar autorização antiga', () => {
    const { service, internals, uid$ } = setup();
    const a = projection();
    const response = { items: [{
      ownerUid: a.ownerUid, photoId: a.id,
      url: 'https://signed.example.test/old', expiresAt: Date.now() + 120_000,
    }] };
    const pending = new Subject<typeof response>();
    const fresh = new Subject<typeof response>();
    const request = vi.mocked(TestBed.inject(FirestoreContextService).deferPromise$);
    request.mockReturnValueOnce(pending).mockReturnValueOnce(fresh);
    const old = vi.fn();
    service.hydratePublicPhotoUrls$([a]).subscribe(old);
    expect(internals.pendingAccessByItem.size).toBe(1);
    uid$.next('viewer-b');
    expect(internals.pendingAccessByItem.size).toBe(0);
    const received = vi.fn();
    service.hydratePublicPhotoUrls$([a]).subscribe(received);
    expect(request).toHaveBeenCalledTimes(2);
    pending.next(response);
    pending.complete();
    expect(old).not.toHaveBeenCalled();
    expect(received).not.toHaveBeenCalled();
    expect(internals.pendingAccessByItem.size).toBe(1);
    fresh.next({ items: [{ ...response.items[0], url: 'https://signed.example.test/new' }] });
    fresh.complete();
    expect(received).toHaveBeenCalledWith([expect.objectContaining({ url: 'https://signed.example.test/new' })]);
    expect(internals.pendingAccessByItem.size).toBe(0);
  });

  it('limita URLs temporárias por LRU e preserva a entrada recentemente usada', () => {
    const { internals } = setup();
    const now = 1_000;

    for (
      let index = 0;
      index < PUBLIC_PHOTO_ACCESS_CACHE_MAX_ENTRIES;
      index += 1
    ) {
      internals.setCachedAccess(`cache-${index}`, {
        url: `https://signed.example.test/${index}`,
        expiresAt: now + 120_000,
      });
    }

    expect(
      internals.getCachedAccess('cache-0', now)
    ).not.toBeNull();

    internals.setCachedAccess('cache-new', {
      url: 'https://signed.example.test/new',
      expiresAt: now + 120_000,
    });

    expect(internals.accessCache.size).toBe(
      PUBLIC_PHOTO_ACCESS_CACHE_MAX_ENTRIES
    );
    expect(internals.accessCache.has('cache-0')).toBe(true);
    expect(internals.accessCache.has('cache-1')).toBe(false);
    expect(internals.accessCache.has('cache-new')).toBe(true);
  });

  it('descarta URL expirada antes de reutilizá-la', () => {
    const { internals } = setup();
    const now = 10_000;

    internals.setCachedAccess('expired', {
      url: 'https://signed.example.test/expired',
      expiresAt: now + 20_000,
    });

    expect(
      internals.getCachedAccess('expired', now)
    ).toBeNull();
    expect(internals.accessCache.has('expired')).toBe(false);
  });

  it('descarta resposta de autorização já expirada ou sem validade finita', () => {
    const { service, internals } = setup();
    const expired = projection();
    const invalid = { ...expired, id: 'photo-invalid' };
    const valid = { ...expired, id: 'photo-valid' };
    const now = Date.now();
    vi.mocked(TestBed.inject(FirestoreContextService).deferPromise$)
      .mockReturnValueOnce(of({
        items: [
          { ownerUid: expired.ownerUid, photoId: expired.id,
            url: 'https://signed.example.test/expired', expiresAt: now },
          { ownerUid: invalid.ownerUid, photoId: invalid.id,
            url: 'https://signed.example.test/invalid', expiresAt: NaN },
          { ownerUid: valid.ownerUid, photoId: valid.id,
            url: 'https://signed.example.test/valid', expiresAt: now + 120_000 },
        ],
      }));
    const emitted: unknown[][] = [];

    service.hydratePublicPhotoUrls$([expired, invalid, valid])
      .subscribe(items => emitted.push(items));

    expect(emitted).toEqual([[expect.objectContaining({
      id: valid.id, url: 'https://signed.example.test/valid',
    })]]);
    expect(internals.accessCache.has(internals.buildCacheKey(expired))).toBe(false);
    expect(internals.accessCache.has(internals.buildCacheKey(invalid))).toBe(false);
    expect(internals.accessCache.has(internals.buildCacheKey(valid))).toBe(true);
  });

  it('não materializa URL cacheada que expirou durante autorização do lote', () => {
    const { service, internals } = setup();
    const cached = projection();
    const fresh = { ...cached, id: 'photo-fresh' };
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    try {
      internals.setCachedAccess(internals.buildCacheKey(cached), {
        url: 'https://signed.example.test/cached', expiresAt: now + 60_000,
      });
      const pending = new Subject<{ items: {
        ownerUid: string; photoId: string; url: string; expiresAt: number;
      }[] }>();
      vi.mocked(TestBed.inject(FirestoreContextService).deferPromise$)
        .mockReturnValueOnce(pending);
      const emitted: unknown[][] = [];
      service.hydratePublicPhotoUrls$([cached, fresh])
        .subscribe(items => emitted.push(items));
      expect(emitted).toEqual([]);
      clock.mockReturnValue(now + 60_001);
      pending.next({ items: [{
        ownerUid: fresh.ownerUid, photoId: fresh.id,
        url: 'https://signed.example.test/fresh', expiresAt: now + 120_000,
      }] });
      pending.complete();

      expect(emitted).toEqual([[expect.objectContaining({
        id: fresh.id, url: 'https://signed.example.test/fresh',
      })]]);
    } finally {
      clock.mockRestore();
    }
  });

  it('invalida todas as versões da foto sem afetar outro proprietário', () => {
    const { service, internals } = setup();
    const candidate = projection();
    const version = { ...candidate, assetVersion: 2 };
    const other = { ...candidate, ownerUid: 'owner-2' };
    for (const item of [candidate, version, other]) {
      internals.setCachedAccess(internals.buildCacheKey(item), {
        url: 'https://signed.example.test/old', expiresAt: Date.now() + 120_000,
      });
    }

    service.invalidatePublicPhotoAccess(candidate);

    expect(internals.accessCache.size).toBe(1);
    expect(internals.accessCache.has(internals.buildCacheKey(other))).toBe(true);
  });

  it('rejeita enriquecimento e assinatura iniciados antes da invalidação', () => {
    const { service, internals } = setup();
    const candidate = projection();
    const other = { ...candidate, id: 'photo-2' };
    const enrichment = vi.mocked(TestBed.inject(PublicPhotoOwnerEnrichmentService).enrich$);
    const pendingEnrichment = new Subject<IPublicPhotoProjection[]>();
    enrichment.mockReturnValueOnce(pendingEnrichment);
    const emitted: unknown[][] = [];
    service.hydratePublicPhotoUrls$([candidate]).subscribe(items => emitted.push(items));

    const pending = new Subject<{ items: {
      ownerUid: string; photoId: string; url: string; expiresAt: number;
    }[] }>();
    const request = vi.mocked(TestBed.inject(FirestoreContextService).deferPromise$);
    request.mockReturnValueOnce(pending);
    service.hydratePublicPhotoUrls$([candidate, other])
      .subscribe(items => emitted.push(items));
    const deferred$ = service.hydratePublicPhotoUrls$([candidate]);

    service.invalidatePublicPhotoAccess(candidate);
    pendingEnrichment.next([candidate]);
    pendingEnrichment.complete();
    deferred$.subscribe(items => emitted.push(items));
    pending.next({ items: [candidate, other].map(item => ({
      ownerUid: item.ownerUid, photoId: item.id,
      url: 'https://signed.example.test/' + item.id, expiresAt: Date.now() + 120_000,
    })) });
    pending.complete();

    expect(emitted).toEqual([[], [], [expect.objectContaining({ id: other.id })]]);
    expect(request).toHaveBeenCalledTimes(1);
    expect(internals.accessCache.has(internals.buildCacheKey(candidate))).toBe(false);
    expect(internals.accessCache.has(internals.buildCacheKey(other))).toBe(true);

    request.mockReturnValueOnce(of({ items: [{
      ownerUid: candidate.ownerUid, photoId: candidate.id,
      url: 'https://signed.example.test/new', expiresAt: Date.now() + 120_000,
    }] }));
    service.hydratePublicPhotoUrls$([candidate]).subscribe(items => emitted.push(items));
    expect(emitted.at(-1)).toEqual([expect.objectContaining({
      id: candidate.id, url: 'https://signed.example.test/new',
    })]);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('descarta foto cacheada invalidada enquanto outra autorização está pendente', () => {
    const { service, internals } = setup();
    const candidate = projection();
    const other = { ...candidate, id: 'photo-2' };
    internals.setCachedAccess(internals.buildCacheKey(candidate), {
      url: 'https://signed.example.test/old', expiresAt: Date.now() + 120_000,
    });
    const pending = new Subject<{ items: {
      ownerUid: string; photoId: string; url: string; expiresAt: number;
    }[] }>();
    vi.mocked(TestBed.inject(FirestoreContextService).deferPromise$)
      .mockReturnValueOnce(pending);
    const emitted: unknown[][] = [];
    service.hydratePublicPhotoUrls$([candidate, other])
      .subscribe(items => emitted.push(items));
    service.invalidatePublicPhotoAccess(candidate);
    pending.next({ items: [{
      ownerUid: other.ownerUid, photoId: other.id,
      url: 'https://signed.example.test/other', expiresAt: Date.now() + 120_000,
    }] });
    pending.complete();
    expect(emitted).toEqual([[expect.objectContaining({ id: other.id })]]);
  });

  it('limita histórico de revogação sem revalidar assinatura pendente ou diferida', () => {
    const { service, internals } = setup();
    const candidate = projection();
    const other = { ...candidate, id: 'photo-other' };
    const oldKey = internals.buildCacheKey(other);
    internals.setCachedAccess(oldKey, {
      url: 'https://signed.example.test/other', expiresAt: Date.now() + 120_000,
    });
    const response = (marker: string) => ({ items: [{
      ownerUid: candidate.ownerUid, photoId: candidate.id,
      url: 'https://signed.example.test/' + marker, expiresAt: Date.now() + 120_000,
    }] });
    const pending = new Subject<ReturnType<typeof response>>();
    const request = vi.mocked(TestBed.inject(FirestoreContextService).deferPromise$);
    request.mockReturnValueOnce(pending);
    const received: unknown[][] = [];
    const old$ = service.hydratePublicPhotoUrls$([candidate]);
    service.hydratePublicPhotoUrls$([candidate]).subscribe(items => received.push(items));
    service.invalidatePublicPhotoAccess(candidate);
    for (let i = 1; i < PUBLIC_MEDIA_INVALIDATION_MAX_ENTRIES; i++) {
      service.invalidatePublicPhotoAccess({ ...candidate, id: 'revoked-' + i });
    }
    const history = service as unknown as { invalidationRevisionByPhoto: Map<string, number> };
    expect(history.invalidationRevisionByPhoto.size).toBe(PUBLIC_MEDIA_INVALIDATION_MAX_ENTRIES);
    service.invalidatePublicPhotoAccess(candidate);
    expect(internals.buildCacheKey(other)).toBe(oldKey);
    service.invalidatePublicPhotoAccess({ ...candidate, id: 'overflow' });
    expect(history.invalidationRevisionByPhoto.size).toBe(1);
    expect(internals.accessCache.size).toBe(0);
    expect(internals.buildCacheKey(other)).not.toBe(oldKey);
    old$.subscribe(items => received.push(items));
    pending.next(response('stale'));
    pending.complete();
    expect(received).toEqual([[], []]);
    expect(internals.accessCache.size).toBe(0);
    expect(request).toHaveBeenCalledTimes(1);
    request.mockReturnValueOnce(of(response('fresh')));
    service.hydratePublicPhotoUrls$([candidate]).subscribe(items => received.push(items));
    expect(received.at(-1)).toEqual([expect.objectContaining({
      id: candidate.id, url: 'https://signed.example.test/fresh',
    })]);
  });

  it('limpa o cache e muda o namespace quando troca o UID da sessão', () => {
    const { uid$, internals } = setup('viewer-a');
    const candidate = projection();

    const firstKey = internals.buildCacheKey(candidate);
    internals.setCachedAccess(firstKey, {
      url: 'https://signed.example.test/photo-1',
      expiresAt: Date.now() + 120_000,
    });

    uid$.next('viewer-b');

    const secondKey = internals.buildCacheKey(candidate);

    expect(internals.accessCache.size).toBe(0);
    expect(firstKey).not.toBe(secondKey);
    expect(firstKey).toContain('session:uid:viewer-a');
    expect(secondKey).toContain('session:uid:viewer-b');
  });
  it('invalida credenciais e enriquecimento pendente em substituição da mesma sessão UID', () => {
    const { service, internals, sessionChanges$ } = setup();
    const candidate = projection();
    const key = internals.buildCacheKey(candidate);
    internals.setCachedAccess(key, {
      url: 'https://signed.example.test/old', expiresAt: Date.now() + 120_000,
    });
    const pending = new Subject<IPublicPhotoProjection[]>();
    const enrichment = vi.mocked(TestBed.inject(PublicPhotoOwnerEnrichmentService).enrich$);
    enrichment.mockReturnValueOnce(pending);
    const emitted: unknown[][] = [];
    service.hydratePublicPhotoUrls$([candidate]).subscribe(items => emitted.push(items));
    const deferred$ = service.hydratePublicPhotoUrls$([candidate]);
    sessionChanges$.next();
    expect(internals.accessCache.size).toBe(0);
    expect(internals.buildCacheKey(candidate)).not.toBe(key);
    pending.next([candidate]);
    pending.complete();
    deferred$.subscribe(items => emitted.push(items));
    expect(emitted).toEqual([[], []]);
    expect(enrichment).toHaveBeenCalledTimes(1);
    expect(TestBed.inject(FirestoreContextService).deferPromise$).not.toHaveBeenCalled();
  });

  it('distingue sessões sucessivas da mesma conta e descarta resposta antiga', () => {
    const { uid$, internals } = setup('viewer-a');
    const candidate = projection();
    const previousKey = internals.buildCacheKey(candidate);
    internals.setCachedAccess(previousKey, {
      url: 'https://signed.example.test/old-session',
      expiresAt: Date.now() + 120_000,
    });

    uid$.next(null);
    uid$.next('viewer-a');

    expect(internals.accessCache.size).toBe(0);
    const nextKey = internals.buildCacheKey(candidate);
    expect(nextKey).not.toBe(previousKey);
    expect(nextKey).toContain('session:uid:viewer-a');
  });

});

function projection(): IPublicPhotoProjection {
  return {
    id: 'photo-1',
    ownerUid: 'owner-1',
    mediaType: 'PHOTO',
    assetAccess: 'SIGNED_URL',
    createdAt: 1,
    publishedAt: 1,
    visibility: 'PUBLIC',
    orderIndex: 0,
    moderationStatus: 'APPROVED',
  };
}
