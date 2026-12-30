// src/app/store/reducers/reducers.discovery/discovery-feed.reducer.ts

import { createReducer, on } from '@ngrx/store';

import { PublicProfileCard } from 'src/app/dashboard/discovery/models/public-profile-card.model';
import { buildDiscoveryFeedQueryKey } from 'src/app/dashboard/discovery/models/discovery-feed-page.model';

import * as DiscoveryActions from '../../actions/actions.discovery/discovery-feed.actions';
import {
  DiscoveryFeedSlice,
  emptyDiscoveryFeedSlice,
  initialDiscoveryFeedState,
} from '../../states/states.discovery/discovery-feed.state';

function getSlice(
  state: typeof initialDiscoveryFeedState,
  queryKey: string
): DiscoveryFeedSlice {
  return state.byQuery[queryKey] ?? emptyDiscoveryFeedSlice;
}

function mergeProfiles(
  current: readonly PublicProfileCard[],
  incoming: readonly PublicProfileCard[],
  append: boolean
): readonly PublicProfileCard[] {
  if (!append) {
    return [...incoming];
  }

  const byUid = new Map<string, PublicProfileCard>();

  for (const item of current) {
    if (item.uid) {
      byUid.set(item.uid, item);
    }
  }

  for (const item of incoming) {
    if (item.uid) {
      byUid.set(item.uid, item);
    }
  }

  return Array.from(byUid.values());
}

export const discoveryFeedReducer = createReducer(
  initialDiscoveryFeedState,

  on(
    DiscoveryActions.loadDiscoveryFirstPage,
    DiscoveryActions.refreshDiscoveryFeed,
    (state, { request }) => {
      const queryKey = buildDiscoveryFeedQueryKey(request);
      const current = getSlice(state, queryKey);
      const hasItems = current.items.length > 0;

      return {
        ...state,
        byQuery: {
          ...state.byQuery,
          [queryKey]: {
            ...current,
            loadingInitial: !hasItems,
            loadingMore: false,
            refreshing: hasItems,
            retryMore: false,
            error: null,
            suggestedOrders: undefined,
          },
        },
      };
    }
  ),

  on(DiscoveryActions.discoveryNextPageStarted, (state, { request }) => {
    const queryKey = buildDiscoveryFeedQueryKey(request);
    const current = getSlice(state, queryKey);

    return {
      ...state,
      byQuery: {
        ...state.byQuery,
        [queryKey]: {
          ...current,
          loadingMore: true,
          retryMore: false,
          error: null,
        },
      },
    };
  }),

  on(
    DiscoveryActions.loadDiscoveryPageSuccess,
    (state, { request, page, append }) => {
      const queryKey = buildDiscoveryFeedQueryKey(request);
      const current = getSlice(state, queryKey);
      // A persisted page cannot attest bilateral access, even on append.
      if (page.source !== 'server') return state;
      const previousOrders = append ? current.suggestedOrders : undefined;
      const suggestedOrders = page.suggestedOrder
        ? [...(previousOrders ?? []), page.suggestedOrder]
        : previousOrders;

      return {
        ...state,
        byQuery: {
          ...state.byQuery,
          [queryKey]: {
            ...current,
            items: mergeProfiles(current.items, page.items, append),
            suggestedOrders,
            nextCursor: page.nextCursor,
            reachedEnd: page.reachedEnd,
            loadingInitial: false,
            loadingMore: false,
            refreshing: false,
            retryMore: false,
            error: null,
            lastLoadedAt: page.fetchedAt,
          },
        },
      };
    }
  ),

  on(DiscoveryActions.loadDiscoveryPageFailure, (state, { request, error, resumeCursor }) => {
    const queryKey = buildDiscoveryFeedQueryKey(request);
    const current = getSlice(state, queryKey);

    return {
      ...state,
      byQuery: {
        ...state.byQuery,
        [queryKey]: {
          ...current,
          loadingInitial: false,
          loadingMore: false,
          refreshing: false,
          nextCursor: resumeCursor ?? current.nextCursor,
          retryMore: !!resumeCursor,
          error,
        },
      },
    };
  }),

  on(DiscoveryActions.clearDiscoveryFeeds, () => initialDiscoveryFeedState)
);
