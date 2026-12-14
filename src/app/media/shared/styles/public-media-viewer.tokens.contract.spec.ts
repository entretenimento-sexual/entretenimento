import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = (path: string): string =>
  readFileSync(resolve(process.cwd(), 'src/app/media', path), 'utf8')
    .replace(/\r\n/g, '\n');

const tokens = source('shared/styles/public-media-viewer.tokens.css');
const photo = source('photos/photo-viewer/photo-viewer.component.css');
const video = source('videos/public-video-viewer/public-video-viewer.component.css');

function rule(css: string, selector: string): string {
  return css.split(selector + ' {')[1]?.split('}')[0] ?? '';
}

describe('Public media viewer shared visual contract', () => {
  it('consumes the same scoped visual tokens in both viewers', () => {
    expect(tokens).toContain('.app-public-media-viewer {');
    for (const css of [photo, video]) {
      expect(css).toContain("@import '../../shared/styles/public-media-viewer.tokens.css';");
      for (const name of [
        'media-bg', 'control-fg', 'control-radius', 'control-hover-bg',
        'control-hover-border', 'control-outline', 'control-outline-offset',
        'owner-avatar-size',
      ]) {
        const token = `--public-media-viewer-${name}`;
        expect(tokens).toContain(`${token}:`);
        expect(css).toContain(`var(${token})`);
        expect(css).not.toContain(`${token}:`);
      }
    }
  });

  it('keeps close and navigation controls at the shared touch size', () => {
    expect(tokens).toContain('--public-media-viewer-control-size: 44px;');
    for (const control of [
      rule(photo, '.viewer-close-btn'),
      rule(photo, '.viewer-nav-btn'),
      rule(video, '.public-video-viewer__close,\n.public-video-viewer__panel-close'),
      rule(video, '.public-video-viewer__navigation-button'),
    ]) {
      expect(control).toContain('width: var(--public-media-viewer-control-size);');
      expect(control).toContain('height: var(--public-media-viewer-control-size);');
      expect(control).toContain('border-radius: var(--public-media-viewer-control-radius);');
    }
  });

  it('keeps visible focus, safe-area navigation and uncropped media', () => {
    for (const css of [photo, video]) {
      expect(css).toContain('outline: var(--public-media-viewer-control-outline);');
      expect(css).toContain('outline-offset: var(--public-media-viewer-control-outline-offset);');
      expect(css).toContain('env(safe-area-inset-left)');
      expect(css).toContain('env(safe-area-inset-right)');
    }
    expect(rule(photo, '.viewer-img')).toContain('object-fit: contain;');
    expect(rule(video, '.public-video-viewer__video')).toContain('object-fit: contain;');
  });
});
