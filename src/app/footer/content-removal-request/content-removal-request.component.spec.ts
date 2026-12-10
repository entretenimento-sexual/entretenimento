import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import {
  ContentRemovalRequestComponent,
  resolveRemovalContact,
} from './content-removal-request.component';

describe('ContentRemovalRequestComponent', () => {
  it('exibe indisponibilidade real sem formulário, upload, login ou contato inventado', () => {
    TestBed.configureTestingModule({
      imports: [ContentRemovalRequestComponent],
      providers: [provideRouter([])],
    });
    const fixture = TestBed.createComponent(ContentRemovalRequestComponent);
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('h1')?.textContent).toContain('Solicitar retirada de conteúdo');
    expect(page.querySelector('[data-testid="removal-channel-unavailable"]')?.textContent)
      .toContain('não recebe nem registra solicitações');
    expect(page.querySelector('form,input,textarea,iframe,img,video,[href^="mailto:"],[href^="/login"]')).toBeNull();
    expect(page.querySelector('a.app-action--secondary')?.getAttribute('href')).toBe('/inicio');
  });

  it('seleciona apenas o contato aprovado da função denúncias, sem dados em URL', () => {
    const reports = { role: 'reports', label: 'Denúncias', href: 'mailto:reports@example.test' };
    const support = { role: 'support', label: 'Suporte', href: 'mailto:support@example.test' };
    expect(resolveRemovalContact('UNCONFIGURED', [reports])).toBeNull();
    expect(resolveRemovalContact('APPROVED', [support])).toBeNull();
    expect(resolveRemovalContact('APPROVED', [support, reports])).toBe(reports);
    expect(resolveRemovalContact('APPROVED', [{ ...reports, href: 'https://example.test' }])).toBeNull();
    expect(resolveRemovalContact('APPROVED', [{ ...reports, href: reports.href + '?body=private' }])).toBeNull();
  });
});
