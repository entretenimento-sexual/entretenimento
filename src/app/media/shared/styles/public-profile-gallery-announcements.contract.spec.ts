import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = (path: string): string =>
  readFileSync(resolve(process.cwd(), path), 'utf8').replace(/\r\n/g, '\n');

const photos = source('src/app/media/photos/public-profile-photos/public-profile-photos.component.html');
const videos = source('src/app/media/videos/public-profile-videos/public-profile-videos.component.html');
const showcase = source('src/app/media/shared/components/profile-media-showcase/profile-media-showcase.component.html');
const contentState = source('src/app/shared/content-state/content-state.component.html');
const liveStatus = '<p class="visually-hidden" role="status" aria-live="polite" aria-atomic="true">';

describe('Anúncios acessíveis das galerias do perfil', () => {
  it('anuncia paginação de fotos fora da condição hasMore sem anunciar sucesso após erro', () => {
    const pagination = photos.slice(photos.indexOf('@if (state.hasMore)'));
    expect(pagination).toMatch(/<\/button>\s*<\/div>\s*\}\s*<p class="visually-hidden" role="status"/u);
    expect(pagination).toContain(liveStatus);
    expect(pagination).toContain('Carregando a próxima página de fotos.');
    expect(pagination).toMatch(/@else if \(!state\.pageError\)\s*\{\s*\{\{ state\.items\.length \}\} fotos carregadas neste perfil\./u);
    expect(pagination).toContain('role="alert"');
  });

  it('mantém o anúncio de vídeos após a última página', () => {
    const pagination = videos.slice(videos.indexOf('@if (state.hasMore)'));
    expect(pagination).toMatch(/<\/button>\s*<\/div>\s*\}\s*<p class="visually-hidden" role="status"/u);
    expect(pagination).toContain(liveStatus);
    expect(pagination).toContain('Carregando a próxima página de vídeos.');
    expect(pagination).toContain('{{ state.items.length }} vídeos carregados.');
    expect(pagination.match(/aria-live="polite"/gu)).toHaveLength(1);
  });

  it('permite que o ContentState anuncie o carregamento do mosaico sem um ancestral ocupado', () => {
    const outerSection = showcase.split('<section')[1]?.split('>')[0] ?? '';
    expect(outerSection).toContain('class="profile-media-showcase"');
    expect(outerSection).not.toContain('aria-busy');
    expect(showcase).toMatch(/<app-content-state\s+state="loading"\s+message="Carregando mídias\.\.\."/u);
    expect(contentState).toContain('role="status" aria-live="polite" aria-atomic="true"');
    expect(contentState).toContain('aria-busy="true"');
  });
});
