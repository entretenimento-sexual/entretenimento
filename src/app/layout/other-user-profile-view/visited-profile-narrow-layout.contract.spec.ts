import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(
  resolve(process.cwd(), 'src/app/layout/other-user-profile-view/other-user-profile-view.component.css'),
  'utf8'
);

describe('Perfil visitado: largura útil do cabeçalho e navegação', () => {
  it('impede que a largura intrínseca das seções amplie a grade principal', () => {
    expect(css).toMatch(/\.other-profile-page\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);/u);
    expect(css).toMatch(/\.other-profile-page__sections\s*\{[^}]*min-inline-size:\s*0;[^}]*max-inline-size:\s*100%;/u);
  });

  it('permite quebra de textos de ações quando a coluna de identidade é estreita', () => {
    expect(css).toMatch(/@container visited-profile \(max-width: 740px\)[\s\S]*?\.other-profile-page__actions > \.app-action\s*\{[^}]*min-width:\s*min\(9rem, 100%\);[^}]*max-width:\s*100%;/u);
    expect(css).toMatch(/\.other-profile-page__actions > \.app-action > span\s*\{[^}]*min-width:\s*0;[^}]*overflow-wrap:\s*anywhere;/u);
  });

  it('mantém a rolagem dentro da navegação e o alvo de toque acessível', () => {
    expect(css).toMatch(/@container visited-profile \(max-width: 560px\)\s*\{\s*\.other-profile-page__sections\s*\{[^}]*overflow-x:\s*auto;[^}]*scroll-padding-inline:/u);
    expect(css).toMatch(/\.other-profile-page__section-link\s*\{[^}]*min-inline-size:\s*var\(--tap-target, 44px\);[^}]*max-inline-size:\s*100%;[^}]*overflow-wrap:\s*anywhere;/u);
    expect(css).toMatch(/\.other-profile-page__section-link:focus-visible\s*\{[^}]*outline-offset:\s*-2px;/u);
  });
});
