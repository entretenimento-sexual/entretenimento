import assert from 'node:assert/strict';
import { it } from 'node:test';
import { SIGNAL_DAY_MS } from './signal-relevance.shadow';
import {
  type ActorBaseline, type MediaCheckpoint, advanceMediaWindow, buildMediaFragment,
  type ActorCursor, type ChronologicalCursor, type RebuildEvent, prepareMediaPage, foldMediaPage,
  type ActivityEvidence, mediaSignalSnapshot, projectMediaSignals, rebuildMediaSnapshot,
} from './media/media-signal-relevance.shadow';
import {
  MEDIA_PARTITIONS, MEDIA_REBUILD_PAGE_SIZE, mediaPartition, type MediaWindow, type MediaPulse,
} from './media/media-signal-window.shadow';
import { profileActivityShadow } from './profile/profile-engagement-score';
import { buildMediaEngagementScore } from './media/media-engagement-score';
import { communityActivityShadow } from './community/community-ranking-candidate-v3.policy';

const target = 'videos/a';
const owner = 'owner';
const scope = { owner, target, kind: 'video' } as const;
const at = 1800000000000;
const day = (n: number) => at + n * SIGNAL_DAY_MS;
const quality = { safetyScore: 100, qualityScore: 70 };

function wave(kind: ActivityEvidence['kind'], count = 1000, createdAt = at, prefix = 'old'): ActivityEvidence[] {
  return Array.from({ length: count }, (_, i) => ({
    kind, target, id: prefix + i, actor: prefix + i, createdAt, eligible: true,
    value: kind === 'rating' ? 5 : kind === 'retention' ? 10000 : undefined,
  }));
}

it('R1.6.25 cools saturated signals independently and only restores new activity', () => {
  const likes = wave('like');
  const reactions = mediaSignalSnapshot(scope, likes, [], at);
  const ratings = mediaSignalSnapshot(scope, wave('rating'), [], at);
  const plays = mediaSignalSnapshot(scope, [...wave('view'), ...wave('retention')], [], at);
  const comments = mediaSignalSnapshot(scope, [], likes, at);
  const simulate = (n: number) => {
    const video = projectMediaSignals(plays, quality, day(n)).scoreBreakdown;
    return [
      n, video.audienceScore, projectMediaSignals(reactions, quality, day(n)).engagementScore,
      projectMediaSignals(comments, quality, day(n)).engagementScore, video.retentionScore,
      projectMediaSignals(ratings, quality, day(n)).engagementScore,
    ];
  };
  const rows = [0, 7, 14, 30, 60, 90, 180].map(simulate);
  console.log('[SCORING-R1.6.25] days/views/reactions/comments/retention/ratings', JSON.stringify(rows));
  assert.deepEqual(rows[0], [0, 100, 100, 100, 100, 100]);
  for (let i = 1; i <= 5; i++) assert.equal(rows[i][i], 50);
  const renewed = mediaSignalSnapshot(scope, [...wave('like', 10, day(90), 'new'), ...likes], [], day(90));
  const hot = projectMediaSignals(renewed, quality, day(90)).engagementScore;
  assert.ok(hot > projectMediaSignals(reactions, quality, day(90)).engagementScore && hot < 100);
  assert.throws(() => projectMediaSignals(renewed, quality, day(89)));
});

it('matches fresh photo weights, excludes ineligible evidence and protects safety', () => {
  const [like] = wave('like', 1);
  const state = mediaSignalSnapshot({ ...scope, kind: 'photo' }, [
    like, { ...like, kind: 'reaction' }, { ...like, actor: owner }, { ...like, target: 'other' },
    { ...like, actor: 'future', createdAt: day(1) }, { ...like, actor: 'revoked', eligible: false },
    ...wave('rating', 1), ...wave('view', 1), ...wave('retention', 1),
  ], [like], at);
  assert.deepEqual(projectMediaSignals(state, quality, at), buildMediaEngagementScore({
    currentBreakdown: quality, reactionsCount: 1, commentsCount: 1, ratingsCount: 1, ratingAverage: 5,
  }));
  assert.equal(projectMediaSignals(state, { ...quality, safetyScore: null }, at).score, 0);
  assert.throws(() => mediaSignalSnapshot(scope, [{ ...like, kind: 'rating', value: 6 }], [], at));
});

