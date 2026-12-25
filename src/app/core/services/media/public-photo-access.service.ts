import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { Observable, defer, forkJoin, of, throwError } from 'rxjs';
import {
  catchError,
  distinctUntilChanged,
  map,
  finalize,
  shareReplay,
  switchMap,
  tap,
} from 'rxjs/operators';

import {
  IPublicPhotoItem,
  IPublicPhotoProjection,
} from 'src/app/core/interfaces/media/i-public-photo-item';
import { SessionReadInFlight } from '@core/services/autentication/auth/session-read-in-flight';
import { ReadQuotaCooldown } from '@core/services/network/read-quota-cooldown';
import { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';
import { FirestoreContextService } from 'src/app/core/services/data-handling/firestore/core/firestore-context.service';
import { MediaApplicationErrorService } from './media-application-error.service';
import {
  normalizeOfficialMediaContextProjection,
} from './official-media-context.projection';
import {
  buildPublicMediaAccessCacheKey,
  PUBLIC_MEDIA_INVALIDATION_MAX_ENTRIES,
} from './public-media-access-cache-key';
import { PublicPhotoOwnerEnrichmentService } from './public-photo-owner-enrichment.service';

interface PublicPhotoAccessRequestItem {
  ownerUid: string;
  photoId: string;
}

interface PublicPhotoAccessRequest {
  items: PublicPhotoAccessRequestItem[];
}

interface PublicPhotoAccessResponseItem {
  ownerUid: string;
  photoId: string;
  url: string;
  expiresAt: number;
}

interface PublicPhotoAccessResponse {
  items: PublicPhotoAccessResponseItem[];
}

interface PublicPhotoAccessCacheEntry {
  url: string;
  expiresAt: number;
}

const MAX_ITEMS_PER_REQUEST = 32;
const CACHE_EXPIRY_SAFETY_MS = 30_000;
export const PUBLIC_PHOTO_ACCESS_CACHE_MAX_ENTRIES = 192;

export function isSupportedPublicPhotoAccessAudience(value: unknown): boolean {
  const visibility = String(value ?? '').trim().toUpperCase();
  return visibility === 'PUBLIC' || visibility === 'FRIENDS';
}

@Injectable({ providedIn: 'root' })
export class PublicPhotoAccessService {
  private readonly destroyRef = inject(DestroyRef);
  private readonly functions = inject(Functions);
  private readonly ownerEnrichment = inject(PublicPhotoOwnerEnrichmentService);
  private readonly inFlight: SessionReadInFlight<PublicPhotoAccessResponse>;
  // Index only pending batch members; authorization remains in SessionReadInFlight.
  private readonly pendingAccessByItem = new Map<string, Observable<PublicPhotoAccessResponse>>();
  private readonly quotaCooldown = new ReadQuotaCooldown();
  private readonly accessCache = new Map<
    string,
    PublicPhotoAccessCacheEntry
  >();
  private lastSessionUid: string | null | undefined = undefined;
  // UID sozinho não diferencia logout→login na mesma conta.
  private sessionEpoch = 0;
  private readonly invalidationRevisionByPhoto = new Map<string, number>();
  private invalidationSequence = 0;

  constructor(
    private readonly firestoreCtx: FirestoreContextService,
    private readonly authSession: AuthSessionService,
    private readonly errorHandler: MediaApplicationErrorService
  ) {
    this.inFlight = new SessionReadInFlight(this.authSession);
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
    this.pendingAccessByItem.clear();
    this.invalidationRevisionByPhoto.clear();
    this.invalidationSequence = 0;
  }

  invalidatePublicPhotoAccess(
    candidate: Pick<IPublicPhotoProjection, 'ownerUid' | 'id'>
  ): void {
    const ownerUid = String(candidate?.ownerUid ?? '').trim();
    const photoId = String(candidate?.id ?? '').trim();
    if (!ownerUid || !photoId) return;

    const identityKey = this.buildIdentityKey(ownerUid, photoId);
    // Never evict a single fence: a delayed request could otherwise see
    // revision zero again. Rotate the entire access namespace on overflow.
    if (!this.invalidationRevisionByPhoto.has(identityKey) &&
        this.invalidationRevisionByPhoto.size >= PUBLIC_MEDIA_INVALIDATION_MAX_ENTRIES) {
      this.invalidateSessionAccess();
    }
    this.invalidationRevisionByPhoto.set(identityKey, ++this.invalidationSequence);
    const prefix = `${this.currentSessionScope()}:public-photo-access:${ownerUid}:${photoId}:`;
    for (const key of this.accessCache.keys()) {
      if (key.startsWith(prefix)) this.accessCache.delete(key);
    }
  }

  private currentInvalidationRevision(identityKey: string): number {
    return this.invalidationRevisionByPhoto.get(identityKey) ?? 0;
  }

  private isCurrentPhotoRevision(
    photo: Pick<IPublicPhotoProjection, 'ownerUid' | 'id'>,
    revisions: ReadonlyMap<string, number>
  ): boolean {
    const key = this.buildIdentityKey(photo.ownerUid, photo.id);
    return revisions.get(key) === this.currentInvalidationRevision(key);
  }

  hydratePublicPhotoUrls$(
    projections: readonly IPublicPhotoProjection[]
  ): Observable<IPublicPhotoItem[]> {
    const normalized = projections.map((projection) => ({
      ...projection,
      officialMediaContext: normalizeOfficialMediaContextProjection(
        projection.officialMediaContext
      ),
    }));

    const sessionScope = this.currentSessionScope();
    // Capture before enrichment, including deferred subscriptions.
    const revisions = new Map(normalized.filter(photo =>
      !!photo.ownerUid?.trim() && !!photo.id?.trim()
    ).map(photo => {
      const key = this.buildIdentityKey(photo.ownerUid, photo.id);
      return [key, this.currentInvalidationRevision(key)] as const;
    }));
    return defer(() => {
      if (sessionScope !== this.currentSessionScope()) return of([]);
      const current = normalized.filter(photo =>
        !!photo.ownerUid?.trim() && !!photo.id?.trim() &&
        this.isCurrentPhotoRevision(photo, revisions)
      );
      if (!current.length) return of([]);
      return this.ownerEnrichment.enrich$(current).pipe(
        switchMap((enriched) => sessionScope === this.currentSessionScope()
          ? this.hydrateAccess$(enriched, revisions) : of([])),
        map(items => sessionScope === this.currentSessionScope()
          ? items.filter(item => this.isCurrentPhotoRevision(item, revisions))
          : [])
      );
    });
  }

  private hydrateAccess$(
    projections: readonly IPublicPhotoProjection[],
    revisions: ReadonlyMap<string, number>
  ): Observable<IPublicPhotoItem[]> {
    const eligible = projections.filter((projection) =>
      this.isEligibleProjection(projection) &&
      this.isCurrentPhotoRevision(projection, revisions)
    );

    if (!eligible.length) {
      return of([]);
    }

    const sessionScope = this.currentSessionScope();
    const resolvedAccess = new Map<string, PublicPhotoAccessCacheEntry>();
    const projectionByIdentity = new Map(
      eligible.map((projection) => [
        this.buildIdentityKey(projection.ownerUid, projection.id),
        projection,
      ])
    );
    const pending: IPublicPhotoProjection[] = [];
    const now = Date.now();

    for (const projection of eligible) {
      const cacheKey = this.buildCacheKey(projection, sessionScope);
      const cached = this.getCachedAccess(cacheKey, now);

      if (cached) {
        resolvedAccess.set(
          this.buildIdentityKey(projection.ownerUid, projection.id),
          cached
        );
        continue;
      }

      pending.push(projection);
    }

    if (!pending.length) {
      return of(this.materializeItems(eligible, resolvedAccess, revisions));
    }

    const requests = this.chunkItems(pending, MAX_ITEMS_PER_REQUEST).map(
      (chunk) => this.sharePendingAccess$(chunk, sessionScope, revisions)
    );

    return forkJoin(requests).pipe(
      map((responses) => {
        if (sessionScope !== this.currentSessionScope()) {
          return [];
        }

        for (const response of responses) {
          for (const accessItem of response.items) {
            const identityKey = this.buildIdentityKey(
              accessItem.ownerUid,
              accessItem.photoId
            );
            const projection = projectionByIdentity.get(identityKey);

            const access: PublicPhotoAccessCacheEntry = {
              url: accessItem.url,
              expiresAt: accessItem.expiresAt,
            };

            if (!projection || !this.isCurrentPhotoRevision(projection, revisions) ||
                !this.isCurrentAccess(access, Date.now())) {
              continue;
            }

            resolvedAccess.set(identityKey, access);
            this.setCachedAccess(
              this.buildCacheKey(projection, sessionScope),
              access
            );
          }
        }

        return this.materializeItems(eligible, resolvedAccess, revisions);
      }),
      shareReplay({ bufferSize: 1, refCount: true })
    );
  }

  private sharePendingAccess$(
    projections: readonly IPublicPhotoProjection[],
    sessionScope: string,
    revisions: ReadonlyMap<string, number>
  ): Observable<PublicPhotoAccessResponse> {
    return defer(() => {
      if (sessionScope !== this.currentSessionScope()) return of({ items: [] });
      const current = projections.filter(photo => this.isCurrentPhotoRevision(photo, revisions));
      const keyFor = (photo: IPublicPhotoProjection) => JSON.stringify([
        this.buildCacheKey(photo, sessionScope),
        revisions.get(this.buildIdentityKey(photo.ownerUid, photo.id)),
      ]);
      const requested = new Map<Observable<PublicPhotoAccessResponse>, Set<string>>();
      const missing = new Map<string, IPublicPhotoProjection>();
      const include = (stream: Observable<PublicPhotoAccessResponse>, photo: IPublicPhotoProjection) => {
        const identities = requested.get(stream) ?? new Set<string>();
        identities.add(this.buildIdentityKey(photo.ownerUid, photo.id));
        requested.set(stream, identities);
      };
      for (const photo of current) {
        const key = keyFor(photo);
        const existing = this.pendingAccessByItem.get(key);
        if (existing) include(existing, photo);
        else missing.set(key, photo);
      }
      let releaseUnstarted = () => {};
      if (missing.size) {
        const photos = [...missing.values()];
        const release = () => {
          for (const key of missing.keys()) {
            if (this.pendingAccessByItem.get(key) === stream$) this.pendingAccessByItem.delete(key);
          }
        };
        let started = false;
        const stream$ = new Observable<PublicPhotoAccessResponse>(subscriber => {
          if (subscriber.closed) return;
          started = true;
          return this.requestAccessUrls$(photos, sessionScope, revisions).subscribe(subscriber);
        }).pipe(
          tap({ next: release, error: release, complete: release }),
          finalize(release),
          // Keep the pending index alive until the canonical read settles.
          shareReplay({ bufferSize: 1, refCount: false })
        );
        releaseUnstarted = () => { if (!started) release(); };
        for (const [key, photo] of missing) {
          this.pendingAccessByItem.set(key, stream$);
          include(stream$, photo);
        }
      }
      if (!requested.size) return of({ items: [] });
      return forkJoin([...requested].map(([stream, identities]) => stream.pipe(
        map(response => ({ items: response.items.filter(item =>
          identities.has(this.buildIdentityKey(item.ownerUid, item.photoId))
        ) }))
      ))).pipe(
        map(responses => ({ items: responses.flatMap(response => response.items) })),
        finalize(releaseUnstarted)
      );
    });
  }

  private requestAccessUrls$(
    projections: readonly IPublicPhotoProjection[],
    sessionScope: string,
    revisions: ReadonlyMap<string, number>
  ): Observable<PublicPhotoAccessResponse> {
    return defer(() => {
      const viewerUid = this.authSession.currentAuthUser?.uid?.trim() ?? '';
      const cooldown = this.quotaCooldown.active(viewerUid);
      if (cooldown) return throwError(() => cooldown.error);

      if (sessionScope !== this.currentSessionScope() ||
          projections.some(photo => !this.isCurrentPhotoRevision(photo, revisions))) {
        return of({ items: [] });
      }
      const requestKey = JSON.stringify([sessionScope, projections.map(photo => [
        this.buildCacheKey(photo, sessionScope),
        revisions.get(this.buildIdentityKey(photo.ownerUid, photo.id)),
      ])]);
      return this.inFlight.read$(requestKey, () => this.firestoreCtx.deferPromise$(async () => {
        const callable = httpsCallable<
          PublicPhotoAccessRequest,
          PublicPhotoAccessResponse
        >(this.functions, 'getPublicPhotoAccessUrls');
        const response = await callable({
          items: projections.map((projection) => ({
            ownerUid: projection.ownerUid,
            photoId: projection.id,
          })),
        });

        return response.data;
      }).pipe(tap({ error: (error: unknown) => this.quotaCooldown.record(viewerUid, error) })), viewerUid);
    }).pipe(
      catchError((error: unknown) => {
        this.reportError(error, {
          op: 'requestAccessUrls$',
          count: projections.length,
        });

        return throwError(() => error);
      })
    );
  }

  private materializeItems(
    projections: readonly IPublicPhotoProjection[],
    resolvedAccess: ReadonlyMap<string, PublicPhotoAccessCacheEntry>,
    revisions: ReadonlyMap<string, number>
  ): IPublicPhotoItem[] {
    const now = Date.now();
    return projections.flatMap((projection) => {
      const access = resolvedAccess.get(
        this.buildIdentityKey(projection.ownerUid, projection.id)
      );

      // Cached entries may expire while another item in the batch is pending.
      if (!this.isCurrentPhotoRevision(projection, revisions) ||
          !access || !this.isCurrentAccess(access, now)) {
        return [];
      }

      return [{
        ...projection,
        url: access.url,
      }];
    });
  }

  private isCurrentAccess(
    access: PublicPhotoAccessCacheEntry,
    now: number
  ): boolean {
    return this.isHttpUrl(access.url) &&
      Number.isFinite(access.expiresAt) &&
      access.expiresAt > now;
  }

  private isEligibleProjection(
    projection: IPublicPhotoProjection
  ): boolean {
    return (
      !!projection.ownerUid?.trim() &&
      !!projection.id?.trim() &&
      isSupportedPublicPhotoAccessAudience(projection.visibility) &&
      projection.moderationStatus === 'APPROVED' &&
      projection.assetAccess === 'SIGNED_URL'
    );
  }

  private buildCacheKey(
    projection: IPublicPhotoProjection,
    sessionScope = this.currentSessionScope()
  ): string {
    const mediaKey = buildPublicMediaAccessCacheKey({
      namespace: 'public-photo-access',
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

  private getCachedAccess(
    cacheKey: string,
    now: number
  ): PublicPhotoAccessCacheEntry | null {
    const cached = this.accessCache.get(cacheKey);

    if (
      !cached ||
      !this.isCurrentAccess(cached, now + CACHE_EXPIRY_SAFETY_MS)
    ) {
      if (cached) {
        this.accessCache.delete(cacheKey);
      }
      return null;
    }

    // Map mantém ordem de inserção: remover + reinserir promove para MRU.
    this.accessCache.delete(cacheKey);
    this.accessCache.set(cacheKey, cached);
    return cached;
  }

  private setCachedAccess(
    cacheKey: string,
    entry: PublicPhotoAccessCacheEntry
  ): void {
    if (
      !cacheKey ||
      !this.isHttpUrl(entry.url) ||
      !Number.isFinite(entry.expiresAt)
    ) {
      return;
    }

    this.accessCache.delete(cacheKey);
    this.accessCache.set(cacheKey, entry);
    this.enforceAccessCacheLimit();
  }

  private enforceAccessCacheLimit(): void {
    while (
      this.accessCache.size >
      PUBLIC_PHOTO_ACCESS_CACHE_MAX_ENTRIES
    ) {
      const oldestKey = this.accessCache.keys().next().value as
        | string
        | undefined;

      if (!oldestKey) {
        break;
      }

      this.accessCache.delete(oldestKey);
    }
  }

  private buildIdentityKey(ownerUid: string, photoId: string): string {
    return `${ownerUid.trim()}:${photoId.trim()}`;
  }

  private chunkItems<T>(items: readonly T[], size: number): T[][] {
    const chunks: T[][] = [];

    for (let index = 0; index < items.length; index += size) {
      chunks.push(items.slice(index, index + size));
    }

    return chunks;
  }

  private isHttpUrl(value: string): boolean {
    return /^https?:\/\//i.test(String(value ?? '').trim());
  }

  private reportError(
    error: unknown,
    context: Record<string, unknown>
  ): void {
    this.errorHandler.reportSilently(
      error,
      String(context['op'] ?? 'authorizePhotoAccess'),
      'Erro ao autorizar acesso temporário à foto.',
      {
        scope: 'PublicPhotoAccessService',
        ...context,
      }
    );
  }

}
