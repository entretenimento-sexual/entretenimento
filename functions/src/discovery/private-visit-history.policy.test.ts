import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  PRIVATE_VISIT_HISTORY_MAX_AGE_MS as AGE,
  PRIVATE_VISIT_HISTORY_MAX_ENTRIES as LIMIT,
  clearPrivateVisitHistory,
  readPrivateVisitHistory,
  recordPrivateVisit,
  type PrivateVisitHistory,
} from './private-visit-history.policy';

const now = AGE + 100_000;
const owner = 'viewer';
const empty: PrivateVisitHistory = { version: 1, generation: 0, entries: [] };

test('private visits: absent document has an empty generation-zero history', () => {
  assert.deepEqual(readPrivateVisitHistory(null, owner, now), empty);
});

test('private visits: retains entries beyond the recommendation window of 24 hours', () => {
  const stored = recordPrivateVisit(null, owner, 'target', 0, now - 2 * 86400000).history;
  assert.deepEqual(readPrivateVisitHistory(stored, owner, now).entries, stored.entries);
});

test('private visits: expires at 30 days, discards future and invalid entries', () => {
  const history = readPrivateVisitHistory({ ...empty, entries: [
    { targetUid: 'expired', visitedAtMs: now - AGE },
    { targetUid: 'valid', visitedAtMs: now - AGE + 1 },
    { targetUid: 'future', visitedAtMs: now + 1 },
    { targetUid: 'bad/uid', visitedAtMs: now },
    { targetUid: owner, visitedAtMs: now },
    { targetUid: 'bad-time', visitedAtMs: '123' }, null,
  ] }, owner, now);
  assert.deepEqual(history.entries.map(e => e.targetUid), ['valid']);
});

test('private visits: deduplication and chronology survive deserialization', () => {
  const history = readPrivateVisitHistory({ ...empty, entries: [
    { targetUid: 'a', visitedAtMs: now - 10 },
    { targetUid: 'b', visitedAtMs: now - 5 },
    { targetUid: 'a', visitedAtMs: now },
  ] }, owner, now);
  assert.deepEqual(history.entries.map(e => e.targetUid), ['a', 'b']);
});

test('private visits: revisit moves to the front without duplicate', () => {
  const a = recordPrivateVisit(null, owner, 'a', 0, now - 2).history;
  const b = recordPrivateVisit(a, owner, 'b', 0, now - 1).history;
  const c = recordPrivateVisit(b, owner, 'a', 0, now).history;
  assert.deepEqual(c.entries, [{ targetUid: 'a', visitedAtMs: now }, { targetUid: 'b', visitedAtMs: now - 1 }]);
});

test('private visits: caps both writes and persisted reads to fifty newest targets', () => {
  let state = empty;
  for (let i = 0; i <= LIMIT; i++) {
    state = recordPrivateVisit(state, owner, `target-${i}`, 0, now + i).history;
  }
  assert.equal(state.entries.length, LIMIT);
  assert.equal(state.entries[0].targetUid, `target-${LIMIT}`);
  assert.equal(state.entries.some(e => e.targetUid === 'target-0'), false);
  const oversized = { ...state, entries: [...state.entries, { targetUid: 'older', visitedAtMs: now - 1 }] };
  assert.deepEqual(readPrivateVisitHistory(oversized, owner, now + LIMIT), state);
});

test('private visits: clearing keeps only a fence and rejects delayed writes', () => {
  const saved = recordPrivateVisit(null, owner, 'a', 0, now).history;
  const cleared = clearPrivateVisitHistory(saved, owner, now + 1);
  assert.deepEqual(cleared, { version: 1, generation: 1, entries: [] });
  assert.deepEqual(recordPrivateVisit(cleared, owner, 'late', 0, now + 2), { history: cleared, applied: false });
  assert.equal(recordPrivateVisit(cleared, owner, 'fresh', 1, now + 2).applied, true);
});

test('private visits: clear of an absent document also invalidates generation zero', () => {
  const cleared = clearPrivateVisitHistory(null, owner, now);
  assert.equal(recordPrivateVisit(cleared, owner, 'late', 0, now).applied, false);
});

test('private visits: sequential transaction retries merge writes in the same generation', () => {
  const a = recordPrivateVisit(null, owner, 'a', 0, now).history;
  const b = recordPrivateVisit(a, owner, 'b', 0, now + 1).history;
  assert.deepEqual(b.entries.map(e => e.targetUid), ['b', 'a']);
  assert.equal(b.generation, 0);
});

test('private visits: rejects invalid context, target and corrupt generation', () => {
  assert.throws(() => recordPrivateVisit(null, owner, owner, 0, now));
  assert.throws(() => recordPrivateVisit(null, owner, 'bad/uid', 0, now));
  assert.throws(() => recordPrivateVisit(null, owner, 'a', -1, now));
  assert.throws(() => readPrivateVisitHistory(null, 'bad/owner', now));
  assert.throws(() => readPrivateVisitHistory(null, owner, Number.NaN));
  assert.throws(() => readPrivateVisitHistory({ ...empty, generation: -1 }, owner, now));
  assert.throws(() => clearPrivateVisitHistory({ ...empty, generation: Number.MAX_SAFE_INTEGER }, owner, now));
});
