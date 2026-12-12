import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('Public home canonical boundary', () => {
  it('redirects the root to the canonical guest-only presentation and preserves technical login', () => {
    const routes = source('src/app/app-routing.module.ts');
    expect(routes).toMatch(/path: '',\s*redirectTo: PUBLIC_HOME_PATH,\s*pathMatch: 'full'/);
    expect(routes).toMatch(/path: 'login',[\s\S]*?AuthenticationModule\),\s*canMatch: \[guestOnlyCanMatch\],\s*canActivate: \[guestOnlyCanActivate\]/);
    expect(routes).toMatch(/path: PUBLIC_HOME_PATH,[\s\S]*?PublicHomeComponent\),\s*canActivate: \[guestOnlyCanActivate\]/);
  });

  it('uses static presentation, canonical identity and existing navigation', () => {
    const component = source('src/app/public-home/public-home.component.ts');
    const html = source('src/app/public-home/public-home.component.html');
    const css = source('src/app/public-home/public-home.component.css');
    expect(component).toContain('PLATFORM_INSTITUTIONAL_IDENTITY');
    expect(component).toContain('public-auth-presentation.css');
    expect(component).not.toMatch(/firebase|Firestore|HttpClient/i);
    expect(component).toContain('PUBLIC_LOGIN_MODAL_QUERY');
    expect(component).toContain('restorePublicLoginFocus');
    expect(html).toContain('routerLink="/register"');
    expect(html).toContain('routerLink="/login"');
    expect(html).toContain('maiores de 18 anos');
    expect(html).toContain('app-action--primary');
    expect(html).not.toMatch(/(?:home|auth)-intro/);
    expect(html).toContain('home-feature-icon');
    expect(html).toContain('[attr.srcset]="ambientScene.desktopSrc"');
    expect(component).toContain('PUBLIC_AMBIENT_SCENE');
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(css).toContain(':host-context(html.high-contrast)');
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });

  it('keeps the photo full bleed and the public shell scoped to ambient routes', () => {
    const html = source('src/app/public-home/public-home.component.html');
    const css = source('src/app/public-home/public-home.component.css');
    const shell = source('src/app/layout/layout-shell/layout-shell.component.html');
    const root = source('src/app/app.component.html');
    expect(html).toMatch(/<section class="home-hero public-hero-surface"[^>]*>\s*<picture/);
    expect(css).toMatch(/\.home-picture\s*\{[^}]*position: absolute;[^}]*inset: 0;/);
    expect(css).toContain('object-fit: cover');
    expect(css).toContain('.home-hero::after');
    expect(shell).toContain('[class.public-home-header]="usesPublicAmbientPresentation(vm.currentUrl)"');
    expect(root.match(/<app-footer\b/g)).toHaveLength(1);
    expect(root).toContain('[currentUrl]="(currentRouteUrl$ | async) ?? \'/\'"');
    for (const path of ['src/app/app.component.ts', '.github/visual-harness/explore-social-visual.app-component.ts']) {
      expect(source(path)).toContain('!shouldHideFooter(url)');
    }
    expect(shell).not.toMatch(/<app-footer\b/);
    expect(source('src/app/register-module/email-link/email-link-registration-page.component.html')).not.toMatch(/<app-footer\b/);
  });

  it('keeps public features editorial and static instead of reusing interactive product cards', () => {
    const html = source('src/app/public-home/public-home.component.html');
    const css = source('src/app/public-home/public-home.component.css');
    expect(html).toContain('<article class="home-feature">');
    expect(html).not.toContain('app-card home-feature');
    expect(html).toContain('<ul class="home-values__list" aria-label="Princípios da comunidade">');
    expect(css).toMatch(/\.home-feature\s*\{[^}]*grid-template-columns: auto minmax\(0, 1fr\);/);
    expect(css).toMatch(/\.home-values__list li\s*\{[^}]*display: inline-flex;/);
    expect(css).toContain('min-inline-size: min(100%, 14rem);');
    expect(css).toContain(':host-context(html.high-contrast) .home-values__list li::before');
  });

  it('shares one photo with the public header and restores normal flow in contrast and expanded menus', () => {
    const shell = source('src/app/layout/layout-shell/layout-shell.component.html');
    const shellStyles = source('src/app/layout/layout-shell/layout-shell.component.css');
    const home = source('src/app/public-home/public-home.component.html');
    const homeStyles = source('src/app/public-home/public-home.component.css');
    const nav = source('src/app/header/navbar/navbar.component.css');
    expect(shell).toContain('[class.auth-shell--public-home]');
    expect(home.match(/<picture\b/g)).toHaveLength(1);
    expect(shell).not.toContain('ambientScene.desktopSrc');
    expect(shellStyles).toContain('margin-block-end: calc(-1 * var(--public-home-header-overlap))');
    expect(shellStyles).toContain(':host-context(html.high-contrast) .auth-shell--public-home');
    expect(shellStyles).toContain(".auth-shell--public-home:has(app-navbar[data-mobile-menu-open='true'])");
    expect(homeStyles).toContain('var(--public-home-header-overlap, 0px)');
    expect(nav).toContain(':host(.public-home-header) .navbar-with-links');
    expect(nav).toContain(":host(.public-home-header[data-mobile-menu-open='true'])");
    expect(source('src/app/header/navbar/navbar.component.ts')).toContain('[attr.data-mobile-menu-open]');
  });

  it('keeps the public header controls accessible and the refinement scoped to the public host', () => {
    const nav = source('src/app/header/navbar/navbar.component.css');
    expect(nav).toMatch(/:host\(\.public-home-header\) :is\(\.dark-toggle, \.contrast-toggle, \.account-mobile-toggle\)\s*\{[^}]*min-inline-size: var\(--tap-target\);/);
    expect(nav).toContain(':host(.public-home-header) .navbar-item a.navbar-link[data-public-login]');
    expect(nav).toContain('@media (forced-colors: none)');
    expect(nav).toContain('@media (prefers-reduced-motion: reduce)');
    expect(nav).toMatch(/:host\(\.public-home-header\) :is\([^}]*\):focus-visible\s*\{[^}]*outline: var\(--focus-ring\);/);
  });

  it('normalizes Bootstrap navbar padding and reserves the same safe area in the public shell', () => {
    const nav = source('src/app/header/navbar/navbar.component.css');
    const shell = source('src/app/layout/layout-shell/layout-shell.component.css');
    const styles = source('src/styles/variables.css');
    expect(nav).toMatch(/:host\(\.public-home-header\) \.navbar\s*\{[^}]*padding-block: var\(--safe-top, 0px\) 0;[^}]*min-block-size: calc\(var\(--header-height\) \+ var\(--safe-top, 0px\)\);/);
    expect(shell).toContain('--public-home-header-overlap: calc(var(--header-height) + var(--safe-top, 0px));');
    expect(styles).toContain('--safe-top: env(safe-area-inset-top, 0px);');
    expect(nav).toMatch(/:host\(\.public-home-header\) \.navbar-container\s*\{[^}]*min-block-size: var\(--header-height\);/);
  });

  it('inherits the public wordmark filter from the canonical theme, including light high contrast', () => {
    const variables = source('src/styles/variables.css');
    const presentation = source('src/styles/public-auth-presentation.css');
    const logo = source('src/app/header/logo/logo.component.css');
    expect(variables).toMatch(/:root\s*\{[^}]*--public-logo-filter: none;/);
    expect(variables).toMatch(/html\.high-contrast:not\(\.dark-mode\)\s*\{[^}]*--public-logo-filter: invert\(1\);/);
    expect(presentation).not.toMatch(/--public-logo-filter\s*:/);
    expect(logo).toMatch(/:host-context\(\.public-home-header\)\s*\.logo\s*\{[^}]*filter: var\(--public-logo-filter, none\);/);
    expect(logo).toMatch(/:host-context\(html\.dark-mode\)\s*\.logo\s*\{[^}]*filter: none;/);
    expect(logo).not.toContain(':host-context(html.high-contrast) .logo');
  });

  it('extends the existing ambient shell to login without changing its authentication contract', () => {
    const login = source('src/app/authentication/login-component/login-component.html');
    const styles = source('src/app/authentication/login-component/login-component.css');
    const component = source('src/app/authentication/login-component/login-component.ts');
    const nav = source('src/app/header/navbar/navbar.component.ts');
    expect(login.match(/<picture\b/g)).toHaveLength(1);
    expect(login).toContain('[routerLink]="presentationLogin() ? \'/register\' : publicHomeLink"');
    expect(login).toContain('[queryParams]="presentationLogin() ? registerPresentationQuery : null"');
    expect(login).not.toContain('Voltar à página inicial');
    expect(login).toContain('[formGroup]="loginForm"');
    expect(login).toContain('(ngSubmit)="login()"');
    expect(login).toContain('(click)="loginWithGoogle()"');
    expect(login).toContain('(click)="openPasswordRecoveryModal()"');
    expect(styles).toContain('var(--public-home-header-overlap, 0px)');
    expect(styles).toContain('object-fit: cover');
    expect(styles).toContain('.login-backdrop::after');
    expect(styles).toContain(':host-context(html.high-contrast) .login-backdrop');
    expect(component).toContain("publicHomeLink = '/' + PUBLIC_HOME_PATH");
    expect(component).toContain('registerPresentationQuery = PUBLIC_REGISTER_PRESENTATION_QUERY');
    expect(nav).toContain("this.isAuthenticated ? ['/dashboard', 'principal'] : ['/' + PUBLIC_HOME_PATH]");
  });

  it('shares theme-aware forms without changing the ambient hero and preserves the institutional footer', () => {
    const styles = source('src/styles/public-auth-presentation.css');
    const variables = source('src/styles/variables.css');
    const signup = source('src/app/register-module/register.component.css');
    const login = source('src/app/authentication/login-component/login-component.css');
    const shell = source('src/app/layout/layout-shell/layout-shell.component.html');
    const footer = source('src/app/footer/footer-shared.css');
    expect(variables).toContain('--public-form-light-surface: #f8efeb;');
    expect(styles).toContain(':host-context(html:not(.dark-mode):not(.high-contrast)) .auth-container:is(.login-layout, .signup-layout) .form-container');
    expect(styles).toContain('color-scheme: light;');
    expect(styles).toContain('color-scheme: dark;');
    expect(signup).toContain('var(--public-home-header-overlap, 0px)');
    expect(signup).toContain(':host-context(html.high-contrast) .auth-container.signup-layout');
    expect(signup).toContain(':host-context(html.high-contrast) .signup-image');
    expect(login).toMatch(/:host-context\(html.high-contrast\) \.auth-container\.login-layout\s*\{[^}]*justify-items: center;/);
    expect(shell).not.toMatch(/<app-footer\b/);
    expect(footer).toContain('--public-footer-surface: var(--public-footer-theme-surface);');
    expect(footer).not.toContain('public-footer--compact');
    expect(source('src/app/register-module/register.component.html')).toContain('Seu e-mail não é exibido no seu perfil.');
  });

  it('inherits footer colors from the global theme with no compact variant', () => {
    const variables = source('src/styles/variables.css');
    const footer = source('src/app/footer/footer-shared.css');
    expect(variables).toMatch(/:root\s*\{[^}]*--public-footer-theme-surface: var\(--public-presentation-base\);/);
    expect(variables).toMatch(/html\.high-contrast\s*\{[^}]*--public-footer-theme-surface: var\(--background-color\);[^}]*--public-footer-theme-text: var\(--text-color\);[^}]*--public-footer-theme-accent: var\(--primary-color\);[^}]*--public-footer-theme-border: var\(--text-color\);/);
    for (const [alias, token] of [
      ['surface', 'surface'], ['text', 'text'], ['accent', 'accent'],
      ['border', 'border'],
    ]) {
      expect(footer).toContain('--public-footer-' + alias + ': var(--public-footer-theme-' + token + ');');
    }
    expect(footer).not.toContain('public-home-footer');
    expect(footer).not.toContain('public-footer--compact');
    expect(footer).toContain('color: var(--public-footer-text, var(--public-presentation-text));');
    expect(footer).toMatch(/\.public-footer\s*\{[^}]*--public-footer-text: var\(--public-footer-theme-text\);[^}]*--text-color: var\(--public-footer-text\);/);
    expect(footer).not.toMatch(/:host\s*\{[^}]*--public-footer-/);
    expect(footer).toMatch(/\.footer-links a\s*\{[^}]*transition: none;/);
    expect(footer).toMatch(/:host-context\(html.high-contrast\) \.footer-links a:hover\s*\{[^}]*color: var\(--public-footer-text, var\(--text-color\)\);[^}]*background: transparent;/);
    expect(source('src/app/footer/copyright-footer/copyright-footer.component.css')).toContain('var(--public-footer-text, var(--public-presentation-text))');
  });

  it('keeps the login module reactive without unused template-driven forms or Material card imports', () => {
    const module = source('src/app/authentication/authentication.module.ts');
    const login = source('src/app/authentication/login-component/login-component.html');
    const recovery = source('src/app/authentication/email-input-modal/email-input-modal.component.ts');
    expect(module).toContain('ReactiveFormsModule');
    expect(module).not.toMatch(/\bFormsModule\b|\bMatCardModule\b/);
    expect(login).not.toMatch(/\bngModel\b|<mat-card\b/);
    expect(login).toContain('[formGroup]="loginForm"');
    expect(recovery).toMatch(/imports:\s*\[[^\]]*\bFormsModule\b/);
  });

  it('uses one canonical height for both login fields and the password visibility control', () => {
    const login = source('src/app/authentication/login-component/login-component.html');
    const styles = source('src/app/authentication/login-component/login-component.css');
    expect(login).not.toContain('Continue de onde parou com seu perfil, preferências e conversas.');
    expect(login).toContain('Plataforma exclusiva para maiores de 18 anos.');
    expect(login).toContain('Entre com a mesma conta para continuar de onde parou.');
    const common = source('src/styles/public-auth-form.css');
    expect(common).toContain('--public-auth-control-height: max(var(--control-height, 44px), var(--tap-target, 44px));');
    expect(common).toContain('block-size: var(--public-auth-control-height);');
    expect(common).toContain(':is(.password-toggle, .toggle-input)');
    expect(common).toContain('padding-block: 0;');
    expect(styles).not.toMatch(/^\.app-control\s*\{/m);
    expect(source('src/app/register-module/register.component.css')).not.toMatch(/^\.app-control\s*\{/m);
    for (const path of ['src/app/authentication/login-component/login-component.ts', 'src/app/register-module/register.component.ts']) {
      expect(source(path)).toContain('public-auth-form.css');
    }
    expect(login).toContain('(click)="togglePasswordVisibility()"');
    expect(login).toContain('[attr.aria-pressed]="isPasswordVisible');
  });

  it('keeps the initial signup card aligned with login and blends the reserved portrait edge', () => {
    const variables = source('src/styles/variables.css');
    const signup = source('src/app/register-module/register.component.css');
    const login = source('src/app/authentication/login-component/login-component.css');
    expect(variables).toContain('--public-auth-form-max-inline-size: 440px;');
    expect(source('src/styles/public-auth-form.css')).toContain('inline-size: min(100%, var(--public-auth-form-max-inline-size));');
    const common = source('src/styles/public-auth-form.css');
    expect(common).toContain(':where(.auth-container):is(.signup-layout, .email-link-layout)');
    expect(common).toContain('min(44vw, var(--public-auth-form-max-inline-size))');
    const linkPage = source('src/app/register-module/email-link/email-link-registration-page.component.ts');
    expect(linkPage).toContain('public-auth-form.css');
    expect(linkPage).not.toContain('../register.component.css');
    expect(signup).not.toContain('min(44vw, var(--public-auth-form-max-inline-size))');
    expect(login).not.toMatch(/^\.form-container\s*\{/m);
    expect(signup).toContain('var(--public-presentation-base) var(--signup-photo-top),');
    expect(signup).toContain('inset-block-start: var(--signup-photo-top);');
  });

  it('reuses the guarded register form in the home presentation, retaining the direct route', () => {
    const home = source('src/app/public-home/public-home.component.html');
    const signup = source('src/app/register-module/register.component.html');
    expect(home.match(/\[queryParams\]="registerPresentationQuery"/g)).toHaveLength(2);
    expect(home).toContain('[ngTemplateOutlet]="content"');
    expect(signup.match(/\[formGroup\]="form"/g)).toHaveLength(1);
    expect(signup).toContain('<app-public-home [registrationContent]="integratedRegistration" />');
    expect(signup.match(/\[ngTemplateOutlet\]="registrationForm"/g)).toHaveLength(2);
    expect(source('src/app/register-module/register.component.ts')).toContain('!this.opensEmailStep && isPublicPresentationRegisterQuery');
  });

  it('makes both initial signup modes continuous with the public header without a second image', () => {
    const signup = source('src/app/register-module/register.component.css');
    const template = source('src/app/register-module/register.component.html');
    const login = source('src/app/authentication/login-component/login-component.css');
    const variables = source('src/styles/variables.css');
    expect(variables).toContain('--public-auth-header-scrim: linear-gradient(to bottom,');
    expect(login).toContain('var(--public-auth-header-scrim),');
    expect(signup).toMatch(/\.signup-layout\.auth-container--initial-stage \.signup-image::after\s*\{[^}]*background: var\(--public-auth-header-scrim\);/);
    expect(signup).toMatch(/\.signup-layout\.auth-container--initial-stage \.signup-scene--original \.signup-backdrop\s*\{[^}]*inset-block-start: 0;[^}]*block-size: 100dvh;/);
    expect(signup).toContain('block-size: calc(var(--signup-photo-top) + var(--signup-portrait-band));');
    expect(template.match(/\[attr\.srcset\]="ambientScene\.desktopSrc"/g)).toHaveLength(1);
    expect(template).toContain('[class.auth-container--initial-stage]="sectionIndex() === 0"');
    expect(signup).not.toMatch(/auth-container--email-link-step|\.auth-badge|\.form-kicker|\.form-subtitle|\.hint-row/);
  });

  it('keeps the high-contrast login modal wrapper transparent without changing the direct page', () => {
    const login = source('src/app/authentication/login-component/login-component.css');
    expect(login).toMatch(/:host-context\(html\.high-contrast\) \.auth-container\.login-layout\.login-layout--modal\s*\{[^}]*background: transparent;[^}]*padding: 0;/);
    expect(login).toMatch(/:host-context\(html\.high-contrast\) \.auth-container\.login-layout\s*\{[^}]*background: var\(--background-color\);/);
  });

  it('shares the existing login form and guards across direct and presentation modal access', () => {
    const html = source('src/app/authentication/login-component/login-component.html');
    const component = source('src/app/authentication/login-component/login-component.ts');
    const module = source('src/app/authentication/authentication.module.ts');
    const home = source('src/app/public-home/public-home.component.html');
    expect(html.match(/\[formGroup\]="loginForm"/g)).toHaveLength(1);
    expect(html.match(/<app-email-input-modal\b/g)).toHaveLength(1);
    expect(html).toContain('<ng-template #loginSurface>');
    expect(html).toContain('<app-public-home />');
    expect(html).toContain('aria-labelledby="auth-intro-title"');
    expect(html).toContain('[inert]="recoveryOpen"');
    expect(html).toContain('[cdkTrapFocus]="presentationLogin() && !recoveryOpen"');
    expect(module).toContain("from '@angular/cdk/a11y'");
    expect(source('src/app/authentication/email-input-modal/email-input-modal.component.html')).toContain('cdkTrapFocus');
    expect(component).toContain('dialog.showModal()');
    expect(component).toContain("viewChild<ElementRef<HTMLDialogElement>>('presentationDialog')");
    expect(component).toContain('this.presentationDialog()?.nativeElement');
    expect(component).toContain('afterRenderEffect({ write: () => this.openPresentationDialog() })');
    expect(component).not.toMatch(/private set presentationDialog|@ViewChild\('presentationDialog'\)/);
    expect(component).toContain('isPublicPresentationLoginQuery');
    expect(module).toContain('PublicHomeComponent');
    expect(home).toContain('[queryParams]="loginModalQuery"');
  });

  it('routes signup discovery from login to the approved public home before the registration form', () => {
    const nav = source('src/app/header/navbar/navbar.component.html');
    const navComponent = source('src/app/header/navbar/navbar.component.ts');
    const login = source('src/app/authentication/login-component/login-component.html');
    const home = source('src/app/public-home/public-home.component.html');
    expect(nav.match(/@if \(headerNavigation.showGuestLogin\)/g)).toHaveLength(2);
    expect(nav).not.toContain('routerLink="/register"');
    expect(nav).not.toContain('Cadastre-se');
    expect(navComponent).toContain('this.headerNavigation = resolvePublicHeaderNavigation(url)');
    expect(navComponent).not.toMatch(/shouldShowSidebarToggle|recomputeSidebarToggleVisibility|sidebarOverlayBreakpoint|isOverlayViewport/);
    expect(nav).toContain('@if (showBrandLink)');
    expect(login).toMatch(/<a \[routerLink\]="presentationLogin\(\) \? '\/register' : publicHomeLink"\s+\[queryParams\]="presentationLogin\(\) \? registerPresentationQuery : null">Cadastre-se<\/a>/);
    expect(login).toContain('routerLink="/register/enviar-link"');
    expect(home.match(/routerLink="\/register"/g)).toHaveLength(2);
    expect(home).toContain('id="home-features"');
    expect(home).toContain('id="home-values-title"');
    expect(home).toContain('id="home-final-title"');
  });
});
