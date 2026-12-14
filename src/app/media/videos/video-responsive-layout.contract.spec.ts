import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Prevent regressions when the profile mosaic is embedded in a narrow column,
 * or video playback is opened on a short landscape phone.
 */
function css(relativePath: string): string {
  return readFileSync(join(__dirname, relativePath), 'utf8').replace(/\r\n/g, '\n');
}

describe('Media video responsive layout contracts', () => {
  it('sizes the owner gallery by the actual profile surface instead of viewport width', () => {
    const owner = css('./profile-videos/profile-videos.component.css');
    const styles = css('./profile-videos/profile-videos-settings.component.css');
    expect(owner).toContain('container: owner-video-library / inline-size');
    expect(styles).toContain('@container owner-video-library (min-width: 650px)');
    expect(styles).toContain('@container owner-video-library (min-width: 940px)');
    expect(styles).toContain('@container owner-video-library (min-width: 1120px)');
    expect(styles).not.toContain('@media (min-width: 1200px)');
  });

  it('sizes visitor gallery columns and pagination from their container', () => {
    const styles = css('./public-profile-videos/public-profile-videos.component.css');
    expect(styles).toContain('container: public-videos-gallery / inline-size');
    expect(styles).toContain('@container public-videos-gallery (min-width: 560px)');
    expect(styles).toContain('padding: clamp(16px, 2vw, 28px) clamp(12px, 2.2vw, 30px) 48px');
    expect(styles).not.toMatch(/@container public-videos-gallery[^}]*\.public-videos-page\s*\{/s);
    expect(styles).toContain('@container public-videos-gallery (min-width: 1080px)');
    expect(styles).toMatch(/\.gallery-pagination\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fit,/s);
  });

  it('adapts mixed profile media to its sidebar and preserves full video posters', () => {
    const styles = css('../shared/components/profile-media-showcase/profile-media-showcase.component.css');
    const videoStyles = css('../shared/components/profile-media-showcase/profile-media-showcase-video.component.css');
    expect(styles).toContain('container: profile-media-mosaic / inline-size');
    expect(styles).toContain('@container profile-media-mosaic (max-width: 640px)');
    expect(styles).toContain('@container profile-media-mosaic (max-width: 340px)');
    expect(videoStyles).toContain('object-fit: contain');
    expect(videoStyles).toContain('[aria-disabled="true"]');
    expect(videoStyles).not.toContain('.profile-media-showcase__item:disabled');
  });

  it('compacts actions without clipping the share menu in a short landscape viewer', () => {
    const viewer = css('./public-video-viewer/public-video-viewer.component.css');
    const share = css('./public-video-share-actions/public-video-share-actions.component.css');
    expect(viewer).toContain('(max-height: 460px) and (orientation: landscape)');
    expect(viewer).toContain('grid-template-columns: repeat(3, minmax(48px, 1fr))');
    expect(viewer).toContain('max(12px, env(safe-area-inset-right))');
    expect(viewer).toContain('max(8px, env(safe-area-inset-left))');
    expect(viewer).toContain('max(9px, env(safe-area-inset-right))');
    expect(viewer).toContain('(max-width: 520px) and (max-height: 460px)');
    expect(viewer).toContain('grid-template-columns: repeat(2, minmax(48px, 1fr))');
    expect(share).toContain('.public-video-share-action small');
    expect(share).toContain('(max-height: 460px) and (orientation: landscape)');
  });

  it('provides explicit return routes from private and public video galleries', () => {
    const owner = css('./profile-videos/profile-videos.component.html');
    const visitor = css('./public-profile-videos/public-profile-videos.component.html');
    const header = css('../../shared/page-header/page-header.component.html');
    expect(owner).toContain('backRoute="/perfil"');
    expect(owner).toContain('backLabel="Voltar ao perfil"');
    expect(owner).not.toContain('profile-videos__navigation');
    expect(header).toContain('[routerLink]="route"');
    expect(header).toContain('[attr.aria-label]="backLabel()"');
    expect(header).toContain('[attr.title]="backLabel()"');
    expect(visitor).toContain('aria-label="Seções do perfil visitado"');
    expect(visitor).toContain('<app-page-header title="Vídeos"></app-page-header>');
    expect(visitor).toContain('public-videos-page__gallery-return');
    expect(visitor).toContain('profileReturnRoute(galleryProfileUid, viewerUid)');
    expect(visitor).toContain('class="public-videos-page__tab-count"');
    expect(visitor).not.toContain('class="public-videos-page__back"');
    expect(visitor).toContain("['/media', 'perfil', galleryProfileUid, 'fotos-publicas']");
    expect(visitor).toContain('aria-current="page"');
  });

  it('opens the existing owner upload dialog once after an authorized profile shortcut', () => {
    const owner = css('./profile-videos/profile-videos.component.ts');
    const profile = css('../../user-profile/user-profile-view/user-profile-view.component.html');
    expect(profile).toContain("[queryParams]=\"{ adicionar: '1' }\"");
    expect(owner).toContain("params.get('adicionar') === '1'");
    expect(owner).toContain('afterRenderEffect(() => {');
    expect(owner).toContain('if (this.uploadEntryConsumed || !this.ownerForUploadEntry()) return;');
    expect(owner).toContain('if (!dialog?.isConnected) return;');
    expect(owner).toContain('this.uploadEntryConsumed = true;\n      this.openUploadDialog();');
    expect(owner).toContain('dialog.showModal();');
  });

  it('avoids empty action bars for visitors without sessions and announces the visible range', () => {
    const html = css('./public-profile-videos/public-profile-videos.component.html');
    const styles = css('./public-profile-videos/public-profile-videos.component.css');
    expect(html).toContain('@if (viewerUid) {');
    expect(html).toContain('[attr.aria-label]');
    expect(html).toContain('tabindex="-1"');
    expect(styles).toContain('.videos-grid:focus-visible');
    expect(styles).toContain('scroll-margin-block-start');
  });

  it('keeps owner-only previews scrollable inside the dynamic viewport', () => {
    const ownerViewer = css('./profile-videos/owner-private-video-viewer.component.ts');
    expect(ownerViewer).toContain('max-height: 100dvh');
    expect(ownerViewer).toContain('overflow-y: auto');
    expect(ownerViewer).toContain('calc(100dvh - 168px)');
  });
});
