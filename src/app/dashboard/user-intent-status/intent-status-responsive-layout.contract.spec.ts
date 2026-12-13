import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = (path: string) => readFileSync(resolve(process.cwd(),
  'src/app/dashboard/user-intent-status', path), 'utf8');
const composer = source('user-intent-status-composer/user-intent-status-composer.component.css');
const composerHtml = source('user-intent-status-composer/user-intent-status-composer.component.html');
const radar = source('user-intent-status-radar/user-intent-status-radar.component.css');
const radarHtml = source('user-intent-status-radar/user-intent-status-radar.component.html');
const compact = source('user-intent-status-radar/user-intent-status-radar.compact.css');

describe('Hoje: composição responsiva no shell autenticado', () => {
  it('organiza o formulário pela largura útil e evita cortar o destino', () => {
    expect(composer).toContain('container: intent-composer / inline-size;');
    expect(composer).toMatch(/@container intent-composer \(max-width: 640px\)\s*\{\s*\.intent-composer__form\s*\{[^}]*grid-template-columns:\s*1fr;/u);
    expect(composer).toMatch(/\.intent-composer__summary-copy p\s*\{[^}]*overflow-wrap:\s*anywhere;[^}]*white-space:\s*normal;/u);
    expect(composer).toContain('repeat(auto-fit, minmax(min(100%, 170px), 1fr))');
    expect(composerHtml).toContain('formControlName="visibility"');
    expect(composerHtml).toContain('[disabled]="!publicIntentAllowed"');
  });

  it('adapta o radar ao painel e preserva o título e os destinos existentes', () => {
    expect(radar).toContain('container: intent-radar / inline-size;');
    expect(radar).toMatch(/@container intent-radar \(min-width: 760px\)\s*\{\s*\.intent-radar__rail\s*\{[^}]*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\);/u);
    expect(radar).toContain('@container intent-radar (min-width: 1040px)');
    expect(compact).toContain('@container intent-radar (max-width: 520px)');
    expect(radarHtml).toContain('<h2 class="visually-hidden">Pessoas disponíveis hoje</h2>');
    expect(radarHtml).toContain("[routerLink]=\"['/perfil', status.uid]\"");
    expect(radarHtml).toContain("[routerLink]=\"['/chat']\"");
  });

  it('preserva alvos de toque e empilha ações quando o card fica estreito', () => {
    expect(composer).toContain('--intent-control-height: var(--tap-target, 44px);');
    expect(radar).toMatch(/\.intent-status-card__action\.app-action\s*\{[^}]*min-height:\s*var\(--tap-target, 44px\);/u);
    expect(radar).toMatch(/@container intent-status-card \(max-width: 224px\)\s*\{\s*\.intent-status-card__actions\s*\{[^}]*grid-template-columns:\s*1fr;/u);
  });
});
