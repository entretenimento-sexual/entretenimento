import type { IProfileVideoViewItem } from '../state/profile-video-library.models';

/** Presentation of exceptional states; the library retains chronological ordering. */
type ProfileVideoGalleryState = {
  category: 'published' | 'in-progress' | 'unavailable';
  label: string | null;
  explanation: string | null;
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
    return { category: 'published', label: null, explanation: null };
  }

  const publication = item.publication;
  const moderation = publication?.moderationStatus;
  if (moderation === 'REJECTED') {
    return {
      category: 'unavailable', label: 'Publicação não aprovada',
      explanation: 'Este vídeo não foi aprovado para distribuição pela plataforma.',
    };
  }
  if (item.video.status === 'failed') {
    return {
      category: 'unavailable', label: 'Falha no processamento',
      explanation: 'Não foi possível preparar este vídeo para publicação.',
    };
  }
  if (moderation === 'FLAGGED' || moderation === 'HIDDEN') {
    return {
      category: 'unavailable', label: 'Em revisão',
      explanation: 'A distribuição deste vídeo está temporariamente suspensa para análise.',
    };
  }
  // A missing or unsupported publication is not an owner-only storage option.
  if (!publication ||
      (publication.visibility !== 'PUBLIC' && publication.visibility !== 'FRIENDS')) {
    return {
      category: 'unavailable', label: 'Publicação indisponível',
      explanation: 'Este vídeo não está disponível para outras pessoas. Se o problema persistir, entre em contato com o suporte.',
    };
  }
  if (moderation === 'PENDING_REVIEW') {
    return {
      category: 'in-progress', label: 'Em análise de segurança',
      explanation: 'O vídeo está sendo analisado antes de ser disponibilizado.',
    };
  }
  if (publication.publishWhenReady === true || publication.isPublished === true) {
    if (['uploaded', 'queued', 'processing'].includes(item.video.status)) {
      return {
        category: 'in-progress', label: 'Preparando vídeo',
        explanation: 'Seu vídeo está sendo processado. A publicação é automática após as verificações necessárias.',
      };
    }
    if (item.video.status === 'ready' &&
        (moderation === 'PRIVATE' || moderation === 'APPROVED')) {
      return {
        category: 'in-progress', label: 'Finalizando publicação',
        explanation: 'O vídeo está pronto e a plataforma está concluindo a publicação.',
      };
    }
  }
  return {
      category: 'unavailable', label: 'Publicação indisponível',
      explanation: 'Este vídeo não está disponível para outras pessoas. Se o problema persistir, entre em contato com o suporte.',
    };
}

