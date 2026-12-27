import assert from 'node:assert/strict';
import test from 'node:test';
import { authorRatingPoints, authorRatingUnits, calculateAuthorRatingCredit } from './author-rating-credit.policy';
import { buildCommunityDiscoveryRanking } from '../community/community-ranking.policy';
import { bestCurrentCredit, incrementalCredit, now, owner, responseEvidence, thread } from './author-evidence.test';
import {
  type AuthorEvidence, mediaAllocation, PARTICIPANTS_PER_DOMAIN, summarizeAuthorship, validUid,
} from './author-credit.policy';
import { buildMediaEngagementScore } from '../media/media-engagement-score';
import {
  buildCommunityDiscoveryRankingCandidateV3, communityActivityShadow,
} from '../community/community-ranking-candidate-v3.policy';
import {
  type ActivityEvidence, prepareMediaPage, foldMediaPage, mediaSignalSnapshot, projectMediaSignals,
} from '../media/media-signal-relevance.shadow';
import { calculatePublicProfileEngagementScore, profileActivityShadow } from './profile-engagement-score';
import {
  buildProfileVisitEvent,
  PROFILE_VISIT_DAY_MS,
  PROFILE_VISIT_MIN_INTERVAL_MS,
  qualifyProfileVisitEvent,
  summarizeProfileVisitReciprocity,
} from '../../discovery/profile-visit-event.policy';
import { PRIVATE_VISIT_HISTORY_MAX_AGE_MS } from '../../discovery/private-visit-history.policy';

function summarizeIncomingVisits(ownerUid: string, buckets: readonly unknown[], nowMs: number) {
  const byVisitor = new Map<string, unknown[]>();
  for (const bucket of buckets) {
    const entry = bucket as { visitorUid?: unknown; targetUid?: unknown } | null;
    if (!entry || entry.targetUid !== ownerUid || !validUid(entry.visitorUid) || entry.visitorUid === ownerUid) {
      throw new Error('Invalid incoming profile visit.');
    }
    const group = byVisitor.get(entry.visitorUid) ?? [];
    group.push(bucket);
    byVisitor.set(entry.visitorUid, group);
  }

  let uniqueVisitors = 0;
  let qualifiedVisits = 0;
  let returningVisitors = 0;
  for (const [visitorUid, group] of byVisitor) {
    const { incoming } = summarizeProfileVisitReciprocity(ownerUid, visitorUid, group, nowMs);
    if (!incoming.qualifiedVisitCount) continue;
    uniqueVisitors++;
    qualifiedVisits += incoming.qualifiedVisitCount;
    if (incoming.qualifiedVisitCount > 1) returningVisitors++;
  }
  return { uniqueVisitors, qualifiedVisits, returningVisitors };
}

/** Recompute from scratch. No identifiers, ranking writes or visit bonus in the result. */
function summarizeProfileContribution(
  ownerUid: string,
  events: readonly AuthorEvidence[],
  visitBuckets: readonly unknown[],
  nowMs: number,
  creditedSources: ReadonlySet<string> = new Set()
) {
  if (!validUid(ownerUid) || !Number.isSafeInteger(nowMs) || nowMs <= 0 ||
      !Number.isSafeInteger(nowMs + PRIVATE_VISIT_HISTORY_MAX_AGE_MS)) {
    throw new Error('Invalid profile contribution context.');
  }
  return {
    version: 1 as const,
    mode: 'OBSERVE_ONLY' as const,
    authorship: summarizeAuthorship(ownerUid, events, nowMs, creditedSources),
    visits: summarizeIncomingVisits(ownerUid, visitBuckets, nowMs),
  };
}

const sample: AuthorEvidence = {
  authorUid: owner, actorUid: 'other',
  eventId: 'public_profiles/owner/public_photos/a/ratings/other', kind: 'photo-rating',
  occurredAtMs: now, publicAndEligible: true,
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
    ...sample, eventId: 'public_profiles/owner/public_photos/a/ratings/visitor' + index, actorUid: 'visitor' + index,
  }));
  events.push({ ...sample, eventId: 'video-completion/owner/movie/other', kind: 'video-completion' });
  events.push({ ...sample, eventId: 'community_feed_posts/g/items/reply', kind: 'community-reply' });
  events.push({
    ...sample, eventId: 'community_feed_posts/g/items/reply2', kind: 'community-reply', actorUid: 'another',
  });
  const result = summarize(events);
  assert.deepEqual(result.authorship, { photo: 1, video: 0.2, community: 0.4, contribution: (1 + 0.2 + 0.4) / 3 });
  assert.deepEqual(result.visits, summarize().visits);
  assert.deepEqual(summarize(events.reverse()), result);
});

test('profile contribution deduplicates repeats and rejects conflicting evidence across domains', () => {
  const second = { ...sample, eventId: sample.eventId.replace('/a/', '/b/') };
  assert.deepEqual(summarize([sample, { ...sample }, second]), summarize([sample]));
  assert.throws(() => summarize([sample, { ...sample, kind: 'community-reply' }]));
  assert.throws(() => summarize([sample, { ...sample, publicAndEligible: false }]));
  assert.throws(() => summarize([{ ...sample, authorUid: 'another' }]));
  assert.throws(() => summarize([{ ...sample, kind: 'membership' } as unknown as AuthorEvidence]));
});

test('profile contribution excludes revoked, self and out-of-window events', () => {
  for (const patch of [
    { actorUid: owner, eventId: sample.eventId.replace('/other', '/owner') }, { publicAndEligible: false },
    { occurredAtMs: now + 1 }, { occurredAtMs: now - PRIVATE_VISIT_HISTORY_MAX_AGE_MS },
  ]) {
    assert.deepEqual(summarize([{ ...sample, ...patch }]), summarize());
  }
  assert.throws(() => summarizeProfileContribution('', [], [], now));
  assert.throws(() => summarizeProfileContribution(owner, [], [], NaN));
});

test('photo reactions already affect profile engagement and are not independent author ratings', () => {
  const photo = { reactionsCount: 0, commentsCount: 0 };
  const profile = {
    mediaCount: 1, photosCount: 1, videosCount: 0, viewsCount: 0,
    uniqueViewersCount: 0, reactionsCount: 0,
  };
  const liked = { ...photo, reactionsCount: 1 };
  assert.ok(buildMediaEngagementScore(liked).engagementScore > buildMediaEngagementScore(photo).engagementScore);
  assert.equal(calculatePublicProfileEngagementScore(profile), 2);
  assert.equal(calculatePublicProfileEngagementScore({ ...profile, reactionsCount: liked.reactionsCount }), 4);
  assert.throws(() => summarize([{ ...sample, kind: 'photo-like' } as unknown as AuthorEvidence]));
});

