// src/app/dashboard/discovery/public-profiles-list/public-profiles-list.component.ts
// -----------------------------------------------------------------------------
// PublicProfilesListComponent
// -----------------------------------------------------------------------------
//
// Responsabilidade:
// - renderizar cards públicos já processados pela facade;
// - exibir loading inicial, revalidação, erro, vazio e carregamento incremental;
// - permitir continuar a paginação mesmo quando a página atual foi totalmente
//   eliminada pelos filtros do usuário;
// - emitir retry/loadMore sem conhecer Firestore ou NgRx;
// - reutilizar UserCardComponent para consistência visual e mobile.
// -----------------------------------------------------------------------------

import {
  afterRenderEffect,
  ElementRef,
  viewChildren,
  ChangeDetectionStrategy,
  Component,
  input,
  output,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';

import { IUserDados } from 'src/app/core/interfaces/iuser-dados';
import { UserCardComponent } from 'src/app/shared/user-card/user-card.component';

import { DiscoveryCardExposureDirective } from './discovery-card-exposure.directive';
import { PublicProfileCard } from '../models/public-profile-card.model';

type PublicProfileCardView = PublicProfileCard & {
  distanciaKm?: number | null;
  isOnline?: boolean | null;
  lastLogin?: unknown;
  descricao?: string | null;
  partner1Orientation?: string | null;
  partner2Orientation?: string | null;
};

const USER_TIER_ROLES = [
  'visitante',
  'free',
  'basic',
  'premium',
  'vip',
] as const;

@Component({
  selector: 'app-public-profiles-list',
  standalone: true,
  imports: [CommonModule, RouterModule, UserCardComponent, DiscoveryCardExposureDirective],
  templateUrl: './public-profiles-list.component.html',
  styleUrls: ['./public-profiles-list.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicProfilesListComponent {
  readonly profiles = input<readonly PublicProfileCard[]>([]);
  readonly loading = input<boolean>(false);
  readonly loadingMore = input<boolean>(false);
  readonly refreshing = input<boolean>(false);
  readonly hasMore = input<boolean>(false);
  readonly errorMessage = input<string | null>(null);
  readonly emptyMessage = input<string>('Nenhum perfil disponível agora.');
  readonly filteredByPreferences = input<boolean>(false);

  readonly loadMore = output<void>();
  readonly retry = output<void>();
  readonly returnCard = input<{ uid: string; pages: number } | null>(null);
  readonly restoreMore = output<void>();
  readonly returnFinished = output<void>();
  private readonly cards = viewChildren(UserCardComponent, { read: ElementRef });
  private requested = 0;
  private waiting = false;

  constructor() {
    afterRenderEffect(() => {
      const target = this.returnCard();
      if (!target) return;
      if (this.errorMessage()) return this.returnFinished.emit();
      if (this.loadingMore()) {
        this.waiting = false;
        return;
      }
      if (this.loading() || this.refreshing()) return;

      const profiles = this.profiles();
      const index = profiles.findIndex(profile => profile.uid === target.uid);
      if (index >= 0) {
        const card = this.cards()[index]?.nativeElement as HTMLElement | undefined;
        if (!card) return;
        this.returnFinished.emit();
        card.scrollIntoView({ block: 'center', behavior: 'instant' });
        card.querySelector<HTMLElement>('a[href]')?.focus({ preventScroll: true });
      } else if (this.waiting) {
        return;
      } else if (this.hasMore() && this.requested < target.pages) {
        this.requested++;
        this.waiting = true;
        this.restoreMore.emit();
      } else if (profiles.length || this.hasMore()) {
        this.returnFinished.emit();
      }
    });
  }

  trackProfile(_: number, profile: PublicProfileCard): string {
    return profile.uid;
  }

  requestLoadMore(): void {
    if (this.loadingMore() || !this.hasMore()) {
      return;
    }

    this.loadMore.emit();
  }

  requestRetry(): void {
    this.retry.emit();
  }

  /**
   * Adapter visual entre PublicProfileCard e UserCardComponent.
   *
   * Não consulta dados e não adiciona campos privados. Ele apenas monta o
   * contrato mínimo que o card compartilhado já sabe exibir.
   */
  toUserCardProfile(profile: PublicProfileCard): IUserDados {
    const view = profile as PublicProfileCardView;

    const userCardProfile: Partial<IUserDados> = {
      uid: profile.uid,
      nickname: this.toOptionalText(profile.nickname) ?? 'Usuário',

      photoURL:
        this.toOptionalText(profile.photoURL) ?? 'assets/imagem-padrao.webp',

      gender: this.toOptionalText(profile.gender),
      identityCode: this.toOptionalText(profile.identityCode),
      orientation: this.toOptionalText(profile.orientation),

      partner1Orientation: this.toOptionalText(view.partner1Orientation),
      partner2Orientation: this.toOptionalText(view.partner2Orientation),

      municipio: this.toOptionalText(profile.municipio),
      estado: this.toOptionalText(profile.estado),

      role: this.toUserTierRole(profile.role),

      latitude: this.toOptionalNumber(profile.latitude),
      longitude: this.toOptionalNumber(profile.longitude),

      isOnline: view.isOnline === true,

      /**
       * IUserDados espera number. Quando não houver lastLogin real, usamos 0.
       * O UserCardComponent já trata zero como ausência de atividade conhecida.
       */
      lastLogin: this.toTimestampMs(
        view.lastLogin ?? profile.lastSeen ?? profile.updatedAt
      ),

      descricao: this.toOptionalText(view.descricao),
      // Não promover idade exata de projeções/aliases legados ao card.

      publicRelationshipIntents:
        profile.publicRelationshipIntents ?? null,
      publicSexualPractices:
        profile.publicSexualPractices ?? null,
      publicBodyTraits:
        profile.publicBodyTraits ?? null,
      preferenceBadgesVisible:
        profile.preferenceBadgesVisible ?? null,
      publicPreferencesUpdatedAt:
        profile.publicPreferencesUpdatedAt ?? null,
    };

    return userCardProfile as IUserDados;
  }

  getDistance(profile: PublicProfileCard): number | null {
    const value = (profile as PublicProfileCardView).distanciaKm;

    return typeof value === 'number' && Number.isFinite(value)
      ? value
      : null;
  }

  private toOptionalText(value: unknown): string | undefined {
    if (typeof value !== 'string') {
      return undefined;
    }

    const text = value.trim();
    return text.length ? text : undefined;
  }

  private toOptionalNumber(value: unknown): number | undefined {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }

    if (typeof value === 'string') {
      const parsed = Number(value.trim());
      return Number.isFinite(parsed) ? parsed : undefined;
    }

    return undefined;
  }

  private toTimestampMs(value: unknown): number {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }

    if (value instanceof Date) {
      const time = value.getTime();
      return Number.isFinite(time) ? time : 0;
    }

    if (typeof value === 'string') {
      const time = new Date(value).getTime();
      return Number.isFinite(time) ? time : 0;
    }

    const maybeTimestamp = value as {
      toMillis?: () => number;
      toDate?: () => Date;
    } | null | undefined;

    if (typeof maybeTimestamp?.toMillis === 'function') {
      const time = maybeTimestamp.toMillis();
      return Number.isFinite(time) ? time : 0;
    }

    if (typeof maybeTimestamp?.toDate === 'function') {
      const time = maybeTimestamp.toDate().getTime();
      return Number.isFinite(time) ? time : 0;
    }

    return 0;
  }

  private toUserTierRole(value: unknown): IUserDados['role'] {
    const role = this.toOptionalText(value)?.toLowerCase();

    if (USER_TIER_ROLES.includes(role as any)) {
      return role as IUserDados['role'];
    }

    return 'free';
  }
}
