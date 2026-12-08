import { ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it, beforeEach, vi } from 'vitest';

import { ContentStateComponent } from './content-state.component';

describe('ContentStateComponent', () => {
  let fixture: ComponentFixture<ContentStateComponent>;
  let component: ContentStateComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ContentStateComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(ContentStateComponent);
    component = fixture.componentInstance;
  });

  it('renderiza skeleton acessível durante carregamento', () => {
    component.state = 'loading';
    component.message = 'Carregando resultados.';
    component.skeletonRows = 4;
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const region = host.querySelector('[aria-busy="true"]');
    const rows = host.querySelectorAll('.content-state__skeleton-row');

    expect(region?.classList.contains('content-state--loading')).toBe(true);
    expect(region?.classList.contains('app-card')).toBe(true);
    expect(region?.classList.contains('app-card--flat')).toBe(true);
    const status = host.querySelector('[role="status"]');
    expect(status?.closest('[aria-busy="true"]')).toBeNull();
    expect(region?.getAttribute('aria-hidden')).toBe('true');
    expect(status?.textContent).toContain('Carregando resultados.');
    expect(rows.length).toBe(4);
    expect(host.textContent).toContain('Carregando resultados.');
  });

  it('emite ação sem embutir lógica de domínio', () => {
    const action = vi.fn();
    component.state = 'error';
    component.title = 'Falha ao carregar';
    component.message = 'Tente novamente.';
    component.actionLabel = 'Atualizar';
    component.action.subscribe(action);
    fixture.detectChanges();

    const button = fixture.nativeElement.querySelector(
      '.content-state__action'
    ) as HTMLButtonElement;
    button.click();

    expect(action).toHaveBeenCalledTimes(1);
    expect(fixture.nativeElement.textContent).toContain('Falha ao carregar');
  });

  it('apresenta estado vazio mínimo sem cartão ou ícone, mas mantém anúncio', () => {
    component.state = 'empty';
    component.title = 'Selecione uma conversa';
    component.minimal = true;
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.content-state__minimal')?.textContent)
      .toContain('Selecione uma conversa');
    expect(host.querySelector('[role="status"]')?.textContent)
      .toContain('Selecione uma conversa');
    expect(host.querySelector('.content-state__minimal[role], .content-state__minimal [role]')).toBeNull();
    expect(host.querySelector('.app-card')).toBeNull();
    expect(host.querySelector('.content-state__icon')).toBeNull();
    fixture.componentRef.setInput('actionLabel', 'Continuar');
    fixture.detectChanges();
    expect(host.querySelector('.content-state__action')).toBeTruthy();
    fixture.componentRef.setInput('state', 'error');
    fixture.componentRef.setInput('actionLabel', '');
    fixture.detectChanges();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Selecione uma conversa');
  });

  it('preserva as regiões vivas durante transições e não repete o texto em ambas', () => {
    fixture.componentRef.setInput('state', 'loading');
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const status = host.querySelector('[role="status"]')!;
    const alert = host.querySelector('[role="alert"]')!;
    expect(status.textContent).toContain('Carregando conteúdo.');
    expect(alert.textContent?.trim()).toBe('');

    for (const state of ['empty', 'offline', 'stale', 'error', 'loading'] as const) {
      fixture.componentRef.setInput('state', state);
      fixture.componentRef.setInput('title', '');
      fixture.componentRef.setInput('message', `Estado ${state}`);
      fixture.detectChanges();
      expect(host.querySelector('[role="status"]')).toBe(status);
      expect(host.querySelector('[role="alert"]')).toBe(alert);
      const active = state === 'error' ? alert : status;
      const inactive = state === 'error' ? status : alert;
      expect(active.textContent?.trim()).toBe(`Estado ${state}`);
      expect(inactive.textContent?.trim()).toBe('');
    }
  });

  it('mantém a ação fora do alerta e preserva a prioridade implícita de role alert', () => {
    fixture.componentRef.setInput('state', 'error');
    fixture.componentRef.setInput('title', 'Falha ao carregar');
    fixture.componentRef.setInput('message', 'Tente novamente.');
    fixture.componentRef.setInput('actionLabel', 'Atualizar');
    fixture.componentRef.setInput('compact', true);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const alert = host.querySelector('[role="alert"]')!;
    const button = host.querySelector('.content-state__action')!;
    const card = host.querySelector('.content-state.app-card.app-card--flat.app-card--compact');
    expect(card).not.toBeNull();
    expect(card?.querySelector('h3')?.textContent).toBe('Falha ao carregar');
    expect(card?.querySelector('[role="status"], [role="alert"]')).toBeNull();
    expect(alert.getAttribute('aria-live')).toBeNull();
    expect(alert.getAttribute('aria-atomic')).toBe('true');
    expect(alert.textContent).toContain('Falha ao carregar');
    expect(alert.contains(button)).toBe(false);
    expect(button.closest('[role="status"], [role="alert"]')).toBeNull();
  });

  it('limita a quantidade de linhas do skeleton', () => {
    component.state = 'loading';
    component.skeletonRows = 99;
    fixture.detectChanges();

    const rows = fixture.nativeElement.querySelectorAll(
      '.content-state__skeleton-row'
    );

    expect(rows.length).toBe(6);
  });
});