it('does not refresh retention for a repeated best playback', () => {
  const [first] = wave('retention', 1);
  const replay = { ...first, id: 'repeat', createdAt: day(60) };
  const state = mediaSignalSnapshot(scope, [replay, first, first], [], day(60));
  assert.equal(projectMediaSignals(state, quality, day(60)).scoreBreakdown.retentionScore, 10);
});

it('ages eligible profile activity and retains inventory', () => {
  const items = new Map([[target, 'video' as const]]);
  const events = [...wave('like'), ...wave('view')];
  const score = (n: number) => profileActivityShadow(owner, items, events, day(n));
  assert.ok(score(0) > score(14) && score(14) > score(900));
  assert.equal(score(900), 4);
  assert.equal(profileActivityShadow(owner, new Map(), events, at), 0);
});

it('cools distinct community growth and accepts renewed participation once', () => {
  const posts = wave('view', 100).map(row => ({ ...row, kind: 'post' as const }));
  const current = communityActivityShadow(target, owner, posts, at);
  const cold = communityActivityShadow(target, owner, posts, day(90));
  const media = { ...posts[0], kind: 'media' as const, createdAt: day(90) };
  const interaction = { ...media, kind: 'interaction' as const };
  const revived = communityActivityShadow(target, owner, [...posts, media, interaction], day(90));
  assert.ok(current > cold && revived > cold);
  assert.equal(communityActivityShadow(target, owner, [media, interaction, media, ...posts], day(90)), revived);
});


const first = { ...scope, assetVersion: 1, after: 0, through: at };
const empty = () => ({});

function partitioned(
  window: MediaWindow, events: ActivityEvidence[], comments: ActivityEvidence[] = [],
  baseline: (actor: string) => ActorBaseline = empty
) {
  const partitions = Array.from({ length: MEDIA_PARTITIONS }, () => ({
    activity: [] as ActivityEvidence[], replies: [] as ActivityEvidence[],
  }));
  for (const event of events) partitions[mediaPartition(event.actor)].activity.push(event);
  for (const reply of comments) partitions[mediaPartition(reply.actor)].replies.push(reply);
  return partitions.map(({ activity, replies }, i) => buildMediaFragment(window, i, activity, replies, baseline));
}

it('matches complete media history across boundaries, repeated actors and concurrent retention cohorts', () => {
  const events = [...wave('view', 3), ...wave('reaction', 4), ...wave('rating', 2),
    ...wave('retention', 20).map((event, i) => ({ ...event, value: 1000 + i * 400 }))];
  const comments = wave('view', 2);
  const initial = advanceMediaWindow(first, partitioned(first, events, comments));
  const next = { ...first, after: at, through: day(14) };
  const more = [
    ...wave('view', 3, at + 1).map(event => ({ ...event, id: 'replay-' + event.id })),
    ...wave('rating', 2, day(7), 'new'), ...wave('like', 1, day(14), 'new'),
    ...wave('retention', 4, day(12), 'new'),
  ];
  const replies = [
    { ...comments[0], createdAt: at + 1, id: 'same-day' },
    { ...comments[0], createdAt: day(1), id: 'next-day' },
  ];
  const parts = partitioned(next, more, replies, actor => actor.startsWith('old')
    ? { viewed: true, lastCommentDay: Math.floor(at / SIGNAL_DAY_MS) } : {});
  const result = advanceMediaWindow(next, [...parts.reverse(), ...parts], initial);
  const full = mediaSignalSnapshot(scope, [...events, ...more], [...comments, ...replies], day(14));
  assert.deepEqual(result.state, full);
  assert.equal(advanceMediaWindow(next, parts, result), result);
  assert.deepEqual(projectMediaSignals(result.state, quality, day(90)), projectMediaSignals(full, quality, day(90)));
});