test('R2.8 historical profile and media engagement isolate direct signals', () => {
  const base = {
    mediaCount: 2, photosCount: 1, videosCount: 1, viewsCount: 0, uniqueViewersCount: 0,
    reactionsCount: 0, commentsCount: 0, ratingsCount: 0, ratingAverage: 0,
  };
  for (const [label, change, profile, media] of [
    ['inventory', {}, 6, 0],
    ['reaction', { reactionsCount: 1 }, 8, 20],
    ['comment', { commentsCount: 1 }, 6, 29],
    ['rating', { ratingsCount: 1, ratingAverage: 5 }, 6, 25],
    ['first view', { viewsCount: 1, uniqueViewersCount: 1 }, 10, 0],
    ['repeat view', { viewsCount: 2, uniqueViewersCount: 1 }, 12, 0],
    ['combined', { reactionsCount: 1, commentsCount: 1, ratingsCount: 1, ratingAverage: 5 }, 8, 41],
  ] as const) {
    const input = { ...base, ...change };
    assert.equal(calculatePublicProfileEngagementScore(input), profile, label);
    assert.equal(buildMediaEngagementScore(input).engagementScore, media, label);
  }
});

test('photo totals and legacy rating aggregates cannot identify an independent participant', () => {
  const aggregates = { ratingsCount: 5, ratingAverage: 5, commentsCount: 2, reactionsCount: 3 };
  assert.throws(() => summarize([aggregates as unknown as AuthorEvidence]));
  assert.throws(() => summarize([{ uid: 'other', createdAt: now } as unknown as AuthorEvidence]));
  assert.deepEqual(summarizeAuthorship(owner, [sample], now, new Set([sample.eventId])), summarize().authorship);
});

function communitySignal(...rows: ReturnType<typeof thread>[]) {
  return summarize(rows.flatMap(row => responseEvidence(row, owner, now))).authorship.community;
}

test('community recognition follows the direct recipient across four reply paths', () => {
  for (const kind of ['post', 'comment', 'citation', 'nested'] as const) {
    const row = thread(kind);
    if (kind === 'citation' || kind === 'nested') row.post.actorUid = 'someoneElse';
    assert.equal(communitySignal(row), 0.2);
    row.post.actorUid = kind === 'post' || kind === 'comment' ? 'someoneElse' : owner;
    row.parent.actorUid = 'anotherMember';
    assert.equal(communitySignal(row), 0);
  }
});

test('community rank, founding, membership and moderation do not confer personal credit', () => {
  const row = thread('comment');
  row.community.ownerUid = owner;
  row.post.actorUid = 'anotherMember';
  const rank = () => buildCommunityDiscoveryRanking({ rawCommunity: row.community, now }).discoveryScore;
  const baseline = rank();
  row.community.metrics = { memberCount: 250, postCount: 500, mediaCount: 100 };
  assert.ok(rank() > baseline);
  assert.equal(communitySignal(row), 0);
  row.post.actorUid = owner;
  assert.equal(communitySignal(row), 0.2);
  row.reply.moderationState = 'removed';
  assert.equal(communitySignal(row), 0);
  row.reply.moderationState = 'active';
  assert.equal(communitySignal(row), 0.2);
});

test('community recognition deduplicates people across items, paths and groups', () => {
  const repeated = Array.from({ length: 100 }, (_, i) => thread('post', 'peer', 'group' + i));
  assert.equal(communitySignal(...repeated, thread('comment'), thread('nested')), 0.2);
  const independent = Array.from({ length: 5 }, (_, i) => thread('comment', 'peer' + i, 'group' + i));
  assert.equal(communitySignal(...independent), 1);
  assert.equal(communitySignal(...independent, ...repeated), 1);
  const response = thread('comment');
  assert.equal(communitySignal(response, response), 0.2);
  assert.throws(() => communitySignal(response, thread('comment', 'different')), /Conflicting/);
  assert.equal(communitySignal(thread('comment', owner)), 0);
});

test('community recognition is revoked on privacy, account, block and publication changes', () => {
  const row = thread('post');
  for (const patch of [
    { community: { ...row.community, visibility: 'members_only' } },
    { community: { ...row.community, moderation: { state: 'removed' } } },
    { community: { ...row.community, status: 'paused' } },
    { community: { ...row.community, source: { type: 'venue' } } },
    { authorMember: { ...row.authorMember, profileVisibility: 'hidden' } },
    { actorMember: { ...row.actorMember, profileVisibilityPolicyVersion: 2 } },
    { actorMember: { ...row.actorMember, status: 'removed' } },
    { post: { ...row.post, status: 'deleted' } },
    { projection: { ...row.projection, audience: 'members_only' } },
    { answer: { ...row.answer, audience: 'members_only' } },
    { answerProjection: { ...row.answerProjection, moderationState: 'removed' } },
    { answer: { ...row.answer, replyToPostId: 'other' } },
    { accountsEligible: false }, { blocked: true },
  ]) assert.equal(communitySignal({ ...row, ...patch }), 0);
  assert.equal(communitySignal(row), 0.2);
});

test('community responses require current, consistent parents and a valid time window', () => {
  const nested = thread('nested');
  nested.reply.commentId = 'wrong';
  assert.equal(communitySignal(nested), 0);
  const citation = thread('citation');
  citation.parent.status = 'deleted';
  assert.equal(communitySignal(citation), 0);
  const row = thread('comment');
  row.reply.postId = 'other';
  assert.equal(communitySignal(row), 0);
  row.reply.postId = row.post.postId;
  row.reply.createdAt = now + 1;
  assert.equal(communitySignal(row), 0);
  row.post.publishedAt = row.projection.publishedAt = now - PRIVATE_VISIT_HISTORY_MAX_AGE_MS - 1;
  row.reply.createdAt = now - PRIVATE_VISIT_HISTORY_MAX_AGE_MS;
  assert.equal(communitySignal(row), 0);
  row.reply.createdAt++;
  assert.equal(communitySignal(row), 0.2);
});

