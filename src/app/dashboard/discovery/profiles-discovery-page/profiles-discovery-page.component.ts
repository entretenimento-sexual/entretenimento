// src/app/dashboard/discovery/profiles-discovery-page/profiles-discovery-page.component.ts
// -----------------------------------------------------------------------------
// ProfilesDiscoveryPageComponent
// -----------------------------------------------------------------------------
//
// Responsabilidade:
// - manter o modo técnico "all" como entrada padrão do ranking;
// - apresentar essa seleção ao usuário como "Para você";
// - controlar o modo ativo da barra de descoberta;
// - renderizar apenas modos realmente disponíveis;
// - bloquear defensivamente ativação de modos desabilitados/planned;
// - manter a barra visual desacoplada da regra de busca;
// - oferecer gesto explícito para consentimento de localização quando necessário;
// - respeitar a dispensa do aviso por usuário/dispositivo sem insistência.
//
// Observação:
// - modos futuros ficam no model, mas não entram na navegação principal enquanto
//   não tiverem entrega real.

import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule, Location } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';
import { map, shareReplay } from 'rxjs/operators';

import { IUserDados } from 'src/app/core/interfaces/iuser-dados';
import { GeoPermissionState } from 'src/app/core/interfaces/geolocation.interface';
import { CurrentUserStoreService } from 'src/app/core/services/autentication/auth/current-user-store.service';
import { GeolocationTrackingService } from 'src/app/core/services/geolocation/geolocation-tracking.service';

import { DiscoveryPublicProfilesFacade } from '../application/discovery-public-profiles.facade';
import { OnlineUsersFullComponent } from '../../online/online-users-full/online-users-full.component';
import { PublicProfilesListComponent } from '../public-profiles-list/public-profiles-list.component';
import { DiscoveryModeTabsComponent } from '../discovery-mode-tabs/discovery-mode-tabs.component';
import { UserIntentStatusComposerComponent } from '../../user-intent-status/user-intent-status-composer/user-intent-status-composer.component';
import { UserIntentStatusRadarComponent } from '../../user-intent-status/user-intent-status-radar/user-intent-status-radar.component';

import {
  DEFAULT_DISCOVERY_MODE,
  DISCOVERY_MODE_TABS,
  DiscoveryMode,
  getDiscoveryContextualFilter,
  isDiscoveryPublicFeedMode,
  DiscoveryModeTab,
  isDiscoveryModeEnabled,
  normalizeDiscoveryExperienceMode,
} from '../models/discovery-mode.model';

type DiscoveryLocationPermissionState = GeoPermissionState | 'checking';

