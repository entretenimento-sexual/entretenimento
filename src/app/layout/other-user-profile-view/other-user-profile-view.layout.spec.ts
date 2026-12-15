import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = (path: string) =>
  readFileSync(resolve(process.cwd(), path), 'utf8');

describe('perfil público visitado: composição editorial', () => {
  const css = source('src/app/layout/other-user-profile-view/other-user-profile-view.component.css');
  const html = source('src/app/layout/other-user-profile-view/other-user-profile-view.component.html');
  const mosaicCss = source('src/app/media/shared/components/profile-media-showcase/profile-media-showcase.component.css');
  const mosaicHtml = source('src/app/media/shared/components/profile-media-showcase/profile-media-showcase.component.html');

  it('fornece o UID do perfil visitado às duas galerias incorporadas', () => {
    for (const kind of ['photos', 'videos']) {
      const tag = html.match(new RegExp('<app-public-profile-' + kind + '\\b[^>]*>', 'u'))?.[0];
      expect(tag).toBeDefined();
      expect(tag).toContain('[embedded]="true"');
      expect(tag).toContain('[embeddedOwnerUid]="uid || \'\'"');
    }
  });

  it('distingue erro transitório de perfil inexistente com retry acessível', () => {
    expect(html).toContain('@else if (profileLoadError)');
    expect(html).toContain('title="Não foi possível carregar o perfil"');
    expect(html).toContain('state="error"');
    expect(html).toContain('(action)="retryProfile()"');
    expect(html).toContain('state="empty"');
    expect(html).toContain('title="Perfil indisponível"');
  });

  it('usa duas colunas apenas com espaço útil e informações autorizadas', () => {
    // Verifica a composição independentemente de LF/CRLF no checkout Windows.
    expect(css).toMatch(/grid-template-areas:\s*"main"\s*"sidebar"\s*;/u);
    expect(css).toContain('grid-template-columns: minmax(0, 1fr);');
    expect(css).not.toContain('.other-profile-page__hero::before');
    expect(css).not.toContain('grid-template-areas: "sidebar main"');
    expect(html).toContain('[class.other-profile-page__content--with-details]="hasDescription || publishedPreferenceGroups.length > 0 || profile.distanciaKm != null"');
    expect(css).toMatch(/@container visited-profile \(min-width: 960px\)\s*\{\s*\.other-profile-page__content--with-details\s*\{[^}]*grid-template-areas:\s*"main sidebar";[^}]*grid-template-columns:\s*minmax\(0, 3fr\) minmax\(0, 2fr\);/u);
    expect(html.indexOf('id="profile-details"')).toBeGreaterThan(html.indexOf('class="other-profile-page__sidebar"'));
    expect(html.indexOf('id="profile-details"')).toBeLessThan(html.indexOf('</aside>'));
    expect(html.match(/<app-profile-media-showcase\b/gu)).toHaveLength(1);
    expect(html.match(/<app-social-links-accordion\b/gu)).toHaveLength(1);
    expect(html).toContain('class="other-profile-page__hero"');
    expect(html).toContain('class="other-profile-page__main"');
    expect(html).toContain('class="other-profile-page__sidebar"');
  });

  it('mantém o núcleo de identidade autorizado e as ações existentes', () => {
    expect(html).toContain('id="profile-heading"');
    expect(html).toContain('<app-public-user-identity');
    expect(html).toContain('[showName]="false"');
    expect(html).toContain('[showAvatar]="false"');
    expect(html).toContain('[ownerUid]="uid || \'\'"');
    expect(html).toContain('(click)="sendFriendRequest()"');
    expect(html).toContain('(click)="startDirectChat()"');
    expect(html).toContain('<app-report-content-button');
    expect(html).not.toContain('profile.idade');
  });

  it('usa estrutura social com bio opcional, âncoras e ações reais', () => {
    expect(html).toContain('class="other-profile-page__photo-wrap"');
    expect(css).toContain('aspect-ratio: 1;');
    expect(css).toContain('border-radius: 50%;');
    expect(html).toContain('class="other-profile-page__introduction app-card app-card--flat"');
    expect(html.indexOf('id="profile-media"')).toBeLessThan(html.indexOf('id="profile-details"'));
    expect(html).toContain('class="other-profile-page__bio-text"');
    expect(html).not.toContain('Sem apresentação por enquanto.');
    expect(html).toContain('@for (group of publishedPreferenceGroups; track group.title)');
    expect(html).toContain('aria-label="Redes sociais"');
    expect(html.indexOf('id="profile-media"'))
      .toBeLessThan(html.indexOf('aria-label="Redes sociais"'));
    expect(html).toContain('{{ profile.descricao }}');
    expect(html).toContain('class="other-profile-page__sections"');
    expect(html).toContain('[attr.aria-pressed]="timelineSelected"');
    expect(html).toContain('[attr.aria-pressed]="selectedSection === \'media\'"');
    expect(html.match(/aria-controls="profile-media"/gu)).toHaveLength(4);
    expect(html).not.toContain('other-profile-page__media-switch');
    expect(html).toContain('(click)="showPhotos()"');
    expect(html).toContain('(click)="showVideos()"');
    expect(html).toContain('<app-public-profile-photos [embedded]="true" [embeddedOwnerUid]="uid || \'\'" />');
    expect(html).toContain('<app-public-profile-videos [embedded]="true" [embeddedOwnerUid]="uid || \'\'" />');
    expect(css).toContain('.other-profile-page__content--gallery');
    expect(html).toContain('[attr.aria-pressed]="aboutSelected" aria-controls="profile-details"');
    expect(html).toContain('(click)="showAbout()"');
    expect(html).toContain('@if (!aboutSelected)');
    expect(html).toContain('[hidden]="aboutSelected"');
    expect(css).toContain('.other-profile-page__content--about');
    expect(html).toContain('id="profile-media"');
    expect(html).toContain('id="profile-details"');
    expect(css).toContain('min-height: var(--tap-target, 44px)');
    expect(css).toContain('.other-profile-page__section-link--active::after');
    expect(html).not.toContain('Seguidores');
    expect(html).not.toContain('Curtidas recebidas');
    expect(html).not.toContain('Verificado');
  });

  it('separa identidade e ações na hero e adapta a largura útil do shell', () => {
    const hero = html.slice(html.indexOf('<article'), html.indexOf('</article>'));
    expect(hero).toMatch(/<\/div>\s*@if \(friendshipInteractionState\$ \| async; as interactionState\) \{\s*<div class="other-profile-page__actions"/u);
    expect(css).toContain('container: visited-profile / inline-size;');
    expect(css).toContain('grid-column: 3;');
    expect(css).toContain('@container visited-profile (max-width: 740px)');
    expect(css).toContain('@container visited-profile (max-width: 480px)');
    expect(css).toContain('align-items: flex-end;');
    expect(css).toContain('grid-column: 2;');
    expect(css).toContain('grid-column: 1 / -1;');
    expect(css).toContain('min-height: var(--tap-target, 44px)');
  });

  it('compacta preferências autorizadas sem ocultá-las ou alterar a ordem', () => {
    expect(html).toContain('@if (publishedPreferenceGroups.length > 0)');
    expect(html).toContain('class="other-profile-page__affinities-grid"');
    expect(html).toContain('@for (group of publishedPreferenceGroups; track group.title)');
    expect(html).toContain('@for (label of group.labels; track label)');
    expect(css).toContain('repeat(auto-fit, minmax(min(100%, 23rem), 1fr))');
    expect(html.indexOf('id="profile-media"'))
      .toBeLessThan(html.indexOf('class="other-profile-page__affinities-grid"'));
  });

  it('alinha o cabeçalho Mídias às seções e adapta abas pela largura do perfil', () => {
    expect(mosaicCss).toContain('.profile-media-showcase__header {');
    expect(mosaicCss).toMatch(
      /\.profile-media-showcase__header\s*\{[^}]*justify-content:\s*flex-start;[^}]*text-align:\s*start;/u
    );
    expect(mosaicCss).toMatch(
      /\.profile-media-showcase__header h2\s*\{[^}]*margin:\s*0;/u
    );
    expect(css).toContain('@container visited-profile (max-width: 560px)');
    expect(css).toMatch(
      /@container visited-profile \(max-width: 560px\)[\s\S]*?\.other-profile-page__sections\s*\{[^}]*overflow-x:\s*auto;/u
    );
    expect(css).toContain('overscroll-behavior-inline: contain;');
    expect(css).toContain('scrollbar-width: thin;');
    expect(html).toContain('aria-label="Seções do perfil visitado"');
  });

  it('integra o retorno à faixa da hero, sem breadcrumb ocupando outra linha', () => {
    const hero = html.slice(html.indexOf('<article'), html.indexOf('</article>'));
    expect(hero).toContain('class="other-profile-page__utility"');
    expect(hero).toContain('class="other-profile-page__back"');
    expect(hero).toContain('[routerLink]="discoveryLink"');
    expect(hero).toContain('aria-label="Voltar para os perfis"');
    expect(html).not.toContain('other-profile-page__topbar');
    expect(html).not.toContain('other-profile-page__breadcrumb');
    expect(css).not.toContain('.other-profile-page__topbar');
    expect(css).not.toContain('.other-profile-page__breadcrumb');
    expect(css).toMatch(/\.other-profile-page__utility\s*\{[^}]*grid-column:\s*1 \/ -1;/u);
    expect(css).toMatch(/\.other-profile-page__utility\s*\{[^}]*flex-wrap:\s*wrap;/u);
    expect(css).toMatch(/\.other-profile-page__actions\s*\{[^}]*grid-row:\s*2;/u);
    expect(css).toMatch(/\.other-profile-page__back\s*\{[^}]*position:\s*static;/u);
    expect(css).toContain('min-height: var(--tap-target, 44px)');
    expect(css).toContain('.other-profile-page__back--standalone');
    expect(html).toContain('@if (isLoading || !userProfile)');
  });

  it('mantém Denunciar na faixa superior, sem competir com Conversar/Interesse', () => {
    const utility = html.slice(
      html.indexOf('<div class="other-profile-page__utility">'),
      html.indexOf('<figure class="other-profile-page__photo-wrap">')
    );
    const actions = html.slice(
      html.indexOf('<div class="other-profile-page__actions"'),
      html.indexOf('</div>', html.indexOf('<div class="other-profile-page__actions"'))
    );
    expect(utility).toContain('appearance="icon"');
    expect(utility).toContain('targetType="profile"');
    expect(utility).toContain('[targetId]="uid || \'\'"');
    expect(utility).toContain('[routerLink]="discoveryLink"');
    expect(actions).not.toContain('<app-report-content-button');
    expect(actions).toContain('app-action--primary');
    expect(css).toContain('min-height: 3rem;');
    expect(css).toContain('.other-profile-page__report-button:focus-within');
    expect(css).toContain('@container visited-profile (max-width: 420px)');
    expect(css).toContain(':host-context(.high-contrast) .other-profile-page__report-button');
  });

  it('torna a hero social compacta e integra Sobre sem duplicar o nome', () => {
    expect(css).toMatch(/\.other-profile-page__hero\s*\{[^}]*padding:\s*clamp\(1rem, 2\.5vw, 1\.45rem\)/u);
    expect(css).toMatch(/\.other-profile-page__hero\s*\{[^}]*box-shadow:\s*none;/u);
    expect(css).not.toContain('.other-profile-page__hero::before');
    expect(css).toMatch(/\.other-profile-page__photo-wrap\s*\{[^}]*margin:\s*0;/u);
    expect(css).toMatch(/\.other-profile-page__title\s*\{[^}]*font-size:\s*clamp\(1\.35rem, 2\.5vw, 1\.85rem\)/u);
    expect(css).toContain('--public-user-identity-meta-size-override: 0.88rem;');
    expect(css).toContain('--public-user-identity-meta-color:');
    const identityStyles = source('src/app/core/components/public-user-identity/public-user-identity.component.css');
    expect(identityStyles).toContain('var(--public-user-identity-meta-size-override, var(--public-user-identity-meta-size))');
    expect(identityStyles).toContain('var(--public-user-identity-meta-color,');
    expect(css.match(/\.other-profile-page__actions > \.app-action\s*\{[^}]*\}/u)?.[0]).not.toContain('border-radius:');
    expect(css).toMatch(/\.other-profile-page__introduction\s*\{[^}]*background:\s*transparent;/u);
    expect(html).toContain('id="profile-about-heading"');
    expect(html).toContain('[class.visually-hidden]');
    expect(html).not.toContain('Sobre {{ displayName }}');
  });

  it('evita explicações redundantes sobre visibilidade na apresentação do perfil', () => {
    expect(html).not.toContain('Sem apresentação por enquanto.');
    expect(html).toContain('aria-label="Mídias do perfil"');
    expect(html).toContain('aria-label="Informações do perfil"');
    expect(mosaicHtml).toContain('message="Nenhuma mídia para mostrar."');
    expect(mosaicHtml).toContain("'Mídias de ' + profileName()");
    expect(mosaicHtml).not.toContain('Mídias públicas');
    // Reutilizar as galerias reais, sem duplicar o cabeçalho do perfil.
    expect(html).toContain('<app-public-profile-photos [embedded]="true" [embeddedOwnerUid]="uid || \'\'" />');
  });

  it('mantém mídias antes de Sobre e preserva os links sociais na ausência de bio', () => {
    expect(html.indexOf('id="profile-media"')).toBeLessThan(html.indexOf('id="profile-details"'));
    expect(html).toContain('[class.other-profile-page__introduction--links-only]');
    expect(html).toContain('[class.visually-hidden]');
    expect(html).not.toContain('Sem apresentação por enquanto.');
    expect(html).toContain('<app-social-links-accordion');
    expect(html).toContain('[hideWhenEmpty]="true"');
    expect(css).toContain('.other-profile-page__introduction.other-profile-page__introduction--links-only {');
    expect(mosaicCss).toContain('max-inline-size: min(100%, 54rem);');
    expect(mosaicCss).toContain(':not(.profile-media-showcase__grid--mosaic)');
  });

  it('densifica a vitrine sem alterar toque, foco e matriz de mídia pública', () => {
    expect(mosaicCss).toMatch(/\.profile-media-showcase__grid\s*\{[^}]*repeat\(3, minmax\(0, 1fr\)\)/u);
    expect(mosaicCss).toMatch(/\.profile-media-showcase__item\s*\{[^}]*aspect-ratio:\s*1\.14;/u);
    expect(mosaicCss).toContain('min-height: var(--tap-target, 44px)');
    expect(css).toContain('@container visited-profile (max-width: 420px)');
    expect(css).not.toContain('@media (max-width: 820px)');
  });

  it('aplica mosaico somente quando há cinco mídias, sem alterar seleção ou rota', () => {
    expect(mosaicHtml).toContain(
      '[class.profile-media-showcase__grid--mosaic]="visibleItems(state.items).length >= 5"'
    );
    expect(mosaicHtml).toContain('(click)="openMedia(item, index)"');
    expect(mosaicHtml).not.toContain('profile-media-showcase__links');
    expect(mosaicHtml).toContain('<h2 class="app-section-title">Mídias</h2>');
    expect(mosaicCss).toContain('.profile-media-showcase__grid--mosaic');
    expect(mosaicCss).toContain('grid-column: span 2;');
    expect(mosaicCss).toContain('@container profile-media-mosaic (max-width: 900px)');
    expect(mosaicCss).toContain('min-height: var(--tap-target, 44px)');
  });
  it('limita a timeline à largura canônica do Feed sem modificar o mosaico', () => {
    expect(css).toMatch(/\.other-profile-page__timeline\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);[^}]*inline-size:\s*100%;[^}]*max-inline-size:\s*var\(--content-feed, 704px\);[^}]*margin-inline:\s*auto;/u);
    expect(html.match(/\[showRecommendationContext\]="false"/gu)).toHaveLength(2);
    expect(html).toContain('Somente amigos');
    expect(html.match(/\(preview\)="openTimelineMedia\(item\)"/gu)).toHaveLength(2);
  });
});
