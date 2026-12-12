import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { BehaviorSubject, combineLatest, Observable, of } from 'rxjs';
import { catchError, distinctUntilChanged, map, startWith, switchMap } from 'rxjs/operators';

import { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';
import { IPublicVideoItem } from 'src/app/core/interfaces/media/i-public-video-item';
import { PublicProfileVideoPaginationService } from 'src/app/core/services/media/public-profile-video-pagination.service';
import { ContentStateComponent } from 'src/app/shared/content-state/content-state.component';

const PREVIEW_LIMIT = 3;

interface PreviewState {
  readonly ownerUid: string;
  readonly status: 'idle' | 'loading' | 'ready' | 'empty' | 'error';
  readonly items: readonly IPublicVideoItem[];
  readonly hasMore: boolean;
}

function state(ownerUid: string, status: PreviewState['status'],
  items: readonly IPublicVideoItem[] = [], hasMore = false): PreviewState {
  return { ownerUid, status, items, hasMore };
}

@Component({
  selector: 'app-own-profile-video-preview',
  standalone: true,
  imports: [AsyncPipe, ContentStateComponent],
  templateUrl: './own-profile-video-preview.component.html',
  styleUrl: './own-profile-video-preview.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OwnProfileVideoPreviewComponent {
  readonly ownerUid = input.required<string>();
  private readonly session = inject(AuthSessionService);
  private readonly pagination = inject(PublicProfileVideoPaginationService);
  private readonly retrySubject = new BehaviorSubject(0);

  readonly state$: Observable<PreviewState> = combineLatest([
    toObservable(this.ownerUid).pipe(map(uid => uid.trim()), distinctUntilChanged()),
    this.session.uid$.pipe(distinctUntilChanged()),
    this.retrySubject,
  ]).pipe(
    switchMap(([ownerUid, viewerUid]) => {
      if (!ownerUid || viewerUid !== ownerUid) {
        return of(state(ownerUid, 'idle'));
      }

      // The existing backend checks both audiences and current publication authority.
      // Its pagination service hydrates PREVIEW only, never playback.
      return this.pagination.loadPage$(ownerUid, { pageSize: PREVIEW_LIMIT }).pipe(
        map(page => {
          const seen = new Set<string>();
          const items = page.items.filter(item => {
            if (item.ownerUid !== ownerUid || !item.id?.trim() ||
                item.moderationStatus !== 'APPROVED' ||
                (item.visibility !== 'PUBLIC' && item.visibility !== 'FRIENDS') ||
                seen.has(item.id)) return false;
            seen.add(item.id);
            return true;
          }).slice(0, PREVIEW_LIMIT);
          return state(ownerUid, items.length ? 'ready' : 'empty', items, page.hasMore);
        }),
        startWith(state(ownerUid, 'loading')),
        // The canonical pagination service already reports technical errors.
        catchError(() => of(state(ownerUid, 'error')))
      );
    })
  );

  retry(): void {
    this.retrySubject.next(this.retrySubject.value + 1);
  }

  posterFailed(event: Event): void {
    const image = event.target as HTMLImageElement;
    image.hidden = true;
  }
}
