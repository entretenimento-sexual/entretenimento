import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('Public home canonical boundary', () => {
  it('keeps the root login and guest-only preview separate', () => {
    const routes = source('src/app/app-routing.module.ts');
    expect(routes).toMatch(/path: '',\s*redirectTo: 'login',\s*pathMatch: 'full'/);
    expect(routes).toMatch(/path: PUBLIC_HOME_PATH,[\s\S]*?PublicHomeComponent\),\s*canActivate: \[guestOnlyCanActivate\]/);
  });

  it('uses static presentation, canonical identity and existing navigation', () => {
    const component = source('src/app/public-home/public-home.component.ts');
    const html = source('src/app/public-home/public-home.component.html');
    const css = source('src/app/public-home/public-home.component.css');
    expect(component).toContain('PLATFORM_INSTITUTIONAL_IDENTITY');
    expect(component).toContain('public-auth-presentation.css');
    expect(component).not.toMatch(/firebase|Firestore|HttpClient|inject\(/i);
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

  it('keeps the photo full bleed and the public shell scoped to the preview', () => {
    const html = source('src/app/public-home/public-home.component.html');
    const css = source('src/app/public-home/public-home.component.css');
    const shell = source('src/app/layout/layout-shell/layout-shell.component.html');
    const root = source('src/app/app.component.html');
    expect(html).toMatch(/<section class="home-hero public-hero-surface"[^>]*>\s*<picture/);
    expect(css).toMatch(/\.home-picture\s*\{[^}]*position: absolute;[^}]*inset: 0;/);
    expect(css).toContain('object-fit: cover');
    expect(css).toContain('.home-hero::after');
    expect(shell).toContain('[class.public-home-header]="isPublicHomeRoute(vm.currentUrl)"');
    expect(root).toContain('[class.public-home-footer]="publicHomeFooter$ | async"');
    for (const path of ['src/app/app.component.ts', '.github/visual-harness/explore-social-visual.app-component.ts']) {
      expect(source(path)).toContain('readonly publicHomeFooter
  });
});
);
      expect(source(path)).toContain('isPublicHomeRoute');
    }
  });
});
