import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizeFriendRequestIncarnation } from './friendship-command-receipt';

import {
  friendRequestCounterpartUid,
  assertPendingReadAdmissionVersion,
  PENDING_READ_CUTOVER_DRAIN_MS,
} from './get-pending-friend-requests.handler';

describe('pending friend requests backend-time boundary', () => {
  const request = {
    requesterUid: 'requester-1',
    targetUid: 'target-1',
  };

  it('resolve a contraparte correta conforme a direção', () => {
    assert.equal(
      friendRequestCounterpartUid(request, 'inbound'),
      'requester-1'
    );
    assert.equal(
      friendRequestCounterpartUid(request, 'outbound'),
      'target-1'
    );
  });

  it('falha fechado para UID inválido da contraparte', () => {
    assert.equal(
      friendRequestCounterpartUid(
        { requesterUid: 'bad/uid', targetUid: 'target-1' },
        'inbound'
      ),
      ''
    );
  });
});

describe('pending friend requests admission compatibility', () => {
  it('mantém documentos legados e versões explícitas quando não ativado', () => {
    for (const minimum of [undefined, '1']) {
      for (const version of [undefined, 1, 2]) {
        assert.doesNotThrow(() => assertPendingReadAdmissionVersion(version, minimum));
      }
    }
  });

  it('exige versão 2 somente quando configurada explicitamente', () => {
    for (const version of [undefined, 1]) {
      assert.throws(() => assertPendingReadAdmissionVersion(version, '2'), {
        code: 'failed-precondition',
        details: { reason: 'pending-read-admission-upgrade-required', minimumAdmissionVersion: 2 },
      });
    }
    assert.throws(() => assertPendingReadAdmissionVersion(2, '2'), {
      code: 'unavailable',
      details: { reason: 'pending-read-admission-draining' },
    });
    const drainedAt = 1_000_000;
    assert.doesNotThrow(() => assertPendingReadAdmissionVersion(
      2, '2', String(drainedAt), drainedAt + PENDING_READ_CUTOVER_DRAIN_MS));
    assert.throws(() => assertPendingReadAdmissionVersion(
      2, '2', String(drainedAt), drainedAt + PENDING_READ_CUTOVER_DRAIN_MS - 1), {
      code: 'unavailable',
      details: { reason: 'pending-read-admission-draining', retryAfterMs: 1 },
    });
    assert.throws(() => assertPendingReadAdmissionVersion(
      1, '2', String(drainedAt), drainedAt + PENDING_READ_CUTOVER_DRAIN_MS), {
      code: 'failed-precondition',
    });
  });

  it('rejeita atestados inválidos de encerramento das revisões legadas', () => {
    for (const value of ['', '0', '-1', '1e6', '1000001', '9007199254740993']) {
      assert.throws(() => assertPendingReadAdmissionVersion(2, '2', value, 1_000_000), {
        code: 'internal',
      });
    }
    // Compatibility mode remains operational; no cutover date is required.
    assert.doesNotThrow(() => assertPendingReadAdmissionVersion(1, '1', undefined, 1_000_000));
  });

  it('rejeita declarações inválidas sem assumir uma versão', () => {
    for (const version of [null, '2', 0, 3, {}, true]) {
      assert.throws(() => assertPendingReadAdmissionVersion(version, '1'), {
        code: 'invalid-argument',
      });
    }
  });

  it('falha fechado quando a configuração do servidor é inválida', () => {
    for (const minimum of ['', '0', '3', 'true']) {
      assert.throws(() => assertPendingReadAdmissionVersion(2, minimum), {
        code: 'internal',
      });
    }
  });
});


describe('immutable request incarnation projection', () => {
  it('preserves an exact canonical UUID without deriving identity from other fields', () => {
    const id = '6f35e159-8d5f-4a6f-a68e-c29e93de41ad';
    assert.equal(normalizeFriendRequestIncarnation(id), id);
    for (const invalid of [undefined, null, '', 123, 'requester_target', ' ' + id, id.toUpperCase()]) {
      assert.equal(normalizeFriendRequestIncarnation(invalid), null);
    }
  });
});
