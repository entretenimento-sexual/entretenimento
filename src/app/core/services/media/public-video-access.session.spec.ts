import { TestBed } from '@angular/core/testing';
import { Functions } from '@angular/fire/functions';
import { BehaviorSubject, Subject, of } from 'rxjs';
import type { IPublicVideoAccess, IPublicVideoProjection } from 'src/app/core/interfaces/media/i-public-video-item';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';
import { FirestoreContextService } from 'src/app/core/services/data-handling/firestore/core/firestore-context.service';
import { MediaApplicationErrorService } from './media-application-error.service';
import { PublicVideoAccessService } from './public-video-access.service';
import { PublicVideoOwnerEnrichmentService } from './public-video-owner-enrichment.service';
import { PUBLIC_MEDIA_INVALIDATION_MAX_ENTRIES } from './public-media-access-cache-key';

describe('PublicVideoAccessService / session lifecycle', () => {
  let sessionChanges$: Subject<void>;
  beforeEach(() => { sessionChanges$ = new Subject<void>(); });
  it('limpa acesso temporário e refresh in-flight ao trocar A por B', () => {
    const uid$ = new BehaviorSubject<string | null>('viewer-a');

    TestBed.configureTestingModule({
      providers: [
        PublicVideoAccessService,
        {
          provide: Functions,
          useValue: {},
        },
        {
          provide: FirestoreContextService,
          useValue: {},
        },
        {
          provide: AuthSessionService,
          useValue: {
            uid$: uid$.asObservable(),
          },
        },
        {
          provide: MediaApplicationErrorService,
          useValue: {
            reportSilently: vi.fn(),
            observeSessionChanges$: () => sessionChanges$,
          },
        },
        {
          provide: PublicVideoOwnerEnrichmentService,
          useValue: {},
        },
      ],
    });

    const service = TestBed.inject(PublicVideoAccessService);
    const internal = service as unknown as {
      accessCache: Map<string, unknown>;
      inFlightRefreshes: Map<string, unknown>;
    };

    internal.accessCache.set('viewer-a:video-1', {
      url: 'https://example.test/a',
    });
    internal.inFlightRefreshes.set('owner:video-2', {});

    expect(internal.accessCache.size).toBe(1);
    expect(internal.inFlightRefreshes.size).toBe(1);

    uid$.next('viewer-b');

    expect(internal.accessCache.size).toBe(0);
    expect(internal.inFlightRefreshes.size).toBe(0);
  });

  it('preserva marcador somente após enriquecimento e não a partir do mapper bruto', () => {
    const uid$ = new BehaviorSubject<string | null>('viewer-a');
    TestBed.configureTestingModule({
      providers: [
        PublicVideoAccessService,
        { provide: Functions, useValue: {} },
        { provide: FirestoreContextService, useValue: {} },
        { provide: AuthSessionService, useValue: { uid$: uid$.asObservable() } },
        { provide: MediaApplicationErrorService, useValue: { reportSilently: vi.fn(), observeSessionChanges$: () => sessionChanges$ } },
        { provide: PublicVideoOwnerEnrichmentService, useValue: {} },
      ],
    });

    const service = TestBed.inject(PublicVideoAccessService);
    const internal = service as unknown as {
      normalizeProjection: (item: IPublicVideoProjection) => IPublicVideoProjection | null;
    };
    const candidate = {
      id: 'video-1',
      ownerUid: 'owner-1',
      mediaType: 'VIDEO',
      visibility: 'PUBLIC',
      moderationStatus: 'APPROVED',
      mimeType: 'video/mp4',
      durationMs: 60_000,
      sizeBytes: 2_048,
      publishedAt: 100,
      assetAccess: 'SIGNED_URL',
      posterAccess: 'SIGNED_URL',
      ownerIdentityFromPublicProfile: true,
    } as IPublicVideoProjection;

    expect(internal.normalizeProjection(candidate)?.ownerIdentityFromPublicProfile)
      .toBe(true);
    expect(internal.normalizeProjection({
      ...candidate, ownerIdentityFromPublicProfile: false,
    })).not.toHaveProperty('ownerIdentityFromPublicProfile');
  });

  it('não limpa estruturas quando o UID permanece o mesmo', () => {
    const uid$ = new BehaviorSubject<string | null>('viewer-a');

    TestBed.configureTestingModule({
      providers: [
        PublicVideoAccessService,
        { provide: Functions, useValue: {} },
        { provide: FirestoreContextService, useValue: {} },
        {
          provide: AuthSessionService,
          useValue: { uid$: uid$.asObservable() },
        },
        {
          provide: MediaApplicationErrorService,
          useValue: { reportSilently: vi.fn(), observeSessionChanges$: () => sessionChanges$ },
        },
        {
          provide: PublicVideoOwnerEnrichmentService,
          useValue: {},
        },
      ],
    });

    const service = TestBed.inject(PublicVideoAccessService);
    const internal = service as unknown as {
      accessCache: Map<string, unknown>;
      inFlightRefreshes: Map<string, unknown>;
    };

    internal.accessCache.set('viewer-a:video-1', {});
    internal.inFlightRefreshes.set('owner:video-2', {});

    uid$.next('viewer-a');

    expect(internal.accessCache.size).toBe(1);
    expect(internal.inFlightRefreshes.size).toBe(1);
  });

  it('não reaproveita o namespace de cache entre A e B', () => {
    const uid$ = new BehaviorSubject<string | null>('viewer-a');
    TestBed.configureTestingModule({
      providers: [
        PublicVideoAccessService,
        { provide: Functions, useValue: {} },
        { provide: FirestoreContextService, useValue: {} },
        { provide: AuthSessionService, useValue: { uid$: uid$.asObservable() } },
        { provide: MediaApplicationErrorService, useValue: { reportSilently: vi.fn(), observeSessionChanges$: () => sessionChanges$ } },
        { provide: PublicVideoOwnerEnrichmentService, useValue: {} },
      ],
    });
    const service = TestBed.inject(PublicVideoAccessService);
    const internal = service as unknown as {
      buildCacheKey(projection: IPublicVideoProjection): string;
    };
    const candidate = {
      id: 'video-1', ownerUid: 'owner-1', assetVersion: 42, publishedAt: 42,
    } as IPublicVideoProjection;

    const firstKey = internal.buildCacheKey(candidate);
    uid$.next('viewer-b');
    const secondKey = internal.buildCacheKey(candidate);

    expect(firstKey).toContain('session:uid:viewer-a');
    expect(secondKey).toContain('session:uid:viewer-b');
    expect(firstKey).not.toBe(secondKey);
  });

  it('descarta refresh atrasado de A e não compartilha in-flight com B', () => {
    const uid$ = new BehaviorSubject<string | null>('viewer-a');
    TestBed.configureTestingModule({
      providers: [
        PublicVideoAccessService,
        { provide: Functions, useValue: {} },
        { provide: FirestoreContextService, useValue: {} },
        { provide: AuthSessionService, useValue: { uid$: uid$.asObservable() } },
        { provide: MediaApplicationErrorService, useValue: { reportSilently: vi.fn(), observeSessionChanges$: () => sessionChanges$ } },
        { provide: PublicVideoOwnerEnrichmentService, useValue: {} },
      ],
    });
    const service = TestBed.inject(PublicVideoAccessService);
    const internal = service as unknown as {
      accessCache: Map<string, IPublicVideoAccess>;
      requestAccessUrls$: (...args: unknown[]) => unknown;
    };
    const pendingA$ = new Subject<{ items: IPublicVideoAccess[] }>();
    const pendingB$ = new Subject<{ items: IPublicVideoAccess[] }>();
    const requestAccessUrls$ = vi.fn()
      .mockReturnValueOnce(pendingA$.asObservable())
      .mockReturnValueOnce(pendingB$.asObservable());
    internal.requestAccessUrls$ = requestAccessUrls$;

    const candidate = {
      id: 'video-1', ownerUid: 'owner-1', mediaType: 'VIDEO',
      visibility: 'PUBLIC', moderationStatus: 'APPROVED',
      mimeType: 'video/mp4', durationMs: 60_000, sizeBytes: 2_048,
      publishedAt: 100, assetAccess: 'SIGNED_URL', posterAccess: 'SIGNED_URL',
    } as IPublicVideoProjection;
    const receivedA: unknown[] = [];
    const receivedB: unknown[] = [];
    service.refreshPublicVideoUrl$(candidate).subscribe((item) => receivedA.push(item));
    uid$.next('viewer-b');
    service.refreshPublicVideoUrl$(candidate).subscribe((item) => receivedB.push(item));

    expect(requestAccessUrls$).toHaveBeenCalledTimes(2);
    pendingA$.next({
      items: [{
        ownerUid: 'owner-1', videoId: 'video-1',
        url: 'https://example.test/old-session', posterUrl: null,
        expiresAt: Date.now() + 120_000,
      }],
    });
    pendingA$.complete();

    expect(receivedA).toEqual([null]);
    expect(internal.accessCache.size).toBe(0);

    pendingB$.next({
      items: [{
        ownerUid: 'owner-1', videoId: 'video-1',
        url: 'https://example.test/new-session', posterUrl: null,
        expiresAt: Date.now() + 120_000,
      }],
    });
    pendingB$.complete();

    expect(receivedB).toHaveLength(1);
    expect((receivedB[0] as { url: string }).url).toBe('https://example.test/new-session');
    expect(internal.accessCache.size).toBe(1);
    expect([...internal.accessCache.keys()][0]).toContain('session:uid:viewer-b');
  });

  it('descarta hidratação antiga após logout, inclusive antes de povoar cache', () => {
    const uid$ = new BehaviorSubject<string | null>('viewer-a');
    TestBed.configureTestingModule({
      providers: [
        PublicVideoAccessService,
        { provide: Functions, useValue: {} },
        { provide: FirestoreContextService, useValue: {} },
        { provide: AuthSessionService, useValue: { uid$: uid$.asObservable() } },
        { provide: MediaApplicationErrorService, useValue: { reportSilently: vi.fn(), observeSessionChanges$: () => sessionChanges$ } },
        { provide: PublicVideoOwnerEnrichmentService, useValue: {} },
      ],
    });
    const service = TestBed.inject(PublicVideoAccessService);
    const pending$ = new Subject<{ items: IPublicVideoAccess[] }>();
    const internal = service as unknown as {
      accessCache: Map<string, IPublicVideoAccess>;
      hydrateAccess$: (items: IPublicVideoProjection[], mode: 'PLAYBACK') => import('rxjs').Observable<unknown[]>;
      requestAccessUrls$: (...args: unknown[]) => unknown;
    };
    internal.requestAccessUrls$ = vi.fn(() => pending$.asObservable());

    const candidate = {
      id: 'video-1', ownerUid: 'owner-1', mediaType: 'VIDEO',
      visibility: 'PUBLIC', moderationStatus: 'APPROVED',
      mimeType: 'video/mp4', durationMs: 60_000, sizeBytes: 2_048,
      publishedAt: 100, assetAccess: 'SIGNED_URL', posterAccess: 'SIGNED_URL',
    } as IPublicVideoProjection;
    const emitted: unknown[][] = [];
    internal.hydrateAccess$([candidate], 'PLAYBACK').subscribe((items) => emitted.push(items));
    uid$.next(null);
    pending$.next({
      items: [{
        ownerUid: 'owner-1', videoId: 'video-1',
        url: 'https://example.test/old-session', posterUrl: null,
        expiresAt: Date.now() + 120_000,
      }],
    });
    pending$.complete();

    expect(emitted).toEqual([[]]);
    expect(internal.accessCache.size).toBe(0);
  });

  it('gera escopo distinto em logout→login da mesma conta', () => {
    const uid$ = new BehaviorSubject<string | null>('viewer-a');
    TestBed.configureTestingModule({
      providers: [
        PublicVideoAccessService,
        { provide: Functions, useValue: {} },
        { provide: FirestoreContextService, useValue: {} },
        { provide: AuthSessionService, useValue: { uid$: uid$.asObservable() } },
        { provide: MediaApplicationErrorService, useValue: { reportSilently: vi.fn(), observeSessionChanges$: () => sessionChanges$ } },
        { provide: PublicVideoOwnerEnrichmentService, useValue: {} },
      ],
    });
    const service = TestBed.inject(PublicVideoAccessService);
    const internal = service as unknown as {
      buildCacheKey(projection: IPublicVideoProjection): string;
      accessCache: Map<string, IPublicVideoAccess>;
    };
    const candidate = {
      id: 'video-1', ownerUid: 'owner-1', assetVersion: 42, publishedAt: 42,
    } as IPublicVideoProjection;
    const previousKey = internal.buildCacheKey(candidate);
    internal.accessCache.set(previousKey, {
      ownerUid: 'owner-1', videoId: 'video-1', url: 'https://signed.example.test/old',
      posterUrl: null, expiresAt: Date.now() + 120_000,
    });

    uid$.next(null);
    uid$.next('viewer-a');

    expect(internal.accessCache.size).toBe(0);
    expect(internal.buildCacheKey(candidate)).not.toBe(previousKey);
  });


  function createInvalidationFixture() {
    const uid$ = new BehaviorSubject<string | null>('viewer-a');
    TestBed.configureTestingModule({
      providers: [
        PublicVideoAccessService,
        { provide: Functions, useValue: {} },
        { provide: FirestoreContextService, useValue: {} },
        { provide: AuthSessionService, useValue: { uid$: uid$.asObservable() } },
        { provide: MediaApplicationErrorService, useValue: { reportSilently: vi.fn(), observeSessionChanges$: () => sessionChanges$ } },
        { provide: PublicVideoOwnerEnrichmentService, useValue: {} },
      ],
    });
    const service = TestBed.inject(PublicVideoAccessService);
    const internal = service as unknown as {
      accessCache: Map<string, IPublicVideoAccess>;
      inFlightRefreshes: Map<string, unknown>;
      buildCacheKey(candidate: IPublicVideoProjection): string;
      hydrateAccess$: (
        candidates: IPublicVideoProjection[],
        mode: 'PLAYBACK'
      ) => import('rxjs').Observable<{ id: string }[]>;
      requestAccessUrls$: (...args: unknown[]) => unknown;
    };
    const projection = (id: string): IPublicVideoProjection => ({
      id, ownerUid: 'owner-1', mediaType: 'VIDEO',
      visibility: 'PUBLIC', moderationStatus: 'APPROVED',
      mimeType: 'video/mp4', durationMs: 60_000, sizeBytes: 2_048,
      publishedAt: 100, assetAccess: 'SIGNED_URL', posterAccess: 'SIGNED_URL',
    }) as IPublicVideoProjection;
    const access = (videoId: string, marker: string): IPublicVideoAccess => ({
      ownerUid: 'owner-1', videoId,
      url: `https://example.test/${marker}`, posterUrl: null,
      expiresAt: Date.now() + 120_000,
    });
    return { service, internal, projection, access };
  }

  for (const mode of ['PREVIEW', 'PLAYBACK'] as const) {
    it('descarta revogação anterior à hidratação do vídeo em ' + mode, () => {
      const { service, internal, projection, access } = createInvalidationFixture();
      const a = projection('video-a');
      const b = projection('video-b');
      const enrichment = new Subject<IPublicVideoProjection[]>();
      const enrich = vi.fn(() => enrichment.asObservable());
      TestBed.inject(PublicVideoOwnerEnrichmentService).enrich$ = enrich;
      const request = vi.fn(() => of({ items: [access('video-b', 'valid')] }));
      internal.requestAccessUrls$ = request;
      const hydrate = (items: IPublicVideoProjection[]) => mode === 'PREVIEW'
        ? service.hydratePublicVideoPreviews$(items)
        : service.hydratePublicVideoUrls$(items);
      const deferred$ = hydrate([a]);
      const results: unknown[][] = [];
      hydrate([a, b]).subscribe(items => results.push(items));

      service.invalidatePublicVideoAccess(a);
      deferred$.subscribe(items => results.push(items));
      enrichment.next([a, b]);
      enrichment.complete();

      expect(enrich).toHaveBeenCalledTimes(1);
      expect(request).toHaveBeenCalledTimes(1);
      expect(request).toHaveBeenCalledWith([expect.objectContaining({ id: b.id })], mode);
      expect(results).toEqual([[], [expect.objectContaining({ id: b.id })]]);
      expect(internal.accessCache.size).toBe(1);
      expect([...internal.accessCache.keys()][0]).toContain(b.id);
    });
  }

  it('invalida refresh pendente e replay concluído em nova sessão com mesmo UID', () => {
    const { service, internal, projection, access } = createInvalidationFixture();
    const a = projection('video-a');
    const b = projection('video-b');
    const completed = new Subject<{ items: IPublicVideoAccess[] }>();
    const pending = new Subject<{ items: IPublicVideoAccess[] }>();
    const request = vi.fn().mockReturnValueOnce(completed).mockReturnValueOnce(pending);
    internal.requestAccessUrls$ = request;
    const old$ = service.refreshPublicVideoUrl$(a);
    const results: unknown[] = [];
    old$.subscribe(item => results.push(item));
    completed.next({ items: [access('video-a', 'old')] });
    completed.complete();
    expect(results[0]).toMatchObject({ url: 'https://example.test/old' });
    const late: unknown[] = [];
    service.refreshPublicVideoUrl$(b).subscribe(item => late.push(item));
    sessionChanges$.next();
    expect(internal.accessCache.size).toBe(0);
    expect(internal.inFlightRefreshes.size).toBe(0);
    old$.subscribe(item => late.push(item));
    pending.next({ items: [access('video-b', 'late')] });
    pending.complete();
    expect(late).toEqual([null, null]);
    expect(internal.accessCache.size).toBe(0);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('não despacha renovação criada antes de mudança operacional da sessão', () => {
    const { service, internal, projection } = createInvalidationFixture();
    const request = vi.fn();
    internal.requestAccessUrls$ = request;
    const old$ = service.refreshPublicVideoUrl$(projection('video-a'));
    sessionChanges$.next();
    const received: unknown[] = [];
    old$.subscribe(item => received.push(item));
    expect(received).toEqual([null]);
    expect(request).not.toHaveBeenCalled();
  });

  it('rejeita refresh atrasado depois de invalidar o mesmo vídeo', () => {
    const { service, internal, projection, access } = createInvalidationFixture();
    const candidate = projection('video-1');
    const previous = new Subject<{ items: IPublicVideoAccess[] }>();
    const fresh = new Subject<{ items: IPublicVideoAccess[] }>();
    const request = vi.fn()
      .mockReturnValueOnce(previous.asObservable())
      .mockReturnValueOnce(fresh.asObservable());
    internal.requestAccessUrls$ = request;
    const oldResults: unknown[] = [];
    const newResults: unknown[] = [];

    service.refreshPublicVideoUrl$(candidate)
      .subscribe((item) => oldResults.push(item));
    service.invalidatePublicVideoAccess(candidate);
    expect(internal.inFlightRefreshes.size).toBe(0);
    service.refreshPublicVideoUrl$(candidate)
      .subscribe((item) => newResults.push(item));
    expect(request).toHaveBeenCalledTimes(2);

    previous.next({ items: [access('video-1', 'old')] });
    previous.complete();
    expect(oldResults).toEqual([null]);
    expect(internal.accessCache.size).toBe(0);

    fresh.next({ items: [access('video-1', 'new')] });
    fresh.complete();
    expect(newResults).toHaveLength(1);
    expect((newResults[0] as { url: string }).url).toBe('https://example.test/new');
    expect(internal.accessCache.size).toBe(1);
  });

  it('invalidação durante lote descarta apenas credencial do vídeo afetado', () => {
    const { service, internal, projection, access } = createInvalidationFixture();
    const a = projection('video-a');
    const b = projection('video-b');
    const pending = new Subject<{ items: IPublicVideoAccess[] }>();
    internal.requestAccessUrls$ = vi.fn(() => pending.asObservable());
    const received: { id: string }[][] = [];

    internal.hydrateAccess$([a, b], 'PLAYBACK')
      .subscribe((items) => received.push(items));
    service.invalidatePublicVideoAccess(a);

    pending.next({ items: [access('video-a', 'old'), access('video-b', 'valid')] });
    pending.complete();

    expect(received.map((items) => items.map((item) => item.id)))
      .toEqual([['video-b']]);
    expect(internal.accessCache.size).toBe(1);
    expect([...internal.accessCache.keys()][0]).toContain('video-b');
  });

  it('limita histórico de revogação e invalida refresh pendente, diferido e replay', () => {
    const { service, internal, projection, access } = createInvalidationFixture();
    const a = projection('video-a');
    const b = projection('video-b');
    const c = projection('video-c');
    const pending = new Subject<{ items: IPublicVideoAccess[] }>();
    const request = vi.fn()
      .mockReturnValueOnce(of({ items: [access(a.id, 'old')] }))
      .mockReturnValueOnce(pending);
    internal.requestAccessUrls$ = request;
    const old$ = service.refreshPublicVideoUrl$(a);
    const results: unknown[] = [];
    old$.subscribe(item => results.push(item));
    expect(results[0]).toMatchObject({ url: 'https://example.test/old' });
    const late: unknown[] = [];
    service.refreshPublicVideoUrl$(b).subscribe(item => late.push(item));
    const deferred$ = service.refreshPublicVideoUrl$(c);
    const oldKey = internal.buildCacheKey(a);
    service.invalidatePublicVideoAccess(a);
    for (let i = 1; i < PUBLIC_MEDIA_INVALIDATION_MAX_ENTRIES; i++) {
      service.invalidatePublicVideoAccess(projection('revoked-' + i));
    }
    const history = service as unknown as { invalidationRevisionByVideo: Map<string, number> };
    expect(history.invalidationRevisionByVideo.size).toBe(PUBLIC_MEDIA_INVALIDATION_MAX_ENTRIES);
    service.invalidatePublicVideoAccess(a);
    expect(internal.buildCacheKey(a)).toBe(oldKey);
    service.invalidatePublicVideoAccess(projection('overflow'));
    expect(history.invalidationRevisionByVideo.size).toBe(1);
    expect(internal.buildCacheKey(a)).not.toBe(oldKey);
    expect(internal.accessCache.size).toBe(0);
    expect(internal.inFlightRefreshes.size).toBe(0);
    old$.subscribe(item => late.push(item));
    deferred$.subscribe(item => late.push(item));
    pending.next({ items: [access(b.id, 'late')] });
    pending.complete();
    expect(late).toEqual([null, null, null]);
    expect(internal.accessCache.size).toBe(0);
    expect(request).toHaveBeenCalledTimes(2);
    request.mockReturnValueOnce(of({ items: [access(a.id, 'fresh')] }));
    service.refreshPublicVideoUrl$(a).subscribe(item => results.push(item));
    expect(results.at(-1)).toMatchObject({ url: 'https://example.test/fresh' });
  });

  it('coalesce somente a mesma versão e não registra refresh sem assinatura', () => {
    const { service, internal, projection, access } = createInvalidationFixture();
    const first = { ...projection('video-a'), assetVersion: 100 };
    const second = { ...first, assetVersion: 200 };
    const old = new Subject<{ items: IPublicVideoAccess[] }>();
    const current = new Subject<{ items: IPublicVideoAccess[] }>();
    const request = vi.fn().mockReturnValueOnce(old).mockReturnValueOnce(current);
    internal.requestAccessUrls$ = request;
    const deferred$ = service.refreshPublicVideoUrl$(first);
    expect(internal.inFlightRefreshes.size).toBe(0);
    const received: unknown[] = [];
    deferred$.subscribe(item => received.push(item));
    service.refreshPublicVideoUrl$(first).subscribe(item => received.push(item));
    service.refreshPublicVideoUrl$(second).subscribe(item => received.push(item));
    expect(request).toHaveBeenCalledTimes(2);
    expect(internal.inFlightRefreshes.size).toBe(2);
    old.next({ items: [access(first.id, 'first')] });
    old.complete();
    expect(received).toEqual([
      expect.objectContaining({ assetVersion: 100 }),
      expect.objectContaining({ assetVersion: 100 }),
    ]);
    expect(internal.inFlightRefreshes.size).toBe(1);
    service.invalidatePublicVideoAccess(first);
    expect(internal.inFlightRefreshes.size).toBe(0);
    current.next({ items: [access(second.id, 'second')] });
    current.complete();
    expect(received.at(-1)).toBeNull();
    expect(internal.accessCache.size).toBe(0);
  });

  it('invalida todas as versões mesmo se a projeção foi moderada', () => {
    const { service, internal, projection, access } = createInvalidationFixture();
    const candidate = projection('video-a');
    internal.accessCache.set(
      internal.buildCacheKey({ ...candidate, assetVersion: 100 }),
      access('video-a', 'first')
    );
    internal.accessCache.set(
      internal.buildCacheKey({ ...candidate, assetVersion: 200 }),
      access('video-a', 'second')
    );
    internal.accessCache.set(
      internal.buildCacheKey(projection('video-b')),
      access('video-b', 'other')
    );

    // Simula snapshot restrito: a invalidação depende da identidade,
    // não da compatibilidade com uma projeção pública APPROVED.
    const hiddenVideo = { ...candidate, moderationStatus: 'HIDDEN' as const };
    service.invalidatePublicVideoAccess(hiddenVideo);

    expect(internal.accessCache.size).toBe(1);
    expect([...internal.accessCache.keys()][0]).toContain('video-b');
  });

});
