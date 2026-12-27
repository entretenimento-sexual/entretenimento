import { isDeepStrictEqual } from 'node:util';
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
  verifyCubicRecovery(limit);
  verifyAllocationRepair(limit);
  verifyCurrentStateAmbiguity(limit);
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

// R2.20. Synthetic checkpoint for ONE author/voter pair. An interaction
// changes the allocation. A restart, expiry or duplicate delivery must not.
function snapshotShares(votes, at, limit) {
  const allocation = allocateRatingShares(votes, at, limit);
  return {
    at, windowMs: limit,
    shares: allocation.shares.map(share => ({ ...share, revision: votes.get(share.key).revision })),
  };
}

function recoverShares(snapshot, eligibleVotes, now, limit) {
  // A missing allocation cannot be inferred from the surviving votes.
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(limit) || limit <= 0 ||
      !snapshot || snapshot.windowMs !== limit || !Number.isSafeInteger(snapshot.at) ||
      snapshot.at < 0 || snapshot.at > now || !Array.isArray(snapshot.shares)) return null;
  const keys = new Set();
  let sum = 0;
  const shares = [];
  for (const share of snapshot.shares) {
    if (!share || typeof share.key !== 'string' || keys.has(share.key) ||
        !Number.isSafeInteger(share.createdAt) || share.createdAt < 0 || share.createdAt > snapshot.at ||
        !Number.isSafeInteger(share.revision) || share.revision < 1 ||
        !Number.isFinite(share.units) || share.units <= 0) return null;
    keys.add(share.key);
    sum += share.units;
    if (sum > 1 + 1e-12) return null;
    const current = eligibleVotes.get(share.key);
    if (now - share.createdAt < limit && current?.createdAt === share.createdAt &&
        current.revision === share.revision) shares.push(share);
  }
  return { at: snapshot.at, windowMs: limit, shares };
}

function verifyCubicRecovery(limit) {
  const roundTrip = value => JSON.parse(JSON.stringify(value));
  const vote = (rating, createdAt, revision) => ({ rating, createdAt, revision });
  const read = (row, votes, now) => projectRatingDecay(
    new Map([['actor', row]]), new Map([['actor', new Set(votes.keys())]]), now, 'smoothstep');
  let comparisons = 0;
  for (const [first, second] of [['photo/a', 'video/b'], ['video/b', 'photo/a']]) {
    const votes = new Map([[first, vote(4, 0, 1)], [second, vote(5, 15 * day, 2)]]);
    const original = snapshotShares(votes, 15 * day, limit);
    const remaining = new Map([[second, votes.get(second)]]);
    const continuous = read(original, remaining, limit);
    const naive = read(snapshotShares(remaining, limit, limit), remaining, limit);
    assert.deepEqual([continuous.credit, naive.credit], [0.04, 0.076]);
    assert.equal(recoverShares(null, remaining, limit, limit), null);
    assert.equal(recoverShares(original, remaining, limit, limit + 1), null);
    const invalid = roundTrip(original);
    invalid.shares[0].units = 1.1;
    assert.equal(recoverShares(invalid, remaining, limit, limit), null);
    assert.equal(recoverShares({ ...original, shares: [...original.shares, original.shares[0]] },
      remaining, limit, limit), null);
    assert.equal(recoverShares(original, new Map(), limit, limit).shares.length, 0);
    const replaced = new Map([[second, vote(5, 15 * day, 3)]]);
    assert.equal(recoverShares(original, replaced, limit, limit).shares.length, 0);

    // Compare every hour, including both expirations, plus their adjacent milliseconds.
    let restored = original;
    const times = new Set([limit - 1, limit + 1, limit + 15 * day - 1, limit + 15 * day + 1]);
    for (let hour = 0; hour <= 30 * 24; hour++) times.add(15 * day + hour * day / 24);
    let last = Infinity;
    for (const now of [...times].sort((a, b) => a - b)) {
      const active = new Map([...votes].filter(([, item]) => now - item.createdAt < limit));
      restored = recoverShares(roundTrip(restored), active, now, limit);
      assert.ok(restored);
      assert.equal(restored.shares.length, active.size);
      const actual = read(restored, active, now);
      assert.deepEqual(actual, read(original, active, now));
      assert.ok(actual.credit <= last);
      last = actual.credit;
      comparisons++;
    }
    assert.equal(last, 0);

    // A new vote from the same actor can lift credit. Repeated recovery
    // must neither revive the old vote nor reset the clock.
    const at = limit + day;
    const fresh = new Map([...remaining, [first, vote(5, at, 3)]]);
    const next = snapshotShares(fresh, at, limit);
    const recovered = recoverShares(roundTrip(next), fresh, at, limit);
    assert.deepEqual(recovered, next);
    assert.ok(read(recovered, fresh, at).credit > read(original, remaining, at).credit);
    const later = at + day;
    const replay = recoverShares(roundTrip(recovered), fresh, later, limit);
    assert.deepEqual(read(replay, fresh, later), read(next, fresh, later));
    assert.ok(read(replay, fresh, later).credit < read(next, fresh, at).credit);
    assert.deepEqual(recoverShares(original, fresh, later, limit).shares.map(s => s.key), [second]);
  }
  assert.equal(comparisons, 1450);
  console.log('[SCORING-R2.20] OBSERVE_ONLY cubic comparisons=' + comparisons +
    ' continuous=0.040 naive=0.076 restored=0.040');
}

