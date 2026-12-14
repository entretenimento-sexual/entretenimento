// src/app/media/photos/shared/public-photo-card/public-photo-card.component.ts
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';

import { IPublicPhotoItem } from 'src/app/core/interfaces/media/i-public-photo-item';
import { ImageFallbackDirective } from 'src/app/shared/directives/image-fallback.directive';
import { PublicMediaEngagementActionsComponent } from '../public-media-engagement-actions/public-media-engagement-actions.component';
import { PublicMediaBadgeComponent } from '../public-media-badge/public-media-badge.component';
import { PublicMediaRecommendationBadgeComponent } from '../public-media-recommendation-badge/public-media-recommendation-badge.component';
import type { PublicMediaRecommendationSource } from '../../presentation/public-media-presentation.policy';
import type { IPublicMediaContinuationContext } from 'src/app/core/interfaces/media/i-public-media-continuation-context';

export type TPublicPhotoCardVariant =
  | 'profile'
  | 'feed'
  | 'latest'
  | 'top'
  | 'sponsored';
import { ProfileAvatarDirective } from 'src/app/shared/directives/profile-avatar.directive';

@Component({
  selector: 'app-public-photo-card',
  standalone: true,
  imports: [
    ProfileAvatarDirective,
    CommonModule,
    RouterModule,
    ImageFallbackDirective,
    PublicMediaEngagementActionsComponent,
    PublicMediaBadgeComponent,
    PublicMediaRecommendationBadgeComponent,
  ],
  templateUrl: './public-photo-card.component.html',
  styleUrls: [
    './public-photo-card.component.css',
    './public-photo-card.feed.css',
    '../publication-card.feed.css',
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicPhotoCardComponent {
  readonly photo = input.required<IPublicPhotoItem>();
  readonly variant = input<TPublicPhotoCardVariant>('profile');
  readonly viewerUid = input<string | null>(null);
  readonly engagementActions = input(false);
  readonly recommendationSource = input<PublicMediaRecommendationSource>(null);
  readonly showRecommendationContext = input(true);
  readonly continuationContext =
    input<IPublicMediaContinuationContext | null>(null);

  readonly preview = output<void>();
  readonly commentsRequested = output<void>();

  // Um erro de imagem não significa que a publicação foi revogada.
  // Não trocar URLs assinadas nem reutilizar imagens de outro item.
  private readonly failedThumbnailKey = signal<string | null>(null);
  private readonly loadedThumbnailKey = signal<string | null>(null);
  private readonly currentThumbnailKey = computed(
    () => {
      const item = this.photo();
      return `${item.ownerUid}/${item.id}/${item.url}`;
    }
  );
  readonly thumbnailUnavailable = computed(
    () =>
      this.variant() === 'profile' &&
      this.failedThumbnailKey() === this.currentThumbnailKey()
  );
  readonly thumbnailLoading = computed(
    () =>
      this.variant() === 'profile' &&
      !this.thumbnailUnavailable() &&
      this.loadedThumbnailKey() !== this.currentThumbnailKey()
  );

  onThumbnailError(item: IPublicPhotoItem): void {
    if (
      item.ownerUid === this.photo().ownerUid &&
      item.id === this.photo().id &&
      item.url === this.photo().url
    ) {
      this.failedThumbnailKey.set(this.currentThumbnailKey());
    }
  }

  onThumbnailLoad(item: IPublicPhotoItem): void {
    if (
      item.ownerUid === this.photo().ownerUid &&
      item.id === this.photo().id &&
      item.url === this.photo().url
    ) {
      this.failedThumbnailKey.set(null);
      this.loadedThumbnailKey.set(this.currentThumbnailKey());
    }
  }

  readonly profileLink = computed(() => [
    '/outro-perfil',
    this.photo().ownerUid,
  ]);

  readonly resolvedRecommendationSource = computed<PublicMediaRecommendationSource>(
    () => {
      const explicit = this.recommendationSource();
      if (explicit) return explicit;

      switch (this.variant()) {
        case 'profile':
          return 'profile';
        case 'latest':
          return 'latest';
        case 'top':
          return 'top';
        case 'sponsored':
          return 'sponsored';
        default:
          return 'unknown';
      }
    }
  );

  onPreview(): void {
    this.preview.emit();
  }

  onCommentsRequested(): void {
    this.commentsRequested.emit();
  }

  getOwnerName(item: IPublicPhotoItem): string {
    return item.ownerNickname?.trim() || 'Perfil';
  }

  getOwnerInitial(item: IPublicPhotoItem): string {
    return this.getOwnerName(item).charAt(0).toLocaleUpperCase('pt-BR') || 'P';
  }

  getOwnerMeta(item: IPublicPhotoItem): string | null {
    const parts = [item.ownerGender, item.ownerOrientation]
      .map((value) => value?.trim())
      .filter(Boolean);

    return parts.length ? parts.join(' • ') : null;
  }

  getOwnerLocation(item: IPublicPhotoItem): string | null {
    const parts = [item.ownerMunicipio, item.ownerEstado]
      .map((value) => value?.trim())
      .filter(Boolean);

    return parts.length ? parts.join(', ') : null;
  }

  getPublishedLabel(item: IPublicPhotoItem): string {
    const publishedAt = this.toMillis(item.publishedAt);

    if (!publishedAt) {
      return 'Publicada';
    }

    const diffMs = Math.max(0, Date.now() - publishedAt);
    const minutes = Math.floor(diffMs / 60_000);

    if (minutes < 1) return 'agora';
    if (minutes < 60) return `há ${minutes} min`;

    const hours = Math.floor(minutes / 60);

    if (hours < 24) return `há ${hours} h`;

    const days = Math.floor(hours / 24);

    if (days < 7) {
      return `há ${days} dia${days > 1 ? 's' : ''}`;
    }

    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date(publishedAt));
  }

  private toMillis(value: unknown): number {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (value instanceof Date) return value.getTime();

    const maybeTimestamp = value as
      | { toMillis?: () => number }
      | null
      | undefined;

    if (typeof maybeTimestamp?.toMillis === 'function') {
      return maybeTimestamp.toMillis();
    }

    return 0;
  }
}
