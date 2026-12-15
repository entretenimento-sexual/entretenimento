// src/app/media/videos/public-profile-videos/public-profile-videos.component.ts
// -----------------------------------------------------------------------------
// Galeria pública de vídeos aprovados de um perfil.
// -----------------------------------------------------------------------------

import { CommonModule } from '@angular/common';
import {
  Input,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  ViewChild,
  OnInit,
  inject,
  signal,
  input,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterModule } from '@angular/router';
import {
  BehaviorSubject,
  EMPTY,
  Observable,
  combineLatest,
  defer,
  from,
  of,
} from 'rxjs';
import {
  catchError,
  distinctUntilChanged,
  filter,
  finalize,
  map,
  shareReplay,
  startWith,
  switchMap,
  take,
  takeUntil,
  tap,
} from 'rxjs/operators';

import { IPublicVideoItem } from 'src/app/core/interfaces/media/i-public-video-item';
import { FirestoreUserQueryService } from 'src/app/core/services/data-handling/firestore-user-query.service';
import { PublicProfileVisibilityService } from 'src/app/core/services/discovery/public-profile-visibility.service';
import {
  publicGalleryOwnerIdentityFromMedia,
  samePublicGalleryOwnerIdentity,
} from 'src/app/core/services/media/public-gallery-owner-identity.util';
import {
  normalizePublicUserIdentity,
  type PublicUserIdentity,
} from 'src/app/core/domain/public-user-identity/public-user-identity.model';
import { PublicUserIdentityComponent } from 'src/app/core/components/public-user-identity/public-user-identity.component';
import { CurrentUserStoreService } from 'src/app/core/services/autentication/auth/current-user-store.service';
import { visitedProfileReturnRoute } from 'src/app/core/utils/media/visited-profile-return-route';
import { ErrorNotificationService } from 'src/app/core/services/error-handler/error-notification.service';
import { MediaApplicationErrorService } from 'src/app/core/services/media/media-application-error.service';
import { MediaPublicQueryService } from 'src/app/core/services/media/media-public-query.service';
import {
  IPublicProfileVideoCursor,
  PublicProfileVideoPaginationService,
} from 'src/app/core/services/media/public-profile-video-pagination.service';
import { PublicVideoShareService } from 'src/app/core/services/media/public-video-share.service';
import { ReportContentButtonComponent } from 'src/app/shared/components-globais/moderation-report/report-content-button/report-content-button.component';
import { ContentStateComponent } from 'src/app/shared/content-state/content-state.component';
import { PageHeaderComponent } from 'src/app/shared/page-header/page-header.component';
import { PublicVideoCardComponent } from '../../shared/components/public-video-card/public-video-card.component';
import { PublicVideoViewerLauncherService } from '../public-video-viewer/public-video-viewer-launcher.service';

interface PublicProfileVideosState {
  status: 'loading' | 'ready' | 'empty' | 'error' | 'unavailable';
  items: IPublicVideoItem[];
  renderItems: IPublicVideoItem[];
  renderStart: number;
  hasEarlierRenderWindow: boolean;
  hasLaterRenderWindow: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  /** Correlates asynchronous state with its originating router context. */
  routeIdentity: string;
}

interface ViewerUserLike {
  uid?: string | null;
}

interface PublicVideoGalleryRoute {
  readonly ownerUid: string;
  readonly requestedVideoId: string;
}

function routeIdentity(route: PublicVideoGalleryRoute): string {
  return `${route.ownerUid.length}:${route.ownerUid}:${route.requestedVideoId}`;
}

const PUBLIC_VIDEO_GALLERY_PAGE_SIZE = 12;
const PUBLIC_VIDEO_RENDER_WINDOW_MAX_ITEMS = 36;
const PUBLIC_VIDEO_RENDER_WINDOW_STEP = 12;