test('R1.6.2 rejects projection aliases, aggregate counters and cross-domain relabeling even in isolation', () => {
  const [reply] = responseEvidence(thread('post', sample.actorUid), owner, now);
  for (const event of [
    { ...reply, eventId: reply.eventId.replace('community_feed_posts', 'community_public_feed') },
    { ...reply, eventId: reply.eventId + '/metrics/postCount' },
    { ...reply, kind: 'photo-rating' as const },
    { ...sample, kind: 'video-completion' as const },
    { ...sample, eventId: sample.eventId.replace('/ratings/', '/likes/') },
    { ...sample, actorUid: 'different' },
  ]) assert.throws(() => summarize([event]), /Invalid author evidence/);
});

test('R1.6.2 independent actions by one person survive credit in another domain', () => {
  const [reply] = responseEvidence(thread('post', sample.actorUid), owner, now);
  const [comment] = responseEvidence(thread('comment', sample.actorUid), owner, now);
  const video = { ...sample, kind: 'video-completion' as const, eventId: 'video-completion/owner/movie/other' };
  const events = [sample, video, reply, comment];
  const prior = new Set([reply.eventId, sample.eventId]);
  const result = summarizeProfileContribution(owner, events, [visit(sample.actorUid)], now, prior);
  assert.deepEqual(result.authorship, { photo: 0, video: 0.2, community: 0, contribution: 0.2 / 3 });
  assert.equal(result.visits.qualifiedVisits, 1);
  assert.deepEqual(summarizeAuthorship(owner, events.reverse(), now, prior), result.authorship);
  const all = new Set(events.map(e => e.eventId));
  assert.deepEqual(summarizeAuthorship(owner, events, now, all), summarize().authorship);
  const revoked = { ...reply, publicAndEligible: false };
  assert.equal(summarizeAuthorship(owner, [revoked, comment], now, prior).community, 0.2);
});

test('R1.6.2 already represented participants consume the same cap across groups', () => {
  const events = Array.from({ length: 6 }, (_, i) =>
    responseEvidence(thread('post', 'peer' + i, 'group' + i), owner, now)[0]);
  const prior = new Set(events.slice(0, 4).map(e => e.eventId));
  assert.equal(summarizeAuthorship(owner, events, now, prior).community, 0.2);
  prior.add(events[4].eventId);
  assert.equal(summarizeAuthorship(owner, events, now, prior).community, 0);
});

// R1.6.3 OBSERVE_ONLY. R1.4.21 mixed scenario in all. Keep rating points
// separate from video completions and do not add a second photo signal.
function audienceInputs(photos: string[], videos: string[], replies: string[]) {
  const ratings = new Map<string, Map<string, number>>();
  function rate(uid: string, key: string) {
    const items = ratings.get(uid) ?? new Map<string, number>();
    items.set(key, 5);
    ratings.set(uid, items);
  }
  photos.forEach(uid => rate(uid, 'photo/a'));
  videos.forEach(uid => rate(uid, 'video/b'));
  const events = replies.flatMap((uid, i) =>
    responseEvidence(thread('comment', uid, 'group' + i), owner, now));
  return { ratings, events };
}

function simulateAudience(photos: string[], videos: string[], replies: string[]) {
  const { ratings, events } = audienceInputs(photos, videos, replies);
  const media = calculateAuthorRatingCredit(ratings);
  const community = 0.84 * summarize(events).authorship.community;
  return {
    people: new Set([...ratings.keys(), ...events.map(e => e.actorUid)]).size,
    media, community, additional: Math.round((media + community) * 1000) / 1000,
  };
}

test('R1.6.3 identical action counts can conceal concentrated audiences', () => {
  const group = (prefix: string) => Array.from({ length: 5 }, (_, i) => prefix + i);
  const a = group('a');
  const b = group('b');
  const c = group('c');
  assert.deepEqual(simulateAudience(a, a, a), { people: 5, media: 0.56, community: 0.84, additional: 1.4 });
  assert.deepEqual(simulateAudience(a, a, b), { people: 10, media: 0.56, community: 0.84, additional: 1.4 });
  assert.deepEqual(simulateAudience(a, b, a), { people: 10, media: 0.84, community: 0.84, additional: 1.68 });
  assert.deepEqual(simulateAudience(a, b, c), { people: 15, media: 0.84, community: 0.84, additional: 1.68 });
  assert.deepEqual(simulateAudience(a, [], []), { people: 5, media: 0.42, community: 0, additional: 0.42 });
  assert.deepEqual(simulateAudience([], a, []), simulateAudience(a, [], []));
  assert.equal(simulateAudience([], [], a).additional, 0.84);
});

test('R1.6.3 repetition does not simulate new people, independent actions still accumulate', () => {
  const one = ['peer'];
  const repeated = Array.from({ length: 100 }, () => 'peer');
  const single = simulateAudience(one, one, one);
  assert.equal(single.additional, 0.321);
  assert.deepEqual(simulateAudience(repeated, repeated, repeated), single);
  assert.equal(simulateAudience(['a', 'b'], ['c', 'd'], ['e']).additional, 0.648);
  assert.equal(simulateAudience([], [], []).additional, 0);
});

test('R1.6.3 profile controls isolate publishing volume from audience and authorship', () => {
  const engagement = (photosCount: number, videosCount: number) =>
    calculatePublicProfileEngagementScore({
      mediaCount: photosCount + videosCount, photosCount, videosCount,
      viewsCount: 0, uniqueViewersCount: 0, reactionsCount: 0,
    });
  assert.deepEqual([engagement(0, 0), engagement(1, 1), engagement(6, 3)], [0, 6, 24]);
});

// R1.6.4 OBSERVE_ONLY. The two axes are independent. Each synthetic voter
// already has one media budget across both types. Only the shared variant
// divides that budget with an eligible community response by the same UID.
function compareCommunityCurves(photos: string[], videos: string[], replies: string[]) {
  const { ratings, events } = audienceInputs(photos, videos, replies);
  const actors = new Set(events.map(event => event.actorUid));
  const people = new Set([...ratings.keys(), ...actors]);
  const round = (value: number) => Math.round(value * 1000) / 1000;

  function scenario(shared: boolean) {
    let photo = 0;
    let video = 0;
    let community = 0;
    for (const uid of people) {
      const items = ratings.get(uid);
      const units = items ? authorRatingUnits(items) : { photos: 0, videos: 0 };
      const reply = Number(actors.has(uid));
      const divisor = shared ? Math.max(1, units.photos + units.videos + reply) : 1;
      photo += units.photos / divisor;
      video += units.videos / divisor;
      community += reply / divisor;
    }
    const media = authorRatingPoints(photo, video);
    // Reuse the single-domain media curve as a sensitivity control.
    const gradual = authorRatingPoints(community, 0);
    const linear = 0.84 * Math.min(1, community / PARTICIPANTS_PER_DOMAIN);
    return { linear: round(media + linear), gradual: round(media + gradual) };
  }

  const separate = scenario(false);
  assert.equal(separate.linear, simulateAudience(photos, videos, replies).additional);
  return { separate, shared: scenario(true) };
}

