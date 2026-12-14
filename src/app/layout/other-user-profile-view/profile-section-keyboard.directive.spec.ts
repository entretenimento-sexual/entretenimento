import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { ProfileSectionKeyboardDirective } from './profile-section-keyboard.directive';

@Component({
  standalone: true,
  imports: [ProfileSectionKeyboardDirective],
  template: `
    <nav appProfileSectionKeyboard aria-label="Seções do perfil visitado">
      @for (section of sections; track section) {
        <button type="button" class="other-profile-page__section-link"
          [attr.aria-pressed]="selected === section" (click)="select(section)">{{ section }}</button>
      }
    </nav>
  `,
})
class KeyboardHostComponent {
  readonly sections = ['Publicações', 'Mídias', 'Fotos', 'Vídeos', 'Sobre'];
  selected = this.sections[0];
  activations = 0;
  select(section: string): void {
    this.selected = section;
    this.activations++;
  }
}

function press(button: HTMLButtonElement, key: string, options: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
  button.dispatchEvent(event);
  return event;
}

describe('Navegação por teclado das seções do perfil visitado', () => {
  let fixture: ComponentFixture<KeyboardHostComponent>;
  let buttons: HTMLButtonElement[];

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [KeyboardHostComponent] }).compileComponents();
    fixture = TestBed.createComponent(KeyboardHostComponent);
    fixture.detectChanges();
    buttons = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'));
    buttons[0].focus();
  });

  it('move o foco circularmente pelas setas sem selecionar ou emitir clique', () => {
    expect(press(buttons[0], 'ArrowLeft').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(buttons[4]);
    expect(press(buttons[4], 'ArrowRight').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(buttons[0]);
    press(buttons[0], 'ArrowRight');
    expect(document.activeElement).toBe(buttons[1]);
    expect(fixture.componentInstance.activations).toBe(0);
    expect(buttons[0].getAttribute('aria-pressed')).toBe('true');
  });

  it('respeita Home, End e ignora botões indisponíveis sem alterar a ordem de Tab', () => {
    buttons[1].disabled = true;
    press(buttons[0], 'ArrowRight');
    expect(document.activeElement).toBe(buttons[2]);
    press(buttons[2], 'End');
    expect(document.activeElement).toBe(buttons[4]);
    press(buttons[4], 'Home');
    expect(document.activeElement).toBe(buttons[0]);
    expect(buttons.filter(button => !button.disabled).every(button => button.tabIndex === 0)).toBe(true);
    expect(fixture.componentInstance.activations).toBe(0);
  });

  it('não captura Tab, Enter, Espaço, setas verticais ou atalhos modificados', () => {
    for (const key of ['Tab', 'Enter', ' ', 'ArrowUp', 'ArrowDown', 'Escape']) {
      expect(press(buttons[0], key).defaultPrevented).toBe(false);
    }
    expect(press(buttons[0], 'ArrowRight', { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(buttons[0]);
    expect(fixture.componentInstance.activations).toBe(0);
    buttons[2].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.activations).toBe(1);
    expect(buttons[2].getAttribute('aria-pressed')).toBe('true');
    expect(buttons[0].getAttribute('aria-pressed')).toBe('false');
  });

  it('integra o comportamento à navegação real e mantém os cinco controles nativos', () => {
    const base = resolve(process.cwd(), 'src/app/layout/other-user-profile-view/other-user-profile-view.component');
    const html = readFileSync(`${base}.html`, 'utf8');
    const nav = html.match(/<nav\b[^>]*appProfileSectionKeyboard[^>]*>[\s\S]*?<\/nav>/u)?.[0] ?? '';
    expect(nav).toContain('aria-label="Seções do perfil visitado"');
    expect(nav.match(/<button\b/gu)).toHaveLength(5);
    expect(nav.match(/\[attr\.aria-pressed\]/gu)).toHaveLength(5);
    for (const label of ['Publicações', 'Mídias', 'Fotos', 'Vídeos', 'Sobre']) expect(nav).toContain(label);
    expect(readFileSync(`${base}.ts`, 'utf8')).toMatch(/imports:\s*\[[\s\S]*?ProfileSectionKeyboardDirective/u);
  });
});
