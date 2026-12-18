import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildMediaEngagementScore } from './media-engagement-score';
import {
  buildMediaEngagementScore as legacyBuild,
} from '../../media/application/media-engagement-score';

describe('canonical media engagement score', () => {
  it('preserves the legacy export identity', () => {
    assert.equal(legacyBuild, buildMediaEngagementScore);
  });

  it('preserves the historical interaction weights', () => {
    const result = buildMediaEngagementScore({
      reactionsCount: 10,
      commentsCount: 5,
    });
    assert.equal(result.engagementScore, 67);
  });

  it('saturates engagement at 100', () => {
    const result = buildMediaEngagementScore({
      reactionsCount: 100000,
      commentsCount: 100000,
    });
    assert.equal(result.engagementScore, 100);
  });

  it('keeps unassessed safety fail-closed', () => {
    const result = buildMediaEngagementScore({
      reactionsCount: 100,
      commentsCount: 100,
      currentBreakdown: { qualityScore: 100, safetyScore: null },
    });
    assert.equal(result.score, 0);
    assert.equal(result.scoreBreakdown.safetyScore, null);
  });
});

// R1.5.5 — OBSERVE_ONLY. Synthetic inputs only. Keep the real media formula
// responsible for all weights, rounding, safety and video-specific signals.
describe('rating sensitivity for a single public asset', () => {
  const scale = 5;

  function compare(count: number, average: number, video = false) {
    const measure = (ratingAverage: number) => buildMediaEngagementScore({
      reactionsCount: 0,
      commentsCount: 0,
      ratingsCount: count,
      ratingAverage,
      currentBreakdown: {
        qualityScore: 60, safetyScore: 80,
        ...(video ? { audienceScore: 40, retentionScore: 60 } : {}),
      },
    });
    // Equivalent inputs to the existing linear rating term, never stored averages.
    const positive = 5 * Math.max(0, (average - 3) / 2);
    return {
      current: measure(average),
      centered: measure(positive),
      bounded: measure(positive * scale / (count + scale)),
    };
  }

  it('compares current, neutral-centered and volume-limited engagement', () => {
    for (const [count, average, current, centered, bounded] of [
      [0, 0, 0, 0, 0],
      [1, 5, 25, 25, 23],
      [5, 1, 25, 0, 0],
      [5, 3, 41, 0, 0],
      [5, 4, 46, 39, 28],
      [5, 5, 50, 50, 39],
      [20, 5, 74, 74, 46],
      [100, 1, 74, 0, 0],
      [100, 5, 100, 100, 49],
      [10000, 5, 100, 100, 50],
    ] as const) {
      for (const video of [false, true]) {
        const result = compare(count, average, video);
        assert.deepEqual([
          result.current.engagementScore,
          result.centered.engagementScore,
          result.bounded.engagementScore,
        ], [current, centered, bounded]);
      }
    }
  });

  it('limits the boost without merging photo and video ranking weights', () => {
    for (const video of [false, true]) {
      const base = compare(0, 0, video).bounded.score;
      const peak = compare(10000, 5, video).bounded.score;
      assert.equal(peak - base, video ? 15 : 23);
      assert.equal(compare(10000, 1, video).bounded.score, base);
    }
  });

  it('exposes coordinated downvoting and the limits of aggregate evidence', () => {
    // Model one current vote per UID, scoped to one version of one item.
    const votes = new Map<number, number>();
    const read = () => {
      const total = [...votes.values()].reduce((sum, value) => sum + value, 0);
      const average = Math.round(100 * total / votes.size) / 100;
      return compare(votes.size, average).bounded.engagementScore;
    };
    for (let uid = 0; uid < 5; uid++) votes.set(uid, 5);
    for (let repeat = 0; repeat < 100; repeat++) votes.set(0, 5);
    assert.equal(read(), 39);
    votes.set(5, 1);
    assert.equal(read(), 34);
    votes.delete(5);
    assert.equal(read(), 39);
    for (let uid = 5; uid < 10; uid++) votes.set(uid, 1);
    // Five 5s plus five 1s are indistinguishable from ten 3s.
    assert.equal(read(), compare(10, 3).bounded.engagementScore);
    assert.equal(read(), 0);
    for (let uid = 5; uid < 10; uid++) votes.set(uid, 5);
    assert.equal(read(), compare(10, 5).bounded.engagementScore);
  });
});
