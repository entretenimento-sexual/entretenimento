// src/app/header/navbar/navbar.component.spec.ts
import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { BreakpointObserver } from '@angular/cdk/layout';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { By } from '@angular/platform-browser';

import { describe, beforeEach, it, expect, vi } from 'vitest';

import { NavbarComponent } from './navbar.component';
import { HeaderModule } from '../header.module';
import { readFileSync } from 'node:fs';
import { Auth } from '@angular/fire/auth';

import { AuthSessionService } from '../../core/services/autentication/auth/auth-session.service';
import { CurrentUserStoreService } from '../../core/services/autentication/auth/current-user-store.service';
import { ErrorNotificationService } from '../../core/services/error-handler/error-notification.service';
import { SidebarService } from '../../core/services/navigation/sidebar.service';
import { AppNotificationService } from '../../core/services/notifications/app-notification.service';
import { LogoutService } from '../../core/services/autentication/auth/logout.service';
import { PlatformSubscriptionAccessService } from '../../core/services/subscriptions/platform-subscription-access.service';

@Component({ standalone: true, template: '' })
class DummyRouteComponent {}

class MockSidebarService {
  vm$ = of({ isOpen: false });
  toggleSidebar = vi.fn();
}

class MockAuthSessionService {
  private readonly uidSubject = new BehaviorSubject<string | null>(null);
  private readonly readySubject = new BehaviorSubject<boolean>(true);
  private readonly authenticatedSubject = new BehaviorSubject<boolean>(false);
  private readonly authUserSubject = new BehaviorSubject<any | null>(null);

  uid$ = this.uidSubject.asObservable();
  ready$ = this.readySubject.asObservable();
  isAuthenticated$ = this.authenticatedSubject.asObservable();
  authUser$ = this.authUserSubject.asObservable();

  currentAuthUser: { uid: string; displayName?: string; email?: string; photoURL?: string } | null = null;

  setUid(uid: string | null): void {
    this.currentAuthUser = uid ? { uid, email: 'user@example.com' } : null;
    this.uidSubject.next(uid);
    this.authUserSubject.next(this.currentAuthUser);
    this.authenticatedSubject.next(!!uid);
  }
}

class MockCurrentUserStoreService {
  user$ = new BehaviorSubject<any | null | undefined>(undefined);
}

class MockPlatformSubscriptionAccessService {
  readonly isFreeSubject = new BehaviorSubject<boolean>(true);
  readonly isFree$ = this.isFreeSubject.asObservable();
}

class MockErrorNotificationService {
  showSuccess = vi.fn();
  showError = vi.fn();
}

class MockLogoutService {
  logout$ = vi.fn(() => of(void 0));
}