test('R1.6.4 gradual community credit keeps growing past five independent participants', () => {
  for (const [size, linear, gradual] of [
    [0, 0, 0], [1, 0.168, 0.14], [5, 0.84, 0.42], [10, 0.84, 0.56], [100, 0.84, 0.8],
  ]) {
    const actors = Array.from({ length: size }, (_, i) => 'peer' + i);
    const result = compareCommunityCurves([], [], actors);
    assert.deepEqual(result.separate, { linear, gradual });
    assert.deepEqual(result.shared, result.separate);
    assert.equal(result.separate.gradual, simulateAudience(actors, [], []).media);
  }
});

test('R1.6.4 same fifteen actions isolate curve and shared budget effects', () => {
  const group = (prefix: string) => Array.from({ length: 5 }, (_, i) => prefix + i);
  const a = group('a');
  const b = group('b');
  const c = group('c');
  const mixed = [...a.slice(0, 3), ...c.slice(3)];
  for (const [videos, replies, linear, gradual, sharedLinear, sharedGradual] of [
    [a, a, 1.4, 0.98, 0.756, 0.616],
    [a, b, 1.4, 0.98, 1.4, 0.98],
    [b, a, 1.68, 1.26, 1.12, 0.98],
    [b, mixed, 1.68, 1.26, 1.354, 1.112],
    [b, c, 1.68, 1.26, 1.68, 1.26],
  ] as const) {
    const result = compareCommunityCurves(a, videos, replies);
    assert.deepEqual(result, {
      separate: { linear, gradual },
      shared: { linear: sharedLinear, gradual: sharedGradual },
    });
    assert.deepEqual(compareCommunityCurves(a, videos, [...replies].reverse()), result);
  }
});

test('R1.6.4 one recurring participant cannot manufacture audience breadth', () => {
  const one = ['peer'];
  const repeated = Array.from({ length: 100 }, () => 'peer');
  const single = compareCommunityCurves(one, one, one);
  assert.deepEqual(single, {
    separate: { linear: 0.321, gradual: 0.293 },
    shared: { linear: 0.164, gradual: 0.156 },
  });
  assert.deepEqual(compareCommunityCurves(repeated, repeated, repeated), single);
  const split = compareCommunityCurves(['a', 'b'], ['c', 'd'], ['e']);
  assert.deepEqual(split.separate, { linear: 0.648, gradual: 0.62 });
  assert.deepEqual(split.shared, split.separate);
});

test('R1.6.4 proportional sharing can lower total credit after an additional valid reply', () => {
  const respondents = ['a', 'b', 'c', 'd', 'e'];
  const before = compareCommunityCurves(['voter'], [], respondents);
  const after = compareCommunityCurves(['voter'], [], [...respondents, 'voter']);
  assert.deepEqual(before.shared, { linear: 0.98, gradual: 0.56 });
  assert.deepEqual(after.shared, { linear: 0.916, gradual: 0.516 });
  assert.deepEqual(after.separate, { linear: 0.98, gradual: 0.598 });
  assert.ok(after.shared.gradual < before.shared.gradual);
  assert.ok(after.separate.gradual > before.separate.gradual);
});

test('R1.6.5 a new reply preserves the previous allocation even near saturation', () => {
  const peers = ['a', 'b', 'c', 'd', 'e'];
  const before = audienceInputs(['voter'], [], peers);
  const after = audienceInputs(['voter'], [], [...peers, 'voter']);
  assert.equal(bestCurrentCredit(before), 0.56);
  assert.equal(bestCurrentCredit(after), 0.56);
  assert.equal(bestCurrentCredit(audienceInputs(['voter'], [], ['voter'])), 0.152);
  assert.equal(bestCurrentCredit(audienceInputs(peers, peers, peers)), 0.63);
  assert.equal(bestCurrentCredit(audienceInputs(peers, peers, ['f', 'g', 'h', 'i', 'j'])), 0.98);
  assert.equal(bestCurrentCredit(audienceInputs(peers, ['f', 'g', 'h', 'i', 'j'], peers)), 0.98);
  assert.equal(bestCurrentCredit(audienceInputs(peers, ['f', 'g', 'h', 'i', 'j'], ['k', 'l', 'm', 'n', 'o'])), 1.26);
});

test('R1.6.5 every pair of ratings preserves credit on reply, including absent and conflicting votes', () => {
  for (let photo = 0; photo <= 5; photo++) {
    for (let video = 0; video <= 5; video++) {
      for (const size of [0, 5, 20]) {
        const peers = Array.from({ length: size }, (_, i) => 'peer' + i);
        const input = audienceInputs([], [], peers);
        const votes = new Map<string, number>();
        if (photo) votes.set('photo/a', photo);
        if (video) votes.set('video/b', video);
        input.ratings.set('voter', votes);
        const before = bestCurrentCredit(input);
        const [reply] = responseEvidence(thread('post', 'voter'), owner, now);
        input.events.push(reply);
        const after = bestCurrentCredit(input);
        assert.ok(after >= before);
        input.events.push(reply);
        assert.equal(bestCurrentCredit(input), after);
        input.events = input.events.filter(event => event.actorUid !== 'voter');
        assert.equal(bestCurrentCredit(input), before);
      }
    }
  }
});