@Component({
  selector: 'app-profiles-discovery-page',
  host: {
    '(pointerdown)': 'cancelReturn()',
    '(keydown)': 'cancelReturn()',
    '(wheel)': 'cancelReturn()',
  },
  standalone: true,
  // The route injector can outlive navigation; bind the facade to this page.
  providers: [DiscoveryPublicProfilesFacade],
  imports: [
    CommonModule,
    RouterLink,
    DiscoveryModeTabsComponent,
    OnlineUsersFullComponent,
    PublicProfilesListComponent,
    UserIntentStatusComposerComponent,
    UserIntentStatusRadarComponent,
  ],
  templateUrl: './profiles-discovery-page.component.html',
  styleUrl: './profiles-discovery-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfilesDiscoveryPageComponent implements OnInit {
  private static readonly LOCATION_NOTICE_DISMISS_PREFIX =
    'discovery:location-notice:dismissed:v1:';

  readonly publicProfilesFacade = inject(DiscoveryPublicProfilesFacade);
  private readonly location = inject(Location);
  private readonly navigation = inject(Router).currentNavigation();
  private readonly onlineOnly = toSignal(this.publicProfilesFacade.onlineOnly$, { initialValue: false });
  private readonly currentUserStore = inject(CurrentUserStoreService);
  private readonly geolocationTracking = inject(GeolocationTrackingService);

  readonly locationPermission = signal<DiscoveryLocationPermissionState>('checking');
  readonly requestingLocation = signal(false);
  readonly locationNoticeDismissed = signal(false);
  readonly showLocationNotice = computed(() => {
    const permission = this.locationPermission();
    return (
      !this.locationNoticeDismissed() &&
      (permission === 'prompt' || permission === 'denied')
    );
  });

  readonly currentUser$: Observable<IUserDados | null> =
    this.currentUserStore.user$.pipe(
      map((user) => user ?? null),
      shareReplay({ bufferSize: 1, refCount: true })
    );

  readonly tabs: readonly DiscoveryModeTab[] = DISCOVERY_MODE_TABS
    .filter((tab) => !tab.disabled && tab.id !== 'online')
    .map((tab) =>
      tab.id === 'all'
        ? {
            ...tab,
            shortLabel: 'Para você',
            ariaLabel: 'Ver perfis selecionados para você',
          }
        : tab
    );

  /**
   * "all" continua sendo o identificador técnico do modo padrão.
   *
   * Regras:
   * - não exige localização;
   * - usa public_profiles como base;
   * - score, presença, distância e compatibilidade entram como enriquecimento;
   * - não deve virar lista bruta da plataforma.
   */
  readonly activeMode = signal<DiscoveryMode>(DEFAULT_DISCOVERY_MODE);
  readonly returnCard = signal<{ uid: string; pages: number } | null>(null);
  // Bound automatic reads even when history metadata is stale or malformed.
  private readonly maxReturnPages = 5;
  private pages = 0;

  readonly renderedMode = computed(() => isDiscoveryPublicFeedMode(this.activeMode())
    ? 'all' : this.activeMode());

  ngOnInit(): void {
    // Angular restores this entry when returning from a profile. Never restore cards or a search.
    const view = this.navigation?.trigger === 'popstate'
      ? this.navigation.extras.state?.['discoveryView'] as { mode?: unknown; online?: unknown } | undefined
      : undefined;
    const tab = this.tabs.find(item => item.id === view?.mode);
    if (tab) {
      this.applyMode(tab.id);
      this.publicProfilesFacade.setOnlineOnly(view?.online === true);
    }
    if (this.navigation?.trigger === 'popstate' && this.renderedMode() === 'all') {
      const paths = this.navigation.previousNavigation?.finalUrl?.root.children['primary']?.segments;
      const pages = this.navigation.extras.state?.['discoveryPages'];
      if (Number.isSafeInteger(pages) && pages > 0) this.pages = Math.min(pages, this.maxReturnPages);
      if (paths?.length === 2 && paths[0].path === 'perfil' && paths[1].path) {
        this.returnCard.set({ uid: paths[1].path, pages: this.activeMode() === 'visited' ? 0 : this.pages });
      }
    }
    this.restoreLocationNoticePreference();
    void this.refreshLocationPermission();
  }

  async activateLocation(): Promise<void> {
    if (this.requestingLocation()) return;

    const uid = this.getCurrentUid();
    if (!uid) return;

    this.requestingLocation.set(true);

    try {
      const permission = await this.geolocationTracking.requestPermissionOnce();
      this.locationPermission.set(permission);

      if (permission === 'granted') {
        this.clearLocationNoticePreference(uid);
        await this.geolocationTracking.autoStartTracking(uid);
      }
    } finally {
      this.requestingLocation.set(false);
    }
  }

  dismissLocationNotice(): void {
    const uid = this.getCurrentUid();
    this.locationNoticeDismissed.set(true);

    if (!uid || typeof localStorage === 'undefined') return;

    try {
      localStorage.setItem(this.locationNoticeKey(uid), '1');
    } catch {
      // preferência local best-effort; não bloqueia discovery
    }
  }

  onDiscoveryModeChange(mode: DiscoveryMode): void {
    const normalizedMode = normalizeDiscoveryExperienceMode(mode);

    if (!isDiscoveryModeEnabled(normalizedMode)) {
      return;
    }

    if (normalizedMode === this.activeMode()) return;
    this.cancelReturn();
    this.applyMode(normalizedMode);
    this.rememberView();
  }

  toggleOnlineOnly(): void {
    this.cancelReturn();
    this.publicProfilesFacade.toggleOnlineOnly();
    this.rememberView();
  }

  cancelReturn(): void {
    this.returnCard.set(null);
  }

  loadNextPage(): void {
    this.pages = Math.min(this.pages + 1, this.maxReturnPages);
    this.rememberView();
    this.publicProfilesFacade.loadMore();
  }

  private rememberView(): void {
    const state = this.location.getState();
    this.location.replaceState(this.location.path(true), '', {
      ...(state && typeof state === 'object' ? state : {}),
      ...(this.pages ? { discoveryPages: this.pages } : {}),
      discoveryView: { mode: this.activeMode(), online: this.onlineOnly() },
    });
  }

  private applyMode(normalizedMode: DiscoveryMode): void {
    if (normalizedMode !== this.activeMode()) {
      this.publicProfilesFacade.setSearchTerm('');
      this.publicProfilesFacade.setContextualFilter(getDiscoveryContextualFilter(normalizedMode));
      this.publicProfilesFacade.setExploreMode(normalizedMode === 'explore');
    }
    this.activeMode.set(normalizedMode);
  }

  private async refreshLocationPermission(): Promise<void> {
    const permission = await this.geolocationTracking.queryPermission();
    this.locationPermission.set(permission);

    if (permission === 'granted') {
      const uid = this.getCurrentUid();
      if (uid) this.clearLocationNoticePreference(uid);
    }
  }

  private restoreLocationNoticePreference(): void {
    const uid = this.getCurrentUid();
    if (!uid || typeof localStorage === 'undefined') {
      this.locationNoticeDismissed.set(false);
      return;
    }

    try {
      this.locationNoticeDismissed.set(
        localStorage.getItem(this.locationNoticeKey(uid)) === '1'
      );
    } catch {
      this.locationNoticeDismissed.set(false);
    }
  }

  private clearLocationNoticePreference(uid: string): void {
    this.locationNoticeDismissed.set(false);

    if (typeof localStorage === 'undefined') return;

    try {
      localStorage.removeItem(this.locationNoticeKey(uid));
    } catch {
      // best-effort
    }
  }

  private locationNoticeKey(uid: string): string {
    return `${ProfilesDiscoveryPageComponent.LOCATION_NOTICE_DISMISS_PREFIX}${encodeURIComponent(uid)}`;
  }

  private getCurrentUid(): string | null {
    const uid = String(
      this.currentUserStore.getLoggedUserUIDSnapshot() ?? ''
    ).trim();

    return uid || null;
  }
}
