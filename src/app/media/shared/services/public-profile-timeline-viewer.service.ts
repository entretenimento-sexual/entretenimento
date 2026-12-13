import { Injectable } from '@angular/core';
import { Observable, defer, of } from 'rxjs';
import { catchError, switchMap, take } from 'rxjs/operators';

import {
  isPublicVideoItem,
  type IPublicProfileMediaItem,
} from 'src/app/core/interfaces/media/i-public-profile-media-item';
import { PublicPhotoAccessService } from 'src/app/core/services/media/public-photo-access.service';
import { MediaApplicationErrorService } from 'src/app/core/services/media/media-application-error.service';
import { ErrorNotificationService } from 'src/app/core/services/error-handler/error-notification.service';
import { PublicPhotoViewerLauncherService } from 'src/app/media/photos/photo-viewer/public-photo-viewer-launcher.service';
import { PublicVideoViewerLauncherService } from 'src/app/media/videos/public-video-viewer/public-video-viewer-launcher.service';

/**
 * Media-domain adapter for a single selected timeline publication.
 * Projection checks only reject candidates; they never grant access.
 * Photo URLs are reauthorized through the canonical access service.
 * Video playback is authorized by the existing video viewer.
 * The host owns the live selection/session fence and unsubscribes on revocation.
 */
@Injectable({ providedIn: 'root' })
export class PublicProfileTimelineViewerService {
  constructor(
    private readonly photoAccess: PublicPhotoAccessService,
    private readonly photoViewer: PublicPhotoViewerLauncherService,
    private readonly videoViewer: PublicVideoViewerLauncherService,
    private readonly mediaError: MediaApplicationErrorService,
    private readonly notifications: ErrorNotificationService
  ) {}

  open$(item: IPublicProfileMediaItem): Observable<void> {
    return defer(() => {
      if (!item.ownerUid?.trim() || !item.id?.trim() ||
          item.moderationStatus !== 'APPROVED') return of(void 0);

      if (isPublicVideoItem(item)) {
        if (item.visibility !== 'PUBLIC') return of(void 0);
        return this.videoViewer.open$({
          items: [item], startIndex: 0, source: 'profile', closeOnUnsubscribe: true,
        });
      }

      if (item.visibility !== 'PUBLIC' && item.visibility !== 'FRIENDS') return of(void 0);

      this.photoAccess.invalidatePublicPhotoAccess(item);
      return this.photoAccess.hydratePublicPhotoUrls$([item]).pipe(
        take(1),
        switchMap(photos => {
          const selected = photos.find(photo =>
            photo.ownerUid === item.ownerUid &&
            photo.id === item.id &&
            photo.visibility === item.visibility &&
            photo.moderationStatus === 'APPROVED' &&
            !!photo.url?.trim()
          );
          if (!selected) {
            this.notifications.showWarning('Esta publicação não está mais disponível.');
            return of(void 0);
          }
          return this.photoViewer.open$({
            items: [selected], selected, source: 'profile', closeOnUnsubscribe: true,
          });
        })
      );
    }).pipe(
      catchError(error => {
        this.mediaError.report(error, {
          operation: 'openVisitedProfileTimelineMedia',
          reasonHint: 'media_navigation_failed',
          metadata: { scope: 'PublicProfileTimelineViewerService' },
        });
        return of(void 0);
      })
    );
  }
}