test('R1.6.5 snapshot order, blocks and revocations never retain a stale maximum', () => {
  const input = audienceInputs(['a', 'b'], ['a', 'c'], ['a', 'b', 'c']);
  const initial = bestCurrentCredit(input);
  assert.equal(bestCurrentCredit({
    ratings: new Map([...input.ratings].reverse().map(([uid, items]) => [uid, new Map([...items].reverse())])),
    events: [...input.events].reverse(),
  }), initial);
  assert.equal(bestCurrentCredit(input, new Set(['a'])), bestCurrentCredit(audienceInputs(['b'], ['c'], ['b', 'c'])));
  assert.equal(bestCurrentCredit(input, new Set(['a', 'b', 'c'])), 0);
  assert.equal(bestCurrentCredit(input), initial);
  const single = audienceInputs(['a'], ['a'], ['a']);
  assert.equal(bestCurrentCredit(single), 0.156);
  const [event] = single.events;
  for (const patch of [
    { publicAndEligible: false }, { occurredAtMs: now - PRIVATE_VISIT_HISTORY_MAX_AGE_MS },
  ]) {
    assert.equal(bestCurrentCredit({ ...single, events: [{ ...event, ...patch }] }), 0.153);
  }
  single.ratings.get('a')?.set('video/b', 1);
  assert.equal(bestCurrentCredit(single), 0.14);
  single.events = [];
  assert.equal(bestCurrentCredit(single), 0);
  single.ratings.get('a')?.delete('video/b');
  assert.equal(bestCurrentCredit(single), 0.14);
});

test('R1.6.5 media-only control isolates redistribution when a voter adds another maximum rating', () => {
  const peers = ['a', 'b', 'c', 'd', 'e'];
  const before = audienceInputs(peers, ['voter'], []);
  const after = audienceInputs([...peers, 'voter'], ['voter'], []);
  assert.equal(bestCurrentCredit(before), 0.56);
  assert.equal(bestCurrentCredit(after), 0.516);
  assert.equal(bestCurrentCredit(after), calculateAuthorRatingCredit(after.ratings));
});

const flexibleCredit = (input: ReturnType<typeof audienceInputs>, blocked = new Set<string>()) =>
  bestCurrentCredit(input, blocked, true);

test('R1.6.6 a maximum rating preserves the scarce domain in both directions', () => {
  const peers = ['a', 'b', 'c', 'd', 'e'];
  const both = [...peers, 'voter'];
  for (const input of [audienceInputs(both, ['voter'], []), audienceInputs(['voter'], both, [])]) {
    assert.equal(bestCurrentCredit(input), 0.516);
    assert.equal(flexibleCredit(input), 0.56);
    assert.equal(flexibleCredit(input, new Set(['voter'])), 0.42);
    assert.equal(flexibleCredit(input), 0.56);
  }
  const single = audienceInputs(['voter'], ['voter'], []);
  assert.equal(flexibleCredit(single), 0.153);
  single.ratings.get('voter')?.delete('photo/a');
  assert.equal(flexibleCredit(single), 0.14);
  single.ratings.clear();
  assert.equal(flexibleCredit(single), 0);
});

test('R1.6.6 maximum additions preserve credit across mixed ratings, audience skew and community overlap', () => {
  const peers = ['a', 'b', 'c', 'd', 'e'];
  let checked = 0;
  for (let photo = 0; photo <= 5; photo++) {
    for (let video = 0; video <= 5; video++) {
      for (const key of ['photo/new', 'video/new']) {
        for (const skew of ['photo', 'video', 'neither']) {
          for (const replies of [[], ['voter', 'other']]) {
            const input = audienceInputs(skew === 'photo' ? peers : [], skew === 'video' ? peers : [], replies);
            const votes = new Map<string, number>();
            if (photo) votes.set('photo/a', photo);
            if (video) votes.set('video/b', video);
            input.ratings.set('voter', votes);
            const before = flexibleCredit(input);
            votes.set(key, 5);
            const after = flexibleCredit(input);
            assert.ok(after >= before, JSON.stringify({ photo, video, key, skew, replies, before, after }));
            assert.ok(after >= bestCurrentCredit(input));
            assert.equal(flexibleCredit({
              ratings: new Map([...input.ratings].reverse().map(([uid, items]) =>
                [uid, new Map([...items].reverse())])),
              events: [...input.events].reverse(),
            }), after);
            votes.delete(key);
            assert.equal(flexibleCredit(input), before);
            checked++;
          }
        }
      }
    }
  }
  assert.equal(checked, 432);
});

test('R1.6.6 domain bounds retain opposing and neutral opinions without creating support', () => {
  const input = audienceInputs(['voter'], ['voter'], []);
  const votes = input.ratings.get('voter');
  assert.ok(votes);
  votes.set('video/b', 4);
  assert.deepEqual(mediaAllocation(votes, true), { photos: 0.25, videos: 0, movable: 0.5 });
  votes.set('video/b', 3);
  assert.deepEqual(mediaAllocation(votes, true), { photos: 0.5, videos: 0, movable: 0 });
  assert.equal(flexibleCredit(input), authorRatingPoints(0.5, 0));
  votes.set('video/b', 1);
  assert.equal(flexibleCredit(input), 0);
  votes.delete('video/b');
  assert.equal(flexibleCredit(input), 0.14);
  votes.set('photo/another', 1);
  assert.equal(flexibleCredit(input), 0);
  votes.set('photo/another', 6);
  assert.throws(() => flexibleCredit(input), /Invalid rating/);
});

test('R1.6.7 replacing an affected voter matches full credit after every eligibility transition', () => {
  const state = incrementalCredit();
  const input = audienceInputs([], [], []);
  const blocked = new Set<string>();
  const sync = (uid: string) => {
    const items = input.ratings.get(uid) ?? new Map<string, number>();
    const replies = input.events.filter(event => event.actorUid === uid);
    const expected = flexibleCredit(input, blocked);
    assert.equal(state.refresh(uid, items, replies, blocked.has(uid)), expected);
    assert.equal(state.refresh(uid, items, replies, blocked.has(uid)), expected);
  };
  for (const uid of ['a', 'b', 'c', 'd', 'e']) {
    input.ratings.set(uid, new Map([['photo/a', 5]]));
    sync(uid);
  }
  const votes = new Map([['video/a', 5]]);
  input.ratings.set('voter', votes);
  sync('voter');
  votes.set('photo/a', 5);
  sync('voter');
  assert.equal(state.score(), 0.56);
  const [reply] = responseEvidence(thread('post', 'voter'), owner, now);
  input.events.push(reply);
  sync('voter');
  votes.set('video/a', 1);
  sync('voter');
  blocked.add('voter');
  sync('voter');
  assert.equal(state.score(), 0.42);
  votes.delete('video/a');
  sync('voter');
  blocked.clear();
  sync('voter');
  input.events = [{ ...reply, publicAndEligible: false }];
  sync('voter');
  input.events = [{ ...reply, occurredAtMs: now - PRIVATE_VISIT_HISTORY_MAX_AGE_MS }];
  sync('voter');
  input.ratings.delete('voter');
  sync('voter');
  input.events = [reply];
  sync('voter');
  input.events = [];
  sync('voter');
  for (const uid of [...input.ratings.keys()].reverse()) {
    input.ratings.delete(uid);
    sync(uid);
  }
  assert.equal(state.score(), 0);
  assert.equal(state.size(), 0);
});