it('rejects incomplete, conflicting, stale, cross-version and misrouted input', () => {
  const events = wave('like', 1);
  const parts = partitioned(first, events);
  const index = mediaPartition(events[0].actor);
  const prior = advanceMediaWindow(first, parts);
  assert.throws(() => advanceMediaWindow(first, parts.slice(1)), /Incomplete/);
  assert.throws(() => advanceMediaWindow(first, [...parts, { ...parts[index], pulses: [] }]), /Conflicting/);
  assert.throws(() => advanceMediaWindow({ ...first, assetVersion: 2 }, parts, prior), /stream/);
  assert.throws(() => advanceMediaWindow(first, partitioned(first, []), prior), /Noncontiguous/);
  const gap = { ...first, after: at + 1, through: day(1) };
  assert.throws(() => advanceMediaWindow(gap, partitioned(gap, []), prior), /Noncontiguous/);
  assert.throws(() => partitioned(gap, events), /invalid media delta/);
  assert.throws(() => buildMediaFragment(first, (index + 1) % MEDIA_PARTITIONS, events, [], empty));
  assert.throws(() => partitioned(first, events, [], () => ({ reacted: true })), /Rebuild/);
  assert.throws(() => partitioned(first, wave('retention', 1), [], () => ({ bestBasisPoints: 12 })), /Rebuild/);
  assert.throws(() => partitioned(first, [{ ...events[0], eligible: false }]), /Rebuild/);
});

it('R1.6.26 folds two million interactions with a bounded checkpoint and no history reads', () => {
  let checkpoint: MediaCheckpoint | undefined;
  let maxBytes = 0;
  const totals = Array<number>(MEDIA_PARTITIONS).fill(0);
  for (let batch = 0; batch < 200; batch++) {
    const through = at + batch;
    const window: MediaWindow = { ...first, after: checkpoint?.state.measuredAt ?? 0, through };
    const parts = partitioned(window, wave('like', 10000, through, 'participant-' + batch + '-'));
    for (const part of parts) totals[part.partition] += part.pulses[0].reactions;
    checkpoint = advanceMediaWindow(window, parts, checkpoint);
    maxBytes = Math.max(maxBytes, Buffer.byteLength(JSON.stringify(checkpoint)));
  }
  assert.ok(checkpoint);
  assert.equal(totals.reduce((a, b) => a + b), 2000000);
  assert.ok(Math.min(...totals) > 100000 && Math.max(...totals) < 150000);
  assert.ok(maxBytes < 1024);
  assert.equal(projectMediaSignals(checkpoint.state, quality, at + 199).engagementScore, 100);
  assert.equal(projectMediaSignals(checkpoint.state, quality, day(14) + 199).engagementScore, 50);
  console.log('[SCORING-R1.6.26]', JSON.stringify({ totals, maxBytes }));
});

it('R1.6.28 rebuilds the affected asset with original dates and only surviving participants', () => {
  const window = { ...first, through: day(90) };
  const [like, valid] = wave('like', 2);
  const [vote] = wave('rating', 1);
  const [comment, other] = wave('view', 2);
  const reply = { ...comment, id: 'reply', createdAt: at + 1000 };
  const [view] = wave('view', 1);
  const later = { ...view, id: 'again', createdAt: day(1) };
  const [best] = wave('retention', 1);
  const earlier = { ...best, value: 4000, id: 'partial', createdAt: at - 1 };
  const revised = { ...vote, value: 2 };
  const source = {
    target, assetVersion: 1, through: day(90), complete: true, eligible: true,
    events: [valid, revised, later, earlier, { ...like, eligible: false },
      { ...view, eligible: false }, { ...best, eligible: false }],
    comments: [reply, other, { ...comment, eligible: false }],
  } as const;
  const corrected = rebuildMediaSnapshot(window, source);
  assert.ok(corrected);
  const survivors = [valid, revised, later, earlier];
  const expected = mediaSignalSnapshot(scope, survivors, [other, reply], day(90));
  assert.deepEqual(corrected, expected);
  assert.equal(corrected.ratings.at, at);
  assert.equal(corrected.comments.at, reply.createdAt);
  assert.equal(corrected.audience.at, later.createdAt);
  assert.equal(corrected.retention.mean, 4000);
  assert.deepEqual(rebuildMediaSnapshot(window, { ...source, events: survivors, comments: [other, reply] }), expected);
  assert.equal(rebuildMediaSnapshot(window, { ...source, eligible: false }), null);
  assert.throws(() => rebuildMediaSnapshot(window, { ...source, assetVersion: 2 }), /scope/);
  assert.throws(() => rebuildMediaSnapshot(window, { ...source, through: day(89) }), /scope/);
  assert.throws(() => rebuildMediaSnapshot(window, { ...source, events: [{ ...vote, target: 'other' }] }), /evidence/);
  assert.throws(() => rebuildMediaSnapshot(window, { ...source, comments: [{ ...reply, createdAt: day(91) }] }));
});

