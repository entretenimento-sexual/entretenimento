import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  PRIVATE_VISIT_HISTORY_MAX_AGE_MS as AGE,
  clearPrivateVisitHistory,
  readPrivateVisitHistory,
  recordPrivateVisit,
  type PrivateVisitHistory,
} from './private-visit-history.policy';
import {
  buildPrivateVisitHistoryDocument as build,
  isPrivateVisitHistoryDocumentNormalized as normalized,
} from './private-visit-history-retention.policy';

const now = AGE + 1000;
const owner = 'viewer';
const state: PrivateVisitHistory = { version: 1, generation: 7, entries: [
  { targetUid: 'recent', visitedAtMs: now },
  { targetUid: 'old', visitedAtMs: now - 100 },
] };

test('private visit retention: next expiry uses oldest visit', () => {
  assert.equal(build(state).nextExpiryAtMs, now - 100 + AGE);
});
test('private visit retention: removes only expired entries and reschedules', () => {
  const pruned = readPrivateVisitHistory(build(state), owner, now - 100 + AGE);
  assert.deepEqual(pruned.entries, [state.entries[0]]);
  assert.equal(build(pruned).nextExpiryAtMs, now + AGE);
  assert.equal(pruned.generation, 7);
});
test('private visit retention: all expired leaves no target and retains fence', () => {
  const pruned = readPrivateVisitHistory(build(state), owner, now + AGE);
  assert.deepEqual(build(pruned), { version: 1, generation: 7, entries: [], nextExpiryAtMs: null });
  assert.equal(recordPrivateVisit(pruned, owner, 'late', 6, now + AGE).applied, false);
});
test('private visit retention: clear advances generation and unschedules expiry', () => {
  const cleared = clearPrivateVisitHistory(build(state), owner, now);
  assert.deepEqual(build(cleared), { version: 1, generation: 8, entries: [], nextExpiryAtMs: null });
});
test('private visit retention: missing or stale schedule is repaired', () => {
  assert.equal(normalized(state, state), false);
  assert.equal(normalized({ ...build(state), nextExpiryAtMs: now }, state), false);
  assert.equal(normalized(build(state), state), true);
});
test('private visit retention: internal deadline is not returned by history reads', () => {
  assert.deepEqual(readPrivateVisitHistory(build(state), owner, now), state);
});
test('private visit retention: concurrent newer visit survives a fresh prune', () => {
  const cutoff = now - 100 + AGE;
  const newer = recordPrivateVisit(build(state), owner, 'old', 7, cutoff).history;
  const pruned = readPrivateVisitHistory(build(newer), owner, cutoff);
  assert.deepEqual(pruned.entries.map(entry => entry.targetUid), ['old', 'recent']);
  assert.equal(build(pruned).nextExpiryAtMs, now + AGE);
});
