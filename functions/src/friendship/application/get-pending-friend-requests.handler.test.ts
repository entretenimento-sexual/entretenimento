import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  friendRequestCounterpartUid,
  assertPendingReadAdmissionVersion,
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
    assert.doesNotThrow(() => assertPendingReadAdmissionVersion(2, '2'));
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
