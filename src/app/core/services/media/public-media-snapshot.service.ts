// src/app/core/services/media/public-media-snapshot.service.ts
// -----------------------------------------------------------------------------
// PUBLIC MEDIA SNAPSHOT SERVICE
// -----------------------------------------------------------------------------
// Cache curto e defensivo somente para projeções públicas de mídia.
//
// Fronteira:
// - persiste somente projeções, nunca URLs/tokens temporários de acesso;
// - cada snapshot persistido pertence ao UID autenticado que o gerou;
// - troca/logout de sessão invalida os snapshots conhecidos da sessão anterior;
// - fotos reidratam URL pela fronteira canônica de foto;
// - vídeos reidratam somente preview/poster pela fronteira canônica de vídeo;
// - playback de vídeo nunca nasce do snapshot persistido.
// -----------------------------------------------------------------------------
import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, combineLatest, of } from 'rxjs';
import {
  catchError,
  distinctUntilChanged,
  filter,
  map,
  shareReplay,
  switchMap,
  take,
} from 'rxjs/operators';

import {
  IPublicPhotoItem,
  IPublicPhotoProjection,
} from 'src/app/core/interfaces/media/i-public-photo-item';
import {
  IPublicVideoItem,
  IPublicVideoProjection,
} from 'src/app/core/interfaces/media/i-public-video-item';
import { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';
import { CacheService } from 'src/app/core/services/general/cache/cache.service';
import {
  normalizeOfficialMediaContextProjection,
} from './official-media-context.projection';
import { PublicPhotoAccessService } from './public-photo-access.service';
import { PublicVideoAccessService } from './public-video-access.service';
import { mapPublicVideoProjection } from './public-video-item.mapper';

export type PublicPhotoSnapshotKind =
  | 'latest-photos'
  | 'top-photos';

export type PublicVideoSnapshotKind =
  | 'latest-videos'
  | 'top-videos';

export type PublicMediaSnapshotKind =
  | PublicPhotoSnapshotKind
  | PublicVideoSnapshotKind;

const PUBLIC_MEDIA_SNAPSHOT_TTL_MS = 5 * 60 * 1000;
const MAX_PUBLIC_MEDIA_SNAPSHOT_ITEMS = 48;
const PUBLIC_MEDIA_SNAPSHOT_PREFIX = 'media:public:snapshot:';

// Persist only scalar publication fields, never a spread of a hydrated item.
// Identity is enriched from public_profiles by the existing access services.
const PHOTO_SNAPSHOT_SCALAR_FIELDS = [
  'alt', 'caption', 'mediaType', 'assetAccess', 'createdAt', 'publishedAt',
  'assetVersion', 'updatedAt', 'visibility', 'isCover', 'orderIndex',
  'commentsEnabled', 'commentsPolicy', 'commentsCount', 'reactionsEnabled',
  'reactionsCount', 'moderationStatus', 'reportsCount', 'score', 'likesCount',
  'engagementScore', 'viewsCount', 'uniqueViewersCount', 'lastViewedAt', 'viewScore',
] as const satisfies readonly (keyof IPublicPhotoProjection)[];

function isSnapshotScalar(value: unknown): boolean {
  return value === null || typeof value === 'string' || typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value));
}

@Injectable({ providedIn: 'root' })
export class PublicMediaSnapshotService {
  private readonly destroyRef = inject(DestroyRef);
  private readonly cache = inject(CacheService);
  private readonly authSession = inject(AuthSessionService);
  private readonly publicPhotoAccess = inject(PublicPhotoAccessService);
  private readonly publicVideoAccess = inject(PublicVideoAccessService);

