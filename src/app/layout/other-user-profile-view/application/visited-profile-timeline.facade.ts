import { Injectable } from '@angular/core';
import { Observable, Subject, combineLatest, defer, of } from 'rxjs';
import {
  catchError, distinctUntilChanged, exhaustMap, map, shareReplay, startWith, switchMap, take,
} from 'rxjs/operators';
import type { User } from 'firebase/auth';

import type {
  IPublicMediaOwnerCursor,
  IPublicMediaOwnerPage,
  TPublicMediaOwnerPageKind,
} from 'src/app/core/interfaces/media/i-public-media-owner-page';
import type { IPublicProfileMediaItem } from 'src/app/core/interfaces/media/i-public-profile-media-item';
import { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';
import { PublicProfileVisibilityService } from 'src/app/core/services/discovery/public-profile-visibility.service';
import { MediaApplicationErrorService } from 'src/app/core/services/media/media-application-error.service';
import { PublicMediaOwnerPageQueryService } from 'src/app/core/services/media/public-media-owner-page-query.service';

const PAGE_SIZE = 6;
const MAX_SOURCE_READS = 4;
const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/;

/** Must originate from the currently verified, identity-keyed profile relation.
 * This is an invalidation signal, not an authorization grant. */
export interface VisitedProfileTimelineScope {
  readonly viewer: User;
  readonly ownerUid: string;
  readonly statusVerified: boolean;
  readonly blockedByViewer: boolean;
  readonly isFriend: boolean;
}

export interface VisitedProfileTimelineState {
  readonly status: 'unavailable' | 'loading' | 'ready' | 'error';
  readonly items: readonly IPublicProfileMediaItem[];
  readonly hasMore: boolean;
}

interface Source {
  readonly kind: TPublicMediaOwnerPageKind;
  cursor: IPublicMediaOwnerCursor | null;
  buffer: IPublicProfileMediaItem[];
  hasMore: boolean;
}

interface SessionWindow {
  readonly sources: [Source, Source];
  readonly seen: Set<string>;
  readonly items: IPublicProfileMediaItem[];
}

function newWindow(): SessionWindow {
  return {
    sources: [
      { kind: 'PHOTO', cursor: null, buffer: [], hasMore: true },
      { kind: 'VIDEO', cursor: null, buffer: [], hasMore: true },
    ],
    seen: new Set(),
    items: [],
  };
}

function itemKind(item: IPublicProfileMediaItem): TPublicMediaOwnerPageKind {
  return item.mediaType === 'VIDEO' ? 'VIDEO' : 'PHOTO';
}

function key(item: IPublicProfileMediaItem): string {
  return itemKind(item) + ':' + item.id;
}

/** Descending publication timestamp, then deterministic kind and document ID.
 * Within each source the ID ordering matches its backend cursor. */
export function compareVisitedProfileTimelineItems(
  left: IPublicProfileMediaItem,
  right: IPublicProfileMediaItem
): number {
  if (left.publishedAt !== right.publishedAt) return right.publishedAt - left.publishedAt;
  const a = key(left);
  const b = key(right);
  return a === b ? 0 : a < b ? 1 : -1;
}

function hasMore(window: SessionWindow): boolean {
  return window.sources.some(source => source.hasMore || source.buffer.length > 0);
}

function state(
  status: VisitedProfileTimelineState['status'],
  window?: SessionWindow
): VisitedProfileTimelineState {
  return {
    status,
    items: window ? [...window.items] : [],
    hasMore: status === 'error' || (!!window && hasMore(window)),
  };
}

function validNextCursor(
  source: Source,
  ownerUid: string,
  cursor: IPublicMediaOwnerCursor | null
): cursor is IPublicMediaOwnerCursor {
  if (!cursor || cursor.kind !== source.kind ||
      !Number.isFinite(cursor.publishedAt) || cursor.publishedAt < 0) return false;
  const collection = source.kind === 'PHOTO' ? 'public_photos' : 'public_videos';
  const prefix = `public_profiles/${ownerUid}/${collection}/`;
  if (!cursor.documentPath.startsWith(prefix) ||
      !SAFE_ID.test(cursor.documentPath.slice(prefix.length))) return false;
  const previous = source.cursor;
  return !previous || cursor.publishedAt < previous.publishedAt ||
    (cursor.publishedAt === previous.publishedAt && cursor.documentPath < previous.documentPath);
}

function acceptPage(
  source: Source,
  page: IPublicMediaOwnerPage<IPublicProfileMediaItem>,
  scope: VisitedProfileTimelineScope
): void {
  if (page.hasMore && !validNextCursor(source, scope.ownerUid, page.nextCursor)) {
    throw new Error('Invalid or non-progressing timeline cursor');
  }
  // Never infer access from the client relationship. This filter can only
  // narrow already authorized backend results, including on friendship loss.
  source.buffer = page.items.filter(item =>
    item.ownerUid === scope.ownerUid &&
    itemKind(item) === source.kind &&
    SAFE_ID.test(item.id) &&
    Number.isFinite(item.publishedAt) && item.publishedAt >= 0 &&
    (item.visibility === 'PUBLIC' ||
      (source.kind === 'PHOTO' && scope.isFriend && item.visibility === 'FRIENDS'))
  ).sort(compareVisitedProfileTimelineItems);
  source.cursor = page.hasMore ? page.nextCursor : null;
  source.hasMore = page.hasMore;
}

/** Component-scoped coordinator. No persistence or new backend authority. */
@Injectable()
export class VisitedProfileTimelineFacade {
  private readonly commands = new Subject<void>();

  constructor(
    private readonly pages: PublicMediaOwnerPageQueryService,
    private readonly visibility: PublicProfileVisibilityService,
    private readonly session: AuthSessionService,
    private readonly mediaError: MediaApplicationErrorService
  ) {}

  observe$(scope$: Observable<VisitedProfileTimelineScope | null>): Observable<VisitedProfileTimelineState> {
    return combineLatest([
      this.session.authUser$,
      scope$,
    ]).pipe(
      distinctUntilChanged(([a, x], [b, y]) => a === b &&
        x?.viewer === y?.viewer && x?.ownerUid === y?.ownerUid &&
        x?.statusVerified === y?.statusVerified &&
        x?.blockedByViewer === y?.blockedByViewer && x?.isFriend === y?.isFriend),
      switchMap(([viewer, scope]) => {
        if (!viewer || !scope || viewer !== scope.viewer ||
            !viewer.emailVerified || !SAFE_ID.test(scope.ownerUid) ||
            viewer.uid === scope.ownerUid || !scope.statusVerified || scope.blockedByViewer) {
          return of(state('unavailable'));
        }
        return this.visibility.watchMediaIndex$(scope.ownerUid).pipe(
          distinctUntilChanged((a, b) => a.available === b.available && a.mediaRevision === b.mediaRevision),
          switchMap(index => index.available ? this.observeWindow$(scope) : of(state('unavailable'))),
          startWith(state('unavailable')),
          catchError(error => {
            this.report(error);
            return of(state('unavailable'));
          })
        );
      }),
      shareReplay({ bufferSize: 1, refCount: true })
    );
  }

  loadMore(): void { this.commands.next(); }
  retry(): void { this.commands.next(); }

  private observeWindow$(scope: VisitedProfileTimelineScope): Observable<VisitedProfileTimelineState> {
    return defer(() => {
      let window = newWindow();
      return this.commands.pipe(
        startWith(void 0),
        exhaustMap(() => {
          if (!hasMore(window)) return of(state('ready', window));
          return this.readWindow$(scope, window).pipe(
            map(success => {
              if (!success) {
                // A failed page may reflect access revocation. Drop all
                // buffered URLs and cards; retry from a fresh authorized read.
                window = newWindow();
                return state('error');
              }
              return state('ready', window);
            }),
            catchError(error => {
              this.report(error);
              window = newWindow();
              return of(state('error'));
            }),
            startWith(state('loading', window))
          );
        })
      );
    });
  }

  private readWindow$(scope: VisitedProfileTimelineScope, window: SessionWindow): Observable<boolean> {
    return defer(() => {
      const initialCount = window.items.length;
      let reads = 0;
      const step = (): Observable<boolean> => defer(() => {
        while (window.items.length - initialCount < PAGE_SIZE) {
          // Do not emit the other source while a missing head could conceal a
          // newer item. Empty authorized pages can still carry a valid cursor.
          const missing = window.sources.find(source => !source.buffer.length && source.hasMore);
          if (missing) {
            if (reads >= MAX_SOURCE_READS) return of(true);
            reads++;
            const request = { ownerUids: [scope.ownerUid], pageSize: PAGE_SIZE, cursor: missing.cursor };
            const page$: Observable<IPublicMediaOwnerPage<IPublicProfileMediaItem>> =
              missing.kind === 'PHOTO' ? this.pages.loadPhotoPage$(request) : this.pages.loadVideoPage$(request);
            return page$.pipe(take(1), switchMap(page => {
              if (page.failed) return of(false); // already reported by the canonical reader
              acceptPage(missing, page, scope);
              return step();
            }));
          }
          const [photos, videos] = window.sources;
          const a = photos.buffer[0];
          const b = videos.buffer[0];
          if (!a && !b) return of(true);
          const source = !b || (a && compareVisitedProfileTimelineItems(a, b) <= 0) ? photos : videos;
          const item = source.buffer.shift()!;
          const identity = key(item);
          if (!window.seen.has(identity)) {
            window.seen.add(identity);
            window.items.push(item);
          }
        }
        return of(true);
      });
      return step();
    });
  }

  private report(error: unknown): void {
    this.mediaError.report(error, {
      operation: 'loadVisitedProfileTimeline',
      reasonHint: 'media_discovery_page_failed',
      silent: true,
      metadata: { scope: 'VisitedProfileTimelineFacade' },
    });
  }
}
