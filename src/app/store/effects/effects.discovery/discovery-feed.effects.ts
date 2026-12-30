// src/app/store/effects/effects.discovery/discovery-feed.effects.ts

import { Injectable, inject } from '@angular/core';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { Store } from '@ngrx/store';
import { concatLatestFrom } from '@ngrx/operators';

import { defer, of } from 'rxjs';
import {
  catchError,
  concatMap,
  exhaustMap,
  filter,
  map,
  startWith,
  switchMap,
  takeUntil,
  withLatestFrom,
} from 'rxjs/operators';

import { DiscoveryPublicProfilesRepository } from 'src/app/dashboard/discovery/data-access/discovery-public-profiles.repository';
import { buildDiscoveryFeedQueryKey } from 'src/app/dashboard/discovery/models/discovery-feed-page.model';
import { AccessControlService } from '@core/services/autentication/auth/access-control.service';
import { GlobalErrorHandlerService } from 'src/app/core/services/error-handler/global-error-handler.service';

import * as DiscoveryActions from '../../actions/actions.discovery/discovery-feed.actions';
import { selectDiscoveryFeedSlice } from '../../selectors/selectors.discovery/discovery-feed.selectors';
import { AppState } from '../../states/app.state';

@Injectable()
export class DiscoveryFeedEffects {
  private readonly actions$ = inject(Actions);
  private readonly store = inject(Store<AppState>);
  private readonly repository = inject(DiscoveryPublicProfilesRepository);
  private readonly globalErrorHandler = inject(GlobalErrorHandlerService);
  private readonly access = inject(AccessControlService);

  readonly loadFirstOrRefresh$ = createEffect(() =>
    this.actions$.pipe(
      ofType(
        DiscoveryActions.loadDiscoveryFirstPage,
        DiscoveryActions.refreshDiscoveryFeed
      ),
      withLatestFrom(this.access.authUid$),
      filter(([{ request }, uid]) => request.viewerUid === uid),
      switchMap(([{ request }]) =>
        this.repository.loadPage$(request, null).pipe(
          takeUntil(this.actions$.pipe(ofType(DiscoveryActions.clearDiscoveryFeeds))),
          takeUntil(this.access.authUid$.pipe(filter(uid => uid !== request.viewerUid))),
          map((page) =>
            DiscoveryActions.loadDiscoveryPageSuccess({
              request,
              page,
              append: false,
            })
          ),
          catchError((error: unknown) => {
            this.report(error, {
              operation: 'load-first-or-refresh',
              mode: request.mode,
            });

            return of(
              DiscoveryActions.loadDiscoveryPageFailure({
                request,
                error: this.toErrorMessage(error),
              })
            );
          })
        )
      )
    )
  );

  readonly loadNext$ = createEffect(() =>
    this.actions$.pipe(
      ofType(DiscoveryActions.loadDiscoveryNextPage),
      concatLatestFrom(({ request }) =>
        this.store.select(
          selectDiscoveryFeedSlice(buildDiscoveryFeedQueryKey(request))
        )
      ),
      filter(([, slice]) =>
        !slice.loadingInitial &&
        !slice.loadingMore &&
        !slice.refreshing &&
        !slice.reachedEnd &&
        slice.nextCursor !== null
      ),
      withLatestFrom(this.access.authUid$),
      filter(([[{ request }], uid]) => request.viewerUid === uid),
      exhaustMap(([[{ request }, slice]]) => {
        const initial = slice.nextCursor;
        if (!initial) return of();
        let cursor = initial;
        // One explicit click can cross at most one empty server batch.
        const read = () => defer(() => this.repository.loadPage$(request, cursor)).pipe(
          map(page => {
            const next = page.nextCursor;
            if (!page.reachedEnd && next && [initial, cursor].some(previous =>
              previous.uid === next.uid && previous.updatedAtMs === next.updatedAtMs)) {
              throw new Error('A paginação não avançou.');
            }
            return page;
          })
        );
        return read().pipe(
          concatMap(page => {
            if (page.source !== 'server' || page.items.length || page.reachedEnd || !page.nextCursor) {
              return of(page);
            }
            cursor = page.nextCursor;
            return read();
          }),
          takeUntil(this.actions$.pipe(ofType(DiscoveryActions.clearDiscoveryFeeds))),
          takeUntil(this.actions$.pipe(
            ofType(DiscoveryActions.loadDiscoveryFirstPage, DiscoveryActions.refreshDiscoveryFeed),
            filter((action) => buildDiscoveryFeedQueryKey(action.request) === buildDiscoveryFeedQueryKey(request))
          )),
          takeUntil(this.access.authUid$.pipe(filter(uid => uid !== request.viewerUid))),
          map((page) =>
            DiscoveryActions.loadDiscoveryPageSuccess({
              request,
              page,
              append: true,
            })
          ),
          catchError((error: unknown) => {
            this.report(error, {
              operation: 'load-next',
              mode: request.mode,
              cursorUid: cursor.uid,
            });

            return of(
              DiscoveryActions.loadDiscoveryPageFailure({
                request,
                error: this.toErrorMessage(error),
                resumeCursor: cursor,
              })
            );
          }),
          // NgRx reduces the request before effects read the slice.
          startWith(DiscoveryActions.discoveryNextPageStarted({ request }))
        );
      })
    )
  );

  private report(
    error: unknown,
    context: Record<string, unknown>
  ): void {
    const normalized = error instanceof Error
      ? error
      : new Error('Falha ao carregar a descoberta paginada.');

    (normalized as any).original = error;
    (normalized as any).context = {
      scope: 'DiscoveryFeedEffects',
      ...context,
    };
    (normalized as any).skipUserNotification = true;

    this.globalErrorHandler.handleError(normalized);
  }

  private toErrorMessage(error: unknown): string {
    if (error instanceof Error && error.message.trim()) {
      return error.message.trim();
    }

    return 'Falha ao carregar perfis.';
  }
}
