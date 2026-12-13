import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const html = readFileSync(resolve(process.cwd(),
  'src/app/layout/other-user-profile-view/other-user-profile-view.component.html'), 'utf8');

describe('Perfil visitado: estados canônicos de conteúdo', () => {
  it('distingue indisponibilidade, vazio e erro recuperável na timeline', () => {
    expect(html).toMatch(/state="empty"\s+title="Publicações indisponíveis"/u);
    expect(html).toMatch(/state="empty"\s+message="Nenhuma publicação disponível\."/u);
    expect(html).toMatch(/state="error"\s+title="Não foi possível carregar as publicações"[^>]*\(action\)="retryTimeline\(\)"/u);
  });

  it('apresenta carregamento antes da primeira emissão e durante paginação', () => {
    expect(html).toMatch(/<\/section>\s*\} @else \{\s*<app-content-state state="loading" message="Carregando publicações\.\.\."/u);
    expect(html).toMatch(/\} @else \{\s*<app-content-state state="loading" message="Carregando conteúdo do perfil\.\.\."/u);
    expect(html).toContain('[skeletonRows]="timeline.items.length ? 1 : 3"');
  });

  it('preserva a condição de acesso e os textos neutros na indisponibilidade', () => {
    expect(html).toContain('@if (mediaRelation.statusVerified && !mediaRelation.blockedByViewer)');
    expect(html).toMatch(/state="empty"\s+title="Mídias indisponíveis"\s+message="O conteúdo deste perfil não está disponível para visualização\."/u);
    expect(html).toContain('(action)="retryProfile()"');
  });
});
