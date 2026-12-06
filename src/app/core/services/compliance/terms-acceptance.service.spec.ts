import { Injector, runInInjectionContext } from '@angular/core';
import { Functions } from '@angular/fire/functions';
import { deleteApp, initializeApp } from 'firebase/app';
import { getFunctions } from 'firebase/functions';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';
import { CurrentUserStoreService } from 'src/app/core/services/autentication/auth/current-user-store.service';
import { GlobalErrorHandlerService } from 'src/app/core/services/error-handler/global-error-handler.service';
import { LocalDraftService } from 'src/app/core/services/drafts/local-draft.service';

import {
  TERMS_ACCEPTANCE_VERSION,
  TermsAcceptanceService,
  TERMS_DOCUMENT_VERSION,
  PRIVACY_NOTICE_VERSION,
  hasAcceptedCurrentTerms,
  isCurrentTermsRecordAccepted,
} from './terms-acceptance.service';

describe('política de aceite jurídico', () => {
  it('usa evidência persistida para a política de acesso', () => {
    expect(hasAcceptedCurrentTerms(undefined)).toBe(false);
    expect(hasAcceptedCurrentTerms(null)).toBe(false);
  });

  it('mantém a validação persistida fail-closed sem evidência', () => {
    expect(isCurrentTermsRecordAccepted(undefined)).toBe(false);
    expect(isCurrentTermsRecordAccepted(null)).toBe(false);
    expect(
      isCurrentTermsRecordAccepted({ accepted: false, date: Date.now() })
    ).toBe(false);
  });

  it('aceita estritamente a versão vigente com ciência de privacidade', () => {
    expect(TERMS_ACCEPTANCE_VERSION).toBe('v3');
    expect(
      isCurrentTermsRecordAccepted({
        accepted: true,
        date: Date.now(),
        version: TERMS_ACCEPTANCE_VERSION,
        termsDocumentVersion: '2026-09-29.1',
        privacyNoticeVersion: '2026-09-29.1',
        acknowledgedPrivacyNotice: true,
      })
    ).toBe(true);
  });

  it('exige as versões dos dois documentos além da versão do aceite', () => {
    const acceptance = {
      accepted: true, date: Date.now(), acknowledgedPrivacyNotice: true,
      version: TERMS_ACCEPTANCE_VERSION,
      termsDocumentVersion: '2026-09-29.1',
      privacyNoticeVersion: '2026-09-29.1',
    };
    for (const change of [
      { termsDocumentVersion: null },
      { termsDocumentVersion: 'anterior' },
      { privacyNoticeVersion: null },
      { privacyNoticeVersion: 'anterior' },
    ]) {
      expect(isCurrentTermsRecordAccepted({ ...acceptance, ...change })).toBe(false);
    }
  });

  it('recusa v3 sem ciência explícita da Política de Privacidade', () => {
    expect(
      isCurrentTermsRecordAccepted({
        accepted: true,
        date: Date.now(),
        version: TERMS_ACCEPTANCE_VERSION,
      })
    ).toBe(false);
  });

  it('recusa v2, v1, versões desconhecidas e registros sem versão na regra persistida', () => {
    for (const version of ['v2', 'v1', 'versao-desconhecida']) {
      expect(
        isCurrentTermsRecordAccepted({
          accepted: true,
          date: Date.now(),
          version,
          acknowledgedPrivacyNotice: true,
        })
      ).toBe(false);
    }

    expect(
      isCurrentTermsRecordAccepted({
        accepted: true,
        date: Date.now(),
        acknowledgedPrivacyNotice: true,
      })
    ).toBe(false);
  });
});

describe('isolamento operacional do aceite jurídico', () => {
  it.each(['same-session', 'new-user-object', 'failed-logout', 'stale-version-error'] as const)(
    'protege a conclusão assíncrona: %s', async (scenario) => {
      const app = initializeApp({ projectId: 'demo-terms-session' }, 'terms-session-' + scenario);
      const session = {
        currentAuthUser: { uid: 'user-a' },
        isTerminatingSnapshot: false,
        terminationVersionSnapshot: 0,
      };
      const patch = vi.fn();
      const remove = vi.fn();
      let complete!: (value: unknown) => void;
      let fail!: (error: unknown) => void;
      const callable = vi.fn(() => new Promise((resolve, reject) => {
        complete = resolve;
        fail = reject;
      }));
      const injector = Injector.create({ providers: [
        { provide: Functions, useValue: getFunctions(app) },
        { provide: AuthSessionService, useValue: session },
        { provide: CurrentUserStoreService, useValue: { getSnapshot: () => ({ uid: 'user-a' }), patch } },
        { provide: LocalDraftService, useValue: { remove } },
        { provide: GlobalErrorHandlerService, useValue: { handleError: vi.fn() } },
      ] });
      try {
        const service = runInInjectionContext(injector, () => new TermsAcceptanceService());
        Object.assign(service, { acceptTermsCallable: callable });
        const pending = firstValueFrom(service.acceptForUser$('user-a', { signupAdultDeclaration: true }));
        const outcome = scenario === 'same-session'
          ? expect(pending).resolves.toMatchObject({ uid: 'user-a' })
          : expect(pending).rejects.toMatchObject({ code: 'auth/session-changed' });
        expect(callable).toHaveBeenCalledTimes(1);
        if (scenario === 'new-user-object') session.currentAuthUser = { uid: 'user-a' };
        if (scenario === 'failed-logout' || scenario === 'stale-version-error') session.terminationVersionSnapshot++;
        if (scenario === 'stale-version-error') {
          fail({ details: { reason: 'terms/version-mismatch' } });
        } else {
          complete({ data: {
            ok: true, version: TERMS_ACCEPTANCE_VERSION,
            termsDocumentVersion: TERMS_DOCUMENT_VERSION, privacyNoticeVersion: PRIVACY_NOTICE_VERSION,
            acceptanceContext: 'initial', previousVersion: null, acceptedAtMs: 1000,
            signupAdultDeclarationRecorded: true,
          } });
        }
        await outcome;
        expect(patch).toHaveBeenCalledTimes(scenario === 'same-session' ? 1 : 0);
        expect(remove).toHaveBeenCalledTimes(scenario === 'same-session' ? 1 : 0);
      } finally {
        injector.destroy();
        await deleteApp(app);
      }
    }
  );
});
