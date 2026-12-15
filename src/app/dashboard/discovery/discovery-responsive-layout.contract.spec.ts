import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = (path: string) => readFileSync(resolve(process.cwd(),
  'src/app/dashboard/discovery', path), 'utf8');
const page = source('profiles-discovery-page/profiles-discovery-page.component.css');
const list = source('public-profiles-list/public-profiles-list.component.css');
const html = source('public-profiles-list/public-profiles-list.component.html');
const pageHtml = source('profiles-discovery-page/profiles-discovery-page.component.html');

describe('Discovery: responsive layout within the authenticated shell', () => {
  it('adapts location and search controls to the usable column', () => {
    expect(page).toContain('container: discovery-page / inline-size;');
    expect(page).toMatch(/@container discovery-page \(max-width: 640px\)\s*\{[\s\S]*?\.profiles-discovery-page__location-controls\s*\{[^}]*flex-wrap:\s*wrap;/u);
    expect(page).toMatch(/@container discovery-page \(max-width: 340px\)\s*\{\s*\.profiles-discovery-page__search-controls\s*\{[^}]*flex-wrap:\s*wrap;/u);
    expect(page).toContain('min-height: var(--tap-target, 44px);');
  });

  it('uses a compact result grid without changing search or profile routes', () => {
    expect(page).toContain('repeat(auto-fill, minmax(min(100%, 20rem), 1fr))');
    expect(pageHtml).toContain("[routerLink]=\"['/perfil', profile.uid]\"");
    expect(pageHtml).toContain('publicProfilesFacade.setSearchTerm');
  });

  it('reuses the same search and profile list in all public-feed selections', () => {
    expect(pageHtml).toContain('@switch (renderedMode())');
    expect(pageHtml.match(/<app-public-profiles-list\b/g)).toHaveLength(1);
    expect(pageHtml).toContain('<app-discovery-mode-tabs');
    expect(pageHtml).toContain('<app-online-users-full');
    expect(pageHtml).toContain('<app-user-intent-status-radar');
  });

  it('keeps the online filter compact and keyboard accessible', () => {
    expect(pageHtml).toContain('aria-label="Somente online"');
    expect(pageHtml).toContain('[attr.aria-pressed]="(publicProfilesFacade.onlineOnly$ | async) === true"');
    expect(page).toMatch(/\.profiles-discovery-page__online-toggle\.app-action\s*\{[^}]*flex:\s*0 0 auto;/u);
    expect(page).toContain('.profiles-discovery-page__online-toggle:focus-visible');
  });

  it('preserves canonical cards and adapts the narrow discovery list', () => {
    expect(list).toContain('container: discovery-profile-list / inline-size;');
    expect(list).toMatch(/@container discovery-profile-list \(max-width: 470px\)\s*\{\s*\.public-profiles__grid\.app-profile-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);/u);
    expect(list).toContain('--user-card-media-height: clamp(158px, 52cqi, 188px);');
    expect(html).toContain('app-responsive-grid app-profile-grid');
    expect(html).toContain('<app-user-card');
  });
});
