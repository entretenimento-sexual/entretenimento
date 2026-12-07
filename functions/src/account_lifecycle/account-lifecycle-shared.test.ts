import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { TERMS_ACCEPTANCE_VERSION } from '../compliance/platform-legal.constants';
import {
  MAX_LIFECYCLE_REASON_LENGTH,
  assertRecentAuthentication,
  buildPublicProfileSeed,
  canRestorePublicProfileProjection,
  isUserEligibleForPublicProjection,
  normalizeOptionalReason,
  normalizeRequiredReason,
  resolveDeletionRestoreStatus,
  resolveDeletionRestoreSuspensionSource,
  type UserDoc,
} from './_shared';
import { resolveNicknameNormalized } from '../public_index/nickname-key.policy';

function eligibleUser(overrides: Partial<UserDoc> = {}): UserDoc {
  return {
    emailVerified: true,
    profileCompleted: true,
    nickname: 'Pessoa Segura',
    acceptedTerms: {
      accepted: true,
      version: TERMS_ACCEPTANCE_VERSION,
      termsDocumentVersion: '2026-09-29.1',
      privacyNoticeVersion: '2026-09-29.1',
      acknowledgedPrivacyNotice: true,
    },
    initialAdultConsentRequired: true,
    adultConsent: { accepted: true, version: 'v1' },
    role: 'vip',
    ...overrides,
  };
}

