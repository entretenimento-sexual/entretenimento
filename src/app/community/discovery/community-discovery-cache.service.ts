import { Injectable, inject } from '@angular/core';
import { Store } from '@ngrx/store';
import { Observable, defer, map, of, take } from 'rxjs';

import { NotificationSessionLifecycleService, type ErrorSessionOrigin } from 'src/app/core/services/error-handler/notification-session-lifecycle.service';
import * as CommunityDiscoveryCacheActions from 'src/app/store/actions/actions.discovery/community-discovery-cache.actions';
import { selectCommunityDiscoveryCacheSlice } from 'src/app/store/selectors/selectors.discovery/community-discovery-cache.selectors';
import type { AppState } from 'src/app/store/states/app.state';
import type {
  CommunityDiscoveryPage,
  CommunityPreviewSourceType,
} from '../data-access/community-preview.model';
import {
  COMMUNITY_DISCOVERY_CACHE_TTL_MS,
  CommunityDiscoveryCacheContext,
  buildCommunityDiscoveryCacheKey,
  buildCommunityDiscoveryCacheQuery,
  normalizeCommunityDiscoveryViewerUid,
} from './community-discovery-cache.model';

export interface CommunityDiscoveryCacheSnapshot {
  readonly page: CommunityDiscoveryPage;
  readonly fresh: boolean;
}

export interface CommunityDiscoveryCacheInvalidationScope {
  readonly sourceType?: CommunityPreviewSourceType;
  /**
   * Quando informado, invalida apenas consultas que já contêm a Comunidade.
   * Para mutações que podem inserir/remover um card de uma lista (criação,
   * entrada/saída), use somente `sourceType`.
   */
  readonly communityId?: string;
}

@Injectable({ providedIn: 'root' })
export class CommunityDiscoveryCacheService {
  private readonly store = inject(Store<AppState>);
  private readonly lifecycle = inject(NotificationSessionLifecycleService);

  // O snapshot do Store só é utilizável se a origem ainda for operacional.
  // A purga global continua exclusiva do meta-reducer authSessionChanged.

  readSnapshot$(
    context: CommunityDiscoveryCacheContext,
    origin: ErrorSessionOrigin | null = this.lifecycle.captureSessionOrigin()
  ): Observable<CommunityDiscoveryCacheSnapshot | null> {
    return defer(() => {
        const uid = this.resolveCurrentViewerUid(origin);
        const query = buildCommunityDiscoveryCacheQuery(uid, context);
        if (!query) return of(null);

        const queryKey = buildCommunityDiscoveryCacheKey(query);
        return this.store.select(selectCommunityDiscoveryCacheSlice(queryKey)).pipe(
          take(1),
          map((slice): CommunityDiscoveryCacheSnapshot | null => {
            if (!slice || !this.lifecycle.isCurrentOrigin(origin)) return null;

            const age = Date.now() - slice.lastLoadedAt;
            return {
              page: {
                items: slice.items,
                nextCursor: slice.nextCursor,
                generatedAt: slice.lastLoadedAt,
              },
              fresh:
                slice.lastLoadedAt > 0
                && age >= 0
                && age <= COMMUNITY_DISCOVERY_CACHE_TTL_MS,
            };
          })
        );
    });
  }

  rememberPage(
    context: CommunityDiscoveryCacheContext,
    page: CommunityDiscoveryPage,
    append: boolean,
    origin: ErrorSessionOrigin | null = this.lifecycle.captureSessionOrigin()
  ): void {
    const viewerUid = this.resolveCurrentViewerUid(origin);
    const query = buildCommunityDiscoveryCacheQuery(viewerUid, context);
    if (!query) return;

    this.store.dispatch(
      CommunityDiscoveryCacheActions.storeCommunityDiscoveryPage({
        query,
        page,
        append,
        storedAt: Date.now(),
      })
    );
  }

  removeCurrentViewerMineCommunity(
    communityIdValue: string,
    origin: ErrorSessionOrigin | null = this.lifecycle.captureSessionOrigin()
  ): void {
    const viewerUid = this.resolveCurrentViewerUid(origin);
    const communityId = communityIdValue.trim();
    if (!viewerUid || !communityId) return;

    this.store.dispatch(
      CommunityDiscoveryCacheActions.removeCommunityFromMineCache({
        viewerUid,
        communityId,
      })
    );
  }

  invalidateCurrentViewer(
    scope: CommunityDiscoveryCacheInvalidationScope = {},
    origin: ErrorSessionOrigin | null = this.lifecycle.captureSessionOrigin()
  ): void {
    const viewerUid = this.resolveCurrentViewerUid(origin);
    if (!viewerUid) return;

    const communityId = scope.communityId?.trim() || undefined;
    this.store.dispatch(
      CommunityDiscoveryCacheActions.invalidateCommunityDiscoveryViewer({
        viewerUid,
        ...(scope.sourceType ? { sourceType: scope.sourceType } : {}),
        ...(communityId ? { communityId } : {}),
      })
    );
  }

  private resolveCurrentViewerUid(origin: ErrorSessionOrigin | null): string | null {
    if (!this.lifecycle.isCurrentOrigin(origin)) return null;
    return normalizeCommunityDiscoveryViewerUid(this.lifecycle.getOperationalUidSnapshot()) || null;
  }
}
