import { calculateAuthorRatingCredit } from '../profile/author-rating-credit.policy';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildMediaEngagementScore } from './media-engagement-score';

describe('canonical media engagement score', () => {
  it('preserves the photo and video outputs captured before removing the adapter', () => {
    const signals = { reactionsCount: 10, commentsCount: 5, ratingsCount: 2, ratingAverage: 4 };
    const photo = { qualityScore: 80, safetyScore: 90 };
    const video = { ...photo, audienceScore: 40, retentionScore: 60 };
    for (const [currentBreakdown, score] of [[photo, 78], [video, 74]] as const) {
      assert.deepEqual(buildMediaEngagementScore({ ...signals, currentBreakdown }), {
        score,
        engagementScore: 69,
        scoreBreakdown: { ...currentBreakdown, engagementScore: 69, rankingScore: score },
      });
    }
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

// R1.5.6 — OBSERVE_ONLY. One synthetic author's current, eligible public
// assets in one window. A key includes media kind, item and revision.
describe('individual votes and repeated audiences across photos and videos', () => {
  type Snapshot = Map<string, Map<string, number>>;
  const photo = 'photo/1/v1';
  const video = 'video/1/v1';

  function vote(rows: Snapshot, uid: string, item: string, value: number) {
    const items = rows.get(uid) ?? new Map<string, number>();
    items.set(item, value);
    rows.set(uid, items);
  }

  function group(rows: Snapshot, prefix: string, size: number, value: number, item = photo) {
    for (let i = 0; i < size; i++) vote(rows, prefix + i, item, value);
  }

  function simulate(rows: Snapshot, item = photo, splitAcrossItems = true) {
    let support = 0;
    let opposition = 0;
    let positive = 0;
    let negative = 0;
    let neutral = 0;
    for (const items of rows.values()) {
      const rating = items.get(item);
      if (rating === undefined) continue;
      if (rating === 3) {
        neutral++;
        continue;
      }
      // Split each actor's influence across the same author's items of
      // the same polarity. An unrelated negative cannot dilute support.
      const divisor = splitAcrossItems
        ? [...items.values()].filter(value => (value - 3) * (rating - 3) > 0).length
        : 1;
      const share = Math.abs(rating - 3) / (2 * divisor);
      if (rating > 3) {
        positive++;
        support += share;
      } else {
        negative++;
        opposition += share;
      }
    }
    const distinct = positive + neutral + negative;
    const polarization = distinct ? 2 * Math.min(positive, negative) / distinct : 0;
    const scale = 5;
    // Equivalent synthetic inputs only, never a replacement for the displayed average.
    const measure = (discount: number) => buildMediaEngagementScore({
      reactionsCount: 0, commentsCount: 0,
      ratingsCount: scale,
      ratingAverage: 5 * support / (support + scale) *
        (1 - discount * opposition / (opposition + scale)),
    }).engagementScore;
    return {
      distinct, positive, neutral, negative, polarization,
      supportOnly: measure(0), limitedDiscount: measure(0.2),
    };
  }

  it('distinguishes neutral votes from a split audience with the same average', () => {
    const neutral: Snapshot = new Map();
    group(neutral, 'n', 10, 3);
    assert.deepEqual(simulate(neutral), {
      distinct: 10, positive: 0, neutral: 10, negative: 0, polarization: 0,
      supportOnly: 0, limitedDiscount: 0,
    });
    const split: Snapshot = new Map();
    group(split, 'p', 5, 5);
    group(split, 'n', 5, 1);
    assert.deepEqual(simulate(split), {
      distinct: 10, positive: 5, neutral: 0, negative: 5, polarization: 1,
      supportOnly: 39, limitedDiscount: 37,
    });
  });

  it('bounds both extremes while exposing the residual advantage of independent accounts', () => {
    for (const [high, low, supportOnly, limitedDiscount] of [
      [0, 100, 0, 0], [1, 0, 23, 23], [5, 0, 39, 39],
      [5, 1, 39, 38], [5, 100, 39, 35], [5, 10000, 39, 35],
      [100, 0, 49, 49], [10000, 0, 50, 50],
    ] as const) {
      const rows: Snapshot = new Map();
      group(rows, 'p', high, 5);
      group(rows, 'n', low, 1);
      const result = simulate(rows);
      assert.equal(result.supportOnly, supportOnly);
      assert.equal(result.limitedDiscount, limitedDiscount);
    }
  });

  it('recalculates on replacement, withdrawal and loss of eligibility', () => {
    const rows: Snapshot = new Map();
    group(rows, 'p', 5, 4);
    assert.equal(simulate(rows).supportOnly, 32);
    group(rows, 'p', 5, 5);
    const baseline = simulate(rows);
    for (let i = 0; i < 100; i++) vote(rows, 'p0', photo, 5);
    assert.deepEqual(simulate(rows), baseline);
    vote(rows, 'n', photo, 2);
    assert.equal(simulate(rows).negative, 1);
    rows.get('n')?.delete(photo);
    assert.deepEqual(simulate(rows), baseline);
    rows.delete('p0');
    assert.ok(simulate(rows).supportOnly < baseline.supportOnly);
    vote(rows, 'p0', photo, 5);
    assert.deepEqual(simulate(rows), baseline);
  });

  it('distinguishes reused and distinct groups across ten items in both directions', () => {
    const reused: Snapshot = new Map();
    const independent: Snapshot = new Map();
    const items = [photo, video, ...Array.from({ length: 8 }, (_, i) => 'photo/' + (i + 2) + '/v1')];
    for (const item of items) {
      group(reused, 'p', 5, 5, item);
      group(independent, item + '-p', 5, 5, item);
    }
    for (const item of items) {
      assert.equal(simulate(reused, item).supportOnly, 15);
      assert.equal(simulate(independent, item).supportOnly, 39);
      assert.equal(simulate(reused, item).limitedDiscount, 15);
      assert.equal(simulate(independent, item).limitedDiscount, 39);
      group(independent, 'n', 5, 1, item);
    }
    assert.equal(simulate(independent, video).limitedDiscount, 38);
    for (const item of items.slice(1)) {
      for (const votes of reused.values()) votes.delete(item);
    }
    assert.equal(simulate(reused).supportOnly, 39);
    assert.equal(simulate(reused, video).distinct, 0);
  });

  // R1.5.7 — Compare the linear R1.5.1 participation scale in both arms.
  // Only the shared arm caps repeated positive recognition across domains.
  function authorCredit(rows: Snapshot) {
    let photos = 0;
    let videos = 0;
    let unique = 0;
    for (const items of rows.values()) {
      let photoPeak = 0;
      let videoPeak = 0;
      for (const [key, rating] of items) {
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new Error('Invalid rating');
        const strength = Math.max(0, (rating - 3) / 2);
        if (key.startsWith('photo/')) photoPeak = Math.max(photoPeak, strength);
        else if (key.startsWith('video/')) videoPeak = Math.max(videoPeak, strength);
        else throw new Error('Unknown media');
      }
      photos += photoPeak;
      videos += videoPeak;
      unique += Math.max(photoPeak, videoPeak);
    }
    const scale = 5;
    const points = (units: number) => Math.round(840 * units / scale) / 1000;
    const separate = Math.min(scale, photos) + Math.min(scale, videos);
    return { perDomain: points(separate), shared: points(Math.min(unique, separate)) };
  }

  it('keeps local recognition unchanged across ten items and their withdrawal', () => {
    const rows: Snapshot = new Map();
    group(rows, 'p', 5, 5);
    const before = simulate(rows, photo, false);
    assert.equal(before.supportOnly, 39);
    const others = [video, ...Array.from({ length: 8 }, (_, i) => 'photo/' + (i + 2) + '/v1')];
    for (const item of others) group(rows, 'p', 5, 5, item);
    assert.equal(simulate(rows, photo).supportOnly, 15);
    assert.deepEqual(simulate(rows, photo, false), before);
    assert.deepEqual(simulate(rows, video, false), before);
    assert.deepEqual(authorCredit(rows), { perDomain: 1.68, shared: 0.84 });
    for (const items of rows.values()) for (const key of others) items.delete(key);
    assert.deepEqual(simulate(rows, photo, false), before);
    assert.deepEqual(authorCredit(rows), { perDomain: 0.84, shared: 0.84 });
  });

  it('distinguishes full, partial and absent overlap at fixed local merit', () => {
    for (const [overlap, expected] of [[5, 0.84], [3, 1.176], [0, 1.68]] as const) {
      const rows: Snapshot = new Map();
      group(rows, 'p', 5, 5);
      group(rows, 'p', overlap, 5, video);
      group(rows, 'v', 5 - overlap, 5, video);
      assert.deepEqual(simulate(rows, photo, false), simulate(rows, video, false));
      assert.deepEqual(authorCredit(rows), { perDomain: 1.68, shared: expected });
    }
  });

  it('recalculates the strongest surviving vote without adding repeats or opposition', () => {
    const rows: Snapshot = new Map();
    vote(rows, 'a', photo, 4);
    vote(rows, 'a', video, 5);
    group(rows, 'neutral', 10, 3);
    group(rows, 'negative', 100, 1, video);
    assert.deepEqual(authorCredit(rows), { perDomain: 0.252, shared: 0.168 });
    vote(rows, 'a', video, 2);
    assert.equal(authorCredit(rows).shared, 0.084);
    vote(rows, 'a', video, 5);
    rows.get('a')?.delete(video);
    assert.equal(authorCredit(rows).shared, 0.084);
    rows.delete('a');
    assert.deepEqual(authorCredit(rows), { perDomain: 0, shared: 0 });
  });

  it('keeps the domain ceiling and isolates each author snapshot', () => {
    const first: Snapshot = new Map();
    const second: Snapshot = new Map();
    group(first, 'p', 100, 5);
    vote(second, 'p0', video, 5);
    assert.equal(authorCredit(first).shared, 0.84);
    assert.equal(authorCredit(second).shared, 0.168);
    // Five of the original hundred can support video while the other
    // ninety-five still saturate photos. No additional UID is required.
    group(first, 'p', 5, 5, video);
    assert.equal(first.size, 100);
    assert.equal(authorCredit(first).shared, 1.68);
    group(first, 'v', 100, 5, video);
    assert.equal(authorCredit(first).shared, 1.68);
    assert.equal(authorCredit(second).shared, 0.168);
  });

  // R1.5.8 — Same progressive curve in all arms. The R1.5.7 linear
  // comparison remains the control. Inputs are prequalified snapshots.
  function calibrate(rows: Snapshot) {
    const peak = { photos: 0, videos: 0 };
    const mean = { photos: 0, videos: 0 };
    const credit = (rating: number) => Math.max(0, (rating - 3) / 2);
    for (const items of rows.values()) {
      if (!items.size) continue;
      let photoSum = 0;
      let photoCount = 0;
      let videoSum = 0;
      let videoCount = 0;
      let photoBest = 0;
      let videoBest = 0;
      for (const [key, rating] of items) {
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new Error('Invalid rating');
        if (key.startsWith('photo/')) {
          photoSum += rating;
          photoCount++;
          photoBest = Math.max(photoBest, rating);
        } else if (key.startsWith('video/')) {
          videoSum += rating;
          videoCount++;
          videoBest = Math.max(videoBest, rating);
        } else throw new Error('Unknown media');
      }
      const photoMean = photoCount ? photoSum / photoCount : 0;
      const videoMean = videoCount ? videoSum / videoCount : 0;
      const photoSupport = credit(photoMean);
      const totalSupport = photoSupport + credit(videoMean);
      // Same allocation across arms. If neither domain has positive mean
      // support, only the peak can contribute, assigned to its best domain.
      const photoShare = totalSupport ? photoSupport / totalSupport :
        photoBest === videoBest ? 0.5 : Number(photoBest > videoBest);
      const allocate = (target: typeof peak, rating: number) => {
        const units = credit(rating);
        target.photos += units * photoShare;
        target.videos += units * (1 - photoShare);
      };
      allocate(peak, Math.max(photoBest, videoBest));
      allocate(mean, (photoSum + videoSum) / items.size);
    }
    const curve = (units: number) => units / (units + 5);
    const points = (totals: typeof peak) =>
      Math.round(840 * (curve(totals.photos) + curve(totals.videos))) / 1000;
    return { peak: points(peak), mean: points(mean), balanced: calculateAuthorRatingCredit(rows) };
  }

  it('compares peak, mean and balanced recognition with unequal publication volumes', () => {
    const rows: Snapshot = new Map();
    for (let i = 0; i < 9; i++) vote(rows, 'a', 'photo/' + i + '/v1', 5);
    vote(rows, 'a', video, 1);
    assert.deepEqual(calibrate(rows), { peak: 0.14, mean: 0.116, balanced: 0 });
    vote(rows, 'a', video, 3);
    assert.deepEqual(calibrate(rows), { peak: 0.14, mean: 0.128, balanced: 0.076 });
    vote(rows, 'a', video, 5);
    assert.deepEqual(calibrate(rows), { peak: 0.153, mean: 0.153, balanced: 0.153 });
    rows.get('a')?.delete(video);
    assert.deepEqual(calibrate(rows), { peak: 0.14, mean: 0.14, balanced: 0.14 });
  });

  it('rejects an isolated peak among weak ratings and scopes opposition to its own voter', () => {
    const rows: Snapshot = new Map();
    vote(rows, 'a', photo, 5);
    for (let i = 2; i <= 10; i++) vote(rows, 'a', 'photo/' + i + '/v1', 1);
    assert.deepEqual(calibrate(rows), { peak: 0.14, mean: 0, balanced: 0 });
    group(rows, 'others', 100, 1, video);
    vote(rows, 'independent', photo, 5);
    assert.equal(calibrate(rows).balanced, 0.14);
    rows.delete('independent');
    assert.equal(calibrate(rows).balanced, 0);
  });

  it('measures progressive saturation at fixed overlap and after repeated updates', () => {
    for (const [overlap, expected] of [[5, 0.56], [3, 0.692], [0, 0.84]] as const) {
      const rows: Snapshot = new Map();
      group(rows, 'p', 5, 5);
      assert.equal(calibrate(rows).balanced, 0.42);
      group(rows, 'p', overlap, 5, video);
      group(rows, 'v', 5 - overlap, 5, video);
      const result = { peak: expected, mean: expected, balanced: expected };
      assert.deepEqual(calibrate(rows), result);
      group(rows, 'p', 5, 5);
      assert.deepEqual(calibrate(new Map([...rows].reverse())), result);
    }
  });

  it('quantifies the residual diversity bonus and restores the baseline after withdrawal', () => {
    const rows: Snapshot = new Map();
    group(rows, 'p', 100, 5);
    assert.equal(calibrate(rows).balanced, 0.8);
    group(rows, 'p', 5, 5, video);
    assert.equal(authorCredit(rows).shared, 1.68);
    assert.equal(calibrate(rows).balanced, 1.079);
    for (const items of rows.values()) items.delete(video);
    assert.equal(calibrate(rows).balanced, 0.8);
    group(rows, 'v', 100, 5, video);
    assert.equal(calibrate(rows).balanced, 1.6);
  });

  it('is symmetric under domain exchange and ignores empty voters', () => {
    const rows: Snapshot = new Map();
    rows.set('empty', new Map());
    for (let i = 0; i < 9; i++) vote(rows, 'a', 'video/' + i + '/v1', 5);
    vote(rows, 'a', photo, 1);
    assert.deepEqual(calibrate(rows), { peak: 0.14, mean: 0.116, balanced: 0 });
    rows.get('a')?.delete(photo);
    assert.equal(calibrate(rows).balanced, 0.14);
    rows.delete('a');
    assert.deepEqual(calibrate(rows), { peak: 0, mean: 0, balanced: 0 });
  });
});

it('rejects malformed rating evidence and distributes mixed support once', () => {
  const items = new Map([['photo/a', 5], ['video/b', 4]]);
  const rows = new Map([['actor', items]]);
  assert.equal(calculateAuthorRatingCredit(rows), 0.116);
  items.set('video/b', 4.5);
  assert.throws(() => calculateAuthorRatingCredit(rows));
  items.delete('video/b');
  items.set('community/c', 5);
  assert.throws(() => calculateAuthorRatingCredit(rows));
});
