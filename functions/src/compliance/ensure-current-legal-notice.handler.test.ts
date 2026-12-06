import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { TERMS_ACCEPTANCE_VERSION } from './platform-legal.constants';
import { ensureCurrentLegalNotice, resolveLegalAcceptanceState } from './ensure-current-legal-notice.handler';
import { db } from '../firebaseApp';

describe('legal update notice eligibility', () => {
  it('não notifica usuário novo sem aceite anterior', () => {
    assert.deepEqual(resolveLegalAcceptanceState(null), {
      current: false,
      hasPriorAcceptance: false,
      previousVersion: null,
    });

    assert.deepEqual(
      resolveLegalAcceptanceState({ accepted: false }),
      {
        current: false,
        hasPriorAcceptance: false,
        previousVersion: null,
      }
    );
  });

  it('notifica somente usuário com versão anterior aceita', () => {
    assert.deepEqual(
      resolveLegalAcceptanceState({
        accepted: true,
        version: 'v2',
        acknowledgedPrivacyNotice: true,
      }),
      {
        current: false,
        hasPriorAcceptance: true,
        previousVersion: 'v2',
      }
    );
  });

  it('não cria pendência quando a versão atual já foi aceita', () => {
    assert.deepEqual(
      resolveLegalAcceptanceState({
        accepted: true,
        version: TERMS_ACCEPTANCE_VERSION,
        termsDocumentVersion: '2026-09-29.1',
        privacyNoticeVersion: '2026-09-29.1',
        acknowledgedPrivacyNotice: true,
      }),
      {
        current: true,
        hasPriorAcceptance: true,
        previousVersion: TERMS_ACCEPTANCE_VERSION,
      }
    );
  });

  it('exige correção quando falta ciência da Política de Privacidade', () => {
    assert.deepEqual(
      resolveLegalAcceptanceState({
        accepted: true,
        version: TERMS_ACCEPTANCE_VERSION,
      }),
      {
        current: false,
        hasPriorAcceptance: true,
        previousVersion: TERMS_ACCEPTANCE_VERSION,
      }
    );
  });
});

describe('legal update notice transaction retry', () => {
  it('retorna somente o resultado da tentativa confirmada, inclusive após aceite concorrente', async () => {
    const pending = { accepted: true, version: 'v2' };
    const accepted = {
      accepted: true, version: TERMS_ACCEPTANCE_VERSION,
      termsDocumentVersion: '2026-09-29.1', privacyNoticeVersion: '2026-09-29.1',
      acknowledgedPrivacyNotice: true,
    };
    const original = db.runTransaction;
    const request = { auth: { uid: 'notice-retry-fixture' }, data: {} };
    for (const finalAttempt of [
      { terms: pending, noticeExists: true, required: true },
      { terms: accepted, noticeExists: false, required: false },
    ]) {
      let attemptedCreates = 0;
      let attemptedAuditWrites = 0;
      const transaction = (terms: object, noticeExists: boolean) => ({
        get: async (ref: { path: string }) => ref.path.startsWith('users/')
          ? { exists: true, data: () => ({ acceptedTerms: terms }) }
          : { exists: noticeExists },
        create: () => { attemptedCreates++; },
        set: () => { attemptedAuditWrites++; },
      });
      try {
        db.runTransaction = (async (callback: (tx: unknown) => Promise<unknown>) => {
          // Primeira tentativa descartada; apenas a segunda confirma.
          await callback(transaction(pending, false));
          return callback(transaction(finalAttempt.terms, finalAttempt.noticeExists));
        }) as typeof db.runTransaction;
        assert.deepEqual(await ensureCurrentLegalNotice.run(request as never), {
          required: finalAttempt.required, noticeCreated: false,
          version: TERMS_ACCEPTANCE_VERSION,
        });
        assert.equal(attemptedCreates, 1);
        assert.equal(attemptedAuditWrites, 1);
      } finally {
        db.runTransaction = original;
      }
    }
  });
});
