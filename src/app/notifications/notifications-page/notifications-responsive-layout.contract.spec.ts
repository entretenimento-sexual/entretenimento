import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = (file: string) => readFileSync(resolve(process.cwd(),
  'src/app/notifications/notifications-page', file), 'utf8');
const css = source('notifications-page.component.css');
const html = source('notifications-page.component.html');

describe('Notificações: composição responsiva e leitura acessível', () => {
  it('identifica notificações não lidas por texto e sinal visual', () => {
    expect(html).toMatch(/@if \(item.readAt === null\) \{\s*<span class="notification-card__read-state">Não lida<\/span>/u);
    expect(css).toMatch(/\.notification-card--unread\s*\{[^}]*border-inline-start-color:\s*var\(--primary-color\);/u);
    expect(html).toContain('[class.community-activity__item--unread]="summary.unreadCount > 0"');
  });

  it('permite quebrar títulos e mensagens e respeita a largura do painel', () => {
    expect(css).toContain('container: notifications-page / inline-size;');
    expect(css).toContain('@container notifications-page (max-width: 640px)');
    expect(css).toMatch(/\.notification-card p\s*\{[^}]*overflow-wrap:\s*anywhere;/u);
    expect(css).toMatch(/\.community-activity__body p\s*\{[^}]*white-space:\s*normal;/u);
  });

  it('mantém alvos de toque e ações de leitura existentes', () => {
    expect(css).toMatch(/\.notification-card__title-action\s*\{[^}]*min-height:\s*var\(--tap-target, 44px\);/u);
    expect(css).toMatch(/\.community-activity__title-action\s*\{[^}]*min-height:\s*var\(--tap-target, 44px\);/u);
    expect(html).toContain('(click)="markAllAsRead()"');
    expect(html).toContain('(click)="markAsRead(item)"');
    expect(html).toContain('(click)="openCommunitySummary(summary)"');
  });
});
