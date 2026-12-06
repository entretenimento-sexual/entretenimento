import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Timestamp } from 'firebase-admin/firestore';
import { assertPlatformAccountAccessData } from './interaction-access.policy';
import { evaluateCanonicalOwnerLifecycle } from '../media/application/owner-lifecycle-exposure.policy';

import {
  buildAgeReviewRestrictionPatch,
  buildProviderAgeConflictRestrictionPatch,
  canOwnProviderAgeConflictRestriction,
  canRestoreProviderAgeConflictRestriction,
  buildProviderAgeConflictSecurityProof,
  matchesProviderAgeConflictSecurityProof,
  buildAgeReviewRestorePatch,
  resolveAgeReviewRestoration,
  buildConfirmedUnderageSuspensionPatch,
} from './account-age-review-lifecycle.policy';

describe('account age review lifecycle policy', () => {
  it('restringe a conta sem tocar em estado de Media', () => {
    assert.deepEqual(
      buildAgeReviewRestrictionPatch({ restrictedAt: 123 }),
      {
        publicVisibility: 'hidden',
        interactionBlocked: true,
        ageReverificationRestrictedAt: 123,
      }
    );
  });

  it('materializa conflito do provider sem sobrescrever bloqueios independentes', () => {
    const account = {
      accountStatus: 'active',
      profileCompleted: true,
      suspended: false,
      loginAllowed: true,
      interactionBlocked: false,
      publicVisibility: 'visible',
      acceptedTerms: {
        accepted: true, version: 'v3',
        termsDocumentVersion: '2026-09-29.1',
        privacyNoticeVersion: '2026-09-29.1',
        acknowledgedPrivacyNotice: true,
      },
    };
    assert.doesNotThrow(() => assertPlatformAccountAccessData(account));
    assert.equal(evaluateCanonicalOwnerLifecycle(account).allowed, true);
    const patch = buildProviderAgeConflictRestrictionPatch({
      restrictedAt: 200, previousRestrictedAt: null,
    });
    assert.throws(() => assertPlatformAccountAccessData({ ...account, ...patch }));
    assert.equal(evaluateCanonicalOwnerLifecycle({ ...account, ...patch }).allowed, false);
    const independent = {
      ...account,
      accountStatus: 'moderation_suspended',
      loginAllowed: false,
      accountLocked: true,
      ageReverificationRestrictedAt: 100,
      ageReverificationSuspensionCaseId: 'independent-case',
    };
    const restricted = {
      ...independent,
      ...buildProviderAgeConflictRestrictionPatch({
        restrictedAt: 200, previousRestrictedAt: independent.ageReverificationRestrictedAt,
      }),
    };
    assert.equal(restricted.accountStatus, 'moderation_suspended');
    assert.equal(restricted.loginAllowed, false);
    assert.equal(restricted.accountLocked, true);
    assert.equal(restricted.ageReverificationRestrictedAt, 100);
    assert.equal(restricted.ageReverificationSuspensionCaseId, 'independent-case');
  });

  it('requer prova positiva de propriedade e ausência de escrita posterior para restaurar conflito', () => {
    const active = {
      accountStatus: 'active', profileCompleted: true, publicVisibility: 'visible',
      interactionBlocked: false, loginAllowed: true,
    };
    assert.equal(canOwnProviderAgeConflictRestriction(active), true);
    for (const restriction of [
      { accountLocked: true }, { interactionBlocked: true }, { loginAllowed: false },
      { publicVisibility: 'hidden' }, { suspended: true }, { profileCompleted: false },
      { deletionRequestedAt: 123 }, { deletedAt: 123 },
      { ageReverificationRestrictedAt: 100 }, { ageReverificationSuspensionCaseId: 'other' },
      { moderationAutomationHold: { active: true } },
    ]) {
      assert.equal(canOwnProviderAgeConflictRestriction({ ...active, ...restriction }), false);
    }
    const proof = {
      ownsInitialRestriction: true, unchangedSinceRestriction: true,
      restrictedAt: 200, currentRestrictedAt: 200,
    };
    assert.equal(canRestoreProviderAgeConflictRestriction(proof), true);
    assert.equal(canRestoreProviderAgeConflictRestriction({ ...proof, unchangedSinceRestriction: false }), false);
    assert.equal(canRestoreProviderAgeConflictRestriction({ ...proof, ownsInitialRestriction: false }), false);
    assert.equal(canRestoreProviderAgeConflictRestriction({ ...proof, currentRestrictedAt: 201 }), false);
  });

  it('preserva propriedade após alterações comuns e detecta mudança de segurança mesmo com flags iguais', () => {
    const restricted = {
      accountStatus: 'active', profileCompleted: true,
      publicVisibility: 'hidden', interactionBlocked: true, loginAllowed: true,
      accountLocked: false, suspended: false, ageReverificationRestrictedAt: 200,
      statusUpdatedAt: 100, statusUpdatedBy: 'self',
      moderatedAt: new Timestamp(1, 2),
      moderationAutomationHold: { active: false, source: 'automation' },
    };
    const proof = buildProviderAgeConflictSecurityProof(restricted);
    assert.match(proof ?? '', /^v1:[a-f0-9]{64}$/);
    assert.equal(matchesProviderAgeConflictSecurityProof(proof, {
      ...restricted, descricao: 'nova descrição', billingUpdatedAt: 999,
      profileId: 'new-id', updatedAt: 999,
      moderationAutomationHold: { source: 'automation', active: false },
      moderatedAt: new Timestamp(1, 2),
    }), true);
    for (const mutation of [
      { accountLocked: true }, { loginAllowed: false },
      { statusUpdatedAt: 300 }, { statusUpdatedBy: 'moderator' },
      { moderatedAt: new Timestamp(1, 3) },
      { ageReverificationRestrictedAt: 201 },
      { ageReverification: { caseId: 'other', status: 'REQUIRED' } },
      { ageReverificationSuspensionCaseId: 'other' },
      { moderationAutomationHold: { active: true } },
      { deletionRequestedAt: 300 }, { suspendedAtMs: 300 },
      { accountStatus: 'moderation_suspended' },
      { publicVisibility: 'visible' }, { interactionBlocked: false },
    ]) {
      assert.equal(matchesProviderAgeConflictSecurityProof(proof, { ...restricted, ...mutation }), false);
    }
    assert.equal(matchesProviderAgeConflictSecurityProof(null, restricted), false);
    assert.equal(matchesProviderAgeConflictSecurityProof('v2:' + 'a'.repeat(64), restricted), false);
    assert.equal(buildProviderAgeConflictSecurityProof({ ...restricted, statusUpdatedAt: new Date() }), null);
  });

  it('restaura apenas a restrição da revalidação quando ela não é dona da suspensão', () => {
    assert.deepEqual(
      buildAgeReviewRestorePatch({
        reviewedAt: 456,
        reviewedBy: 'admin-1',
        ownsSuspension: false,
      }),
      {
        publicVisibility: 'visible',
        interactionBlocked: false,
        ageReverificationRestrictedAt: null,
      }
    );
  });

  it('restaura lifecycle completo quando a suspensão pertence à revalidação', () => {
    assert.deepEqual(
      buildAgeReviewRestorePatch({
        reviewedAt: 456,
        reviewedBy: 'admin-1',
        ownsSuspension: true,
      }),
      {
        publicVisibility: 'visible',
        interactionBlocked: false,
        ageReverificationRestrictedAt: null,
        accountStatus: 'active',
        suspended: false,
        suspensionReason: null,
        suspensionSource: null,
        suspensionEndsAt: null,
        suspendedAtMs: null,
        suspendedBy: null,
        statusUpdatedAt: 456,
        statusUpdatedBy: 'admin-1',
        ageReverificationSuspensionCaseId: null,
      }
    );
  });

  it('não restaura suspensão ou lock pertencente a outra autoridade', () => {
    const restricted = {
      accountStatus: 'active',
      suspended: false,
      publicVisibility: 'hidden',
      interactionBlocked: true,
      ageReverificationRestrictedAt: 100,
      loginAllowed: true,
      accountLocked: false,
    };
    assert.deepEqual(resolveAgeReviewRestoration({
      caseId: 'review-1', account: restricted,
    }), { canRestore: true, ownsSuspension: false });

    for (const independent of [
      { accountLocked: true },
      { loginAllowed: false },
      { moderationAutomationHold: { active: true } },
      { accountStatus: 'self_suspended', suspended: true },
      { accountStatus: 'moderation_suspended', suspended: true,
        suspensionSource: 'moderator', ageReverificationSuspensionCaseId: 'other-case' },
      { ageReverificationRestrictedAt: null },
      { publicVisibility: 'visible' },
      { interactionBlocked: false },
    ]) {
      assert.equal(resolveAgeReviewRestoration({
        caseId: 'review-1', account: { ...restricted, ...independent },
      }).canRestore, false);
    }
  });

  it('restaura suspensão etária somente quando o caso é seu proprietário', () => {
    const account = {
      accountStatus: 'moderation_suspended',
      suspended: true,
      suspensionSource: 'moderator',
      ageReverificationSuspensionCaseId: 'review-1',
      ageReverificationRestrictedAt: 100,
      publicVisibility: 'hidden',
      interactionBlocked: true,
      loginAllowed: true,
    };
    assert.deepEqual(resolveAgeReviewRestoration({
      caseId: 'review-1', account,
    }), { canRestore: true, ownsSuspension: true });
    assert.equal(resolveAgeReviewRestoration({
      caseId: 'review-2', account,
    }).canRestore, false);
  });

  it('prova que suspeita e confirmação de menoridade bloqueiam produtos via lifecycle', () => {
    const baseAccount = {
      accountStatus: 'active',
      profileCompleted: true,
      suspended: false,
      interactionBlocked: false,
      accountLocked: false,
      publicVisibility: 'visible',
      loginAllowed: true,
      acceptedTerms: {
        accepted: true, version: 'v3',
        termsDocumentVersion: '2026-09-29.1',
        privacyNoticeVersion: '2026-09-29.1',
        acknowledgedPrivacyNotice: true,
      },
      adultConsent: { accepted: true, version: 'v1' },
    };
    assert.doesNotThrow(() => assertPlatformAccountAccessData(baseAccount));
    assert.equal(evaluateCanonicalOwnerLifecycle(baseAccount).allowed, true);

    const pendingReview = {
      ...baseAccount,
      ...buildAgeReviewRestrictionPatch({ restrictedAt: 100 }),
    };
    assert.throws(() => assertPlatformAccountAccessData(pendingReview));
    assert.equal(evaluateCanonicalOwnerLifecycle(pendingReview).allowed, false);

    const confirmedUnderage = {
      ...baseAccount,
      ...buildConfirmedUnderageSuspensionPatch({
        reviewedAt: 200, reviewedBy: 'compliance-1',
        reason: 'evidência confiável', caseId: 'case-1',
      }),
    };
    assert.throws(() => assertPlatformAccountAccessData(confirmedUnderage));
    assert.equal(evaluateCanonicalOwnerLifecycle(confirmedUnderage).allowed, false);
  });

  it('suspende a conta quando menoridade é confirmada', () => {
    assert.deepEqual(
      buildConfirmedUnderageSuspensionPatch({
        reviewedAt: 789,
        reviewedBy: 'admin-2',
        reason: 'menoridade confirmada',
        caseId: 'case-1',
      }),
      {
        accountStatus: 'moderation_suspended',
        publicVisibility: 'hidden',
        interactionBlocked: true,
        loginAllowed: true,
        suspended: true,
        suspensionReason: 'menoridade confirmada',
        suspensionSource: 'moderator',
        suspendedAtMs: 789,
        suspendedBy: 'admin-2',
        ageReverificationSuspensionCaseId: 'case-1',
        statusUpdatedAt: 789,
        statusUpdatedBy: 'admin-2',
      }
    );
  });
});
