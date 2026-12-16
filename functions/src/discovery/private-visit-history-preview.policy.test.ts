import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  bindPrivateVisitHistoryCaller, parsePrivateVisitHistoryRequest
} from './private-visit-history-callable.policy';

test('binds a request to the authenticated caller and strips only expectedUid', () => {
  const payload = bindPrivateVisitHistoryCaller('viewer', {
    expectedUid: 'viewer', targetUid: 'target', expectedGeneration: 3
  });
  assert.deepEqual(parsePrivateVisitHistoryRequest('record', 'viewer', payload), {
    operation: 'record', ownerUid: 'viewer', targetUid: 'target', expectedGeneration: 3,
  });
});
test('rejects a request that arrives with another authentication identity', () => {
  assert.equal(bindPrivateVisitHistoryCaller('other', { expectedUid: 'viewer', expectedGeneration: 0 }), null);
});
test('requires explicit session binding even for a read', () => {
  for (const raw of [null, {}, [], 'viewer', { expectedUid: 3 }]) {
    assert.equal(bindPrivateVisitHistoryCaller('viewer', raw), null);
  }
  assert.equal(bindPrivateVisitHistoryCaller(undefined, { expectedUid: 'viewer' }), null);
  assert.deepEqual(bindPrivateVisitHistoryCaller('viewer', { expectedUid: 'viewer' }), {});
});
test('cannot introduce a foreign owner or additional fields after binding', () => {
  const payload = bindPrivateVisitHistoryCaller('viewer', { expectedUid: 'viewer', ownerUid: 'other' });
  assert.equal(parsePrivateVisitHistoryRequest('get', 'viewer', payload), null);
});
