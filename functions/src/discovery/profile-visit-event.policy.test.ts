import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assertSameProfileVisitEvent, buildProfileVisitEvent, PROFILE_VISIT_DAY_MS as day
} from './profile-visit-event.policy';
import { PRIVATE_VISIT_HISTORY_MAX_AGE_MS as retention } from './private-visit-history.policy';
const now = 20_000 * day + 1;

test('same directional pair and UTC day produce one canonical id', () => {
  assert.equal(buildProfileVisitEvent('a', 'b', now).id, buildProfileVisitEvent('a', 'b', now + 10_000).id);
});
test('inverse direction and different visitors/targets have different event identities', () => {
  const ids = [['a', 'b'], ['b', 'a'], ['c', 'b'], ['a', 'c']].map(([a,b]) => buildProfileVisitEvent(a,b,now).id);
  assert.equal(new Set(ids).size, 4);
});
test('new UTC day admits a new canonical event', () => {
  assert.notEqual(buildProfileVisitEvent('a','b',now).id, buildProfileVisitEvent('a','b',now + day).id);
});
test('no self visits, unsafe identities or invalid clocks', () => {
  for (const [a,b,t] of [
    ['a','a',now], ['a/b','b',now], ['a','b',0], ['a','b',NaN], ['a','b',Number.MAX_SAFE_INTEGER]
  ] as const) {
    assert.throws(() => buildProfileVisitEvent(a,b,t));
  }
});
test('retention is anchored to the first authorized visit, not repeated opens', () => {
  const first = buildProfileVisitEvent('a','b',now).event;
  assert.equal(first.expiresAtMs, now + retention);
  assert.doesNotThrow(() => assertSameProfileVisitEvent(first, buildProfileVisitEvent('a','b',now+100).event));
});
test('corrupt event identity or expiry fails closed', () => {
  const {event} = buildProfileVisitEvent('a','b',now);
  for (const stored of [
    null, {...event,targetUid:'c'}, {...event,visitorUid:'c'}, {...event,day:event.day+1},
    {...event,expiresAtMs:now}, {...event,visitedAtMs:NaN}
  ]) {
    assert.throws(() => assertSameProfileVisitEvent(stored,event));
  }
});

import { qualifyProfileVisitEvent, readProfileVisitEvent, summarizeProfileVisitReciprocity,
  PROFILE_VISIT_MIN_INTERVAL_MS as interval, PROFILE_VISIT_MAX_DAILY_COUNT as cap } from './profile-visit-event.policy';
const at = (t: number, a = 'a', b = 'b') => buildProfileVisitEvent(a, b, t).event;

test('new bucket starts at one qualified visit', () => {
  assert.deepEqual(qualifyProfileVisitEvent(null, at(now)), at(now));
});
test('rapid repeats do not mutate the daily event or postpone eligibility', () => {
  const first = at(now);
  assert.equal(qualifyProfileVisitEvent(first, at(now + interval - 1)), null);
  assert.equal(qualifyProfileVisitEvent(first, at(now + interval))?.qualifiedVisitCount, 2);
});
test('a qualified return preserves the original identity and expiry', () => {
  const first = at(now);
  const next = qualifyProfileVisitEvent(first, at(now + interval))!;
  assert.deepEqual(next, { ...first, lastVisitedAtMs: now + interval, qualifiedVisitCount: 2 });
});
test('daily qualification cap cannot be exceeded even with long intervals', () => {
  let current = at(now);
  for (let i = 1; i < cap; i++) current = qualifyProfileVisitEvent(current, at(now + interval * i))!;
  assert.equal(current.qualifiedVisitCount, cap);
  assert.equal(qualifyProfileVisitEvent(current, at(now + interval * cap)), null);
});
test('legacy event is exactly one visit and can qualify a new return', () => {
  const {lastVisitedAtMs, qualifiedVisitCount, ...legacy} = at(now);
  assert.equal(lastVisitedAtMs, now);
  assert.equal(qualifiedVisitCount, 1);
  assert.deepEqual(readProfileVisitEvent(legacy, at(now)), at(now));
  assert.equal(qualifyProfileVisitEvent(legacy, at(now + interval))?.qualifiedVisitCount, 2);
});
test('partial or impossible recurrence fields fail closed', () => {
  const first = at(now);
  for (const invalid of [{...first, lastVisitedAtMs: undefined}, {...first, qualifiedVisitCount: 0},
    {...first, qualifiedVisitCount: 2}, {...first, qualifiedVisitCount: cap + 1},
    {...first, lastVisitedAtMs: now + day}, {...first, lastVisitedAtMs: now - 1}]) {
    assert.throws(() => readProfileVisitEvent(invalid, first));
  }
});
test('UTC midnight does not bypass the minimum interval', () => {
  const boundary = (Math.floor(now/day)+1)*day;
  const previous = at(boundary - 60_000);
  assert.equal(qualifyProfileVisitEvent(null, at(boundary + 60_000), previous), null);
  assert.equal(qualifyProfileVisitEvent(null, at(boundary + interval), previous)?.qualifiedVisitCount, 1);
});
test('clock rollback cannot increment the event', () => {
  assert.equal(qualifyProfileVisitEvent(at(now + interval), at(now)), null);
});
test('direction summaries count days and returns independently, exclude expired and future buckets', () => {
  const first = at(now);
  const again = qualifyProfileVisitEvent(first, at(now + interval))!;
  const next = at(now + day);
  const reverse = at(now, 'b', 'a');
  const result = summarizeProfileVisitReciprocity(
    'a','b', [again,next,reverse,at(now-31*day),at(now+3*day)], now+2*day
  );
  assert.deepEqual(result.outgoing, {
    qualifiedVisitCount:3, distinctVisitDays:2, firstVisitedAtMs:now,lastVisitedAtMs:now+day
  });
  assert.equal(result.incoming.qualifiedVisitCount,1);
  assert.equal(result.reciprocal,true);
  assert.equal(result.recurringBothDirections,false);
  assert.equal(summarizeProfileVisitReciprocity(
    'a','b',[again,qualifyProfileVisitEvent(reverse,at(now+interval,'b','a'))!],now+day
  ).recurringBothDirections,true);
});
test('reciprocity cannot count foreign or duplicate buckets', () => {
  assert.throws(() => summarizeProfileVisitReciprocity('a','b',[at(now),at(now)],now+day));
  assert.throws(() => summarizeProfileVisitReciprocity('a','b',[at(now,'c','b')],now+day));
  assert.equal(summarizeProfileVisitReciprocity('a','b',[at(now)],now+day).reciprocal,false);
});