// R2.21. Simulate an independent, complete allocation-time source. Its
// generation advances on interactions, not on reads or loss of eligibility.
function repairAllocation(cache, source, eligible, now, limit, currentGeneration) {
  if (!source || source.complete !== true || !Number.isSafeInteger(source.generation) ||
      source.generation !== currentGeneration || source.generation < 1 || source.windowMs !== limit || source.at > now ||
      !(source.votes instanceof Map) || cache?.generation > source.generation) return null;
  const expected = snapshotShares(source.votes, source.at, limit);
  if (!recoverShares(expected, source.votes, source.at, limit)) return null;
  const canonical = { generation: source.generation, allocation: expected };
  const projection = recoverShares(expected, eligible, now, limit);
  if (!projection) return null;
  return { canonical, projection, repaired: !isDeepStrictEqual(cache, canonical) };
}

function verifyAllocationRepair(limit) {
  const at = 15 * day;
  const later = limit + day;
  const first = { rating: 4, createdAt: 0, revision: 1 };
  const second = { rating: 5, createdAt: at, revision: 2 };
  let repairs = 0;
  for (const [a, b] of [['photo/a', 'video/b'], ['video/b', 'photo/a']]) {
    const votes = new Map([[a, first], [b, second]]);
    const source = { complete: true, generation: 1, at, votes, windowMs: limit };
    const original = snapshotShares(votes, at, limit);
    const cache = { generation: 1, allocation: original };
    const survivor = new Map([[b, second]]);
    const partial = { ...original, shares: original.shares.slice(0, 1) };
    const altered = { ...original, shares: original.shares.map(s => ({ ...s, units: s.units / 2 })) };
    for (const damaged of [null, { ...cache, allocation: partial }, { ...cache, allocation: altered }]) {
      const fixed = repairAllocation(damaged, source, survivor, limit, limit, 1);
      assert.equal(fixed.repaired, true);
      assert.deepEqual(fixed.canonical, cache);
      const projected = projectRatingDecay(new Map([['actor', fixed.projection]]),
        new Map([['actor', new Set([b])]]), limit, 'smoothstep');
      assert.equal(projected.credit, 0.04);
      assert.equal(repairAllocation(fixed.canonical, source, survivor, later, limit, 1).repaired, false);
      repairs++;
    }
    const fresh = new Map([[a, { rating: 5, createdAt: later, revision: 3 }], [b, second]]);
    const next = { ...source, generation: 2, at: later, votes: fresh };
    const current = repairAllocation(cache, next, fresh, later, limit, 2);
    assert.equal(current.repaired, true);
    assert.deepEqual(current.projection, snapshotShares(fresh, later, limit));
    assert.equal(repairAllocation(current.canonical, source, fresh, later, limit, 2), null);
    assert.equal(repairAllocation(null, source, fresh, later, limit, 2), null);
    assert.equal(repairAllocation(cache, null, fresh, later, limit, 2), null);
    assert.equal(repairAllocation(cache, { ...next, complete: false }, fresh, later, limit, 2), null);
    const revoked = repairAllocation(cache, next, survivor, later, limit, 2);
    assert.deepEqual(revoked.projection.shares, current.projection.shares.filter(s => s.key === b));
    assert.equal(revoked.canonical.allocation.shares.length, 2);
    repairs++;
  }
  assert.equal(repairs, 8);
  console.log('[SCORING-R2.21] OBSERVE_ONLY repairs=' + repairs + ' restored=0.040');
}