@Component({
  selector: 'app-public-profile-videos',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    PageHeaderComponent,
    ReportContentButtonComponent,
    ContentStateComponent,
    PublicVideoCardComponent,
    PublicUserIdentityComponent,
  ],
  templateUrl: './public-profile-videos.component.html',
  styleUrls: ['./public-profile-videos.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicProfileVideosComponent implements OnInit {
  readonly embedded = input(false);
  @ViewChild('videoGallery') private videoGallery?: ElementRef<HTMLElement>;

  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly currentUserStore = inject(CurrentUserStoreService);
  private readonly publicUserQuery = inject(FirestoreUserQueryService);
  private readonly profileVisibility = inject(PublicProfileVisibilityService);
  private readonly mediaPublicQuery = inject(MediaPublicQueryService);
  private readonly videoPagination = inject(PublicProfileVideoPaginationService);
  private readonly publicVideoShare = inject(PublicVideoShareService);
  private readonly videoViewerLauncher = inject(PublicVideoViewerLauncherService);
  private readonly errorNotification = inject(ErrorNotificationService);
  private readonly mediaError = inject(MediaApplicationErrorService);

  private readonly refreshSubject = new BehaviorSubject<number>(0);
  private readonly galleryPagesSubject = new BehaviorSubject<
    readonly (readonly IPublicVideoItem[])[]
  >([]);
  private readonly galleryLoadingMoreSubject = new BehaviorSubject<boolean>(false);
  private readonly galleryRenderStartSubject = new BehaviorSubject<number>(0);
  private readonly autoOpenedVideoKeys = new Set<string>();
  private lastRequestedRouteIdentity: string | null = null;
  private deepLinkRouteGeneration = 0;
  private galleryRouteIdentity = '';
  private galleryOwnerUid = '';
  private galleryMediaRevision = 0;
  private galleryCursor: IPublicProfileVideoCursor | null = null;
  private galleryHasMore = false;
  private galleryRevision = 0;
  private deepLinkWatcherStarted = false;

  readonly viewerOpening = signal(false);
  readonly openingVideoId = signal<string | null>(null);
  readonly sharingVideoId = signal<string | null>(null);
  readonly failedPosterKeys = signal<ReadonlySet<string>>(new Set<string>());

  readonly viewerUid$: Observable<string | null> =
    this.currentUserStore.user$.pipe(
      map((user) => (user as ViewerUserLike | null)?.uid ?? null),
      distinctUntilChanged(),
      shareReplay({ bufferSize: 1, refCount: true })
    );

  profileReturnRoute(ownerUid: string, viewerUid: string | null): string[] {
    return visitedProfileReturnRoute(ownerUid, viewerUid);
  }

  // One atomic route context prevents a mixed owner/video pair while the
  // router reuses the gallery component for a different media deep link.
  // null: independent route; a supplied empty UID must never fall back to it.
  private readonly embeddedOwnerUidSubject = new BehaviorSubject<string | null>(null);

  @Input()
  set embeddedOwnerUid(value: string | null | undefined) {
    const ownerUid = (value ?? '').trim();
    if (ownerUid !== this.embeddedOwnerUidSubject.value) {
      this.embeddedOwnerUidSubject.next(ownerUid);
    }
  }

  readonly galleryRoute$: Observable<PublicVideoGalleryRoute> = this.embeddedOwnerUidSubject.pipe(
    switchMap((ownerUid) => ownerUid !== null
      ? of({ ownerUid, requestedVideoId: '' })
      : this.route.paramMap.pipe(map((params) => ({
          ownerUid: (params.get('id') ?? params.get('ownerUid') ?? '').trim(),
          requestedVideoId: (params.get('videoId') ?? '').trim(),
        })))),
    distinctUntilChanged((a, b) =>
      a.ownerUid === b.ownerUid && a.requestedVideoId === b.requestedVideoId
    ),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly ownerUid$: Observable<string> = this.galleryRoute$.pipe(
    map((route) => route.ownerUid),
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly requestedVideoId$: Observable<string> = this.galleryRoute$.pipe(
    map((route) => route.requestedVideoId),
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  /** Mantém rota e autorização correlacionadas, mesmo na troca de perfil. */
  private readonly galleryAccess$ = this.galleryRoute$.pipe(
    switchMap((route) => route.ownerUid
      ? this.profileVisibility.watchMediaIndex$(route.ownerUid).pipe(
          map(({ available, mediaRevision }) => ({
            route, available, mediaRevision,
          }))
        )
      : of({ route, available: false, mediaRevision: 0 })
    ),
    distinctUntilChanged((a, b) =>
      routeIdentity(a.route) === routeIdentity(b.route) &&
      a.available === b.available &&
      a.mediaRevision === b.mediaRevision
    ),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly state$: Observable<PublicProfileVideosState> = combineLatest([
    this.galleryAccess$,
    this.refreshSubject,
  ]).pipe(
    switchMap(([{ route, available, mediaRevision }]) => {
      this.galleryMediaRevision = mediaRevision;
      const { ownerUid, requestedVideoId } = route;
      this.galleryRouteIdentity = routeIdentity(route);
      if (!ownerUid) {
        this.resetGallery('');
        return of(this.buildState('empty', []));
      }
      if (!available) {
        this.resetGallery('');
        this.autoOpenedVideoKeys.clear();
        // Descarta também a abertura agendada por deep link após revogação.
        this.deepLinkRouteGeneration += 1;
        return of(this.buildState('unavailable', []));
      }

      if (requestedVideoId) {
        this.resetGallery('');

        return this.mediaPublicQuery
          .getPublicVideoById$(ownerUid, requestedVideoId, {
            propagateErrors: true,
          })
          .pipe(
            map((item) => {
              // Não associar um vídeo de outro autor ao perfil da rota.
              const matched = item?.ownerUid === ownerUid &&
                item.id === requestedVideoId ? item : null;
              return this.buildState(
                matched ? 'ready' : 'empty',
                matched ? [matched] : []
              );
            }),
            startWith(this.buildState('loading', [])),
            catchError((error: unknown) => {
              this.reportError(error, ownerUid, requestedVideoId);
              return of(this.buildState('error', []));
            })
          );
      }

      this.resetGallery(ownerUid);
      const revision = this.galleryRevision;

      // Authorize a smaller first batch in the embedded gallery; keep
      // the existing cursor and full continuation page size.
      return this.videoPagination.loadPage$(ownerUid, {
        pageSize: this.embeddedOwnerUidSubject.value !== null
          ? 6 : PUBLIC_VIDEO_GALLERY_PAGE_SIZE,
      }).pipe(
        switchMap((page) => {
          if (
            this.galleryOwnerUid !== ownerUid ||
            this.galleryRevision !== revision
          ) {
            return of(this.buildState('empty', []));
          }

          this.galleryCursor = page.nextCursor;
          this.galleryHasMore = page.hasMore;
          this.galleryPagesSubject.next([page.items]);

          return combineLatest([
            this.galleryPagesSubject,
            this.galleryLoadingMoreSubject,
            this.galleryRenderStartSubject,
          ]).pipe(
            map(([pages, loadingMore, requestedRenderStart]) => {
              const items = this.mergeGalleryPages(pages);

              return this.buildState(
                items.length > 0 ? 'ready' : 'empty',
                items,
                this.galleryHasMore,
                loadingMore,
                requestedRenderStart
              );
            })
          );
        }),
        startWith(this.buildState('loading', [])),
        catchError((error: unknown) => {
          if (
            this.galleryOwnerUid === ownerUid &&
            this.galleryRevision === revision
          ) {
            this.reportError(error, ownerUid, null);
          }
          return of(this.buildState('error', []));
        })
      );
    }),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  /**
   * O acesso ao vídeo já enriquece o autor pela fronteira pública.
   * O cabeçalho usa esse mesmo resultado quando disponível; a consulta
   * individual permanece somente para galerias sem identidade publicada.
   */
  // The host already owns the profile header in embedded galleries.
  // This only skips the independent header lookup, not media authorization.
  readonly profileIdentity$: Observable<PublicUserIdentity | null> =
    this.embeddedOwnerUidSubject.pipe(
      map((ownerUid) => ownerUid !== null),
      distinctUntilChanged(),
      switchMap((embedded) => embedded
        ? of(null)
        : combineLatest([this.galleryRoute$, this.state$]).pipe(
          map(([route, state]) => {
            const current = state.routeIdentity === routeIdentity(route);
            return {
              ownerUid: route.ownerUid,
              status: current ? state.status : 'loading',
              mediaIdentity: current
                ? publicGalleryOwnerIdentityFromMedia(route.ownerUid, state.items)
                : null,
            };
          }),
          distinctUntilChanged((previous, current) =>
            previous.ownerUid === current.ownerUid &&
            previous.status === current.status &&
            samePublicGalleryOwnerIdentity(
              previous.mediaIdentity,
              current.mediaIdentity
            )
          ),
          switchMap(({ ownerUid, status, mediaIdentity }) => {
            if (this.embeddedOwnerUidSubject.value !== null) return of(null);
            if (!ownerUid || status === 'loading' || status === 'error' || status === 'unavailable') {
              return of(null);
            }
            if (mediaIdentity) return of(mediaIdentity);

            return this.publicUserQuery.getPublicUserById$(ownerUid).pipe(
              map((profile): PublicUserIdentity | null => {
                if (profile?.uid !== ownerUid || !profile.nickname?.trim()) {
                  return null;
                }
                return normalizePublicUserIdentity({
                  nickname: profile.nickname,
                  avatarUrl: profile.photoURL,
                  identityCode: profile.identityCode ?? profile.gender,
                  orientation: profile.orientation,
                  city: profile.municipio,
                  state: profile.estado,
                });
              }),
              catchError((error: unknown) => {
                this.reportSilent(error, { op: 'loadPublicVideoGalleryIdentity' });
                return of(null);
              }),
              startWith(null)
            );
          })
          )
      ),
      shareReplay({ bufferSize: 1, refCount: true })
    );

  ngOnInit(): void {
    this.watchRequestedVideo();
  }

  retry(): void {
    this.autoOpenedVideoKeys.clear();
    this.failedPosterKeys.set(new Set<string>());
    this.refreshSubject.next(this.refreshSubject.value + 1);
  }

  loadMoreVideos(): void {
    const ownerUid = this.galleryOwnerUid;
    const cursor = this.galleryCursor;
    const revision = this.galleryRevision;
    const routeAtRequest = this.galleryRouteIdentity;
    const mediaRevisionAtRequest = this.galleryMediaRevision;
    const refreshAtRequest = this.refreshSubject.value;

    if (
      !ownerUid ||
      !cursor ||
      !this.galleryHasMore ||
      this.galleryLoadingMoreSubject.value
    ) {
      return;
    }

    this.galleryLoadingMoreSubject.next(true);

    this.videoPagination.loadPage$(ownerUid, {
      pageSize: PUBLIC_VIDEO_GALLERY_PAGE_SIZE,
      cursor,
    }).pipe(
      take(1),
      // Ao trocar proprietário, vídeo deep link ou retry, cancelar a página antiga.
      takeUntil(combineLatest([this.galleryAccess$, this.refreshSubject]).pipe(
        filter(([access, refresh]) =>
          routeIdentity(access.route) !== routeAtRequest ||
          !access.available ||
          access.mediaRevision !== mediaRevisionAtRequest ||
          refresh !== refreshAtRequest
        )
      )),
      tap((page) => {
        if (
          this.galleryOwnerUid !== ownerUid ||
          this.galleryRevision !== revision
        ) {
          return;
        }

        this.galleryCursor = page.nextCursor;
        this.galleryHasMore = page.hasMore;
        const nextPages = [
          ...this.galleryPagesSubject.value,
          page.items,
        ];
        this.galleryPagesSubject.next(nextPages);
        // Do not unmount the visitor's visible cards after pagination.
        // Older cards are reached through the explicit gallery window controls.
      }),
      catchError((error: unknown) => {
        if (
          this.galleryOwnerUid === ownerUid &&
          this.galleryRevision === revision
        ) {
          this.mediaError.report(error, {
            operation: 'loadMorePublicProfileVideos',
            reasonHint: 'media_discovery_page_failed',
            metadata: {
              scope: 'PublicProfileVideosComponent',
              hasOwnerUid: true,
              hasCursor: true,
            },
          });
        }

        return EMPTY;
      }),
      finalize(() => {
        if (
          this.galleryOwnerUid === ownerUid &&
          this.galleryRevision === revision
        ) {
          this.galleryLoadingMoreSubject.next(false);
        }
      }),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe();
  }

  openVideo(
    index: number,
    expectedVideo?: Pick<IPublicVideoItem, 'id' | 'ownerUid'>
  ): void {
    // Gallery windows are reactive: an obsolete or missing card must never
    // be clamped onto the first/last video after pagination or route changes.
    if (this.viewerOpening() || !Number.isInteger(index) || index < 0) {
      return;
    }

    this.state$.pipe(
      take(1),
      switchMap((state) => {
        if (state.status !== 'ready' || !state.items.length) {
          this.errorNotification.showWarning(
            'Nenhum vídeo disponível.'
          );
          return EMPTY;
        }

        if (
          state.routeIdentity !== this.galleryRouteIdentity ||
          index >= state.items.length
        ) {
          return EMPTY;
        }

        const selected = state.items[index];
        // Compare the clicked card's full identity to the current page.
        // Index-only navigation may otherwise open a different person's video.
        if (
          !selected ||
          (expectedVideo && (
            selected.id !== expectedVideo.id ||
            selected.ownerUid !== expectedVideo.ownerUid
          ))
        ) {
          return EMPTY;
        }

        this.viewerOpening.set(true);
        this.openingVideoId.set(selected.id);

        return this.videoViewerLauncher.open$({
          items: state.items,
          startIndex: index,
          source: 'profile',
          ...(this.embedded() ? { closeOnUnsubscribe: true } : {}),
          profileContinuationCursor: this.galleryCursor,
        }).pipe(
          catchError((error: unknown) => {
            this.mediaError.report(error, {
              operation: 'openPublicVideoViewer',
              reasonHint: 'video_playback_access_failed',
              metadata: {
                scope: 'PublicProfileVideosComponent',
                hasOwnerUid: !!selected.ownerUid,
                hasVideoId: !!selected.id,
              },
            });
            return EMPTY;
          }),
          finalize(() => {
            if (this.openingVideoId() === selected.id) {
              this.openingVideoId.set(null);
            }
            this.viewerOpening.set(false);
          })
        );
      }),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe();
  }

  shareVideo(item: IPublicVideoItem): void {
    if (!item?.id || this.sharingVideoId()) {
      return;
    }

    this.sharingVideoId.set(item.id);

    defer(() => from(this.publicVideoShare.sharePublicVideo(item))).pipe(
      catchError((error: unknown) => {
        this.mediaError.report(error, {
          operation: 'sharePublicVideo',
          reasonHint: 'media_share_dialog_failed',
          metadata: {
            scope: 'PublicProfileVideosComponent',
            hasOwnerUid: !!item.ownerUid,
            hasVideoId: !!item.id,
          },
        });
        return EMPTY;
      }),
      finalize(() => {
        if (this.sharingVideoId() === item.id) {
          this.sharingVideoId.set(null);
        }
      }),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe();
  }

  trackByVideoId(_index: number, item: IPublicVideoItem): string {
    return this.posterKey(item);
  }

  hasUsablePoster(item: IPublicVideoItem): boolean {
    return !!item.posterUrl?.trim() &&
      !this.failedPosterKeys().has(this.posterKey(item));
  }

  isVideoOpening(item: IPublicVideoItem): boolean {
    return this.openingVideoId() === item.id;
  }

  isVideoSharing(item: IPublicVideoItem): boolean {
    return this.sharingVideoId() === item.id;
  }

  onPosterError(item: IPublicVideoItem): void {
    const key = this.posterKey(item);

    if (!key || this.failedPosterKeys().has(key)) {
      return;
    }

    this.failedPosterKeys.update((current) => {
      const next = new Set(current);
      next.add(key);
      return next;
    });

    this.reportSilent(
      new Error('Falha ao carregar a capa de um vídeo público.'),
      {
        op: 'loadPublicVideoPoster',
        hasOwnerUid: !!item.ownerUid,
        hasVideoId: !!item.id,
      }
    );
  }

  formatDuration(durationMs: number | null | undefined): string {
    const totalSeconds = Math.max(
      0,
      Math.floor(Number(durationMs ?? 0) / 1000)
    );

    if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
      return 'Vídeo';
    }

    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    if (hours > 0) {
      return [hours, minutes, seconds]
        .map((value, position) =>
          position === 0 ? String(value) : String(value).padStart(2, '0')
        )
        .join(':');
    }

    return `${minutes}:${String(seconds).padStart(2, '0')}`;
  }

  formatViews(value: number | null | undefined): string {
    const views = Number(value ?? 0);
    const normalized = Number.isFinite(views) && views > 0
      ? Math.trunc(views)
      : 0;

    return `${normalized.toLocaleString('pt-BR')} ${
      normalized === 1 ? 'visualização' : 'visualizações'
    }`;
  }

  getVideoAriaLabel(
    item: IPublicVideoItem,
    index: number,
    total: number
  ): string {
    const title = item.title?.trim() || item.alt?.trim() || 'vídeo';

    if (this.isVideoOpening(item)) {
      return `Abrindo ${title}.`;
    }

    return `Abrir ${title}. Vídeo ${index + 1} de ${total}.`;
  }

  getShareAriaLabel(item: IPublicVideoItem): string {
    const title = item.title?.trim() || item.alt?.trim() || 'vídeo';

    return this.isVideoSharing(item)
      ? `Compartilhando ${title}.`
      : `Compartilhar ${title}.`;
  }

  private watchRequestedVideo(): void {
    if (this.deepLinkWatcherStarted) {
      return;
    }

    this.deepLinkWatcherStarted = true;

    combineLatest([this.galleryRoute$, this.state$]).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(([route, state]) => {
      const { ownerUid, requestedVideoId: videoId } = route;
      const routeKey = routeIdentity(route);
      if (routeKey !== this.lastRequestedRouteIdentity) {
        this.lastRequestedRouteIdentity = routeKey;
        this.deepLinkRouteGeneration += 1;
        this.autoOpenedVideoKeys.clear();
      }

      // A router change can arrive before the state$ emission for that route.
      // Never warn or open using a previous profile's cached state.
      if (
        !ownerUid || !videoId ||
        state.routeIdentity !== routeKey ||
        (state.status !== 'ready' && state.status !== 'empty')
      ) {
        return;
      }

      const deepLinkKey = `${ownerUid}:${videoId}`;
      if (this.autoOpenedVideoKeys.has(deepLinkKey)) {
        return;
      }

      this.autoOpenedVideoKeys.add(deepLinkKey);
      const requestedIndex = state.items.findIndex(
        (item) => item.id === videoId && item.ownerUid === ownerUid
      );

      if (requestedIndex < 0) {
        this.errorNotification.showWarning(
          'Este vídeo não está mais disponível para visitantes.'
        );
        return;
      }

      const routeGeneration = this.deepLinkRouteGeneration;
      queueMicrotask(() => {
        if (
          this.deepLinkRouteGeneration !== routeGeneration ||
          this.galleryRouteIdentity !== routeKey ||
          this.lastRequestedRouteIdentity !== routeKey
        ) {
          return;
        }
        this.openVideo(requestedIndex);
      });
    });
  }

  private resetGallery(ownerUid: string): void {
    this.galleryRevision += 1;
    this.galleryOwnerUid = ownerUid;
    this.galleryCursor = null;
    this.galleryHasMore = false;
    this.galleryPagesSubject.next([]);
    this.galleryLoadingMoreSubject.next(false);
    this.galleryRenderStartSubject.next(0);
  }

  private mergeGalleryPages(
    pages: readonly (readonly IPublicVideoItem[])[]
  ): IPublicVideoItem[] {
    const unique = new Map<string, IPublicVideoItem>();

    for (const item of pages.flat()) {
      const key = this.posterKey(item);
      if (
        !key ||
        unique.has(key) ||
        item.ownerUid?.trim() !== this.galleryOwnerUid
      ) {
        continue;
      }

      unique.set(key, item);
    }

    return [...unique.values()];
  }

  private posterKey(item: IPublicVideoItem): string {
    const ownerUid = item.ownerUid?.trim() ?? '';
    const videoId = item.id?.trim() ?? '';

    return ownerUid && videoId ? `${ownerUid}:${videoId}` : '';
  }

  showEarlierWindow(): void {
    this.changeVisibleWindow(Math.max(
      0,
      this.galleryRenderStartSubject.value - PUBLIC_VIDEO_RENDER_WINDOW_STEP
    ));
  }

  showLaterWindow(): void {
    const totalItems = this.mergeGalleryPages(
      this.galleryPagesSubject.value
    ).length;
    const maxStart = Math.max(
      0,
      totalItems - PUBLIC_VIDEO_RENDER_WINDOW_MAX_ITEMS
    );
    this.changeVisibleWindow(Math.min(
      maxStart,
      this.galleryRenderStartSubject.value + PUBLIC_VIDEO_RENDER_WINDOW_STEP
    ));
  }

  private changeVisibleWindow(nextStart: number): void {
    if (nextStart === this.galleryRenderStartSubject.value) return;
    this.galleryRenderStartSubject.next(nextStart);
    // Pagination controls live after the grid. Without restoring the reading
    // origin, keyboard and touch users remain below the newly mounted cards.
    // The grid node remains stable while only its cards are windowed.
    const grid = this.videoGallery?.nativeElement;
    if (!grid) return;
    grid.focus({ preventScroll: true });
    if (typeof grid.scrollIntoView === 'function') {
      grid.scrollIntoView({ block: 'start', behavior: 'auto' });
    }
  }

  private buildState(
    status: PublicProfileVideosState['status'],
    items: IPublicVideoItem[],
    hasMore = false,
    loadingMore = false,
    requestedRenderStart = 0
  ): PublicProfileVideosState {
    const maxStart = Math.max(
      0,
      items.length - PUBLIC_VIDEO_RENDER_WINDOW_MAX_ITEMS
    );
    const renderStart = Math.max(
      0,
      Math.min(requestedRenderStart, maxStart)
    );
    const renderItems = items.slice(
      renderStart,
      renderStart + PUBLIC_VIDEO_RENDER_WINDOW_MAX_ITEMS
    );

    return {
      status,
      items,
      renderItems,
      renderStart,
      hasEarlierRenderWindow: renderStart > 0,
      hasLaterRenderWindow: renderStart + renderItems.length < items.length,
      hasMore,
      loadingMore,
      routeIdentity: this.galleryRouteIdentity,
    };
  }

  private reportError(
    error: unknown,
    ownerUid: string,
    requestedVideoId: string | null = null
  ): void {
    this.mediaError.report(error, {
      operation: requestedVideoId
        ? 'loadPublicVideoDeepLink'
        : 'loadPublicProfileVideos',
      reasonHint: requestedVideoId
        ? 'video_playback_access_failed'
        : 'media_discovery_load_failed',
      metadata: {
        scope: 'PublicProfileVideosComponent',
        hasOwnerUid: !!ownerUid,
        hasVideoId: !!requestedVideoId,
      },
    });
  }

  private reportSilent(
    error: unknown,
    context: Record<string, unknown>
  ): void {
    this.mediaError.reportSilently(
      error,
      String(context['op'] ?? 'unknown'),
      undefined,
      {
        scope: 'PublicProfileVideosComponent',
        ...context,
      },
      'media_discovery_load_failed'
    );
  }

}
