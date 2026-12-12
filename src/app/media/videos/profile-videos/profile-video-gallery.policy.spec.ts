import { describe, expect, it } from 'vitest';
import type { IProfileVideoViewItem } from '../state/profile-video-library.models';
import {
  canPlayPublishedVideo,
  filterProfileVideoGallery,
  resolveProfileVideoGalleryState,
} from './profile-video-gallery.policy';

const entry = (
  id: string,
  moderationStatus: 'APPROVED' | 'PENDING_REVIEW' = 'APPROVED',
  visibility: 'PUBLIC' | 'FRIENDS' | 'PRIVATE' = 'PUBLIC'
): IProfileVideoViewItem => ({
  video: { id, status: 'ready' },
  publication: { isPublished: true, moderationStatus, visibility },
} as unknown as IProfileVideoViewItem);

describe('owner video gallery filters', () => {
  const ready = entry('ready');
  const pending = entry('pending', 'PENDING_REVIEW');
  const privateItem = entry('restricted', 'APPROVED', 'PRIVATE');
  const friendsItem = entry('friends', 'APPROVED', 'FRIENDS');
  const items = [ready, pending, privateItem, friendsItem];

  it('preserves the chronological order received from the canonical library', () => {
    expect(filterProfileVideoGallery(items, 'all')).toEqual(items);
    expect(filterProfileVideoGallery(items, 'published')).toEqual([ready, friendsItem]);
    expect(filterProfileVideoGallery(items, 'in-progress')).toEqual([pending]);
    expect(filterProfileVideoGallery(items, 'unavailable')).toEqual([privateItem]);
  });

  it('classifies processing, finalization, moderation and legacy records without implying private storage', () => {
    const withState = (
      status: IProfileVideoViewItem['video']['status'],
      moderationStatus: NonNullable<IProfileVideoViewItem['publication']>['moderationStatus'],
      publishWhenReady = true
    ): IProfileVideoViewItem => ({
      video: { ...ready.video, status },
      publication: {
        ...ready.publication!,
        moderationStatus,
        isPublished: false,
        publishWhenReady,
      },
    });
    const processing = withState('processing', 'PRIVATE');
    const finalizing = withState('ready', 'PRIVATE');
    const failed = withState('failed', 'PRIVATE');
    const flagged = withState('ready', 'FLAGGED');
    const hidden = withState('ready', 'HIDDEN');
    const rejected = withState('ready', 'REJECTED');
    const abandoned = withState('ready', 'PRIVATE', false);
    const missing = { ...ready, publication: null };
    const mixed = [processing, ready, flagged, finalizing, failed, hidden, rejected, abandoned, missing, pending, friendsItem];
    expect(filterProfileVideoGallery(mixed, 'published')).toEqual([ready, friendsItem]);
    expect(filterProfileVideoGallery(mixed, 'in-progress')).toEqual([processing, finalizing, pending]);
    expect(filterProfileVideoGallery(mixed, 'unavailable')).toEqual([flagged, failed, hidden, rejected, abandoned, missing]);
    expect(resolveProfileVideoGalleryState(processing).label).toBe('Preparando');
    expect(resolveProfileVideoGalleryState(finalizing).label).toBe('Finalizando');
    expect(resolveProfileVideoGalleryState(pending).label).toBe('Em análise de segurança');
    expect(resolveProfileVideoGalleryState(flagged).label).toBe('Em revisão');
    expect(resolveProfileVideoGalleryState(failed).label).toBe('Indisponível');
    expect(resolveProfileVideoGalleryState(missing).label).toBe('Indisponível');
    expect(resolveProfileVideoGalleryState(friendsItem).label).toBe('Publicado');
    expect(canPlayPublishedVideo(finalizing)).toBe(false);
    expect(canPlayPublishedVideo(flagged)).toBe(false);
  });

  it('does not treat a pending review or restricted visibility as playable', () => {
    expect(canPlayPublishedVideo(ready)).toBe(true);
    expect(canPlayPublishedVideo(pending)).toBe(false);
    expect(canPlayPublishedVideo(privateItem)).toBe(false);
    expect(canPlayPublishedVideo(friendsItem)).toBe(true);
  });
});
