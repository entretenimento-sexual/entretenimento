import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  normalizeProviderAgeAssertion,
  isCurrentProviderAdultAssertion,
  resolveProviderAssertionCanonicalStatus,
} from './age-verification-provider-assertion.policy';

const NOW = 1_800_000_000_000;
const HASH = 'a'.repeat(64);

describe('age-verification-provider-assertion.policy', () => {
  it('aceita somente assertion mínima e confiável', () => {
    const result = normalizeProviderAgeAssertion({
      assertionId: 'assertion-1',
      nowMs: NOW,
      raw: {
        uid: 'user-1',
        provider: 'trusted-provider',
        result: 'VERIFIED_ADULT',
        assuranceLevel: 'HIGH',
        verifiedAtMs: NOW - 1_000,
        expiresAtMs: NOW + 10_000,
        providerReferenceHash: HASH,
      },
    });

    assert.equal(result?.uid, 'user-1');
    assert.equal(result?.result, 'VERIFIED_ADULT');
  });

  it('rejeita payload sem referência pseudonimizada do provider', () => {
    const result = normalizeProviderAgeAssertion({
      assertionId: 'assertion-1',
      nowMs: NOW,
      raw: {
        uid: 'user-1',
        provider: 'trusted-provider',
        result: 'VERIFIED_ADULT',
        assuranceLevel: 'HIGH',
        verifiedAtMs: NOW - 1_000,
        expiresAtMs: null,
        providerReferenceHash: 'raw-id',
      },
    });

    assert.equal(result, null);
  });

  it('rejeita assertion com dado pessoal extra', () => {
    const result = normalizeProviderAgeAssertion({
      assertionId: 'assertion-1',
      nowMs: NOW,
      raw: {
        uid: 'user-1',
        provider: 'trusted-provider',
        result: 'VERIFIED_ADULT',
        assuranceLevel: 'HIGH',
        verifiedAtMs: NOW - 1_000,
        expiresAtMs: null,
        providerReferenceHash: HASH,
        birthDate: '1990-01-01',
      },
    });

    assert.equal(result, null);
  });

  it('transforma decisão conflitante em revisão obrigatória', () => {
    assert.equal(
      resolveProviderAssertionCanonicalStatus({
        currentStatus: 'VERIFIED_ADULT',
        assertionResult: 'DENIED_UNDERAGE',
      }),
      'REVIEW_REQUIRED'
    );
    assert.equal(
      resolveProviderAssertionCanonicalStatus({
        currentStatus: 'DENIED_UNDERAGE',
        assertionResult: 'VERIFIED_ADULT',
      }),
      'REVIEW_REQUIRED'
    );
  });

  it('não permite que resultado automático substitua revisão pendente', () => {
    for (const assertionResult of ['VERIFIED_ADULT', 'DENIED_UNDERAGE'] as const) {
      assert.equal(resolveProviderAssertionCanonicalStatus({
        currentStatus: 'REVIEW_REQUIRED',
        assertionResult,
      }), 'REVIEW_REQUIRED');
    }
  });

  it('rejeita prova adulta futura ou expirada no instante da decisão', () => {
    const raw = {
      uid: 'user-1',
      provider: 'trusted-provider',
      result: 'VERIFIED_ADULT',
      assuranceLevel: 'HIGH',
      verifiedAtMs: NOW - 1_000,
      expiresAtMs: NOW + 1_000,
      providerReferenceHash: HASH,
    };
    const assertion = normalizeProviderAgeAssertion({ assertionId: 'assertion-1', raw, nowMs: NOW });
    assert.ok(assertion);
    assert.equal(isCurrentProviderAdultAssertion(assertion, NOW), true);
    assert.equal(isCurrentProviderAdultAssertion(assertion, NOW + 1_000), false);
    assert.equal(isCurrentProviderAdultAssertion(assertion, NOW - 2_000), false);
    assert.equal(isCurrentProviderAdultAssertion({
      ...assertion, result: 'DENIED_UNDERAGE',
    }, NOW + 1_000), true);
  });
});
