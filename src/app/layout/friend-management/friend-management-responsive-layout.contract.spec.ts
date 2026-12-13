import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = (path: string) => readFileSync(resolve(process.cwd(),
  'src/app/layout/friend-management', path), 'utf8');
const page = source('friend-list-page/friend-list-page.component.css');
const pageHtml = source('friend-list-page/friend-list-page.component.html');
const cards = source('friend-cards/friend-cards.component.css');
const cardsHtml = source('friend-cards/friend-cards.component.html');
const requests = source('friend-requests/friend-requests.component.css');
const requestsHtml = source('friend-requests/friend-requests.component.html');

describe('Amizades: composição responsiva e estados de solicitações', () => {
  it('adapta os filtros à largura do painel e nomeia a região', () => {
    expect(page).toContain('container: friends-page / inline-size;');
    expect(page).toMatch(/@container friends-page \(max-width: 640px\)[\s\S]*?\.friends-controls\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);/u);
    expect(pageHtml).toContain('aria-label="Amizades"');
    expect(pageHtml).toContain('(change)="onOnlyOnlineToggle($event.checked)"');
  });

  it('dimensiona a grade pela largura útil sem substituir os cards canônicos', () => {
    expect(cards).toContain('container: friend-cards / inline-size;');
    expect(cards).toMatch(/@container friend-cards \(min-width: 500px\)\s*\{\s*\.friend-cards-grid\s*\{[^}]*repeat\(2, minmax\(0, 1fr\)\);/u);
    expect(cards).toContain('@container friend-cards (min-width: 1040px)');
    expect(cardsHtml).toContain('<app-user-card');
  });

  it('mantém ações acessíveis e separa os estados de carregamento e vazio', () => {
    expect(requests).toContain('container: friend-requests / inline-size;');
    expect(requests).toMatch(/\.request-action\.app-action\s*\{[^}]*min-height:\s*var\(--tap-target, 44px\);/u);
    expect(requestsHtml).toContain('@if (requests.length === 0 && !loadingInbound)');
    expect(requestsHtml).toContain('@if (sent.length === 0 && !loadingOutbound)');
    expect(requestsHtml).toContain('@else if (requests.length > 0)');
    expect(requestsHtml).toContain('@else if (sent.length > 0)');
    expect(requestsHtml).toContain('(click)="blockUser(req)"');
  });
});
