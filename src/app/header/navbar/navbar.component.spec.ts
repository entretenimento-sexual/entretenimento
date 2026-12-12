// src/app/header/navbar/navbar.component.spec.ts
import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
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
          { path: 'register/continuar-por-email', component: DummyRouteComponent },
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

  it('mantém somente a ação de entrada no header da apresentação pública', async () => {
    await router.navigateByUrl('/inicio');
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('a.navbar-brand')).toBeNull();
    const login = page.querySelector<HTMLAnchorElement>('.navbar-menu a[href="/login?apresentacao=1"]');
    expect(login?.textContent?.trim()).toBe('Entrar');
    login!.click();
    await vi.waitFor(() => expect(router.url).toBe('/login?apresentacao=1'));
    fixture.detectChanges();
    expect(component.isPublicAuthRoute).toBe(true);
    // A rota modal preserva a apresentação ao fundo; o dialog nativo torna-a inerte.
    expect(page.querySelector('.navbar-menu a[href="/login?apresentacao=1"]')).not.toBeNull();
    expect(page.querySelector('a.navbar-brand')).toBeNull();
    await router.navigateByUrl('/login');
    fixture.detectChanges();
    expect(page.querySelectorAll('.navbar-menu a')).toHaveLength(0);
    const brand = page.querySelector<HTMLAnchorElement>('a.navbar-brand');
    expect(brand?.getAttribute('href')).toBe('/inicio');
    brand!.click();
    await vi.waitFor(() => expect(router.url).toBe('/inicio'));
  });

  it('expõe a conclusão real da navegação no header público', async () => {
    await router.navigateByUrl('/inicio');
    fixture.detectChanges();
    expect(fixture.nativeElement.getAttribute('data-navigation-settled')).toBe('true');

    await router.navigateByUrl('/register?apresentacao=1');
    fixture.detectChanges();
    expect(fixture.nativeElement.getAttribute('data-navigation-settled')).toBe('true');
    expect(fixture.nativeElement.querySelector('a.navbar-brand')?.getAttribute('href')).toBe('/inicio');
  });

  it('mantém a interação pública independente do estado da sidebar', async () => {
    await router.navigateByUrl('/inicio');
    component.isMobileMenuViewport = true;
    component.isSidebarOpen = true;
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    const toggle = page.querySelector<HTMLButtonElement>('.account-mobile-toggle')!;
    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(page.querySelector('#navbar-mobile-panel a[href="/login?apresentacao=1"]')).not.toBeNull();
    expect(sidebar.toggleSidebar).not.toHaveBeenCalled();
    page.querySelector<HTMLButtonElement>('#navbar-mobile-panel .navbar-mobile-actions button')!.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(component.isDarkMode()).toBe(true);
    toggle.click();
    fixture.detectChanges();
    expect(page.querySelector('#navbar-mobile-panel')).toBeNull();
  });

  it('fecha o menu no início de uma navegação real', async () => {
    await router.navigateByUrl('/inicio');
    component.isMobileMenuViewport = true;
    component.toggleMobileMenu();
    fixture.detectChanges();
    const close = vi.spyOn(component, 'closeMobileMenu');
    const observed: boolean[] = [];
    const subscription = router.events.subscribe(event => {
      if (event instanceof NavigationStart || event instanceof NavigationEnd) {
        observed.push(component.isMobileMenuOpen);
      }
    });
    try {
      await router.navigateByUrl('/register?apresentacao=1');
      fixture.detectChanges();
      expect(observed).toEqual([false, false]);
      expect(close).toHaveBeenCalledTimes(1);
      expect(fixture.nativeElement.querySelector('#navbar-mobile-panel')).toBeNull();
    } finally {
      subscription.unsubscribe();
    }
  });

  it('usa a mesma política no painel mobile e fecha o painel ao navegar', async () => {
    await router.navigateByUrl('/inicio');
    component.isMobileMenuViewport = true;
    component.toggleMobileMenu();
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    const link = page.querySelector<HTMLAnchorElement>('.navbar-mobile-panel a[href="/login?apresentacao=1"]');
    expect(link?.textContent?.trim()).toBe('Entrar');
    link!.click();
    await vi.waitFor(() => expect(router.url).toBe('/login?apresentacao=1'));
    fixture.detectChanges();
    expect(component.isMobileMenuOpen).toBe(false);
    await router.navigateByUrl('/login');
    fixture.detectChanges();
    component.toggleMobileMenu();
    fixture.detectChanges();
    expect(page.querySelectorAll('.navbar-mobile-panel a')).toHaveLength(0);
  });

  it('não repete links de entrada no cadastro nem torna o logo um link no retorno por e-mail', async () => {
    const page = fixture.nativeElement as HTMLElement;
    await router.navigateByUrl('/register');
    fixture.detectChanges();
    expect(page.querySelectorAll('.navbar-menu a')).toHaveLength(0);
    expect(page.querySelector('a.navbar-brand')?.getAttribute('href')).toBe('/inicio');
    await router.navigateByUrl('/register/continuar-por-email?oobCode=private');
    fixture.detectChanges();
    expect(page.querySelectorAll('.navbar-menu a')).toHaveLength(0);
    expect(page.querySelector('a.navbar-brand')).toBeNull();
    expect(page.querySelector('.navbar-brand app-logo')).not.toBeNull();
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
