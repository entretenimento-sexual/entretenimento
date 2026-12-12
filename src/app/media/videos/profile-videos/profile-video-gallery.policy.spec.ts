import { describe, expect, it } from 'vitest';
import type { IProfileVideoViewItem } from '../state/profile-video-library.models';
import {
  canPlayPublishedVideo,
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

describe('owner video gallery exceptional states', () => {
  const ready = entry('ready');
  const pending = entry('pending', 'PENDING_REVIEW');
  const privateItem = entry('restricted', 'APPROVED', 'PRIVATE');
  const friendsItem = entry('friends', 'APPROVED', 'FRIENDS');
  it('omits redundant status and explanation for approved public and friends videos', () => {
    for (const item of [ready, friendsItem]) {
      expect(resolveProfileVideoGalleryState(item)).toEqual({
        category: 'published', label: null, explanation: null,
      });
    }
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
    const expected = [
      [processing, 'in-progress', 'Preparando vídeo'],
      [finalizing, 'in-progress', 'Finalizando publicação'],
      [pending, 'in-progress', 'Em análise de segurança'],
      [flagged, 'unavailable', 'Em revisão'],
      [hidden, 'unavailable', 'Em revisão'],
      [rejected, 'unavailable', 'Publicação não aprovada'],
      [failed, 'unavailable', 'Falha no processamento'],
      [abandoned, 'unavailable', 'Publicação indisponível'],
      [missing, 'unavailable', 'Publicação indisponível'],
      [privateItem, 'unavailable', 'Publicação indisponível'],
    ] as const;
    for (const [item, category, label] of expected) {
      const state = resolveProfileVideoGalleryState(item);
      expect(state.category).toBe(category);
      expect(state.label).toBe(label);
      expect(state.explanation).toBeTruthy();
    }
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