describe('NavbarComponent', () => {
  let component: NavbarComponent;
  let fixture: ComponentFixture<NavbarComponent>;
  let router: Router;

  let session: MockAuthSessionService;
  let currentUserStore: MockCurrentUserStoreService;
  let subscriptionAccess: MockPlatformSubscriptionAccessService;
  let sidebar: MockSidebarService;
  let notify: MockErrorNotificationService;
  let logout: MockLogoutService;

  const mockAuth: Partial<Auth> = {
    currentUser: null,
  } as any;

  beforeEach(async () => {
    localStorage.clear();
    document.documentElement.classList.remove('dark-mode', 'high-contrast');
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-hc');

    await TestBed.configureTestingModule({
      imports: [
        HeaderModule,
        DummyRouteComponent,
        RouterTestingModule.withRoutes([
          { path: 'login', component: DummyRouteComponent },
          { path: 'inicio', component: DummyRouteComponent },
          { path: 'register', component: DummyRouteComponent },
        ]),
      ],
      providers: [
        { provide: Auth, useValue: mockAuth },
        { provide: SidebarService, useClass: MockSidebarService },
        { provide: AuthSessionService, useClass: MockAuthSessionService },
        { provide: CurrentUserStoreService, useClass: MockCurrentUserStoreService },
        {
          provide: PlatformSubscriptionAccessService,
          useClass: MockPlatformSubscriptionAccessService,
        },
        { provide: ErrorNotificationService, useClass: MockErrorNotificationService },
        { provide: LogoutService, useClass: MockLogoutService },
        {
          provide: AppNotificationService,
          useValue: {
            currentUserUnreadCount$: of(0),
          },
        },
        {
          provide: BreakpointObserver,
          useValue: {
            observe: vi.fn(() => of({ matches: false })),
          },
        },
      ],
      errorOnUnknownElements: true,
      errorOnUnknownProperties: true,
    }).compileComponents();

    router = TestBed.inject(Router);
    session = TestBed.inject(AuthSessionService) as unknown as MockAuthSessionService;
    currentUserStore = TestBed.inject(
      CurrentUserStoreService
    ) as unknown as MockCurrentUserStoreService;
    subscriptionAccess = TestBed.inject(
      PlatformSubscriptionAccessService
    ) as unknown as MockPlatformSubscriptionAccessService;
    sidebar = TestBed.inject(SidebarService) as unknown as MockSidebarService;
    notify = TestBed.inject(ErrorNotificationService) as unknown as MockErrorNotificationService;
    logout = TestBed.inject(LogoutService) as unknown as MockLogoutService;

    fixture = TestBed.createComponent(NavbarComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('deve criar o componente com as dependências reais do HeaderModule', () => {
    expect(component).toBeTruthy();
    expect(fixture.nativeElement.querySelector('app-logo img')).not.toBeNull();
  });

  it('mantém o header inicial livre do agregado Angular Material', () => {
    const source = readFileSync('src/app/header/header.module.ts', 'utf8');
    expect(source).not.toMatch(/\bSharedMaterialModule\b/);
  });

  it('deve alternar o sidebar ao chamar onToggleSidebar()', () => {
    component.onToggleSidebar();
    expect(sidebar.toggleSidebar).toHaveBeenCalled();
  });

  it('deve marcar isLoginPage=true após navegar para /login', async () => {
    await router.navigateByUrl('/login');
    fixture.detectChanges();

    expect(component.isLoginPage).toBe(true);
  });

  it('navega pelos links públicos existentes no header desktop sem adicionar opções', async () => {
    await router.navigateByUrl('/inicio');
    fixture.detectChanges();
    const click = async (selector: string, destination: string) => {
      const link = fixture.nativeElement.querySelector(selector) as HTMLAnchorElement | null;
      expect(link).not.toBeNull();
      expect(link?.getAttribute('href')).toBe(destination);
      link!.click();
      await vi.waitFor(() => expect(router.url).toBe(destination));
      fixture.detectChanges();
    };

    await click('.navbar-menu a[href="/login"]', '/login');
    const signupLink = fixture.nativeElement.querySelector('.navbar-menu a[href="/inicio"]') as HTMLAnchorElement;
    expect(signupLink?.textContent?.trim()).toBe('Cadastre-se');
    await click('.navbar-menu a[href="/inicio"]', '/inicio');
    await click('.navbar-menu a[href="/login"]', '/login');
    await click('.navbar-brand', '/inicio');
  });

  it('navega pelo menu mobile existente e fecha o painel ao selecionar a rota', async () => {
    await router.navigateByUrl('/login');
    component.isMobileMenuViewport = true;
    component.toggleMobileMenu();
    fixture.detectChanges();
    const link = fixture.nativeElement.querySelector('.navbar-mobile-panel a[href="/inicio"]') as HTMLAnchorElement | null;
    expect(link).not.toBeNull();
    expect(link?.textContent?.trim()).toBe('Cadastre-se');
    link!.click();
    await vi.waitFor(() => expect(router.url).toBe('/inicio'));
    fixture.detectChanges();
    expect(component.isMobileMenuOpen).toBe(false);
  });

  it('mantém Meu perfil na rota canônica sem UID', () => {
    session.setUid('uid-123');
    fixture.detectChanges();

    expect(component.myProfileLink).toEqual(['/perfil']);
  });

  it('resolve o logo diretamente para a home correta conforme a sessão', () => {
    expect(component.homeLink).toEqual(['/inicio']);

    session.setUid('uid-123');
    fixture.detectChanges();

    expect(component.homeLink).toEqual(['/dashboard', 'principal']);
  });

  it('logout: confirma sucesso pela navegação canônica, sem toast duplicado', () => {
    component.logout();
    fixture.detectChanges();

    expect(logout.logout$).toHaveBeenCalledTimes(1);
    expect(notify.showSuccess).not.toHaveBeenCalled();
    expect(notify.showError).not.toHaveBeenCalled();
  });

  it('mostra progresso e impede outra solicitação enquanto o logout aguarda', () => {
    const completion = new Subject<undefined>();
    logout.logout$.mockReturnValueOnce(completion);
    component.logout();
    component.logout();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Encerrando sessão');
    expect(logout.logout$).toHaveBeenCalledOnce();

    completion.complete();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('Encerrando sessão');
  });

  it('logout: não deve duplicar feedback de erro já centralizado no LogoutService', () => {
    const expectedError = new Error('signOut falhou');
    logout.logout$.mockReturnValueOnce(throwError(() => expectedError));

    component.logout();
    fixture.detectChanges();

    expect(logout.logout$).toHaveBeenCalled();
    expect(notify.showError).not.toHaveBeenCalled();
    expect(notify.showSuccess).not.toHaveBeenCalled();
  });

  it('toggleDarkMode / toggleHighContrast / resetAppearance devem refletir no <html>', () => {
    component.toggleDarkMode();
    expect(document.documentElement.classList.contains('dark-mode')).toBe(true);
    expect(localStorage.getItem('theme')).toBe('dark');

    component.toggleHighContrast();
    expect(document.documentElement.classList.contains('high-contrast')).toBe(true);
    expect(localStorage.getItem('high-contrast')).toBe('1');

    component.resetAppearance();
    expect(document.documentElement.classList.contains('dark-mode')).toBe(false);
    expect(document.documentElement.classList.contains('high-contrast')).toBe(false);
    expect(localStorage.getItem('theme')).toBe('light');
    expect(localStorage.getItem('high-contrast')).toBe('0');
  });

  it('deve suportar uid autenticado vindo do AuthSessionService', () => {
    session.setUid('uid-123');
    fixture.detectChanges();

    expect(session.currentAuthUser?.uid).toBe('uid-123');
  });

  it('consolida ações autenticadas no menu compacto da conta', () => {
    currentUserStore.user$.next({
      uid: 'uid-123',
      nickname: 'Alex',
      photoURL: null,
      role: 'free',
    });
    session.setUid('uid-123');
    fixture.detectChanges();

    const desktopMenu = fixture.debugElement.query(By.css('.navbar-menu'))
      .nativeElement as HTMLElement;
    const accountMenu = fixture.debugElement.query(By.css('.account-menu'))
      .nativeElement as HTMLElement;

    expect(accountMenu.textContent).toContain('Meu perfil');
    const manageAccount = accountMenu.querySelector('a[href="/conta/gerenciar"]');
    expect(manageAccount?.textContent).toContain('Gerenciar conta');
    expect(accountMenu.textContent).toContain('Planos');
    expect(accountMenu.textContent).toContain('Sair');
    expect(desktopMenu.textContent).not.toContain('Principal');
    expect(fixture.debugElement.queryAll(By.css('.appearance-toggle'))).toHaveLength(2);
  });

  it('atualiza isFree pela fonte canônica sem depender de role local', () => {
    currentUserStore.user$.next({
      uid: 'uid-123',
      nickname: 'Alex',
      photoURL: null,
      role: 'free',
    });
    session.setUid('uid-123');
    fixture.detectChanges();

    expect(component.isFree).toBe(true);

    subscriptionAccess.isFreeSubject.next(false);
    fixture.detectChanges();

    expect(component.isFree).toBe(false);
  });
});
