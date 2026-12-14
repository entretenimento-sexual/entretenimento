import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = (path: string): string =>
  readFileSync(resolve(process.cwd(), 'src/app/media', path), 'utf8');

const galleries = [
  {
    css: source('photos/public-profile-photos/public-profile-photos.component.css'),
    grid: '.photos-grid',
    pagination: '.public-photos-pagination',
    tabs: '.visited-gallery-header__tabs',
    container: 'public-photos-gallery',
    widths: [420, 800, 1160],
  },
  {
    css: source('videos/public-profile-videos/public-profile-videos.component.css'),
    grid: '.videos-grid',
    pagination: '.gallery-pagination',
    tabs: '.public-videos-page__tabs',
    container: 'public-videos-gallery',
    widths: [560, 1080],
  },
];

const rule = (css: string, selector: string): string =>
  css.split(`${selector} {`)[1]?.split('}')[0] ?? '';

describe('Galerias públicas: responsividade compartilhada', () => {
  it('preserva as colunas por largura útil sem mínimo intrínseco no grid', () => {
    for (const gallery of galleries) {
      const grid = rule(gallery.css, gallery.grid);
      expect(grid).toContain('grid-template-columns: minmax(0, 1fr);');
      expect(grid).toContain('min-width: 0;');
      expect(grid).toContain('max-width: 100%;');
      for (const width of gallery.widths) {
        expect(gallery.css).toContain(`@container ${gallery.container} (min-width: ${width}px)`);
      }
    }
  });

  it('permite reflow do botão de paginação sem reduzir o alvo de toque', () => {
    for (const gallery of galleries) {
      const pagination = rule(gallery.css, gallery.pagination);
      const action = rule(gallery.css, `${gallery.pagination} .app-action`);
      expect(pagination).toContain('min-width: 0;');
      expect(action).toContain('min-height: max(48px, var(--tap-target, 44px));');
      expect(action).toContain('min-width: 0;');
      expect(action).toContain('width: min(100%, 360px);');
      expect(action).toContain('box-sizing: border-box;');
      expect(action).toContain('white-space: normal;');
      expect(action).toContain('overflow-wrap: anywhere;');
    }
  });

  it('restringe a rolagem horizontal à navegação das galerias estreitas', () => {
    for (const gallery of galleries) {
      const narrow = gallery.css.split(`@container ${gallery.container} (max-width: 540px)`)[1] ?? '';
      const tabs = rule(narrow, gallery.tabs);
      expect(tabs).toContain('max-width: 100%;');
      expect(tabs).toContain('overflow-x: auto;');
      expect(tabs).toContain('overscroll-behavior-inline: contain;');
      expect(tabs).toContain('scrollbar-width: thin;');
    }
  });
});