test('R1.6.7 fractional edits reconcile in different orders without carrying old scores', () => {
  const input = audienceInputs([], [], ['peer0', 'peer1', 'peer2']);
  const state = incrementalCredit();
  const peers = Array.from({ length: 17 }, (_, i) => 'peer' + i);
  const sync = (uid: string) => state.refresh(uid, input.ratings.get(uid) ?? new Map<string, number>(),
    input.events.filter(event => event.actorUid === uid));
  for (const event of input.events) sync(event.actorUid);
  assert.equal(state.score(), flexibleCredit(input), 'initial community snapshot');
  for (let step = 0; step < 1024; step++) {
    const uid = peers[(step * 7) % peers.length];
    const count = step % 9;
    const items = new Map<string, number>();
    for (let i = 0; i < count; i++) {
      const domain = i < step % (count + 1) ? 'photo/' : 'video/';
      items.set(domain + i, (step + 3 * i) % 7 === 0 ? 1 : 4 + (step + i) % 2);
    }
    input.ratings.set(uid, items);
    assert.equal(sync(uid), flexibleCredit(input), 'update ' + step);
  }
  const expected = flexibleCredit(input);
  // Delayed notifications read current items, not the old event payload.
  for (const uid of peers.reverse()) assert.equal(sync(uid), expected);
  input.events = [];
  input.ratings.clear();
  for (const uid of peers) sync(uid);
  assert.equal(state.score(), 0);
  assert.equal(state.size(), 0);
});

test('R1.6.7 malformed updates fail atomically and leave the last valid contribution intact', () => {
  const state = incrementalCredit();
  const items = new Map([['photo/a', 5]]);
  const initial = state.refresh('peer', items, []);
  const other = responseEvidence(thread('post', 'other'), owner, now);
  assert.throws(() => state.refresh('peer', items, other), /Invalid snapshot/);
  assert.throws(() => state.refresh('peer', new Map([['video/a', 6]]), []), /Invalid rating/);
  const invalid = new Map(Array.from({ length: 9 }, (_, i) => ['photo/' + i, i === 8 ? 6 : 5] as const));
  assert.throws(() => state.refresh('peer', invalid, []), /Invalid rating/);
  assert.equal(state.score(), initial);
  assert.equal(state.size(), 1);
});

test('R1.6.23 a ninth photo preserves a single contribution and its community overlap', () => {
  const state = incrementalCredit();
  const events = responseEvidence(thread('post', 'peer'), owner, now);
  const items = new Map<string, number>();
  for (let i = 0; i < 9; i++) {
    items.set('photo/' + i, 5);
    assert.equal(state.refresh('peer', items, events), 0.152);
    assert.equal(state.size(), 1);
  }
  assert.equal(state.refresh('peer', items, events, true), 0);
  assert.equal(state.size(), 0);
  assert.equal(state.refresh('peer', items, events), 0.152);
  for (const key of items.keys()) items.set(key, 1);
  assert.equal(state.refresh('peer', items, events), 0.14);
  assert.equal(state.refresh('peer', items, []), 0);
  assert.equal(state.size(), 0);
});

test('R1.6.23 mixed means beyond the cache agree with full calculation after restoration', () => {
  const items = new Map<string, number>();
  const events = responseEvidence(thread('comment', 'peer'), owner, now);
  let state = incrementalCredit();
  for (let i = 0; i < 257; i++) {
    items.set((i % 3 ? 'photo/' : 'video/') + i, i % 7 === 0 ? 1 : i % 5 === 0 ? 4 : 5);
    const expected = bestCurrentCredit({ ratings: new Map([['peer', items]]), events }, new Set(), true);
    assert.equal(state.refresh('peer', items, events), expected, 'size ' + items.size);
    const { summary, fixed } = state.snapshot('peer');
    state = incrementalCredit({ uid: 'peer', summary, previous: fixed });
    assert.equal(state.score(), expected);
  }
});

test('R1.6.7 one replacement in a large audience only supplies the affected voter', () => {
  const state = incrementalCredit();
  const input = audienceInputs([], [], []);
  for (let index = 0; index < 2048; index++) {
    const uid = 'peer' + index;
    const items = new Map([['photo/a', 5]]);
    input.ratings.set(uid, items);
    state.refresh(uid, items, []);
  }
  assert.equal(state.size(), 2048);
  const before = flexibleCredit(input);
  assert.equal(state.score(), before);
  const changed = new Map([['video/a', 5]]);
  input.ratings.set('peer7', changed);
  const after = state.refresh('peer7', changed, []);
  assert.equal(after, flexibleCredit(input));
  assert.ok(after > before);
  assert.equal(state.size(), 2048);
});

test('R1.6.9 grouped scores match exhaustive choices across mixed audiences', () => {
  for (let run = 0; run < 32; run++) {
    const peers = Array.from({ length: 8 }, (_, i) => 'voter' + i);
    const state = incrementalCredit();
    const input = audienceInputs([], [], []);
    for (const [index, uid] of peers.entries()) {
      const items = new Map<string, number>();
      const kind = (run + index * 3) % 5;
      if (kind !== 1) items.set('photo/a', 5);
      if (kind !== 0) items.set('video/a', kind === 3 ? 4 : 5);
      if (kind === 4) items.set('photo/b', 2 + run % 4);
      const events = responseEvidence(thread('comment', uid, 'group' + index), owner, now);
      input.ratings.set(uid, items);
      input.events.push(...events);
      assert.equal(state.refresh(uid, items, events), flexibleCredit(input), 'run ' + run + ' voter ' + index);
    }
    const initial = state.score();
    for (const uid of peers.reverse()) {
      const events = input.events.filter(event => event.actorUid === uid);
      const votes = input.ratings.get(uid);
      assert.ok(votes);
      assert.equal(state.refresh(uid, votes, events, true), flexibleCredit(input, new Set([uid])));
      assert.equal(state.refresh(uid, votes, events), initial);
    }
  }
});

