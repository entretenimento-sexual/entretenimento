import assert from 'node:assert/strict';
import { it } from 'node:test';
import { COMMENT_DAY_MS, commentPulses } from './comment-relevance.shadow';
import { buildMediaEngagementScore, buildMediaCommentShadow, mediaCommentMomentum,
  advanceMediaComments } from './media/media-engagement-score';
import { communityCommentShadow } from './community/community-ranking-candidate-v3.policy';
import { profileReplyCreditShadow } from './profile/profile-engagement-score';

const at = 1_800_000_000_000;
const day = (n: number) => at + n * COMMENT_DAY_MS;
const target = 'photos/a';
const input = { commentsCount: 100000, reactionsCount: 0, currentBreakdown: { qualityScore: 70, safetyScore: 100 } };
const comment = (i: number, createdAt = at) => ({
  target, id: 'c' + i, actor: 'a' + i, createdAt, eligible: true,
});

it('R1.6.24 ages a 100k burst without writes and recovers only through fresh participation', () => {
  const events = Array.from({ length: 100000 }, (_, i) => comment(i));
  const state = mediaCommentMomentum(target, 'owner', events, at);
  const scores = [0, 15, 30, 60, 90, 180].map(days =>
    buildMediaCommentShadow(input, state, day(days)).engagementScore);
  assert.deepEqual(scores.slice(0, 4), [100, 71, 50, 25]);
  assert.ok(scores.every((value, i) => !i || value < scores[i - 1]));
  assert.equal(buildMediaEngagementScore(input).engagementScore, 100);
  const recovery = [1, 10, 100].map(count => {
    const progress = advanceMediaComments([{ at: day(90), count }], state);
    return buildMediaCommentShadow({ ...input, commentsCount: input.commentsCount + count },
      progress, day(90)).engagementScore;
  });
  assert.deepEqual(recovery, [32, 67, 100]);
  const fresh = advanceMediaComments([{ at: day(90), count: 10 }]);
  assert.ok(buildMediaCommentShadow({ ...input, commentsCount: 10 }, fresh, day(90)).score >
    buildMediaCommentShadow(input, state, day(90)).score);
  assert.throws(() => advanceMediaComments([{ at, count: 2 }], state), /Rebuild/);
  console.log('[SCORING-R1.6.24] comment momentum', JSON.stringify({ scores, recovery }));
});

it('R1.6.24 isolates targets, ignores repeats and ineligible comments, and preserves original dates', () => {
  const first = comment(1);
  const other = { ...comment(2), target: 'videos/a' };
  const events = [other, first, first, { ...comment(3), actor: first.actor }, { ...comment(4), actor: 'owner' },
    { ...comment(5), eligible: false }, comment(6, day(40)), comment(7, day(15))];
  const pulses = commentPulses(target, 'owner', events, day(30));
  assert.deepEqual(pulses, [{ at, count: 1 }, { at: day(15), count: 1 }]);
  assert.deepEqual(commentPulses(other.target, 'owner', events, day(30)), [{ at, count: 1 }]);
  const state = mediaCommentMomentum(target, 'owner', events.reverse(), day(30));
  assert.deepEqual(state, advanceMediaComments(pulses.slice(1), advanceMediaComments(pulses.slice(0, 1))));
  assert.throws(() => commentPulses(target, 'owner', [first, { ...first, eligible: false }], at), /Conflicting/);
  assert.equal(mediaCommentMomentum(target, 'owner', [], day(30)).units, 0);
});

it('R1.6.24 preserves video retention, ratings, audience, safety and non-comment engagement', () => {
  const video = { ...input, reactionsCount: 2, ratingsCount: 3, ratingAverage: 5,
    currentBreakdown: { ...input.currentBreakdown, audienceScore: 90, retentionScore: 80 } };
  const state = advanceMediaComments([{ at, count: 100000 }]);
  const cold = buildMediaCommentShadow(video, state, day(1500));
  assert.deepEqual(cold, buildMediaEngagementScore({ ...video, commentsCount: 0 }));
  assert.ok(cold.score < buildMediaCommentShadow(video, state, at).score);
  assert.equal(buildMediaCommentShadow({ ...video, currentBreakdown: { safetyScore: null } }, state, at).score, 0);
});

it('R1.6.24 keeps community and individual reply signals separate', () => {
  const events = Array.from({ length: 400 }, (_, i) => comment(i));
  const peak = communityCommentShadow(target, 'owner', events, at);
  const cold = communityCommentShadow(target, 'owner', events, day(30));
  assert.ok(peak > cold && cold > 0);
  const renewed = events.concat(Array.from({ length: 90 }, (_, i) => comment(i + 500, day(30))));
  assert.ok(communityCommentShadow(target, 'owner', renewed, day(30)) > cold);
  assert.equal(profileReplyCreditShadow(0.14, 0.152, at, at), 0.152);
  assert.ok(Math.abs(profileReplyCreditShadow(0.14, 0.152, at, day(15)) - 0.146) < 1e-10);
  assert.equal(profileReplyCreditShadow(0.14, 0.152, at, day(30)), 0.14);
  assert.equal(profileReplyCreditShadow(0.14, 0.152, day(30), day(30)), 0.152);
  assert.equal(profileReplyCreditShadow(0.14, 0.152, null, at), 0.14);
});

it('R3.1 compares two photos through aging, replay, recovery and moderation', () => {
  const history = Array.from({ length: 100000 }, (_, i) => comment(i));
  const rival = 'photos/b';
  const recent = Array.from({ length: 10 }, (_, i) => ({
    ...comment(200000 + i, day(30)), target: rival,
  }));
  const renewed = Array.from({ length: 20 }, (_, i) => comment(100000 + i, day(31)));
  const score = (id: string, events: typeof history, total: number, when: number) =>
    buildMediaCommentShadow({ ...input, commentsCount: total },
      mediaCommentMomentum(id, 'owner', events, day(when)), day(when)).score;

  const peak = score(target, history, history.length, 0);
  const aged = score(target, history, history.length, 30);
  const challenger = score(rival, recent, recent.length, 30);
  assert.ok(peak > challenger && challenger > aged);
  const replay = score(target, [...history, ...history.slice(0, 20)], history.length, 30);
  assert.equal(replay, aged);

  const recovered = score(target, [...history, ...renewed], history.length + renewed.length, 31);
  const competing = score(rival, recent, recent.length, 31);
  assert.ok(recovered > competing);
  const moderated = score(target, [
    ...history, ...renewed.map(event => ({ ...event, eligible: false })),
  ], history.length, 31);
  assert.equal(moderated, score(target, history, history.length, 31));
  assert.ok(moderated < competing);
  console.log('[SCORING-R3.1] OBSERVE_ONLY', JSON.stringify({
    peak, aged, challenger, replay, recovered, competing, moderated,
  }));
});