// R2.22. Model the contributor fields after repairAuthorRatings rebuilds
// from current votes. No historical vote is retained by this test.
function verifyCurrentStateAmbiguity(limit) {
  const at = 15 * day;
  for (const [oldKey, key] of [['photo/a', 'video/b'], ['video/b', 'photo/a']]) {
    const recent = { rating: 5, createdAt: at, revision: 2 };
    const solo = new Map([[key, recent]]);
    const pair = new Map([[oldKey, { rating: 4, createdAt: 0, revision: 1 }], [key, recent]]);
    function replay(history) {
      const allocation = snapshotShares(history, at, limit);
      const current = new Map(history);
      current.delete(oldKey);
      const ratings = new Map([...current].map(([id, vote]) => [id, vote.rating]));
      const units = authorRatingUnits(ratings);
      const contributor = { ...units, keys: [...ratings.keys()], checkedAt: limit };
      const { credit } = projectRatingDecay(new Map([['actor', allocation]]),
        new Map([['actor', new Set(current.keys())]]), limit, 'smoothstep');
      return { current, contributor, credit };
    }
    const a = replay(solo);
    const b = replay(pair);
    assert.deepEqual(a.current, b.current);
    assert.deepEqual(a.contributor, b.contributor);
    assert.deepEqual([a.credit, b.credit], [0.076, 0.04]);
    // A rebuilt contributor is not a complete allocation-time source.
    assert.equal(repairAllocation(null, b.contributor, b.current, limit, limit, 1), null);
  }
  console.log('[SCORING-R2.22] OBSERVE_ONLY histories=4 current-only=ambiguous');
}

