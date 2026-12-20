import assert from 'node:assert/strict';
import { it } from 'node:test';
import { SIGNAL_DAY_MS } from './signal-relevance.shadow';
import {
  type ActivityEvidence, mediaSignalSnapshot, projectMediaSignals,
} from './media/media-signal-relevance.shadow';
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
