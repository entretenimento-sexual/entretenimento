import assert from 'node:assert/strict';
// R2.19 — OBSERVE_ONLY. No persistence, ranking or commercial inputs.
// Allocate once per eligible interaction set, never again merely because time passed.
import { authorRatingPoints, authorRatingUnits, calculateAuthorRatingCredit } from '../../functions/lib/scoring/profile/author-rating-credit.policy.js';
import { HALF_LIFE_DAYS, remainingSignal, SIGNAL_DAY_MS as day } from '../../functions/lib/scoring/signal-relevance.shadow.js';

const RATING_DECAY_CURVES = Object.freeze(['linear', 'smoothstep', 'exponential']);

function allocateRatingShares(votes, at, windowMs) {
  if (!Number.isSafeInteger(at) || at < 0 || !Number.isSafeInteger(windowMs) || windowMs <= 0) {
    throw new Error('Invalid allocation clock');
  }
  const ratings = new Map();
  const weights = new Map();
  let photos = 0;
  let videos = 0;
  for (const [key, vote] of votes) {
    if (!Number.isSafeInteger(vote.createdAt) || vote.createdAt < 0 || vote.createdAt > at) {
      throw new Error('Invalid vote clock');
    }
    if (at - vote.createdAt >= windowMs) continue;
    const single = authorRatingUnits(new Map([[key, vote.rating]]));
    photos += single.photos;
    videos += single.videos;
    weights.set(key, { weight: single.photos + single.videos, createdAt: vote.createdAt });
    ratings.set(key, vote.rating);
  }
  const allocation = authorRatingUnits(ratings);
  const shares = [];
  for (const [key, { weight, createdAt }] of weights) {
    if (!weight) continue;
    const units = key.startsWith('photo/')
      ? allocation.photos * weight / photos
      : allocation.videos * weight / videos;
    if (units > 0) shares.push({ key, units, createdAt });
  }
  return { at, windowMs, shares };
}

function fraction(age, limit, curve) {
  if (age >= limit) return 0;
  const x = age / limit;
  if (curve === 'linear') return 1 - x;
  if (curve === 'smoothstep') return (1 - x) ** 2 * (1 + 2 * x);
  const end = remainingSignal(0, limit, HALF_LIFE_DAYS.rating);
  return (remainingSignal(0, age, HALF_LIFE_DAYS.rating) - end) / (1 - end);
}

// Caller supplies current eligibility. Never infer access from an old allocation.
function projectRatingDecay(allocations, eligible, now, curve) {
  if (!Number.isSafeInteger(now) || now < 0 || !RATING_DECAY_CURVES.includes(curve)) {
    throw new Error('Invalid rating projection');
  }
  let photos = 0;
  let videos = 0;
  for (const [uid, allocation] of allocations) {
    if (now < allocation.at) throw new Error('Projection predates allocation');
    const allowed = eligible.get(uid);
    for (const share of allocation.shares) {
      if (!allowed?.has(share.key)) continue;
      const units = share.units * fraction(now - share.createdAt, allocation.windowMs, curve);
      if (share.key.startsWith('photo/')) photos += units;
      else videos += units;
    }
  }
  return { photos, videos, credit: authorRatingPoints(photos, videos) };
}

// R2.19. Compare the same synthetic inputs for each curve. No wall clock.
export function compareAuthorRatingDecay(limit) {
  const vote = (rating, createdAt) => ({ rating, createdAt });
  const allocate = (rows, at) => allocateRatingShares(new Map(rows), at, limit);
  const solo = allocate([['photo/a', vote(5, 0)]], 0);
  const pair = allocate([['photo/a', vote(4, 0)], ['video/b', vote(5, day)]], day);
  const inverse = allocate([['video/b', vote(4, 0)], ['photo/a', vote(5, day)]], day);
  const many = allocate(Array.from({ length: 100 }, (_, i) => ['photo/' + i, vote(5, 0)]), 0);
  const all = new Set(['photo/a', 'video/b']);
  assert.throws(() => allocate([['photo/a', vote(5, day)]], 0));
  assert.equal(allocate([['photo/a', vote(5, 0)]], limit).shares.length, 0);
  assert.deepEqual(RATING_DECAY_CURVES, ['linear', 'smoothstep', 'exponential']);
  for (const curve of RATING_DECAY_CURVES) {
    const read = (row, now, keys = all) => projectRatingDecay(
      new Map([['actor', row]]), new Map([['actor', keys]]), now, curve);
    const series = [0, 7, 15, 29, 30].map(days => read(solo, days * day).credit);
    assert.deepEqual(series, {
      linear: [0.14, 0.112, 0.076, 0.006, 0],
      smoothstep: [0.14, 0.124, 0.076, 0.001, 0],
      exponential: [0.14, 0.109, 0.072, 0.005, 0],
    }[curve]);
    assert.ok(series[0] > series[1] && series[1] > series[2] && series[2] > series[3]);
    assert.equal(read(many, 0, new Set(many.shares.map(s => s.key))).credit, 0.14);
    assert.equal(read(pair, day, new Set()).credit, 0);
    const restricted = read(pair, day, new Set(['video/b']));
    assert.equal(restricted.photos, 0);
    assert.equal(restricted.videos, read(pair, day).videos);
    assert.equal(read(allocate([['photo/a', vote(5, limit)]], limit), limit).credit, 0.14);
    assert.equal(projectRatingDecay(new Map([['actor', pair]]), new Map(), day, curve).credit, 0);
    for (const row of [solo, pair, inverse, many]) {
      const keys = new Set(row.shares.map(s => s.key));
      let previous = read(row, row.at, keys);
      assert.ok(previous.photos + previous.videos <= 1 + 1e-12);
      for (let hour = 1; hour <= 31 * 24; hour++) {
        const now = row.at + hour * day / 24;
        const next = read(row, now, keys);
        assert.ok(next.photos <= previous.photos && next.videos <= previous.videos);
        assert.ok(next.credit <= previous.credit, curve + ' passive gain');
        previous = next;
      }
      assert.equal(previous.credit, 0);
    }
    for (const row of [pair, inverse]) {
      const before = read(row, limit - 1);
      const after = read(row, limit);
      assert.equal(after.credit, before.credit);
      assert.ok(Math.abs(before.photos - after.photos) + Math.abs(before.videos - after.videos) < 1e-8);
    }
    const renewed = allocate([['video/b', vote(5, limit)]], limit);
    const recovery = projectRatingDecay(new Map([['actor', pair], ['new', renewed]]),
      new Map([['actor', all], ['new', all]]), limit, curve);
    assert.ok(recovery.credit > read(pair, limit).credit);
    assert.equal(recovery.photos, 0);
    console.log('[SCORING-R2.19] OBSERVE_ONLY', JSON.stringify({
      curve, series, boundary: read(pair, limit).credit, recovery: recovery.credit,
    }));
  }
}