// R2.23. One synthetic contributor in a disposable emulator project.
// The independent count detects truncation, not arbitrary edits to units.
export async function verifyStoredShares(store, limit) {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18080');
  assert.match(store.projectId, /^demo-selective-[a-f0-9]{8}$/);
  const head = store.doc('scoring_emulator_tests/decay');
  const row = head.collection('allocations').doc('actor');
  const save = (tx, generation, allocation) => {
    tx.set(head, { generation, count: allocation.shares.length });
    if (allocation.shares.length) tx.set(row, { generation, ...allocation });
    else tx.delete(row);
  };
  const recover = (eligible, now, expected) => store.runTransaction(async tx => {
    const marker = (await tx.get(head)).data();
    const snapshot = (await tx.get(row)).data();
    if (!snapshot || marker?.generation !== expected || snapshot.generation !== expected ||
        !Array.isArray(snapshot.shares) || marker.count !== snapshot.shares.length) return null;
    const active = recoverShares(snapshot, eligible, now, limit);
    if (!active) return null;
    if (active.shares.length !== marker.count) save(tx, expected + 1, active);
    return projectRatingDecay(new Map([['actor', active]]),
      new Map([['actor', new Set(eligible.keys())]]), now, 'smoothstep').credit;
  });
  try {
    for (const [old, current] of [['photo/a', 'video/b'], ['video/b', 'photo/a']]) {
      const votes = new Map([[old, { rating: 4, createdAt: 0, revision: 1 }],
        [current, { rating: 5, createdAt: 15 * day, revision: 2 }]]);
      const initial = snapshotShares(votes, 15 * day, limit);
      const start = old === 'photo/a' ? 1 : 4;
      await store.runTransaction(async tx => save(tx, start, initial));
      const saved = (await row.get()).data();
      assert.deepEqual(saved, { generation: start, ...initial });
      for (const share of saved.shares) {
        assert.deepEqual(Object.keys(share).sort(), ['createdAt', 'key', 'revision', 'units']);
      }
      await row.update({ shares: initial.shares.slice(1) });
      assert.equal(await recover(votes, 16 * day, start), null);
      await row.set(saved);
      votes.delete(old);
      await recover(votes, 20 * day, start);
      const retained = (await row.get()).data();
      assert.deepEqual(retained, { ...saved, generation: start + 1,
        shares: initial.shares.filter(s => s.key === current) });
      assert.equal(await recover(votes, limit, start), null);
      assert.equal(await recover(votes, limit, start + 1), 0.04);
      assert.deepEqual((await row.get()).data(), retained);
      await row.delete();
      assert.equal(await recover(votes, limit, start + 1), null);
      // Fault injection only. Restore the known fixture, never infer lost units.
      await row.set(retained);
      assert.equal(await recover(votes, limit + 15 * day, start + 1), 0);
      assert.equal((await row.get()).exists, false);
      await row.set(retained);
      assert.equal(await recover(votes, limit + 15 * day, start + 2), null);
      await row.delete();
    }
    // R2.24. Every retry reads the committed allocation. A revocation
    // removes only its own revision. A delayed writer must match both versions.
    const source = head.collection('eligibility').doc('actor');
    const at = 15 * day;
    const votes = new Map([['photo/a', { rating: 5, createdAt: at, revision: 1 }],
      ['video/b', { rating: 5, createdAt: at, revision: 2 }]]);
    const initial = snapshotShares(votes, at, limit);
    const seed = generation => store.runTransaction(async tx => {
      tx.set(source, { version: generation });
      save(tx, generation, initial);
    });
    const restore = (expected, version) => store.runTransaction(async tx => {
      const marker = (await tx.get(head)).data();
      const eligibility = (await tx.get(source)).data();
      if (marker?.generation !== expected || eligibility?.version !== version) return false;
      save(tx, expected + 1, initial);
      return true;
    });
    const revoke = (key, revision) => store.runTransaction(async tx => {
      const marker = (await tx.get(head)).data();
      const eligibility = (await tx.get(source)).data();
      const allocation = (await tx.get(row)).data();
      if (!allocation || allocation.generation !== marker.generation ||
          allocation.shares.length !== marker.count) return false;
      const shares = allocation.shares.filter(s => s.key !== key || s.revision !== revision);
      if (shares.length === marker.count) return false;
      tx.set(source, { version: eligibility.version + 1 });
      save(tx, marker.generation + 1, { at, windowMs: limit, shares });
      return true;
    });
    await seed(6);
    assert.equal(await restore(6, 6), true);
    await source.set({ version: 7 });
    const duplicate = await Promise.all([revoke('photo/a', 1), revoke('photo/a', 1)]);
    assert.equal(duplicate.filter(Boolean).length, 1);
    assert.equal(await restore(7, 7), false);
    assert.equal(await restore(8, 7), false);
    assert.equal(await restore(7, 8), false);
    assert.equal(await revoke('video/b', 1), false);
    assert.deepEqual((await row.get()).data().shares, initial.shares.filter(s => s.key === 'video/b'));
    await seed(9);
    assert.deepEqual(await Promise.all([revoke('photo/a', 1), revoke('video/b', 2)]), [true, true]);
    assert.equal(await restore(9, 9), false);
    assert.deepEqual((await head.get()).data(), { generation: 11, count: 0 });
    assert.deepEqual((await source.get()).data(), { version: 11 });
    assert.equal((await row.get()).exists, false);
    console.log('[SCORING-R2.24] OBSERVE_ONLY duplicate=1 distinct=2 stale=4 remaining=0');
  } finally {
    await store.recursiveDelete(head);
  }
  console.log('[SCORING-R2.23] OBSERVE_ONLY stored orders=2 retained=0.040 expired=0');
}
