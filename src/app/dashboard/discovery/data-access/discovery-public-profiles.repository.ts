// src/app/dashboard/discovery/data-access/discovery-public-profiles.repository.ts
// -----------------------------------------------------------------------------
// Repositório paginado da Discovery V2.
//
// A listagem passa exclusivamente pela fronteira backend-time canônica.
// O cliente não enumera public_profiles nem decide elegibilidade temporal.
// -----------------------------------------------------------------------------

import { Injectable, inject } from '@angular/core';

import { EMPTY, Observable, Subject, concat, defer, of, throwError } from 'rxjs';
import { filter, map, switchMap, take, takeUntil, tap } from 'rxjs/operators';

import {
  PublicProfileReadBoundaryService,
} from 'src/app/core/services/discovery/public-profile-read-boundary.service';
import { AccessControlService } from '@core/services/autentication/auth/access-control.service';
import { CacheService } from 'src/app/core/services/general/cache/cache.service';

import {
  CachedDiscoveryFeedPage,
  DiscoveryFeedCursor,
  DiscoveryFeedPage,
  DiscoveryFeedRequest,
  buildDiscoveryFeedPageCacheKey,
  buildDiscoveryViewerCachePrefix,
  normalizeDiscoveryCursor,
  normalizeDiscoveryRequest,
} from '../models/discovery-feed-page.model';
import { PublicProfileCard } from '../models/public-profile-card.model';
import { mapPublicProfileCard } from './public-profile-card.mapper';

const DISCOVERY_PAGE_CACHE_TTL_MS = 60_000;

@Injectable({ providedIn: 'root' })
export class DiscoveryPublicProfilesRepository {
  private readonly publicProfileRead = inject(
    PublicProfileReadBoundaryService
  );
  private readonly cache = inject(CacheService);
  private readonly access = inject(AccessControlService);
  private readonly readGenerations = new Map<string, number>();
  private readonly invalidatedViewerPrefixes$ = new Subject<string>();

  /** Invalidates only the current viewer's paginated Discovery pages. */
  invalidateViewerCache$(viewerUid: string): Observable<void> {
    const prefix = buildDiscoveryViewerCachePrefix(viewerUid);
    if (!prefix) {
      return throwError(() => new Error('[DiscoveryPublicProfilesRepository] viewer inválido'));
    }
    return defer(() => {
      // Invalidate before persistence work, including HTTP reads which cannot
      // be aborted when their original subscriber leaves.
      this.readGenerations.set(prefix, (this.readGenerations.get(prefix) ?? 0) + 1);
      this.invalidatedViewerPrefixes$.next(prefix);
      return this.cache.deleteByPrefix$(prefix);
    });
  }

  loadPage$(
    request: DiscoveryFeedRequest,
    cursor: DiscoveryFeedCursor | null = null,
    bypassCache = false
  ): Observable<DiscoveryFeedPage> {
    const normalizedRequest = normalizeDiscoveryRequest(request);
    const normalizedCursor = normalizeDiscoveryCursor(cursor);

    if (!normalizedRequest) {
      return throwError(
        () => new Error('[DiscoveryPublicProfilesRepository] consulta inválida')
      );
    }

    const cacheKey = buildDiscoveryFeedPageCacheKey(
      normalizedRequest,
      normalizedCursor
    );

    // O limite de sessão também pertence ao repositório: consumidores fora do
    // NgRx não podem reidratar memória/IndexedDB ou persistir respostas de A em B.
    return this.access.authUid$.pipe(
      take(1),
      filter((uid) => uid === normalizedRequest.viewerUid),
      switchMap(() => {
        const prefix = buildDiscoveryViewerCachePrefix(normalizedRequest.viewerUid);
        const generation = this.readGenerations.get(prefix);
        const server$ = this.fetchServerPage$(
          normalizedRequest,
          normalizedCursor,
          generation
        ).pipe(
          filter(() => this.readGenerations.get(prefix) === generation),
          tap((page) => {
            const cachedPage: CachedDiscoveryFeedPage = {
              items: page.items,
              nextCursor: page.nextCursor,
              reachedEnd: page.reachedEnd,
              fetchedAt: page.fetchedAt,
            };

            this.cache.set(
              cacheKey,
              cachedPage,
              this.resolveCacheTtl(),
              { persist: true }
            );
          })
        );

        const source$ = bypassCache
          ? server$
          : this.cache.get<CachedDiscoveryFeedPage>(cacheKey).pipe(
              take(1),
              switchMap((cached) =>
                concat(
                  cached
                    ? of<DiscoveryFeedPage>({
                        ...cached,
                        items: cached.items,
                        source: 'cache',
                      })
                    : EMPTY,
                  server$
                )
              )
            );
        return source$.pipe(
          takeUntil(this.invalidatedViewerPrefixes$.pipe(filter((value) => value === prefix))),
          takeUntil(
            this.access.authUid$.pipe(
              filter((uid) => uid !== normalizedRequest.viewerUid)
            )
          )
        );
      })
    );
  }

