import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { Observable, defer, forkJoin, of, throwError } from 'rxjs';
import {
  catchError,
  distinctUntilChanged,
  finalize,
  map,
  shareReplay,
  switchMap,
} from 'rxjs/operators';

import {
  IPublicVideoAccess,
  IPublicVideoItem,
  IPublicVideoProjection,
} from 'src/app/core/interfaces/media/i-public-video-item';
import { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';
import { FirestoreContextService } from 'src/app/core/services/data-handling/firestore/core/firestore-context.service';
import { MediaApplicationErrorService } from './media-application-error.service';
import {
  buildPublicMediaAccessCacheKey,
  PUBLIC_MEDIA_INVALIDATION_MAX_ENTRIES,
} from './public-media-access-cache-key';
import {
  buildPublicVideoKey,
  hydratePublicVideoItem,
  hydratePublicVideoPreviewItem,
  isPublicVideoAccessUsable,
  isPublicVideoPreviewAccessUsable,
  mapPublicVideoProjection,
} from './public-video-item.mapper';
import { PublicVideoOwnerEnrichmentService } from './public-video-owner-enrichment.service';

type TPublicVideoAccessMode = 'PREVIEW' | 'PLAYBACK';

interface PublicVideoAccessRequestItem {
  ownerUid: string;
  videoId: string;
}

interface PublicVideoAccessRequest {
  items: PublicVideoAccessRequestItem[];
  mode: TPublicVideoAccessMode;
}

interface PublicVideoAccessResponse {
  items: IPublicVideoAccess[];
}

const MAX_ITEMS_PER_REQUEST = 16;
const MAX_ACCESS_CACHE_ENTRIES = 128;
const CACHE_EXPIRY_SAFETY_MS = 30_000;

@Injectable({ providedIn: 'root' })
export class PublicVideoAccessService {
  private readonly destroyRef = inject(DestroyRef);
  private readonly functions = inject(Functions);
  private readonly ownerEnrichment = inject(PublicVideoOwnerEnrichmentService);
  private readonly accessCache = new Map<string, IPublicVideoAccess>();
  private readonly inFlightRefreshes = new Map<
    string,
    Observable<IPublicVideoItem | null>
  >();
  private lastSessionUid: string | null | undefined = undefined;
  private sessionEpoch = 0;
  // A per-video fence rejects results started before an explicit invalidation.
  private readonly invalidationRevisionByVideo = new Map<string, number>();
  private invalidationSequence = 0;

  constructor(
    private readonly firestoreCtx: FirestoreContextService,
    private readonly authSession: AuthSessionService,
    private readonly errorHandler: MediaApplicationErrorService
  ) {
    this.authSession.uid$
      .pipe(
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((uid) => {
        const normalizedUid = uid?.trim() || null;

        if (this.lastSessionUid !== normalizedUid) {
          this.invalidateSessionAccess();
        }

        this.lastSessionUid = normalizedUid;
      });
    // Operational replacement/revocation may preserve the UID.
    this.errorHandler.observeSessionChanges$().pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => this.invalidateSessionAccess());
    this.destroyRef.onDestroy(() => this.invalidateSessionAccess());
  }

  private invalidateSessionAccess(): void {
    this.sessionEpoch += 1;
    this.accessCache.clear();
    this.inFlightRefreshes.clear();
    this.invalidationRevisionByVideo.clear();
    this.invalidationSequence = 0;
  }

  /**
   * Hidrata apenas o necessário para cards/rails/showcase.
   * O backend não verifica nem assina o arquivo de vídeo neste modo.
   */
  hydratePublicVideoPreviews$(
    projections: readonly IPublicVideoProjection[]
  ): Observable<IPublicVideoItem[]> {
    return this.hydrateWithOwnerEnrichment$(projections, 'PREVIEW');
  }

  /**
   * Hidrata acesso completo ao arquivo de vídeo.
   * Deve ser usado somente quando playback realmente será iniciado.
   */
  hydratePublicVideoUrls$(
    projections: readonly IPublicVideoProjection[]
  ): Observable<IPublicVideoItem[]> {
    return this.hydrateWithOwnerEnrichment$(projections, 'PLAYBACK');
  }

  private hydrateWithOwnerEnrichment$(
    projections: readonly IPublicVideoProjection[],
    mode: TPublicVideoAccessMode
  ): Observable<IPublicVideoItem[]> {
    const sessionScope = this.currentSessionScope();
    // Fence deferred subscriptions and enrichment before either can authorize media.
    const revisions = this.captureInvalidationRevisions(projections);
    return defer(() => {
      if (sessionScope !== this.currentSessionScope()) return of([]);
      const current = projections.filter(item => this.isCurrentVideoRevision(item, revisions));
      if (!current.length) return of([]);
      return this.ownerEnrichment.enrich$(current).pipe(
        switchMap(enriched => sessionScope === this.currentSessionScope()
          ? this.hydrateAccess$(enriched, mode, revisions) : of([])),
        map(items => sessionScope === this.currentSessionScope()
          ? items.filter(item => this.isCurrentVideoRevision(item, revisions)) : [])
      );
    });
  }

  private captureInvalidationRevisions(
    projections: readonly IPublicVideoProjection[]
  ): ReadonlyMap<string, number> {
    const revisions = new Map<string, number>();
    for (const item of projections) {
      const ownerUid = item.ownerUid?.trim();
      const id = item.id?.trim();
      if (!ownerUid || !id) continue;
      const key = buildPublicVideoKey(ownerUid, id);
      revisions.set(key, this.currentInvalidationRevision(key));
    }
    return revisions;
  }

  private isCurrentVideoRevision(
    item: Pick<IPublicVideoProjection, 'ownerUid' | 'id'>,
    revisions: ReadonlyMap<string, number>
  ): boolean {
    const ownerUid = item.ownerUid?.trim();
    const id = item.id?.trim();
    if (!ownerUid || !id) return false;
    const key = buildPublicVideoKey(ownerUid, id);
    return revisions.get(key) === this.currentInvalidationRevision(key);
  }

  /**
   * Renova um único item sem reutilizar a URL de playback cacheada.
   * Chamadas concorrentes para o mesmo vídeo compartilham a mesma requisição.
   */
  refreshPublicVideoUrl$(
    candidate: IPublicVideoProjection
  ): Observable<IPublicVideoItem | null> {
    const projection = this.normalizeProjection(candidate);

    if (!projection) {
      return of(null);
    }

    const sessionScope = this.currentSessionScope();
    const identityKey = buildPublicVideoKey(projection.ownerUid, projection.id);
    const requestRevision = this.currentInvalidationRevision(identityKey);
    const refreshKey = this.buildCacheKey(projection, sessionScope);
    const isCurrent = () => sessionScope === this.currentSessionScope() &&
      requestRevision === this.currentInvalidationRevision(identityKey);
    let shared$: Observable<IPublicVideoItem | null> | undefined;

    // Register only on subscription; an unused Observable must not retain a map entry.
    return defer(() => {
      if (!isCurrent()) return of(null);
      if (shared$) return shared$;
      const inFlight = this.inFlightRefreshes.get(refreshKey);
      if (inFlight) {
        shared$ = inFlight;
        return shared$;
      }
      this.accessCache.delete(refreshKey);
      const refresh$: Observable<IPublicVideoItem | null> = defer(() => isCurrent()
        ? this.requestAccessUrls$([projection], 'PLAYBACK')
        : of({ items: [] } as PublicVideoAccessResponse)
      ).pipe(
        map((response) => {
          // A promise de uma callable pode concluir depois de logout/troca A→B.
          // Nunca entregar nem armazenar a credencial da sessão anterior.
          if (
            sessionScope !== this.currentSessionScope() ||
            requestRevision !== this.currentInvalidationRevision(identityKey)
          ) {
            return null;
          }
  
          const now = Date.now();
          const access = (response.items ?? []).find((item) =>
            buildPublicVideoKey(item.ownerUid, item.videoId) === identityKey
          );
  
          if (!access || !isPublicVideoAccessUsable(projection, access, now)) {
            return null;
          }
  
          this.setAccessCache(projection, access, sessionScope);
          return hydratePublicVideoItem(projection, access, now);
        }),
        finalize(() => {
          if (this.inFlightRefreshes.get(refreshKey) === refresh$) {
            this.inFlightRefreshes.delete(refreshKey);
          }
        }),
        shareReplay({ bufferSize: 1, refCount: false })
      );

      shared$ = refresh$;
      this.inFlightRefreshes.set(refreshKey, refresh$);
      return refresh$;
    }).pipe(
      // Replay is downstream of the shared response: check each subscriber.
      map(item => isCurrent() && item &&
        isPublicVideoAccessUsable(projection, {
          ownerUid: item.ownerUid, videoId: item.id, url: item.url,
          posterUrl: item.posterUrl, expiresAt: item.accessExpiresAt,
        }, Date.now()) ? item : null)
    );
  }

  invalidatePublicVideoAccess(
    candidate: Pick<IPublicVideoProjection, 'ownerUid' | 'id'>
  ): void {
    // A now-hidden or restricted projection must still revoke its old cache.
    const ownerUid = String(candidate?.ownerUid ?? '').trim();
    const videoId = String(candidate?.id ?? '').trim();

    if (!ownerUid || !videoId) {
      return;
    }

    const identityKey = buildPublicVideoKey(ownerUid, videoId);
    // Never evict a single fence: a delayed request could otherwise see
    // revision zero again. Rotate the entire access namespace on overflow.
    if (!this.invalidationRevisionByVideo.has(identityKey) &&
        this.invalidationRevisionByVideo.size >= PUBLIC_MEDIA_INVALIDATION_MAX_ENTRIES) {
      this.invalidateSessionAccess();
    }
    this.invalidationRevisionByVideo.set(identityKey, ++this.invalidationSequence);

    const sessionScope = this.currentSessionScope();
    // Remove all binary versions of this video in the current session.
    const prefix = `${sessionScope}:public-video-access:${ownerUid}:${videoId}:`;
    for (const key of this.accessCache.keys()) {
      if (key.startsWith(prefix)) {
        this.accessCache.delete(key);
      }
    }

    // The next refresh must not share an obsolete in-flight request.
    for (const key of this.inFlightRefreshes.keys()) {
      if (key.startsWith(prefix)) this.inFlightRefreshes.delete(key);
    }
  }

  private currentInvalidationRevision(identityKey: string): number {
    return this.invalidationRevisionByVideo.get(identityKey) ?? 0;
  }

  private hydrateAccess$(
    projections: readonly IPublicVideoProjection[],
    mode: TPublicVideoAccessMode,
    revisions = this.captureInvalidationRevisions(projections)
  ): Observable<IPublicVideoItem[]> {
    const eligible = projections.flatMap((candidate) => {
      const projection = this.normalizeProjection(candidate);
      return projection && this.isCurrentVideoRevision(projection, revisions)
        ? [projection] : [];
    });

    if (!eligible.length) {
      return of([]);
    }

    const sessionScope = this.currentSessionScope();
    const resolved = new Map<string, IPublicVideoAccess>();
    const pending: IPublicVideoProjection[] = [];
    const now = Date.now();

    for (const projection of eligible) {
      const cacheKey = this.buildCacheKey(projection, sessionScope);
      const cached = this.accessCache.get(cacheKey);
      const usable = mode === 'PLAYBACK'
        ? isPublicVideoAccessUsable(projection, cached, now)
        : isPublicVideoPreviewAccessUsable(projection, cached, now);

      if (
        cached &&
        cached.expiresAt > now + CACHE_EXPIRY_SAFETY_MS &&
        usable
      ) {
        this.touchAccessCache(cacheKey, cached);
        resolved.set(
          buildPublicVideoKey(projection.ownerUid, projection.id),
          cached
        );
        continue;
      }

      if (cached) {
        this.accessCache.delete(cacheKey);
      }

      pending.push(projection);
    }

    if (!pending.length) {
      return of(this.materializeItems(eligible, resolved, now, mode, revisions));
    }

    const requests = this.chunkItems(pending, MAX_ITEMS_PER_REQUEST).map(
      (chunk) => this.requestAccessUrls$(chunk, mode)
    );

    return forkJoin(requests).pipe(
      map((responses) => {
        if (sessionScope !== this.currentSessionScope()) {
          return [];
        }

        const projectionByIdentity = new Map(
          eligible.map((projection) => [
            buildPublicVideoKey(projection.ownerUid, projection.id),
            projection,
          ])
        );

        for (const response of responses) {
          for (const access of response.items ?? []) {
            const identityKey = buildPublicVideoKey(
              access.ownerUid,
              access.videoId
            );
            const projection = projectionByIdentity.get(identityKey);
            if (
              revisions.get(identityKey) !==
              this.currentInvalidationRevision(identityKey)
            ) {
              continue;
            }
            const responseNow = Date.now();
            const usable = projection && (mode === 'PLAYBACK'
              ? isPublicVideoAccessUsable(projection, access, responseNow)
              : isPublicVideoPreviewAccessUsable(projection, access, responseNow));

            if (!projection || !usable) {
              continue;
            }

            resolved.set(identityKey, access);
            this.setAccessCache(projection, access, sessionScope);
          }
        }

        return this.materializeItems(
          eligible, resolved, Date.now(), mode, revisions
        );
      }),
      shareReplay({ bufferSize: 1, refCount: true })
    );
  }

  private requestAccessUrls$(
    projections: readonly IPublicVideoProjection[],
    mode: TPublicVideoAccessMode
  ): Observable<PublicVideoAccessResponse> {
    return this.firestoreCtx.deferPromise$(async () => {
      const callable = httpsCallable<
        PublicVideoAccessRequest,
        PublicVideoAccessResponse
      >(this.functions, 'getPublicVideoAccessUrls');
      const response = await callable({
        mode,
        items: projections.map((projection) => ({
          ownerUid: projection.ownerUid,
          videoId: projection.id,
        })),
      });

      return response.data;
    }).pipe(
      catchError((error: unknown) => {
        this.reportError(error, {
          op: 'requestAccessUrls$',
          mode,
          count: projections.length,
        });

        return throwError(() => error);
      })
    );
  }

  private materializeItems(
    projections: readonly IPublicVideoProjection[],
    resolved: ReadonlyMap<string, IPublicVideoAccess>,
    now: number,
    mode: TPublicVideoAccessMode,
    revisions: ReadonlyMap<string, number>
  ): IPublicVideoItem[] {
    return projections.flatMap((projection) => {
      const identityKey = buildPublicVideoKey(projection.ownerUid, projection.id);
      if (
        revisions.get(identityKey) !==
        this.currentInvalidationRevision(identityKey)
      ) {
        return [];
      }
      const access = resolved.get(identityKey);
      const item = access
        ? mode === 'PLAYBACK'
          ? hydratePublicVideoItem(projection, access, now)
          : hydratePublicVideoPreviewItem(projection, access, now)
        : null;

      return item ? [item] : [];
    });
  }

  private normalizeProjection(
    candidate: IPublicVideoProjection
  ): IPublicVideoProjection | null {
    const projection = mapPublicVideoProjection({
      documentId: candidate.id,
      expectedOwnerUid: candidate.ownerUid,
      data: candidate,
    });

    if (!projection || !this.isEligibleProjection(projection)) {
      return null;
    }

    // O mapper ignora atributos não persistentes. Repor somente o marcador
    // criado pelo enriquecimento público na mesma operação, nunca do backend.
    return candidate.ownerIdentityFromPublicProfile === true
      ? { ...projection, ownerIdentityFromPublicProfile: true }
      : projection;
  }

  private isEligibleProjection(
    projection: IPublicVideoProjection
  ): boolean {
    return !!projection.ownerUid?.trim() &&
      !!projection.id?.trim() &&
      projection.mediaType === 'VIDEO' &&
      (projection.visibility === 'PUBLIC' || projection.visibility === 'FRIENDS') &&
      projection.moderationStatus === 'APPROVED' &&
      projection.assetAccess === 'SIGNED_URL';
  }

  private setAccessCache(
    projection: IPublicVideoProjection,
    access: IPublicVideoAccess,
    sessionScope = this.currentSessionScope()
  ): void {
    const key = this.buildCacheKey(projection, sessionScope);
    this.touchAccessCache(key, access);

    while (this.accessCache.size > MAX_ACCESS_CACHE_ENTRIES) {
      const oldestKey = this.accessCache.keys().next().value as
        | string
        | undefined;
      if (!oldestKey) break;
      this.accessCache.delete(oldestKey);
    }
  }

  private touchAccessCache(
    key: string,
    access: IPublicVideoAccess
  ): void {
    this.accessCache.delete(key);
    this.accessCache.set(key, access);
  }

  private buildCacheKey(
    projection: IPublicVideoProjection,
    sessionScope = this.currentSessionScope()
  ): string {
    const mediaKey = buildPublicMediaAccessCacheKey({
      namespace: 'public-video-access',
      ownerUid: projection.ownerUid,
      mediaId: projection.id,
      assetVersion: projection.assetVersion,
      publishedAt: projection.publishedAt,
    });

    return `${sessionScope}:${mediaKey}`;
  }

  private currentSessionScope(): string {
    if (this.lastSessionUid === undefined) {
      return `session:pending:epoch:${this.sessionEpoch}`;
    }

    const uidScope = this.lastSessionUid
      ? `session:uid:${this.lastSessionUid}`
      : 'session:anonymous';

    return `${uidScope}:epoch:${this.sessionEpoch}`;
  }

  private chunkItems<T>(items: readonly T[], size: number): T[][] {
    const chunks: T[][] = [];

    for (let index = 0; index < items.length; index += size) {
      chunks.push(items.slice(index, index + size));
    }

    return chunks;
  }

  private reportError(
    error: unknown,
    context: Record<string, unknown>
  ): void {
    this.errorHandler.reportSilently(
      error,
      String(context['op'] ?? 'authorizeVideoAccess'),
      'Erro ao autorizar acesso temporário ao vídeo.',
      {
        scope: 'PublicVideoAccessService',
        ...context,
      }
    );
  }

}
