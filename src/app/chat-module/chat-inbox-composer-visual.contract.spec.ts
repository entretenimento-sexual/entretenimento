import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = (path: string) => readFileSync(resolve(process.cwd(),
  'src/app/chat-module', path), 'utf8');
const list = source('chat-list/chat-list.component.css');
const listHtml = source('chat-list/chat-list.component.html');
const shell = source('chat-module-layout/chat-module-layout.component.css');
const shellHtml = source('chat-module-layout/chat-module-layout.component.html');
const emoji = source('chat-emoji-picker/chat-emoji-picker.component.css');

describe('Chat: refinamento visual da caixa de entrada e do compositor', () => {
  it('adapta a caixa de entrada à coluna e mantém identidade e contagem canônicas', () => {
    expect(list).toContain('container: conversation-inbox / inline-size;');
    expect(list).toContain('@container conversation-inbox (max-width: 360px)');
    expect(list).toContain('.conversation-card--unread:not(.conversation-card--selected)::before');
    expect(listHtml).toContain('[class.conversation-card--unread]="hasUnread(chat)"');
    expect(listHtml).toContain('<app-public-user-identity');
    expect(listHtml).toContain('getUnreadLabel(chat.unreadCount)');
    expect(listHtml).toContain('toggleMessagePreviews()');
  });

  it('mantém controles móveis e fonte do compositor sem reduzir áreas de toque', () => {
    expect(shell).toMatch(/@media \(max-width: 768px\)[\s\S]*?\.chat-shell__composer-main textarea\s*\{[^}]*font-size:\s*max\(1rem, 16px\);/u);
    expect(shell).toContain('max-height: 36vh; max-height: 36dvh;');
    expect(emoji).toMatch(/@media \(max-width: 360px\)\s*\{\s*\.chat-shell__emoji-trigger\s*\{[^}]*width:\s*var\(--tap-target, 44px\);[^}]*height:\s*var\(--tap-target, 44px\);/u);
    expect(shellHtml).toContain('(keydown)="onComposerKeydown($event)"');
    expect(shellHtml).toContain('(click)="sendMessage()"');
  });

  it('respeita movimento reduzido sem retirar foco ou interação', () => {
    expect(list).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.conversation-card\s*\{\s*transition:\s*none;/u);
    expect(list).toContain('.conversation-card:focus-visible');
    expect(list).toContain('.conversation-list__profile-preview:focus-visible');
  });
});
