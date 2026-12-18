import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildProfileVisitEvent,
  PROFILE_VISIT_DAY_MS,
  PROFILE_VISIT_MIN_INTERVAL_MS,
  qualifyProfileVisitEvent,
} from '../../discovery/profile-visit-event.policy';
import { PRIVATE_VISIT_HISTORY_MAX_AGE_MS } from '../../discovery/private-visit-history.policy';
import { type AuthorEvidence, summarizeProfileContribution } from './profile-contribution.policy';

const now = 20_000 * PROFILE_VISIT_DAY_MS + 12 * 3_600_000;
const owner = 'owner';
const sample: AuthorEvidence = {
  authorUid: owner, actorUid: 'other', eventId: 'rating', kind: 'photo-rating',
  occurredAtMs: now, publicAndEligible: true, alreadyCredited: false,
};
const summarize = (events: AuthorEvidence[] = [], visits: unknown[] = []) =>
  summarizeProfileContribution(owner, events, visits, now);
const visit = (uid: string, at = now) => buildProfileVisitEvent(uid, owner, at).event;

test('profile contribution keeps incoming visits separate and omits identities', () => {
  const first = visit('alice', now - PROFILE_VISIT_MIN_INTERVAL_MS);
  const updated = qualifyProfileVisitEvent(first, visit('alice'));
  assert.ok(updated);
  const result = summarize([], [updated, visit('alice', now - PROFILE_VISIT_DAY_MS), visit('bob')]);
  assert.deepEqual(result, {
    version: 1,
    mode: 'OBSERVE_ONLY',
    authorship: { photo: 0, video: 0, community: 0, contribution: 0 },
    visits: { uniqueVisitors: 2, qualifiedVisits: 4, returningVisitors: 1 },
  });
});

test('profile contribution ignores expired and future visits and honors legacy buckets', () => {
  const legacy = { ...visit('first'), lastVisitedAtMs: undefined, qualifiedVisitCount: undefined };
  const result = summarize([], [
    legacy, visit('old', now - PRIVATE_VISIT_HISTORY_MAX_AGE_MS), visit('future', now + 1),
  ]);
  assert.deepEqual(result.visits, { uniqueVisitors: 1, qualifiedVisits: 1, returningVisitors: 0 });
});

test('profile contribution rejects duplicate, self, outgoing and malformed visit buckets', () => {
  const bucket = visit('other');
  assert.throws(() => summarize([], [bucket, bucket]));
  assert.throws(() => summarize([], [{ ...bucket, visitorUid: owner }]));
  assert.throws(() => summarize([], [buildProfileVisitEvent(owner, 'other', now).event]));
  assert.throws(() => summarize([], [{ ...bucket, qualifiedVisitCount: 6 }]));
  assert.throws(() => summarize([], [{ viewsCount: 10 }]));
});

test('profile contribution caps distinct participants independently for each domain', () => {
  const events: AuthorEvidence[] = Array.from({ length: 8 }, (_, index) => ({
    ...sample, eventId: 'photo' + index, actorUid: 'visitor' + index,
  }));
  events.push({ ...sample, eventId: 'retention', kind: 'video-completion' });
  events.push({ ...sample, eventId: 'reply', kind: 'community-reply' });
  events.push({ ...sample, eventId: 'reply2', kind: 'community-reply', actorUid: 'another' });
  const result = summarize(events);
  assert.deepEqual(result.authorship, { photo: 1, video: 0.2, community: 0.4, contribution: (1 + 0.2 + 0.4) / 3 });
  assert.deepEqual(result.visits, summarize().visits);
  assert.deepEqual(summarize(events.reverse()), result);
});

test('profile contribution deduplicates repeats and rejects conflicting evidence across domains', () => {
  assert.deepEqual(summarize([sample, { ...sample }, { ...sample, eventId: 'other' }]), summarize([sample]));
  assert.throws(() => summarize([sample, { ...sample, kind: 'community-reply' }]));
  assert.throws(() => summarize([sample, { ...sample, publicAndEligible: false }]));
  assert.throws(() => summarize([{ ...sample, authorUid: 'another' }]));
  assert.throws(() => summarize([{ ...sample, kind: 'membership' } as unknown as AuthorEvidence]));
});

test('profile contribution excludes revoked, self, previously credited and out-of-window events', () => {
  for (const patch of [
    { actorUid: owner }, { publicAndEligible: false }, { alreadyCredited: true },
    { occurredAtMs: now + 1 }, { occurredAtMs: now - PRIVATE_VISIT_HISTORY_MAX_AGE_MS },
  ]) {
    assert.deepEqual(summarize([{ ...sample, ...patch }]), summarize());
  }
  assert.throws(() => summarizeProfileContribution('', [], [], now));
  assert.throws(() => summarizeProfileContribution(owner, [], [], NaN));
});