it('R1.6.28 recalculates saturation after a revoked wave without rejuvenating the survivor', () => {
  const window = { ...first, through: day(30) };
  const comments = wave('view', 1000);
  const source = { target, assetVersion: 1, through: day(30), complete: true, eligible: true, events: [] } as const;
  const before = rebuildMediaSnapshot(window, { ...source, comments });
  const after = rebuildMediaSnapshot(window, { ...source, comments: comments.slice(0, 1) });
  assert.ok(before && after);
  assert.equal(projectMediaSignals(before, quality, day(30)).engagementScore, 50);
  assert.equal(projectMediaSignals(after, quality, day(30)).engagementScore, 14);
  assert.equal(after.comments.at, at);
});

it('R1.6.29 preserves simultaneous cohorts and actor history across every page boundary', () => {
  const window = { ...first, through: day(90) };
  const row = wave('view', 1)[0];
  const rows: RebuildEvent[] = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].flatMap((actor): RebuildEvent[] => {
    const base = { ...row, actor, id: actor };
    return [
      { ...base, kind: 'comment' }, { ...base, kind: 'like' }, { ...base, kind: 'rating', value: 4 },
      { ...base, kind: 'reaction' }, { ...base, kind: 'retention', value: 3000 }, base,
      { ...base, id: actor + 'repeat', createdAt: at + 1, kind: 'comment' },
      { ...base, id: actor + 'next', createdAt: day(1), kind: 'comment' },
      { ...base, id: actor + 'later', createdAt: day(1), kind: 'retention', value: actor === 'b' ? 2000 : 9000 },
      { ...base, id: actor + 'again', createdAt: day(1) },
      { ...base, id: actor + 'revoked', createdAt: day(2), kind: 'retention', value: 10000, eligible: false },
    ];
  });
  const full = mediaSignalSnapshot(window, rows.filter((e): e is ActivityEvidence => e.kind !== 'comment'),
    rows.filter(e => e.kind === 'comment'), day(90));
  for (const size of [1, 2, 3, 7, 11, 32, 128]) {
    const staged: MediaPulse[] = [];
    let actor: ActorCursor | null = null;
    for (let i = 0; i < rows.length; i += size) {
      const page = prepareMediaPage(window, rows.slice(i, i + size), actor, i + size >= rows.length);
      actor = structuredClone(page.cursor);
      staged.push(...page.pulses);
    }
    staged.sort((a, b) => a.at - b.at);
    let progress: ChronologicalCursor | null = null;
    for (let i = 0; i < staged.length; i += size) {
      progress = foldMediaPage(window, staged.slice(i, i + size), progress, i + size >= staged.length);
    }
    assert.deepEqual(progress?.state, full);
    assert.equal(progress?.pending, null);
  }
  assert.throws(() => prepareMediaPage(window, [rows[1], rows[0]], null, true), /order/);
  assert.throws(() => prepareMediaPage(window, Array(MEDIA_REBUILD_PAGE_SIZE + 1).fill(row), null, true));
});

it('R1.6.29 rebuilds a million simultaneous reactions in bounded pages', () => {
  const total = 1000000;
  const size = MEDIA_REBUILD_PAGE_SIZE;
  let actor: ActorCursor | null = null;
  let progress: ChronologicalCursor | null = null;
  let peak = 0;
  for (let offset = 0; offset < total; offset += size) {
    const last = offset + size >= total;
    const rows = Array.from({ length: Math.min(size, total - offset) }, (_, i) => ({
      kind: 'like' as const, target, id: 'like', actor: String(i + offset).padStart(8, '0'),
      createdAt: at, eligible: true,
    }));
    const page = prepareMediaPage(first, rows, actor, last);
    actor = page.cursor;
    // All cohorts have the same timestamp, so no external sort is needed in this fixture.
    progress = foldMediaPage(first, page.pulses, progress, last);
    peak = Math.max(peak, Buffer.byteLength(JSON.stringify({ actor, progress })));
  }
  assert.ok(progress && peak < 2048);
  assert.equal(projectMediaSignals(progress.state, quality, at).engagementScore, 100);
  assert.equal(projectMediaSignals(progress.state, quality, day(14)).engagementScore, 50);
  console.log('[SCORING-R1.6.29]', { total, size, pages: Math.ceil(total / size), peak });
});
