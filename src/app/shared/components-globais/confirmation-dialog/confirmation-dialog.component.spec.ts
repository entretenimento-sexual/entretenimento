import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

import {
  ConfirmationDialogComponent,
  ConfirmationDialogData,
} from './confirmation-dialog.component';

describe('ConfirmationDialogComponent', () => {
  let fixture: ComponentFixture<ConfirmationDialogComponent>;
  let close: ReturnType<typeof vi.fn>;
  const data: Omit<ConfirmationDialogData, 'tone'> & { tone: 'default' } = {
    title: 'Desfazer conexão?',
    message: 'Você deixará de estar conectado com Perfil teste.',
    detail: 'O histórico existente será mantido.',
    cancelLabel: 'Manter conexão',
    confirmLabel: 'Desfazer conexão',
    tone: 'default',
  };

  beforeEach(async () => {
    close = vi.fn();

    await TestBed.configureTestingModule({
      imports: [ConfirmationDialogComponent],
      errorOnUnknownElements: true,
      errorOnUnknownProperties: true,
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ConfirmationDialogComponent);
    fixture.detectChanges();
  });

  it('mantém dependências de apresentação explícitas sem o agregado Material no bootstrap', () => {
    const source = readFileSync(
      'src/app/shared/components-globais/confirmation-dialog/confirmation-dialog.component.ts',
      'utf8'
    );
    expect(source).not.toMatch(/\bSharedMaterialModule\b/);
    const dialog = fixture.nativeElement.querySelector('.confirmation-dialog') as HTMLElement;
    expect(dialog.hasAttribute('role')).toBe(false);
    expect(dialog.hasAttribute('aria-modal')).toBe(false);
    expect(dialog.querySelector('mat-icon')?.getAttribute('data-mat-icon-name') ??
      fixture.componentInstance.icon()).toBe('shield');
    expect(dialog.querySelector('button[cdkFocusInitial]')?.textContent).toContain('Manter conexão');
    expect(dialog.querySelector('h2[mat-dialog-title]')?.textContent).toContain('Desfazer conexão?');
  });

  it('normaliza tone legado default para warning', () => {
    expect(fixture.componentInstance.tone()).toBe('warning');
    expect(
      fixture.nativeElement.querySelector('.confirmation-dialog')?.getAttribute('data-tone')
    ).toBe('warning');
  });

  it('mantém mensagem e detalhe na descrição acessível', () => {
    const dialog = fixture.nativeElement.querySelector('.confirmation-dialog') as HTMLElement;

    expect(dialog.hasAttribute('aria-describedby')).toBe(false);
    expect(dialog.querySelector('#confirmation-dialog-message')).not.toBeNull();
    expect(dialog.querySelector('#confirmation-dialog-detail')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Perfil teste');
    expect(fixture.nativeElement.textContent).toContain('O histórico existente será mantido.');
  });

  it('cancela por padrão e confirma somente pela ação explícita', () => {
    const buttons = fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>;

    buttons[0].click();
    expect(close).toHaveBeenLastCalledWith(false);

    buttons[1].click();
    expect(close).toHaveBeenLastCalledWith(true);
  });
});
