import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  canRecordPrivateVisitTarget,
  parsePrivateVisitHistoryRequest as parse,
  PRIVATE_VISIT_HISTORY_RATE_LIMIT,
} from './private-visit-history-callable.policy';

const owner = 'viewer';
const eligible = {
  canonicalOwnerAllowed: true,
  discoveryPurposeAllowed: true,
  publicCard: { uid: 'target' },
  targetUid: 'target',
  blockedByViewer: false,
  blockedByTarget: false,
};

test('private visit callable: get selects only the authenticated identity', () => {
  assert.deepEqual(parse('get', owner, {}), { operation: 'get', ownerUid: owner });
  assert.equal(parse('get', owner, { ownerUid: 'other' }), null);
  assert.equal(parse('get', '', {}), null);
});
test('private visit callable: record admits only target and generation', () => {
  const valid = { targetUid: 'target', expectedGeneration: 0 };
  assert.deepEqual(parse('record', owner, valid), { operation: 'record', ownerUid: owner, ...valid });
  for (const extra of [{ ownerUid: 'other' }, { visitedAtMs: 1 }, { entries: [] }]) {
    assert.equal(parse('record', owner, { ...valid, ...extra }), null);
  }
});
test('private visit callable: rejects malformed and own target identities', () => {
  for (const targetUid of [owner, '', 'a/b', ' target ', 2, null]) {
    assert.equal(parse('record', owner, { targetUid, expectedGeneration: 0 }), null);
  }
});
test('private visit callable: requires safe integer generation for mutations', () => {
  for (const expectedGeneration of [undefined, -1, 1.5, Infinity, '0', Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(parse('record', owner, { targetUid: 'target', expectedGeneration }), null);
    assert.equal(parse('clear', owner, { expectedGeneration }), null);
  }
});
test('private visit callable: clear rejects an unversioned or foreign request', () => {
  assert.deepEqual(parse('clear', owner, { expectedGeneration: 2 }),
    { operation: 'clear', ownerUid: owner, expectedGeneration: 2 });
  assert.equal(parse('clear', owner, {}), null);
  assert.equal(parse('clear', owner, { expectedGeneration: 2, ownerUid: 'other' }), null);
});
test('private visit callable: malformed payloads fail closed', () => {
  for (const raw of [[], 0, true, '']) assert.equal(parse('get', owner, raw), null);
});
test('private visit callable: target must have canonical lifecycle and social purpose', () => {
  assert.equal(canRecordPrivateVisitTarget(eligible), true);
  assert.equal(canRecordPrivateVisitTarget({ ...eligible, canonicalOwnerAllowed: false }), false);
  assert.equal(canRecordPrivateVisitTarget({ ...eligible, discoveryPurposeAllowed: false }), false);
});
test('private visit callable: missing, mismatched and hidden projections are denied', () => {
  for (const publicCard of [null, { uid: 'other' }, { uid: 'target', hideFromDiscovery: true },
    { uid: 'target', hideFromOnline: true }]) {
    assert.equal(canRecordPrivateVisitTarget({ ...eligible, publicCard }), false);
  }
});
test('private visit callable: bilateral blocks deny both directions', () => {
  assert.equal(canRecordPrivateVisitTarget({ ...eligible, blockedByViewer: true }), false);
  assert.equal(canRecordPrivateVisitTarget({ ...eligible, blockedByTarget: true }), false);
});
test('private visit callable: bounded common quota', () => {
  assert.equal(PRIVATE_VISIT_HISTORY_RATE_LIMIT.burstMax, 20);
  assert.equal(PRIVATE_VISIT_HISTORY_RATE_LIMIT.sustainedMax, 100);
  assert.equal(PRIVATE_VISIT_HISTORY_RATE_LIMIT.burstWindowMs, 60000);
  assert.equal(PRIVATE_VISIT_HISTORY_RATE_LIMIT.sustainedWindowMs, 600000);
});
