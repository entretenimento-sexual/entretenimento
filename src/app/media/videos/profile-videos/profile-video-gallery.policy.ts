import type { IProfileVideoViewItem } from '../state/profile-video-library.models';

/** Sorting is owned by the library (newest first); this policy only filters. */
export type ProfileVideoGalleryFilter = 'all' | 'published' | 'in-progress' | 'unavailable';

type ProfileVideoGalleryState = {
  category: Exclude<ProfileVideoGalleryFilter, 'all'>;
  label: string;
};

export function canPlayPublishedVideo(item: IProfileVideoViewItem): boolean {
  return item.video.status === 'ready' &&
    item.publication?.isPublished === true &&
    (item.publication?.visibility === 'PUBLIC' ||
     item.publication?.visibility === 'FRIENDS') &&
    item.publication?.moderationStatus === 'APPROVED';
}

/** Presentation only: never grants playback or changes publication authority. */
export function resolveProfileVideoGalleryState(
  item: IProfileVideoViewItem
): ProfileVideoGalleryState {
  if (canPlayPublishedVideo(item)) {
    return { category: 'published', label: 'Publicado' };
  }

  const publication = item.publication;
  const moderation = publication?.moderationStatus;
  if (item.video.status === 'failed' || moderation === 'REJECTED') {
    return { category: 'unavailable', label: 'Indisponível' };
  }
  if (moderation === 'FLAGGED' || moderation === 'HIDDEN') {
    return { category: 'unavailable', label: 'Em revisão' };
  }
  // A missing or unsupported publication is not an owner-only storage option.
  if (!publication ||
      (publication.visibility !== 'PUBLIC' && publication.visibility !== 'FRIENDS')) {
    return { category: 'unavailable', label: 'Indisponível' };
  }
  if (moderation === 'PENDING_REVIEW') {
    return { category: 'in-progress', label: 'Em análise de segurança' };
  }
  if (publication.publishWhenReady === true || publication.isPublished === true) {
    if (['uploaded', 'queued', 'processing'].includes(item.video.status)) {
      return { category: 'in-progress', label: 'Preparando' };
    }
    if (item.video.status === 'ready' &&
        (moderation === 'PRIVATE' || moderation === 'APPROVED')) {
      return { category: 'in-progress', label: 'Finalizando' };
    }
  }
  return { category: 'unavailable', label: 'Indisponível' };
}

export function filterProfileVideoGallery(
  items: readonly IProfileVideoViewItem[],
  filter: ProfileVideoGalleryFilter
): IProfileVideoViewItem[] {
  if (filter === 'all') return [...items];
  return items.filter((item) =>
    resolveProfileVideoGalleryState(item).category === filter
  );
}
