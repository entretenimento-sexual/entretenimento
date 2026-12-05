import { PLATFORM_INSTITUTIONAL_IDENTITY } from '@core/domain/platform-identity/platform-institutional-identity.generated';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';

import { CurrentUserStoreService } from '@core/services/autentication/auth/current-user-store.service';
import { TERMS_ACCEPTANCE_VERSION } from '@core/services/compliance/terms-acceptance.service';
import { LegalDocumentsComponent } from './legal-documents.component';

class MockCurrentUserStoreService {
  readonly user$ = new BehaviorSubject<any>({
    uid: 'user-1',
    acceptedTerms: {
      accepted: true,
      version: TERMS_ACCEPTANCE_VERSION,
      termsDocumentVersion: '2026-09-29.1',
      privacyNoticeVersion: '2026-09-29.1',
      acknowledgedPrivacyNotice: true,
      acceptedAt: 1785530197000,
    },
  });
}

describe('LegalDocumentsComponent', () => {
  let fixture: ComponentFixture<LegalDocumentsComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LegalDocumentsComponent],
      providers: [
        provideRouter([]),
        {
          provide: CurrentUserStoreService,
          useClass: MockCurrentUserStoreService,
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(LegalDocumentsComponent);
    fixture.detectChanges();
  });

  it('exibe a situação do aceite atual sem solicitar nova confirmação', () => {
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('Termos atuais aceitos');
    expect(text).toContain('não altera seu aceite');
    expect(fixture.nativeElement.querySelector('input')).toBeNull();
    expect(fixture.nativeElement.querySelector('form')).toBeNull();
  });

  it('não publica contatos institucionais ainda não configurados', () => {
    expect(fixture.nativeElement.querySelector('[href^="mailto:"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('#institutional-contacts-title')).toBeNull();
  });

  it('oferece os três documentos preservando a tela anterior', () => {
    const links = Array.from(
      fixture.nativeElement.querySelectorAll('.document-card')
    ) as HTMLAnchorElement[];

    expect(links).toHaveLength(3);
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/termos-e-condicoes',
      '/politica-de-privacidade',
      '/politica-de-cookies',
    ]);
    expect(links.every((link) => link.target === '_blank')).toBe(true);
    expect(links.every((link) => link.rel.includes('noopener'))).toBe(true);
  });
  it('identifica a área institucional sem modificar o aceite ou os documentos', () => {
    const main: HTMLElement = fixture.nativeElement.querySelector('main');
    const name = PLATFORM_INSTITUTIONAL_IDENTITY.displayName;
    expect(main.getAttribute('aria-label')).toBe('Documentos legais — '+name);
    expect(main.textContent).toContain('Área de documentos de '+name);
    expect(main.querySelector('input')).toBeNull();
  });
});