describe('account lifecycle shared guards', () => {
  it('aceita autenticação recente', () => {
    const nowSeconds = Math.floor(Date.now() / 1_000);

    assert.doesNotThrow(() =>
      assertRecentAuthentication({ auth_time: nowSeconds - 30 })
    );
  });

  it('rejeita sessão antiga ou sem auth_time', () => {
    const nowSeconds = Math.floor(Date.now() / 1_000);

    assert.throws(() =>
      assertRecentAuthentication({ auth_time: nowSeconds - 601 })
    );
    assert.throws(() => assertRecentAuthentication({}));
  });

  it('normaliza espaços e caracteres de controle do motivo', () => {
    assert.equal(
      normalizeOptionalReason('  pausa\n\t pessoal  '),
      'pausa pessoal'
    );
  });

  it('rejeita motivo acima do limite', () => {
    assert.throws(() =>
      normalizeOptionalReason('a'.repeat(MAX_LIFECYCLE_REASON_LENGTH + 1))
    );
  });

  it('exige motivo nos fluxos administrativos', () => {
    assert.throws(() => normalizeRequiredReason('   '));
    assert.equal(
      normalizeRequiredReason('violação confirmada'),
      'violação confirmada'
    );
  });

  it('só restaura projeção pública com todas as evidências necessárias', () => {
    assert.equal(isUserEligibleForPublicProjection(eligibleUser()), true);
    for (const restricted of [
      { accountLocked: true },
      { interactionBlocked: true },
      { loginAllowed: false },
      { suspended: true },
      { accountStatus: 'moderation_suspended' },
    ] as const) {
      assert.equal(
        isUserEligibleForPublicProjection(eligibleUser(restricted)),
        false
      );
    }
    assert.equal(
      isUserEligibleForPublicProjection(
        eligibleUser({ emailVerified: false })
      ),
      false
    );
    assert.equal(
      isUserEligibleForPublicProjection(
        eligibleUser({ profileCompleted: false })
      ),
      false
    );
    assert.equal(
      isUserEligibleForPublicProjection(
        eligibleUser({ acceptedTerms: { accepted: false } })
      ),
      false
    );
    assert.equal(
      isUserEligibleForPublicProjection(
        eligibleUser({
          acceptedTerms: {
            accepted: true,
            version: 'v2',
            acknowledgedPrivacyNotice: true,
          },
        })
      ),
      false
    );
    assert.equal(
      isUserEligibleForPublicProjection(
        eligibleUser({
          acceptedTerms: {
            accepted: true,
            version: TERMS_ACCEPTANCE_VERSION,
            acknowledgedPrivacyNotice: false,
          },
        })
      ),
      false
    );
    assert.equal(
      isUserEligibleForPublicProjection(
        eligibleUser({ adultConsent: { accepted: false } })
      ),
      true
    );
  });

  it('não exige consentimento adulto histórico em projeção pública', () => {
    assert.equal(
      isUserEligibleForPublicProjection(
        eligibleUser({
          initialAdultConsentRequired: false,
          adultConsent: null,
        })
      ),
      true
    );
  });

  it('restaura a visibilidade anterior sem liberar restrições independentes', () => {
    const suspended = eligibleUser({
      accountStatus: 'self_suspended', suspended: true, publicVisibility: 'hidden', interactionBlocked: true,
    });
    assert.equal(canRestorePublicProfileProjection(suspended), true);
    for (const restricted of [
      { accountLocked: true },
      { loginAllowed: false },
      { ageReverificationRestrictedAt: 123 },
      { ageReverificationSuspensionCaseId: 'age-case' },
      { moderationAutomationHold: { active: true } },
    ]) {
      assert.equal(canRestorePublicProfileProjection({ ...suspended, ...restricted }), false);
    }
  });

  it('preserva suspensão anterior mesmo quando o status nominal está inconsistente', () => {
    assert.equal(resolveDeletionRestoreStatus({ accountStatus: 'active', suspended: true }),
      'moderation_suspended');
    assert.equal(resolveDeletionRestoreStatus({
      accountStatus: 'active', suspended: true, suspensionSource: 'self',
    }), 'self_suspended');
    assert.equal(resolveDeletionRestoreStatus({
      accountStatus: 'self_suspended', suspensionSource: 'moderator',
    }), 'moderation_suspended');
    assert.equal(resolveDeletionRestoreStatus({
      accountStatus: 'moderation_suspended', suspensionSource: 'self',
    }), 'moderation_suspended');
    assert.equal(resolveDeletionRestoreStatus({
      accountStatus: 'active', suspensionSource: 'automation',
    }), 'moderation_suspended');
    assert.equal(resolveDeletionRestoreStatus({ accountStatus: 'active', suspended: false }), 'active');
    assert.equal(resolveDeletionRestoreStatus({}), 'active');
  });

  it('normaliza a autoridade da suspensão restaurada sem converter moderação em autosuspensão', () => {
    assert.equal(resolveDeletionRestoreSuspensionSource('moderation_suspended', 'self'), 'moderator');
    assert.equal(resolveDeletionRestoreSuspensionSource('moderation_suspended', undefined), 'moderator');
    assert.equal(resolveDeletionRestoreSuspensionSource('moderation_suspended', 'automation'), 'automation');
    assert.equal(resolveDeletionRestoreSuspensionSource('self_suspended', 'self'), 'self');
    assert.equal(resolveDeletionRestoreSuspensionSource('active', null), null);
  });

  it('normaliza apelido para índice seguro', () => {
    assert.equal(
      resolveNicknameNormalized({ nickname: '  Pessoa Segura  ' }),
      'pessoa_segura'
    );
  });

  it('preserva a chave gravada e a pontuação de apelidos novos permitidos', () => {
    assert.equal(resolveNicknameNormalized({
      nickname: 'Nome Complemento', nicknameNormalized: 'nome',
    }), 'nome');
    assert.equal(resolveNicknameNormalized({ nickname: '  .Nome-  ' }), '.nome-');
  });

  it('republica a orientação na restauração somente com autorização explícita', () => {
    const user = eligibleUser({ orientation: 'bissexual' });
    assert.equal(buildPublicProfileSeed(user, 'user-1', 123).orientation, null);
    assert.equal(buildPublicProfileSeed({
      ...user, showOrientationPublicly: false,
    }, 'user-1', 123).orientation, null);
    assert.equal(buildPublicProfileSeed({
      ...user, showOrientationPublicly: true,
    }, 'user-1', 123).orientation, user.orientation);
    assert.equal(user.orientation, 'bissexual');
  });

  it('não projeta papel financeiro no perfil público', () => {
    const seed = buildPublicProfileSeed(
      eligibleUser({ role: 'vip' }),
      'user-1',
      123
    );

    assert.equal(seed.role, 'free');
    assert.equal(seed.nicknameNormalized, 'pessoa_segura');
  });
});
