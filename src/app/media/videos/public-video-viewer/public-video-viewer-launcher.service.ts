import { Injectable, inject } from '@angular/core';
import { MatDialog, MatDialogRef, MatDialogState } from '@angular/material/dialog';
import { Observable, defer, from, throwError } from 'rxjs';
import { catchError, finalize, map, switchMap, take } from 'rxjs/operators';

import type { IPublicMediaContinuationContext } from 'src/app/core/interfaces/media/i-public-media-continuation-context';
import type {
  IPublicMediaViewerHandoffResult,
  IPublicMediaViewerMixedNavigation,
} from 'src/app/core/interfaces/media/i-public-media-viewer-session';
import type { IPublicVideoItem } from 'src/app/core/interfaces/media/i-public-video-item';
import type { IPublicProfileVideoCursor } from 'src/app/core/services/media/public-profile-video-pagination.service';
import { MediaApplicationErrorService } from 'src/app/core/services/media/media-application-error.service';
import type { TVideoViewSource } from 'src/app/core/services/media/video-view-tracking.service';

export interface OpenPublicVideoViewerRequest {
  readonly items: readonly IPublicVideoItem[];
  readonly startIndex: number;
  readonly source: TVideoViewSource;
  readonly continuationContext?: IPublicMediaContinuationContext;
  readonly mixedNavigation?: IPublicMediaViewerMixedNavigation;
  /** Opt-in for a surface that owns a live revocation fence. */
  readonly closeOnUnsubscribe?: boolean;
  readonly profileContinuationCursor?: IPublicProfileVideoCursor | null;
}

@Injectable({ providedIn: 'root' })
export class PublicVideoViewerLauncherService {
  private readonly dialog = inject(MatDialog);
  private readonly mediaError = inject(MediaApplicationErrorService);

  open$(request: OpenPublicVideoViewerRequest): Observable<void> {
    // Hold the gallery's active-viewer state until the modal actually closes.
    // Returning on open lets a second tap stack duplicate dialogs above the first.
    return this.openDialog$(request).pipe(
      switchMap((dialogRef) => dialogRef.afterClosed().pipe(
        take(1),
        finalize(() => {
          if (request.closeOnUnsubscribe && dialogRef.getState() === MatDialogState.OPEN) {
            dialogRef.close();
          }
        })
      )),
      map(() => void 0)
    );
  }

  openWithResult$(
    request: OpenPublicVideoViewerRequest
  ): Observable<IPublicMediaViewerHandoffResult | undefined> {
    return this.openDialog$(request).pipe(
      switchMap((dialogRef) => dialogRef.afterClosed().pipe(take(1)))
    );
  }

  private openDialog$(
    request: OpenPublicVideoViewerRequest
  ): Observable<MatDialogRef<any, IPublicMediaViewerHandoffResult>> {
    const requestedItems = request.items ?? [];
    const requestedIndex = this.normalizeStartIndex(
      request.startIndex, requestedItems.length
    );
    const requestedVideo = requestedItems[requestedIndex] ?? null;
    const seen = new Set<string>();
    const items = [...requestedItems].filter((item) => {
      if (
        !item?.id?.trim() ||
        !item?.ownerUid?.trim() ||
        item.mediaType !== 'VIDEO' ||
        (item.visibility !== 'PUBLIC' && item.visibility !== 'FRIENDS') ||
        item.moderationStatus !== 'APPROVED' ||
        (request.source === 'profile' &&
          item.ownerUid !== requestedVideo?.ownerUid)
      ) {
        return false;
      }

      const key = `${item.ownerUid}:${item.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    // Resolve the selected ID before filtering. A hidden or revoked item must
    // never silently redirect the viewer to the next permitted video.
    const startIndex = requestedVideo
      ? items.findIndex((item) => item.id === requestedVideo.id &&
          item.ownerUid === requestedVideo.ownerUid)
      : -1;
    const selected = startIndex >= 0 ? items[startIndex] : null;

    if (!selected) {
      return throwError(() => new Error('Vídeo público indisponível para abertura.'));
    }

    const viewerComponent$ = request.mixedNavigation
      ? defer(() => from(import('./public-mixed-video-viewer.component'))).pipe(
          map(({ PublicMixedVideoViewerComponent }) => PublicMixedVideoViewerComponent)
        )
      : defer(() => from(import('./public-video-viewer.component'))).pipe(
          map(({ PublicVideoViewerComponent }) => PublicVideoViewerComponent)
        );

    return viewerComponent$.pipe(
      map((ViewerComponent) => this.dialog.open<any, any, IPublicMediaViewerHandoffResult>(
        ViewerComponent,
        {
          data: {
            ownerUid: selected.ownerUid,
            items,
            startIndex,
            source: request.source,
            continuationContext: request.continuationContext,
            mixedNavigation: request.mixedNavigation,
            profileContinuationCursor: request.source === 'profile'
              ? request.profileContinuationCursor ?? null : null,
          },
          autoFocus: 'first-tabbable',
          restoreFocus: true,
          ariaLabel: 'Visualizador de vídeo',
          width: '100vw',
          height: '100dvh',
          maxWidth: '100vw',
          maxHeight: '100dvh',
          panelClass: [
            'photo-viewer-dialog--immersive',
            'public-video-viewer-dialog',
          ],
          backdropClass: 'photo-viewer-backdrop',
        }
      )),
      catchError((error: unknown) => {
        this.reportError(error, selected, request.source, items.length);
        return throwError(() => error);
      })
    );
  }

  private normalizeStartIndex(value: unknown, length: number): number {
    const parsed = Number(value ?? 0);

    if (!Number.isFinite(parsed) || length <= 0) {
      return 0;
    }

    return Math.max(0, Math.min(Math.trunc(parsed), length - 1));
  }

  private reportError(
    error: unknown,
    selected: IPublicVideoItem,
    source: TVideoViewSource,
    itemCount: number
  ): void {
    this.mediaError.reportSilently(
      error,
      'open$',
      'Falha ao abrir o visualizador público de vídeo.',
      {
        scope: 'PublicVideoViewerLauncherService',
        source,
        hasOwnerUid: !!selected.ownerUid,
        hasVideoId: !!selected.id,
        itemCount,
      }
    );
  }

}