test('R1.6.9 thousands of overlapping voters share a single group and retain the optimal split', () => {
  const state = incrementalCredit();
  const votes = new Map([['photo/a', 5], ['video/b', 5]]);
  const count = 2048;
  for (let i = 0; i < count; i++) {
    const uid = 'voter' + i;
    const events = responseEvidence(thread('comment', uid, 'group' + i), owner, now);
    state.refresh(uid, votes, events);
  }
  // For identical flexible participants the optimum is a one-dimensional scan.
  let expected = 0;
  for (let k = 0; k <= count * 2; k++) {
    expected = Math.max(expected, authorRatingPoints(k / 4, k / 4) + authorRatingPoints(count - k / 2, 0));
  }
  assert.equal(state.score(), Math.round(expected * 1000) / 1000);
  assert.equal(state.size(), count);
  const { summary, fixed } = state.snapshot('voter0');
  assert.equal(summary.shared.length, 1);
  assert.equal(summary.shared[0].count, count);
  assert.equal(JSON.stringify(summary).includes('voter'), false);
  const restored = incrementalCredit({ summary, uid: 'voter0', previous: fixed });
  restored.refresh('voter0', votes, [], true);
  assert.equal(restored.snapshot('voter0').summary.shared[0].count, count - 1);
  assert.equal(summary.shared[0].count, count);
});

test('R1.6.9 balancing two equally sized groups reaches the relaxed upper bound', () => {
  const state = incrementalCredit();
  for (let i = 0; i < 600; i++) {
    const uid = 'peer' + i;
    const items = new Map([[i % 2 ? 'photo/a' : 'video/a', 5]]);
    state.refresh(uid, items, responseEvidence(thread('post', uid), owner, now));
  }
  assert.equal(state.snapshot('peer0').summary.shared.length, 2);
  let upper = 0;
  for (let k = 0; k <= 1200; k++) {
    upper = Math.max(upper, authorRatingPoints(k / 4, k / 4) + authorRatingPoints(600 - k / 2, 0));
  }
  assert.equal(state.score(), Math.round(upper * 1000) / 1000);
});

test('R1.6.11 keep exact search when neither ordering proves the upper bound', () => {
  const input = audienceInputs(['a'], ['a', 'b'], ['a', 'b']);
  input.ratings.get('a')?.set('video/b', 4);
  const state = incrementalCredit();
  for (const [uid, items] of input.ratings) {
    state.replace(uid, items, input.events.filter(event => event.actorUid === uid));
  }
  let transitions = 0;
  const score = state.score(steps => { transitions = steps; });
  assert.ok(transitions > 0);
  assert.equal(score, flexibleCredit(input));
  assert.equal(score, 0.28);
});

test('R1.6.11 asymmetric caps preserve the exhaustive optimum with fixed and shared participants', () => {
  for (const scarce of ['photo', 'video']) {
    const common = scarce === 'photo' ? 'video' : 'photo';
    for (let run = 0; run < 64; run++) {
      const peers = Array.from({ length: run % 8 + 1 }, (_, i) => 'peer' + i);
      const input = audienceInputs([], [], [...peers, 'communityOnly']);
      const state = incrementalCredit();
      const fixed = new Map([[common + '/fixed', 5]]);
      input.ratings.set('fixed', fixed);
      state.replace('fixed', fixed, []);
      state.replace('communityOnly', new Map(), input.events.filter(event => event.actorUid === 'communityOnly'));
      for (const [i, uid] of peers.entries()) {
        const items = new Map([[common + '/a', 4 + (run + i) % 2]]);
        if (i % 3 === 0) items.set(scarce + '/b', 1 + (run + i) % 5);
        if (i % 4 === 1) items.set(common + '/c', 3 + (run + i) % 3);
        input.ratings.set(uid, items);
        state.replace(uid, items, input.events.filter(event => event.actorUid === uid));
      }
      assert.equal(state.score(), flexibleCredit(input), scarce + ' ' + run);
    }
  }
});

test('R1.6.29 media corrections keep community and author credit separate across overlapping audiences', () => {
  const photo = 'photo/a';
  const video = 'video/b';
  const media = new Map<string, 'photo' | 'video'>([[photo, 'photo'], [video, 'video']]);
  const state = incrementalCredit();
  const peers = ['shared', 'videoOnly', 'communityOnly'];
  function observe(includePhoto: boolean, includeReplies: boolean) {
    const replies = includeReplies ? ['shared', 'communityOnly'] : [];
    const input = audienceInputs(includePhoto ? ['shared'] : [], ['shared', 'videoOnly'], replies);
    const activity: ActivityEvidence[] = [];
    const engagement = [];
    for (const [target, kind] of media) {
      const scope = { target, kind, owner, assetVersion: 1, after: 0, through: now };
      const votes: ActivityEvidence[] = [];
      for (const actor of peers) {
        const value = input.ratings.get(actor)?.get(target);
        if (value === undefined) continue;
        const row = { id: actor, actor, target, createdAt: now, eligible: true };
        votes.push({ ...row, kind: 'rating', value });
        activity.push({ ...row, kind: 'view' }, { ...row, kind: 'like' });
      }
      const page = prepareMediaPage(scope, votes, null, true);
      const rebuilt = foldMediaPage(scope, page.pulses, null, true).state;
      assert.deepEqual(rebuilt, mediaSignalSnapshot(scope, votes, [], now));
      engagement.push(projectMediaSignals(rebuilt, { qualityScore: 70, safetyScore: 100 }, now).engagementScore);
    }
    for (const uid of peers) {
      state.replace(uid, input.ratings.get(uid) ?? new Map(), input.events.filter(e => e.actorUid === uid));
    }
    assert.equal(state.score(), flexibleCredit(input));
    const profile = profileActivityShadow(owner, media, activity, now);
    assert.equal(profile, calculatePublicProfileEngagementScore({
      photosCount: 1, videosCount: 1, mediaCount: 2, viewsCount: activity.length / 2,
      uniqueViewersCount: 2, reactionsCount: activity.length / 2,
    }));
    const collective = communityActivityShadow('group', owner, replies.map(actor => ({
      actor, id: actor, kind: 'interaction' as const, eligible: true, target: 'group', createdAt: now,
    })), now);
    return { engagement, profile, collective, credit: state.score() };
  }
  const start = observe(true, true);
  const corrected = observe(false, true);
  assert.equal(corrected.engagement[0], 0);
  assert.equal(corrected.engagement[1], start.engagement[1]);
  assert.ok(corrected.profile < start.profile);
  assert.equal(corrected.collective, start.collective);
  const withdrawn = observe(false, false);
  assert.ok(withdrawn.credit < corrected.credit && withdrawn.collective < corrected.collective);
  assert.deepEqual(withdrawn.engagement, corrected.engagement);
  assert.equal(withdrawn.profile, corrected.profile);
  assert.deepEqual(observe(true, true), start);
  console.log('[SCORING-R1.6.29] integrated', JSON.stringify({ start, corrected, withdrawn }));
});

