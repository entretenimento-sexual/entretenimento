import { isPublicHomeRoute, usesPublicAmbientPresentation } from '../../public-home/public-home-route';
import { ChatNotificationService } from '@core/services/batepapo/chat-notification.service';
// src/app/layout/layout-shell/layout-shell.component.ts
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  ViewChild,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { BreakpointObserver } from '@angular/cdk/layout';
import { BehaviorSubject, Observable, asapScheduler, combineLatest } from 'rxjs';
import {
  distinctUntilChanged,
  map,
  observeOn,
  shareReplay,
  switchMap,
  tap,
} from 'rxjs/operators';

import { EmailVerificationGateBannerComponent } from '../../shared/components-globais/email-verification-gate-banner/email-verification-gate-banner.component';
import { SidebarService, SidebarVm } from '@core/services/navigation/sidebar.service';
import {
  AuthenticatedNavigationService,
  type AuthenticatedNavigationVm,
} from '@core/services/navigation/authenticated-navigation.service';
import { HeaderModule } from '../../header/header.module';
import { FooterModule } from '../../footer/footer.module';
import { isRegistrationEmailLinkStep, usesRegistrationPresentation } from '../../register-module/data-access/register-flow.model';
import {
  UniversalSidebarComponent,
  type UniversalSidebarQuickAction,
  type UniversalSidebarUserSummary,
} from '../../shared/components-globais/universal-sidebar/universal-sidebar.component';
import { MobileBottomNavComponent } from '../../shared/components-globais/mobile-bottom-nav/mobile-bottom-nav.component';
import { UserActivityHubComponent } from '../../notifications/user-activity-hub/user-activity-hub.component';
import {
  areLayoutShellVmsEqual,
  type LayoutShellVm,
  type ShellMode,
} from './layout-shell-vm.comparator';

import { observeMobileBottomNavHeight } from './mobile-bottom-nav-height';
import { observeVisualViewportHeight } from './visual-viewport-height';

import { Store } from '@ngrx/store';
import { AppState } from 'src/app/store/states/app.state';

import { selectInboundRequestsCount } from 'src/app/store/selectors/selectors.interactions/friends';
import { PrivacyDebugLoggerService } from 'src/app/core/services/privacy/privacy-debug-logger.service';

