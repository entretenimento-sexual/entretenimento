import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = (name: string): string =>
  readFileSync(join(__dirname, name), 'utf8').replace(/\r\n/g, '\n');

describe('Profile media showcase responsive contract', () => {
  const css = source('profile-media-showcase.component.css');
  const html = source('profile-media-showcase.component.html');

  it('uses a single shrinkable column for both grids on narrow surfaces', () => {
    const narrow = css.split('@container profile-media-mosaic (max-width: 340px) {')[1]
      ?.split('@media')[0] ?? '';

    expect(css).toContain('container: profile-media-mosaic / inline-size');
    expect(narrow).toMatch(/\.profile-media-showcase__grid,\s*\.profile-media-showcase__grid--mosaic\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);/s);
    expect(narrow).toMatch(/\.profile-media-showcase__grid--mosaic \.profile-media-showcase__item:first-child\s*\{[^}]*grid-column:\s*auto;[^}]*grid-row:\s*auto;/s);
  });

  it('preserves the wider mosaic and the public media order', () => {
    expect(css).toMatch(/\.profile-media-showcase__grid--mosaic\s*\{[^}]*grid-template-columns:\s*repeat\(4, minmax\(0, 1fr\)\);/s);
    expect(css).toContain('@container profile-media-mosaic (max-width: 900px)');
    expect(css).toContain('@container profile-media-mosaic (max-width: 640px)');
    expect(html).toContain('item of visibleItems(state.items)');
    expect(html).toContain('track trackByMediaId($index, item)');
    expect(html).toContain('(click)="openMedia(item, index)"');
  });
});