test('R1.6.30 follows a stalled burst, a challenger and a revival across the four domains', () => {
  const photo = { owner, target: 'photo/a', kind: 'photo' } as const;
  const video = { owner, target: 'video/b', kind: 'video' } as const;
  const quality = { qualityScore: 80, safetyScore: 100 };
  const day = (days: number) => now + days * PROFILE_VISIT_DAY_MS;
  const comments = (count: number, createdAt: number) => Array.from({ length: count }, (_, i) => ({
    target: photo.target, actor: 'actor' + i, id: createdAt + '-' + i, createdAt, eligible: true,
  }));
  const old = mediaSignalSnapshot(photo, [], comments(100000, now), now);
  const unaged = buildMediaEngagementScore({
    currentBreakdown: quality, reactionsCount: 0, commentsCount: 100000,
  });
  const fresh = mediaSignalSnapshot(photo, [], comments(20, day(90)), day(90));
  const revived = mediaSignalSnapshot(photo, [], [...comments(100000, now), ...comments(40, day(90))], day(90));
  const plays: ActivityEvidence[] = comments(500, now).flatMap(row => [
    { ...row, target: video.target, kind: 'view' as const },
    { ...row, target: video.target, kind: 'retention' as const, value: 9000 },
    { ...row, target: video.target, kind: 'like' as const },
  ]);
  const movie = mediaSignalSnapshot(video, plays, [], now);
  const inventory = new Map([[photo.target, photo.kind], [video.target, video.kind]] as const);
  const community = {
    ...thread('comment').community, updatedAt: now, createdAt: day(-60),
    lifecycle: { lastMeaningfulActivityAt: now },
    metrics: { memberCount: 250, postCount: 500, mediaCount: 100 },
  };
  const seed = buildCommunityDiscoveryRankingCandidateV3({
    rawCommunity: { ...community, metrics: { memberCount: 250, postCount: 0, mediaCount: 0 } }, now: day(-1),
  });
  const peak = buildCommunityDiscoveryRankingCandidateV3({
    rawCommunity: community, rawDiscovery: { rankingCandidate: seed }, now,
  });
  const rows = [0, 30, 90, 180].map(days => {
    const time = day(days);
    const group = { rawCommunity: community, rawDiscovery: { rankingCandidate: peak }, now: time };
    return {
      days, photo: projectMediaSignals(old, quality, time).score,
      video: projectMediaSignals(movie, quality, time).score,
      profileEngagement: profileActivityShadow(owner, inventory, plays, time),
      v2: buildCommunityDiscoveryRanking(group).discoveryScore,
      v3: buildCommunityDiscoveryRankingCandidateV3(group).discoveryScore,
    };
  });
  const challenger = projectMediaSignals(fresh, quality, day(90)).score;
  const comeback = projectMediaSignals(revived, quality, day(90)).score;
  assert.equal(rows[0].photo, unaged.score);
  assert.ok(unaged.score > challenger && challenger > rows[2].photo && comeback > challenger);
  assert.ok(rows[0].video > rows[2].video && rows[0].profileEngagement > rows[2].profileEngagement);
  assert.ok(rows[0].v2 > rows[2].v2 && rows[0].v3 > rows[2].v3);
  assert.equal(rows[3].profileEngagement, 6);
  const blocked = { rawCommunity: { ...community, moderation: { state: 'removed' } }, now };
  assert.equal(buildCommunityDiscoveryRanking(blocked).discoveryScore, 0);
  assert.equal(buildCommunityDiscoveryRankingCandidateV3(blocked).discoveryScore, 0);
  for (const state of [old, movie]) {
    assert.equal(projectMediaSignals(state, { ...quality, safetyScore: null }, now).score, 0);
  }
  console.log('[R1.6.30] ranking', JSON.stringify({ rows, unaged: unaged.score, challenger, comeback }));
});

test('R1.6.30 separates repeated activity, visit reciprocity, blocked evidence and independent credit', () => {
  const peer = 'peer';
  const scope = { target: 'photo/a', owner, kind: 'photo' } as const;
  const quality = { qualityScore: 80, safetyScore: 100 };
  const repeated = Array.from({ length: 1000 }, (_, i) => ({
    id: String(i), target: scope.target, actor: peer, eligible: true, createdAt: now,
  }));
  const projected = (events: typeof repeated) =>
    projectMediaSignals(mediaSignalSnapshot(scope, [], events, now), quality, now).engagementScore;
  const single = projected(repeated.slice(0, 1));
  const many = projected(repeated.map(e => ({ ...e, actor: 'visitor' + e.id })));
  assert.equal(projected(repeated), single);
  assert.ok(many > single);
  assert.equal(projected(repeated.map(e => ({ ...e, actor: owner }))), 0);
  assert.equal(projected(repeated.map(e => ({ ...e, eligible: false }))), 0);
  const days = [now - PROFILE_VISIT_DAY_MS, now];
  const visits = days.map(at => visit(peer, at));
  const reciprocal = summarizeProfileVisitReciprocity(owner, peer, [
    ...visits, ...days.map(at => buildProfileVisitEvent(owner, peer, at).event),
  ], now);
  assert.ok(reciprocal.reciprocal && reciprocal.recurringBothDirections);
  assert.equal(qualifyProfileVisitEvent(visit(peer, now - 1), visit(peer)), null);
  const shared = audienceInputs([peer], [peer], [peer]);
  const distinct = audienceInputs([peer], ['videoPeer'], ['groupPeer']);
  const sharedCredit = flexibleCredit(shared);
  const distinctCredit = flexibleCredit(distinct);
  assert.ok(sharedCredit < distinctCredit);
  assert.equal(flexibleCredit(shared, new Set([peer])), 0);
  assert.deepEqual(summarize(shared.events, visits).authorship, summarize(shared.events).authorship);
  assert.equal(summarize(shared.events, visits).visits.returningVisitors, 1);
  console.log('[R1.6.30] evidence', JSON.stringify({ single, many, sharedCredit, distinctCredit }));
});
