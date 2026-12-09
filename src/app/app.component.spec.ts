import { PLATFORM_INSTITUTIONAL_IDENTITY } from '@core/domain/platform-identity/platform-institutional-identity.generated';
// src/app/app.component.spec.ts
import { Component, NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { By } from '@angular/platform-browser';
import { BehaviorSubject, firstValueFrom } from 'rxjs';
import { describe, beforeEach, afterEach, it, expect, vi } from 'vitest';

import { AppComponent } from './app.component';
import { NotificationSessionLifecycleService } from './core/services/error-handler/notification-session-lifecycle.service';
import { AuthSessionExitService } from './core/services/autentication/auth/auth-session-exit.service';
import { LogoutService } from './core/services/autentication/auth/logout.service';
import { AuthOrchestratorService } from './core/services/autentication/auth/auth-orchestrator.service';
import { AuthDebugService } from './core/services/util-service/auth-debug.service';
import { PresenceOrchestratorService } from './core/services/presence/presence-orchestrator.service';
import { PlatformSubscriptionAccessService } from './core/services/subscriptions/platform-subscription-access.service';
import { RouterDiagnosticsService } from './core/services/util-service/router-diagnostics.service';
import { PlatformSubscriptionReconciliationService } from './payments-core/application/platform-subscription-reconciliation.service';

@Component({
  standalone: true,
  template: '',
})
class DummyComponent {}

describe('AppComponent', () => {
  let router: Router;

  const exitStub = {
    start: vi.fn(),
    pending$: new BehaviorSubject<string | null>(null),
    loginFailed$: new BehaviorSubject(false),
    retryLogin: vi.fn(),
  };
  const logoutStub = {
    voluntaryLogoutStatus$: new BehaviorSubject<string | null>(null),
    retryVoluntaryLogout: vi.fn(),
    canReloadPendingLogout: () => false,
  };
  const orchestratorStub = { start: vi.fn() };
  const notificationSessionLifecycleStub = { start: vi.fn() };
  const presenceOrchestratorStub = { start: vi.fn() };
  const subscriptionReconciliationStub = { start: vi.fn() };
  const subscriptionAccessStub = { start: vi.fn() };
  const authDebugStub = { start: vi.fn() };
  const routerDiagnosticsStub = { start: vi.fn() };

  beforeEach(async () => {
    vi.clearAllMocks();

    exitStub.pending$.next(null);
    exitStub.loginFailed$.next(false);
    logoutStub.voluntaryLogoutStatus$.next(null);
    document.documentElement.className = '';
    document.body.className = '';
    localStorage.clear();

    await TestBed.configureTestingModule({
      imports: [
        DummyComponent,
        RouterTestingModule.withRoutes([
          { path: 'home', component: DummyComponent },
          { path: 'chat/:id', component: DummyComponent },
          { path: 'register', component: DummyComponent },
          { path: 'register/welcome', component: DummyComponent },
        ]),
      ],
      declarations: [AppComponent],
      providers: [
        { provide: AuthSessionExitService, useValue: exitStub },
        { provide: NotificationSessionLifecycleService, useValue: notificationSessionLifecycleStub },
        { provide: LogoutService, useValue: logoutStub },
        { provide: AuthOrchestratorService, useValue: orchestratorStub },
        {
          provide: PresenceOrchestratorService,
          useValue: presenceOrchestratorStub,
        },
        {
          provide: PlatformSubscriptionReconciliationService,
          useValue: subscriptionReconciliationStub,
        },
        {
          provide: PlatformSubscriptionAccessService,
          useValue: subscriptionAccessStub,
        },
        { provide: AuthDebugService, useValue: authDebugStub },
        { provide: RouterDiagnosticsService, useValue: routerDiagnosticsStub },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    router = TestBed.inject(Router);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('should expose the canonical institutional title', () => {
    const fixture = TestBed.createComponent(AppComponent);
    expect(fixture.componentInstance.title).toBe(PLATFORM_INSTITUTIONAL_IDENTITY.displayName);
  });

  it('expõe um link de salto para o conteúdo roteado', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();

    const skipLink = fixture.debugElement.query(By.css('.skip-link'))
      .nativeElement as HTMLAnchorElement;
    const target = fixture.debugElement.query(By.css('#route-content'))
      .nativeElement as HTMLElement;

    expect(skipLink.getAttribute('href')).toBe('#route-content');
    expect(skipLink.textContent?.trim()).toBe('Ir para o conteúdo principal');
    expect(target.getAttribute('tabindex')).toBe('-1');
  });

  it('salta a navegação e foca o conteúdo principal sem mudar a URL', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const outlet = root.querySelector('router-outlet')!.parentElement!;
    const main = document.createElement('main');
    main.setAttribute('data-app-main-content', '');
    main.tabIndex = -1;
    outlet.append(main);
    const focus = vi.spyOn(main, 'focus');
    const fallback = vi.spyOn(root.querySelector<HTMLElement>('#route-content')!, 'focus');
    const link = root.querySelector<HTMLAnchorElement>('.skip-link')!;
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    const url = router.url;

    link.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(focus).toHaveBeenCalledOnce();
    expect(fallback).not.toHaveBeenCalled();
    expect(router.url).toBe(url);
  });

  it('preserva o foco modal quando a navegação lateral está aberta', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const target = root.querySelector<HTMLElement>('#route-content')!;
    const outlet = root.querySelector('router-outlet')!.parentElement!;
    const modal = document.createElement('aside');
    modal.setAttribute('aria-modal', 'true');
    const main = document.createElement('main');
    main.setAttribute('data-app-main-content', '');
    main.setAttribute('inert', '');
    main.tabIndex = -1;
    outlet.append(modal, main);
    const focus = vi.spyOn(main, 'focus');
    const fallback = vi.spyOn(target, 'focus');
    const link = root.querySelector<HTMLAnchorElement>('.skip-link')!;

    link.click();
    expect(focus).not.toHaveBeenCalled();
    expect(fallback).not.toHaveBeenCalled();

    modal.remove();
    main.removeAttribute('inert');
    link.click();
    expect(focus).toHaveBeenCalledOnce();
  });

  it('mantém o salto na recuperação da sessão sem focar o outlet protegido', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const target = root.querySelector<HTMLElement>('#route-content')!;
    const outlet = root.querySelector('router-outlet')!.parentElement!;
    const main = document.createElement('main');
    main.setAttribute('data-app-main-content', '');
    main.tabIndex = -1;
    outlet.append(main);
    const modal = document.createElement('aside');
    modal.setAttribute('aria-modal', 'true');
    outlet.append(modal);
    const focus = vi.spyOn(main, 'focus');
    const fallback = vi.spyOn(target, 'focus');
    exitStub.pending$.next('session-ended');
    fixture.detectChanges();
    expect(outlet.hasAttribute('hidden')).toBe(true);

    root.querySelector<HTMLAnchorElement>('.skip-link')!.click();

    expect(focus).not.toHaveBeenCalled();
    expect(fallback).toHaveBeenCalledOnce();
  });

  it('mantém o destino alternativo em rotas sem o shell principal', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const focus = vi.spyOn(root.querySelector<HTMLElement>('#route-content')!, 'focus');

    root.querySelector<HTMLAnchorElement>('.skip-link')!.click();

    expect(focus).toHaveBeenCalledOnce();
  });

  it('oculta o outlet quando a tela protegida perde a sessão', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    exitStub.pending$.next('session-ended');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#route-content [hidden]')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Abrindo a tela de login');
  });

  it('mantém a tela protegida inerte durante o logout e oferece recarga se demorar', () => {
    const fixture = TestBed.createComponent(AppComponent);
    vi.spyOn(fixture.componentInstance, 'canReloadPendingLogout').mockReturnValue(true);
    const reload = vi.spyOn(fixture.componentInstance, 'reloadAfterPendingLogout').mockImplementation(() => {});
    const root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    logoutStub.voluntaryLogoutStatus$.next('ending');
    fixture.detectChanges();
    const status = root.querySelector('.logout-status [role=status]')!;
    expect(status.textContent).toContain('Encerrando sessão');
    expect(root.querySelector<HTMLElement>('#route-content [hidden]')?.inert).toBe(true);
    expect(root.querySelector('.logout-status button')).toBeNull();

    logoutStub.voluntaryLogoutStatus$.next('delayed');
    fixture.detectChanges();
    expect(status.textContent).toContain('Ainda não conseguimos confirmar a saída');
    expect(root.querySelector<HTMLElement>('#route-content [hidden]')?.inert).toBe(true);
    const button = root.querySelector<HTMLButtonElement>('.logout-status button')!;
    expect(button.textContent).toContain('Recarregar para concluir a saída');
    button.click();
    expect(reload).toHaveBeenCalledOnce();
    expect(logoutStub.retryVoluntaryLogout).not.toHaveBeenCalled();

    exitStub.pending$.next('signed-out');
    fixture.detectChanges();
    expect(root.textContent).toContain('Abrindo a tela de login');
    expect(root.querySelector<HTMLElement>('#route-content [hidden]')?.inert).toBe(true);
  });

  it('preserva a aba aberta quando a intenção de logout não pôde ser guardada', () => {
    const fixture = TestBed.createComponent(AppComponent);
    vi.spyOn(fixture.componentInstance, 'canReloadPendingLogout').mockReturnValue(false);
    fixture.detectChanges();
    logoutStub.voluntaryLogoutStatus$.next('delayed');
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Mantenha esta aba aberta');
    expect(fixture.nativeElement.querySelector('.logout-status button')).toBeNull();
    expect(fixture.nativeElement.querySelector('#route-content [hidden]')?.inert).toBe(true);
  });

  it('reabre a tela e oferece nova tentativa quando a mesma sessão continua ativa', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    logoutStub.voluntaryLogoutStatus$.next('failed');
    fixture.detectChanges();

    expect(root.querySelector('.logout-status [role=alert]')?.textContent).toContain('Sua sessão continua ativa.');
    expect(root.querySelector('#route-content [hidden]')).toBeNull();
    const button = root.querySelector<HTMLButtonElement>('.logout-status button')!;
    expect(button.textContent).toContain('Tentar sair novamente');
    button.click();
    expect(logoutStub.retryVoluntaryLogout).toHaveBeenCalledOnce();
  });

  it('oferece acesso ao login se a navegação falhar depois do logout', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    exitStub.pending$.next('signed-out');
    exitStub.loginFailed$.next(true);
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    expect(root.textContent).toContain('Sua sessão foi encerrada.');
    const retry = root.querySelector<HTMLButtonElement>('#route-content button')!;
    expect(retry.textContent).toContain('Abrir login');
    retry.click();
    expect(exitStub.retryLogin).toHaveBeenCalledOnce();
  });

  it('anuncia a troca de conta e oferece recuperação mantendo o outlet inerte', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    exitStub.pending$.next('account-switch');
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.textContent).toContain('A conta ativa mudou. Estamos abrindo sua sessão atual');
    expect(root.querySelector<HTMLElement>('#route-content [hidden]')?.inert).toBe(true);

    exitStub.loginFailed$.next(true);
    fixture.detectChanges();
    expect(root.querySelector('#route-content [role=alert]')?.textContent)
      .toContain('Não conseguimos abrir sua sessão atual.');
    const retry = root.querySelector<HTMLButtonElement>('#route-content button')!;
    expect(retry.textContent).toContain('Continuar com a conta atual');
    retry.click();
    expect(exitStub.retryLogin).toHaveBeenCalledOnce();
  });

  it('inicia orquestradores e assinatura canônica', async () => {
    const fixture = TestBed.createComponent(AppComponent);
    const component = fixture.componentInstance;

    fixture.detectChanges();

    expect(routerDiagnosticsStub.start).toHaveBeenCalledTimes(1);
    expect(notificationSessionLifecycleStub.start).toHaveBeenCalledTimes(1);
    expect(exitStub.start).toHaveBeenCalledTimes(1);
    expect(notificationSessionLifecycleStub.start.mock.invocationCallOrder[0])
      .toBeLessThan(exitStub.start.mock.invocationCallOrder[0]);
    expect(orchestratorStub.start).toHaveBeenCalledTimes(1);
    expect(presenceOrchestratorStub.start).toHaveBeenCalledTimes(1);
    expect(subscriptionReconciliationStub.start).toHaveBeenCalledTimes(1);
    expect(subscriptionAccessStub.start).toHaveBeenCalledTimes(1);

    await fixture.ngZone!.run(() => router.navigateByUrl('/home'));
    fixture.detectChanges();
    await expect(firstValueFrom(component.showFooter$)).resolves.toBe(true);

    await fixture.ngZone!.run(() => router.navigateByUrl('/register?source=home'));
    fixture.detectChanges();
    await expect(firstValueFrom(component.showFooter$)).resolves.toBe(false);

    await fixture.ngZone!.run(() => router.navigateByUrl('/register/welcome'));
    fixture.detectChanges();
    await expect(firstValueFrom(component.showFooter$)).resolves.toBe(true);

    await fixture.ngZone!.run(() => router.navigateByUrl('/chat/abc'));
    fixture.detectChanges();
    await expect(firstValueFrom(component.showFooter$)).resolves.toBe(false);
  });
});
