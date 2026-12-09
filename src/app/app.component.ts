import { PLATFORM_INSTITUTIONAL_IDENTITY } from '@core/domain/platform-identity/platform-institutional-identity.generated';
// src/app/app.component.ts
// Componente raiz da aplicação.
//
// Responsabilidades:
// - iniciar diagnósticos e orquestradores globais;
// - reconciliar e acompanhar a assinatura canônica;
// - manter a casca raiz mínima;
// - controlar a exibição do footer público por rota.
import { Component, OnInit, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Router, NavigationEnd } from '@angular/router';
import { Observable } from 'rxjs';
import {
  distinctUntilChanged,
  filter,
  map,
  shareReplay,
  startWith,
} from 'rxjs/operators';

import { NotificationSessionLifecycleService } from './core/services/error-handler/notification-session-lifecycle.service';
import { AuthSessionExitService } from './core/services/autentication/auth/auth-session-exit.service';
import { LogoutService } from './core/services/autentication/auth/logout.service';
import { AuthOrchestratorService } from './core/services/autentication/auth/auth-orchestrator.service';
import { AuthDebugService } from './core/services/util-service/auth-debug.service';
import { environment } from 'src/environments/environment';
import { usesRegistrationPresentation } from './register-module/data-access/register-flow.model';
import { PresenceOrchestratorService } from './core/services/presence/presence-orchestrator.service';
import { PlatformSubscriptionAccessService } from './core/services/subscriptions/platform-subscription-access.service';
import { RouterDiagnosticsService } from './core/services/util-service/router-diagnostics.service';
import { PlatformSubscriptionReconciliationService } from './payments-core/application/platform-subscription-reconciliation.service';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.css'],
  standalone: false,
})
export class AppComponent implements OnInit {
  title = PLATFORM_INSTITUTIONAL_IDENTITY.displayName;
  private readonly sessionExit = inject(AuthSessionExitService);
  private readonly notificationSessionLifecycle = inject(NotificationSessionLifecycleService);
  private readonly logoutService = inject(LogoutService);
  private readonly document = inject(DOCUMENT);
  readonly sessionExitPending$ = this.sessionExit.pending$;
  readonly sessionExitLoginFailed$ = this.sessionExit.loginFailed$;
  readonly voluntaryLogoutStatus$ = this.logoutService.voluntaryLogoutStatus$;

  skipToMainContent(event: MouseEvent, routeContent: HTMLElement): void {
    event.preventDefault();

    // O salto não altera o fragmento da rota nem atravessa uma barreira modal.
    const blocked = '[hidden], [inert], [aria-hidden="true"]';
    const visibleModal = Array.from(routeContent.querySelectorAll<HTMLElement>('[aria-modal="true"]'))
      .some((modal) => !modal.closest(blocked));
    if (visibleModal || routeContent.closest(blocked)) return;

    const main = routeContent.querySelector<HTMLElement>('[data-app-main-content]');
    if (main && !main.closest(blocked)) {
      main.focus();
      return;
    }

    // Durante a saída de sessão, o outlet protegido fica oculto.
    // O contêiner externo mantém acessíveis os avisos e ações de recuperação.
    routeContent.focus();
  }

  retrySessionExitLogin(): void {
    this.sessionExit.retryLogin();
  }

  retryVoluntaryLogout(): void {
    this.logoutService.retryVoluntaryLogout();
  }

  canReloadPendingLogout(): boolean {
    return this.logoutService.canReloadPendingLogout();
  }

  reloadAfterPendingLogout(): void {
    if (this.canReloadPendingLogout()) this.document.defaultView?.location.reload();
  }

  readonly showFooter$: Observable<boolean> = this.router.events.pipe(
    filter((event): event is NavigationEnd => event instanceof NavigationEnd),
    startWith(null),
    map(() => this.router.url || '/'),
    map((url) => !this.shouldHideFooter(url)),
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  constructor(
    private readonly router: Router,
    private readonly orchestrator: AuthOrchestratorService,
    private readonly presenceOrchestrator: PresenceOrchestratorService,
    private readonly subscriptionReconciliation: PlatformSubscriptionReconciliationService,
    private readonly subscriptionAccess: PlatformSubscriptionAccessService,
    private readonly authDebug: AuthDebugService,
    private readonly routerDiag: RouterDiagnosticsService
  ) {}

  ngOnInit(): void {
    this.routerDiag.start();

    if (!environment.production) {
      this.authDebug.start();
    }

    this.notificationSessionLifecycle.start();
    this.sessionExit.start();
    this.orchestrator.start();
    this.presenceOrchestrator.start();
    this.subscriptionReconciliation.start();
    this.subscriptionAccess.start();
  }

  private shouldHideFooter(url: string): boolean {
    const clean = this.normalizeUrl(url);

    if (usesRegistrationPresentation(clean)) return true;

    // O footer público/marketing não pertence às áreas de produto autenticadas.
    // O LayoutShell fornece um footer compacto para essas telas.
    return [
      '/admin-dashboard',
      '/billing',
      '/chat',
      '/checkout',
      '/conta',
      '/dashboard',
      '/descobrir',
      '/friends',
      '/media',
      '/notificacoes',
      '/outro-perfil',
      '/perfil',
      '/preferencias',
      '/principal',
      '/profile-list',
      '/subscription-plan',
    ].some((prefix) => clean === prefix || clean.startsWith(`${prefix}/`));
  }

  private normalizeUrl(url: string): string {
    return String(url ?? '').trim().split('?')[0].split('#')[0] || '/';
  }
}