  /** Explicit nickname search is never persisted or mixed with recommendation pages. */
  searchByNickname$(viewerUid: string, nickname: string): Observable<readonly PublicProfileCard[]> {
    const nicknamePrefix = nickname.trim().toLocaleLowerCase('pt-BR');
    if (nicknamePrefix.length < 2 || nicknamePrefix.length > 80) return of([]);

    return this.access.authUid$.pipe(
      take(1),
      filter((uid) => uid === viewerUid),
      switchMap(() => this.publicProfileRead.read$({
        mode: 'all',
        pageSize: 24,
        filters: { nicknamePrefix },
      }).pipe(
        map((payload) => (payload.items ?? [])
          .map((raw) => mapPublicProfileCard(raw))
          .filter((card): card is PublicProfileCard => card !== null && card.uid !== viewerUid)),
        takeUntil(this.access.authUid$.pipe(filter((uid) => uid !== viewerUid)))
      ))
    );
  }

  /** Contextual hydration: bounded, session-scoped, never persisted. */
  readContextualFriends$(
    request: DiscoveryFeedRequest,
    uids: readonly string[]
  ): Observable<readonly PublicProfileCard[]> {
    return this.readContextualBatch$(request, uids, 24, 'recommendation');
  }

  readContextualProfiles$(
    request: DiscoveryFeedRequest,
    uids: readonly string[],
    limit: 24 | 50 = 24
  ): Observable<readonly PublicProfileCard[]> {
    return this.readContextualBatch$(request, uids, limit, 'visited');
  }

  private readContextualBatch$(
    request: DiscoveryFeedRequest,
    uids: readonly string[],
    limit: 24 | 50,
    context: 'recommendation' | 'visited'
  ): Observable<readonly PublicProfileCard[]> {
    const requested = [...new Set(uids.map(uid => uid.trim()).filter(uid =>
      /^[A-Za-z0-9_-]{1,128}$/.test(uid) && uid !== request.viewerUid
    ))].slice(0, limit);
    if (!requested.length) return of([]);
    const requestedSet = new Set(requested);

    return this.access.authUid$.pipe(
      take(1),
      filter(uid => uid === request.viewerUid),
      switchMap(() => {
        const prefix = buildDiscoveryViewerCachePrefix(request.viewerUid);
        const generation = this.readGenerations.get(prefix);
        const query = context === 'recommendation'
          ? { uids: requested, mode: 'compatible' as const }
          : { uids: requested };
        return this.publicProfileRead.read$(query, request.preferencesRevision, generation).pipe(
          filter(() => this.readGenerations.get(prefix) === generation),
          // A stale server response must not promote an unconfirmed friend.
          map(payload => (payload.items ?? [])
            .filter(raw => context === 'visited' || raw['viewerCompatibilityAllowed'] === true)
            .filter(raw => raw['hideFromDiscovery'] !== true && raw['hideFromOnline'] !== true)
            .map(raw => mapPublicProfileCard(raw))
            .filter((card): card is PublicProfileCard => card !== null && requestedSet.has(card.uid))),
          takeUntil(this.access.authUid$.pipe(filter(uid => uid !== request.viewerUid))),
          takeUntil(this.invalidatedViewerPrefixes$.pipe(filter(value => value === prefix)))
        );
      })
    );
  }

  private resolveCacheTtl(): number {
    return DISCOVERY_PAGE_CACHE_TTL_MS;
  }

  private fetchServerPage$(
    request: DiscoveryFeedRequest,
    cursor: DiscoveryFeedCursor | null,
    generation?: number
  ): Observable<DiscoveryFeedPage> {
    return this.publicProfileRead.read$({
      mode: request.mode,
      pageSize: request.pageSize,
      cursor,
      ...(request.mode === 'all' ? { suggestByIntimateInterests: true } : {}),
    }, request.preferencesRevision, generation).pipe(
      map((payload) => {
        const items = (payload.items ?? [])
          .map((raw) => mapPublicProfileCard(raw))
          .filter((item): item is PublicProfileCard => item !== null);
        const nextCursor = normalizeDiscoveryCursor(payload.nextCursor);
        const availableUids = new Set(items.map(({ uid }) => uid));
        const suggestedOrder = Array.isArray(payload.suggestedOrder)
          ? [...new Set(payload.suggestedOrder)].filter((uid) => availableUids.has(uid))
          : [];

        return {
          items,
          nextCursor,
          reachedEnd: payload.reachedEnd === true || nextCursor === null,
          source: 'server' as const,
          ...(suggestedOrder.length > 1 ? { suggestedOrder } : {}),
          fetchedAt:
            Number.isFinite(payload.fetchedAt) && payload.fetchedAt > 0
              ? Math.trunc(payload.fetchedAt)
              : Date.now(),
        };
      })
    );
  }
}