  private readonly sessionUid$ = combineLatest([
    this.authSession.ready$,
    this.authSession.uid$,
  ]).pipe(
    filter(([ready]) => ready === true),
    map(([, uid]) => uid?.trim() || null),
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  private lastSessionUid: string | null | undefined = undefined;

  constructor() {
    // Remove o formato legado sem escopo de UID que podia conter acesso efêmero.
    this.clearLegacySnapshotKeys();

    this.sessionUid$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((uid) => {
        if (
          this.lastSessionUid !== undefined &&
          this.lastSessionUid !== uid &&
          this.lastSessionUid
        ) {
          this.clearSessionSnapshots(this.lastSessionUid);
        }

        this.lastSessionUid = uid;
      });
  }

  read$(kind: PublicPhotoSnapshotKind): Observable<IPublicPhotoItem[]>;
  read$(kind: PublicVideoSnapshotKind): Observable<IPublicVideoItem[]>;
  read$(
    kind: PublicMediaSnapshotKind
  ): Observable<IPublicPhotoItem[] | IPublicVideoItem[]>;
  read$(
    kind: PublicMediaSnapshotKind
  ): Observable<IPublicPhotoItem[] | IPublicVideoItem[]> {
    return this.sessionUid$.pipe(
      take(1),
      switchMap((uid) => {
        if (!uid) {
          return of([]);
        }

        return this.cache.get<unknown>(this.cacheKey(kind, uid)).pipe(
          take(1),
          map((value) => this.normalizeProjections(kind, value)),
          switchMap((projections) => {
            if (!projections.length) {
              return of([]);
            }

            if (this.isVideoKind(kind)) {
              return this.publicVideoAccess
                .hydratePublicVideoPreviews$(
                  projections as readonly IPublicVideoProjection[]
                )
                .pipe(
                  catchError(() => of([] as IPublicVideoItem[]))
                );
            }

            return this.publicPhotoAccess
              .hydratePublicPhotoUrls$(
                projections as readonly IPublicPhotoProjection[]
              )
              .pipe(
                catchError(() => of([] as IPublicPhotoItem[]))
              );
          })
        );
      }),
      take(1)
    );
  }

  write(
    kind: PublicPhotoSnapshotKind,
    items: readonly IPublicPhotoProjection[]
  ): void;
  write(
    kind: PublicVideoSnapshotKind,
    items: readonly IPublicVideoProjection[]
  ): void;
  write(
    kind: PublicMediaSnapshotKind,
    items: readonly (IPublicPhotoProjection | IPublicVideoProjection)[]
  ): void;
  write(
    kind: PublicMediaSnapshotKind,
    items: readonly (IPublicPhotoProjection | IPublicVideoProjection)[]
  ): void {
    const normalized = this.normalizeProjections(kind, items);

    this.sessionUid$
      .pipe(take(1))
      .subscribe((uid) => {
        if (!uid) {
          return;
        }

        this.cache.set(
          this.cacheKey(kind, uid),
          normalized,
          PUBLIC_MEDIA_SNAPSHOT_TTL_MS,
          { persist: true }
        );
      });
  }

  private cacheKey(kind: PublicMediaSnapshotKind, uid: string): string {
    return `${PUBLIC_MEDIA_SNAPSHOT_PREFIX}uid:${uid}:${kind}`;
  }

  private clearSessionSnapshots(uid: string): void {
    for (const kind of this.snapshotKinds()) {
      this.cache.delete(this.cacheKey(kind, uid));
    }
  }

  private clearLegacySnapshotKeys(): void {
    for (const kind of this.snapshotKinds()) {
      this.cache.delete(`${PUBLIC_MEDIA_SNAPSHOT_PREFIX}${kind}`);
    }
  }

  private snapshotKinds(): readonly PublicMediaSnapshotKind[] {
    return [
      'latest-photos',
      'top-photos',
      'latest-videos',
      'top-videos',
    ];
  }

  private isVideoKind(
    kind: PublicMediaSnapshotKind
  ): kind is PublicVideoSnapshotKind {
    return kind === 'latest-videos' || kind === 'top-videos';
  }

  private normalizeProjections(
    kind: PublicMediaSnapshotKind,
    value: unknown
  ): Array<IPublicPhotoProjection | IPublicVideoProjection> {
    if (!Array.isArray(value)) return [];

    const unique = new Map<
      string,
      IPublicPhotoProjection | IPublicVideoProjection
    >();

    for (const item of value.slice(0, MAX_PUBLIC_MEDIA_SNAPSHOT_ITEMS)) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        continue;
      }

      const sanitized = this.stripEphemeralAccess(
        item as Record<string, unknown>
      );
      const officialMediaContext =
        normalizeOfficialMediaContextProjection(
          sanitized['officialMediaContext']
        );

      if (officialMediaContext) {
        sanitized['officialMediaContext'] = officialMediaContext;
      } else {
        delete sanitized['officialMediaContext'];
      }
      delete sanitized['officialPhoto'];
      const id = String(sanitized['id'] ?? '').trim();
      const ownerUid = String(sanitized['ownerUid'] ?? '').trim();

      if (
        !id ||
        id.length > 180 ||
        !ownerUid ||
        ownerUid.length > 180
      ) {
        continue;
      }

      if (this.isVideoKind(kind)) {
        const projection = mapPublicVideoProjection({
          documentId: id,
          expectedOwnerUid: ownerUid,
          data: sanitized,
        });

        if (!projection) {
          continue;
        }

        unique.set(`${ownerUid}:${id}`, projection);
        continue;
      }

      unique.set(
        `${ownerUid}:${id}`,
        this.buildPhotoSnapshot(sanitized, id, ownerUid)
      );
    }

    return [...unique.values()];
  }

  private buildPhotoSnapshot(
    candidate: Record<string, unknown>, id: string, ownerUid: string
  ): IPublicPhotoProjection {
    const result: Record<string, unknown> = { id, ownerUid };
    for (const key of PHOTO_SNAPSHOT_SCALAR_FIELDS) {
      const value = candidate[key];
      if (isSnapshotScalar(value)) result[key] = value;
    }

    const breakdown = candidate['scoreBreakdown'];
    if (breakdown && typeof breakdown === 'object' && !Array.isArray(breakdown)) {
      const source = breakdown as Record<string, unknown>;
      const score: Record<string, number | null> = {};
      for (const key of ['rankingScore', 'qualityScore', 'engagementScore', 'safetyScore']) {
        const value = source[key];
        if (typeof value === 'number' && Number.isFinite(value)) score[key] = value;
        else if (key === 'safetyScore' && value === null) score[key] = null;
      }
      if (Object.keys(score).length === 4) result['scoreBreakdown'] = score;
    }
    const official = normalizeOfficialMediaContextProjection(candidate['officialMediaContext']);
    if (official) result['officialMediaContext'] = official;
    // Future purpose labels are not active snapshot contracts; they remain
    // available through the canonical fresh projection rather than disk.
    return result as unknown as IPublicPhotoProjection;
  }

  private stripEphemeralAccess(
    candidate: Record<string, unknown>
  ): Record<string, unknown> {
    const projection = { ...candidate };

    for (const key of [
      'url',
      'posterUrl',
      'signedUrl',
      'accessUrl',
      'expiresAt',
      'accessExpiresAt',
      'playbackToken',
      'retentionToken',
      'retentionTokenExpiresAt',
      // Never persist a duplicate of the author identity or a runtime marker.
      // In particular photoURL may itself be a tokenized URL.
      'owner', 'ownerIdentityFromPublicProfile', 'ownerNickname',
      'ownerPhotoURL', 'ownerGender', 'ownerOrientation', 'ownerMunicipio',
      'ownerEstado', 'nickname', 'photoURL',
    ]) {
      delete projection[key];
    }

    return projection;
  }
}