@Component({
  selector: 'app-auth-shell',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    HeaderModule,
    FooterModule,
    UniversalSidebarComponent,
    MobileBottomNavComponent,
    EmailVerificationGateBannerComponent,
    UserActivityHubComponent,
  ],
  templateUrl: './layout-shell.component.html',
  styleUrls: ['../../../styles/public-auth-presentation.css', './layout-shell.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LayoutShellComponent {
  protected readonly usesPublicAmbientPresentation = usesPublicAmbientPresentation;
  protected readonly usesRegistrationPresentation = usesRegistrationPresentation;
  protected readonly isRegistrationEmailLinkStep = isRegistrationEmailLinkStep;
  private readonly store = inject<Store<AppState>>(Store as any);
  private readonly chatNotification = inject(ChatNotificationService);
  private readonly privacyDebug = inject(PrivacyDebugLoggerService);

  protected readonly visualViewportHeight$ = observeVisualViewportHeight();
  private readonly mobileBottomNavElement$ = new BehaviorSubject<HTMLElement | null>(null);

  @ViewChild('mobileBottomNav', { read: ElementRef })
  set mobileBottomNav(ref: ElementRef<HTMLElement> | undefined) {
    this.mobileBottomNavElement$.next(ref?.nativeElement ?? null);
  }

  protected readonly mobileBottomNavHeight$ = this.mobileBottomNavElement$.pipe(
    distinctUntilChanged(),
    switchMap((element) => observeMobileBottomNavHeight(element).pipe(
      observeOn(asapScheduler)
    )),
    distinctUntilChanged(),
    map((height) => height === null ? null : `${height}px`)
  );

  /**
   * Debug seguro do shell/layout autenticado.
   *
   * Canal:
   * localStorage.setItem('DEBUG_LAYOUT', '1');
   *
   * O LayoutShell pode revelar rota atual, UID, e-mail resumido do usuário
   * e modo visual do app. Por isso, não deve usar console.log direto.
   */
  private canDebug(): boolean {
    return this.privacyDebug.canLog('layout');
  }

  private dbg(message: string, extra?: unknown): void {
    this.privacyDebug.log('layout', `LayoutShell: ${message}`, extra);
  }

  private summarizeVmForDebug(vm: LayoutShellVm): Record<string, unknown> {
    return {
      currentUrl: vm.currentUrl,
      shellMode: vm.shellMode,
      showSidebar: vm.showSidebar,
      showFooter: vm.showFooter,
      isChatLayout: vm.isChatLayout,
      friendRequestsCount: vm.friendRequestsCount,
      sidebarShouldOverlay: vm.sidebarShouldOverlay,
      sidebarShouldCompact: vm.sidebarShouldCompact,
      sidebarCurrentSection: vm.sidebar.currentSection,
      sidebarIsMobile: vm.sidebar.isMobile,
      sidebarIsOpen: vm.sidebar.isOpen,
      sidebarIsCollapsed: vm.sidebar.isCollapsed,
      sidebarExpandedGroupIds: vm.sidebar.expandedGroupIds,
      hasSidebarUser: !!vm.sidebarUser,
      sidebarUserUid: vm.sidebarUser?.uid ?? null,
      sidebarUserHasEmail: !!vm.sidebarUser?.email,
      navbarContextActionsTotal: vm.navbarContextActions.length,
      sidebarQuickActionsTotal: vm.sidebarQuickActions.length,
    };
  }

  private readonly mobileOverlayBreakpoint = '(max-width: 767.98px)';
  private readonly compactSidebarBreakpoint =
    '(min-width: 768px) and (max-width: 991.98px)';

  readonly navigationVm$: Observable<AuthenticatedNavigationVm> =
    this.authenticatedNavigation.vm$.pipe(
      shareReplay({ bufferSize: 1, refCount: true })
    );

  readonly sidebarShouldOverlay$: Observable<boolean> =
    this.breakpointObserver.observe(this.mobileOverlayBreakpoint).pipe(
      map((state) => state.matches),
      distinctUntilChanged(),
      shareReplay({ bufferSize: 1, refCount: true })
    );

  readonly sidebarShouldCompact$: Observable<boolean> =
    this.breakpointObserver.observe(this.compactSidebarBreakpoint).pipe(
      map((state) => state.matches),
      distinctUntilChanged(),
      shareReplay({ bufferSize: 1, refCount: true })
    );

  readonly vm$: Observable<LayoutShellVm> = combineLatest([
    this.sidebar.vm$,
    this.navigationVm$,
    this.sidebarShouldOverlay$,
    this.sidebarShouldCompact$,
    this.store.select(selectInboundRequestsCount).pipe(distinctUntilChanged()),
    this.chatNotification.unreadState$,
  ]).pipe(
    map(([
      sidebar,
      navVm,
      sidebarShouldOverlay,
      sidebarShouldCompact,
      inboundRequestsCount,
      unreadState,
    ]): LayoutShellVm => {
      const currentUrl = sidebar.currentUrl;
      const shellMode = this.resolveShellMode(currentUrl);
      const sidebarUser = this.mapSidebarUser(navVm);

      /**
       * Chat mode:
       * - vale para /chat e para a superfície histórica /chat/rooms;
       * - não depende de query string.
       */
      const isChatLayout = /^\/chat(\/|$)/.test(this.normalizeUrl(currentUrl));

      /**
       * SUPRESSÃO EXPLÍCITA:
       * - solicitações enviadas não entram mais no badge acionável;
       * - somente recebidas exigem resposta do usuário atual.
       */
      const safeFriendRequestsCount = this.normalizeBadgeCount(
        inboundRequestsCount
      );
      const sidebarWithBadges = this.applySidebarBadges(
        sidebar,
        safeFriendRequestsCount,
        shellMode === 'auth' && unreadState.ownerUid === navVm.uid
          ? Array.from(unreadState.counts.values()).reduce((sum, count) => sum + count, 0) : 0
      );

      const shellContextActions =
        shellMode === 'auth'
          ? this.buildShellContextActions(
              currentUrl,
              navVm,
              safeFriendRequestsCount
            )
          : [];

      return {
        currentUrl,
        shellMode,
        showSidebar: shellMode === 'auth' && !this.shouldHideSidebar(currentUrl),
        showFooter: !this.shouldHideFooter(currentUrl),
        isChatLayout,
        sidebar: sidebarWithBadges,
        friendRequestsCount: safeFriendRequestsCount,
        sidebarUser,
        sidebarShouldOverlay,
        sidebarShouldCompact,
        navbarContextActions: shellContextActions.slice(0, 1),
        /**
         * SUPRESSÃO EXPLÍCITA:
         * - Editar preferências deixa de ser ação rápida do sidebar.
         *
         * Motivo:
         * - a mesma rota agora pertence ao submenu Conta;
         * - o atalho contextual da navbar continua disponível.
         */
        sidebarQuickActions: shellContextActions.filter(
          (action) => action.id !== 'edit-preferences'
        ),
      };
    }),
    distinctUntilChanged(areLayoutShellVmsEqual),
    tap((vm) => {
      if (!this.canDebug()) return;

      this.dbg('vm$', this.summarizeVmForDebug(vm));
    }),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  constructor(
    private readonly sidebar: SidebarService,
    private readonly authenticatedNavigation: AuthenticatedNavigationService,
    private readonly breakpointObserver: BreakpointObserver
  ) {}


  onToggleSidebar(): void {
    this.sidebar.toggle();
  }

  onToggleCollapse(): void {
    this.sidebar.toggleCollapse();
  }

  onToggleSidebarGroup(groupId: string): void {
    this.sidebar.toggleGroup(groupId);
  }

  onCloseSidebarGroup(groupId: string): void {
    this.sidebar.closeGroup(groupId);
  }


  private mapSidebarUser(
    navVm: AuthenticatedNavigationVm
  ): UniversalSidebarUserSummary | null {
    if (!navVm.uid || !navVm.usuario) {
      return null;
    }

    const subtitle =
      navVm.usuario.role === 'admin'
        ? 'Conta Administrador'
        : `Plano ${this.formatSubscriptionRoleLabel(navVm.subscriptionRole)}`;

    return {
      uid: navVm.uid,
      displayName: navVm.usuario.nickname?.trim() || 'Meu perfil',
      email: navVm.usuario.email?.trim() || null,
      subtitle,
      photoURL: navVm.usuario.photoURL?.trim() || null,
      profileRoute: ['/perfil'],
    };
  }

  private formatSubscriptionRoleLabel(
    role: AuthenticatedNavigationVm['subscriptionRole']
  ): string {
    switch (role) {
      case 'basic':
        return 'Básico';
      case 'premium':
        return 'Premium';
      case 'vip':
        return 'VIP';
      case 'free':
      default:
        return 'Gratuito';
    }
  }

  private normalizeBadgeCount(count: unknown): number {
    const safeCount = Number(count ?? 0);

    if (!Number.isFinite(safeCount) || safeCount <= 0) {
      return 0;
    }

    return Math.floor(safeCount);
  }

  private formatBadgeCount(count: number): string {
    return count > 99 ? '99+' : String(count);
  }

  private applySidebarBadges(
    sidebar: SidebarVm,
    friendRequestsCount: number,
    unreadMessagesCount: number
  ): SidebarVm {
    if (!friendRequestsCount && !unreadMessagesCount) {
      return sidebar;
    }

    const friendBadgeText = this.buildFriendRequestsBadgeLabel(
      friendRequestsCount
    );

    return {
      ...sidebar,
      sections: sidebar.sections.map((section) => ({
        ...section,
        items: section.items.map((item) => {
          if (item.id === 'chat-list' && unreadMessagesCount > 0) {
            const badgeLabel = `${unreadMessagesCount} mensagens não lidas`;
            return { ...item, badgeCount: unreadMessagesCount, badgeLabel,
              ariaLabel: `Abrir mensagens diretas. ${badgeLabel}.` };
          }
          if (item.id === 'friend-requests' && friendRequestsCount > 0) {
            return {
              ...item,
              badgeCount: friendRequestsCount,
              badgeLabel: friendBadgeText,
              ariaLabel: `Consultar solicitações de conexão. ${friendBadgeText}.`,
            };
          }
          return item;
        }),
      })),
    };
  }

  private buildFriendRequestsBadgeLabel(count: number): string {
    const safeCount = this.normalizeBadgeCount(count);

    if (safeCount === 1) {
      return '1 solicitação de conexão recebida';
    }

    return `${safeCount} solicitações de conexão recebidas`;
  }

  private buildShellContextActions(
    currentUrl: string,
    navVm: AuthenticatedNavigationVm,
    friendRequestsCount: number
  ): UniversalSidebarQuickAction[] {
    const uid = navVm.uid?.trim() || '';
    const usuario = navVm.usuario as any | null;
    const clean = this.normalizeUrl(currentUrl);

    if (!uid || !usuario) {
      return [];
    }

    const actions: UniversalSidebarQuickAction[] = [];

    const redirectTo = this.normalizeRedirectTarget(currentUrl);
    const needsProfileCompletion = usuario.profileCompleted !== true;
    const needsEmailVerification = usuario.emailVerified !== true;

    if (
      friendRequestsCount > 0 &&
      !needsProfileCompletion &&
      !needsEmailVerification &&
      clean !== '/friends/requests'
    ) {
      const formattedCount = this.formatBadgeCount(friendRequestsCount);

      actions.push({
        id: 'friend-requests',
        label: `Solicitações (${formattedCount})`,
        route: ['/friends/requests'],
        icon: '🤝',
        ariaLabel: `Abrir solicitações de conexão. ${this.buildFriendRequestsBadgeLabel(friendRequestsCount)}.`,
        variant: 'primary',
        badgeCount: friendRequestsCount,
        badgeLabel: this.buildFriendRequestsBadgeLabel(friendRequestsCount),
      });
    }

    if (needsEmailVerification && clean !== '/register/welcome') {
      actions.push({
        id: 'verify-email',
        label: 'Verificar e-mail',
        route: ['/register/welcome'],
        queryParams: {
          reason: 'email_unverified',
          redirectTo,
        },
        icon: '✉️',
        ariaLabel: 'Ir para a tela de verificação de e-mail',
        variant: 'primary',
      });
    }

    if (
      needsProfileCompletion &&
      !needsEmailVerification &&
      clean !== '/register/finalizar-cadastro'
    ) {
      actions.push({
        id: 'complete-profile',
        label: 'Completar perfil',
        route: ['/register/finalizar-cadastro'],
        queryParams: {
          reason: 'profile_incomplete',
          redirectTo,
        },
        icon: '🧩',
        ariaLabel: 'Completar perfil para liberar recursos da plataforma',
        variant: 'primary',
      });
    }

    if (!clean.startsWith('/preferencias/')) {
      actions.push({
        id: 'edit-preferences',
        label: 'Editar preferências',
        route: ['/preferencias', 'editar', uid],
        icon: '⚙️',
        ariaLabel: 'Editar preferências da conta',
        variant: 'ghost',
      });
    }

    if (clean !== '/subscription-plan') {
      actions.push({
        id: 'subscription-plan',
        label: 'Ver planos',
        route: ['/subscription-plan'],
        icon: '⭐',
        ariaLabel: 'Ver planos de assinatura',
        variant: 'ghost',
      });
    }

    return actions;
  }

  private resolveShellMode(url: string): ShellMode {
    const clean = this.normalizeUrl(url);

    if (
      clean === '/register/welcome' ||
      clean === '/register/finalizar-cadastro'
    ) {
      return 'onboarding';
    }

    if (
      isPublicHomeRoute(clean) ||
      /^\/login(\/|$)/.test(clean) ||
      /^\/register(\/|$)/.test(clean) ||
      /^\/post-verification\/action(\/|$)/.test(clean) ||
      /^\/__\/auth\/action(\/|$)/.test(clean)
    ) {
      return 'guest';
    }

    return 'auth';
  }

  private shouldHideSidebar(url: string): boolean {
    const clean = this.normalizeUrl(url);

    return (
      /^\/checkout(\/|$)/.test(clean) ||
      /^\/subscription-plan(\/|$)/.test(clean) ||
      /^\/billing\/return(\/|$)/.test(clean)
    );
  }

  private shouldHideFooter(url: string): boolean {
    const clean = this.normalizeUrl(url);
    return /^\/chat(\/|$)/.test(clean);
  }

  private normalizeUrl(url: string | null | undefined): string {
    return (url ?? '').trim().split('?')[0].split('#')[0];
  }

  private normalizeRedirectTarget(url: string | null | undefined): string {
    const raw = (url ?? '').trim();
    if (!raw.startsWith('/') || raw.startsWith('//')) {
      return '/dashboard/principal';
    }
    return raw;
  }
}
