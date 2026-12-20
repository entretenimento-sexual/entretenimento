// R1.6.19. Real Firestore emulator transactions, synthetic adult accounts.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { startCreditLifecycle } from './author-credit-lifecycle.mjs';
import { readCreditBatch, readCreditSource, sessions } from './author-credit-observer.mjs';
import { seedPublicMediaCompliance } from './media-e2e-compliance-fixture.mjs';
import { calculateAuthorRatingCredit } from '../../functions/lib/scoring/profile/author-rating-credit.policy.js';
import { reconcileAuthorRatings, RATING_CACHE_ITEMS } from '../../functions/lib/media/application/author-rating-observation.service.js';
import { bestCurrentCredit, incrementalCredit, now, owner as testOwner, responseEvidence, thread } from '../../functions/lib/scoring/profile/author-evidence.test.js';

function certifyParticipantWeight() {
  const actor = 'peer';
  const replies = responseEvidence(thread('comment', actor), testOwner, now);
  assert.equal(replies.length, 1);
  const state = incrementalCredit();
  const scores = [];
  for (const size of [8, 9, 10, 257, 10000]) {
    const items = new Map(Array.from({ length: size }, (_, i) => [(i % 2 ? 'photo/' : 'video/') + i, 5]));
    const score = state.refresh(actor, items, replies);
    scores.push(score);
    assert.equal(score, bestCurrentCredit({ ratings: new Map([[actor, items]]), events: replies }, new Set(), true));
    assert.equal(score, 0.156);
    assert.equal(state.refresh(actor, items, [], true), 0);
    assert.equal(state.refresh(actor, items, []), 0.153);
    const negative = new Map([...items.keys()].map(key => [key, 1]));
    assert.equal(state.refresh(actor, negative, replies), 0.14);
    assert.equal(state.refresh(actor, negative, []), 0);
    items.set('video/0', 1);
    const expected = bestCurrentCredit({ ratings: new Map([[actor, items]]), events: replies }, new Set(), true);
    assert.equal(state.refresh(actor, items, replies), expected);
    assert.equal(state.refresh(actor, new Map([...items].reverse()), replies), expected);
  }
  assert.equal(incrementalCredit().refresh(testOwner, new Map([['photo/self', 5]]), []), 0);
  return scores;
}

export async function certifyCreditScale(db, eligibleUserDocument) {
  const scope = randomUUID();
  const probes = sessions(db, scope).parent.collection('page_probes');
  const authors = Array.from({ length: 13 }, () => randomUUID());
  // A prefix match must never pull a neighbouring author's votes.
  authors[1] = authors[0] + '-peer';
  const actors = [randomUUID(), randomUUID()];
  const returning = randomUUID();
  const all = [...authors, ...actors, returning];
  const fixture = new Map();
  const workers = [];
  const pairs = [];
  const track = path => {
    const ref = db.doc(path);
    fixture.set(path, ref);
    return ref;
  };
  const since = Date.now() - 1000;
  const media = ['photo', 'video', 'photo', 'video', 'photo'];
  const ratings = new Map(media.map((kind, i) => [kind + '/item' + i, 5]));
  const blocks = actors.map((uid, i) => track('users/' + uid + '/blocks/' + authors.at(-i - 1)));

  async function expectScores(blocked) {
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      const actual = await db.getAll(...pairs.map(pair => pair.route));
      const mismatches = [];
      actual.forEach((doc, i) => {
        const { expected, actor, owner, paths } = pairs[i];
        const score = blocked && blocks[actors.indexOf(actor)].id === owner ? 0 : expected;
        const row = doc.data();
        if (row?.score !== score || !paths.every(path => row.paths.includes(path))) {
          mismatches.push({ pair: i, score, actual: row?.score, dependencies: row?.paths.length });
        }
      });
      if (!mismatches.length) return;
      if (Date.now() + 200 >= deadline) assert.fail('Scale mismatch ' + JSON.stringify(mismatches.slice(0, 4)));
      await delay(200);
    }
    assert.fail('Timed out waiting for equivalent credits');
  }

  async function waitForMedia(route, actor, owner, current, changed = []) {
    const id = (await route.get()).get('id');
    const session = sessions(db, route.id).doc(id);
    const job = session.parent.parent.collection('pending').doc(id);
    const revisions = await Promise.all(changed.map(async ref => ({
      source: ref.path, revision: (await ref.get()).updateTime?.toMillis() ?? null,
    })));
    const expected = bestCurrentCredit({ ratings: new Map([[actor, current]]), events: [] },
      new Set(), true, { owner, now: Date.now() });
    const until = Date.now() + 45000;
    let row;
    do {
      const receipts = await session.collection('receipts').get();
      const [progress, pending] = await db.getAll(route, job);
      row = progress.data();
      const delivered = revisions.every(({ source, revision }) => receipts.docs.some(receipt =>
        receipt.get('source') === source && receipt.get('revision') === revision &&
        progress.updateTime.valueOf() >= receipt.createTime.valueOf()));
      assert.ok(!pending.get('failed'), 'media job exhausted retries');
      const matches = current.size > RATING_CACHE_ITEMS
        ? row?.media === null && [...current.keys()].every(key => {
          const [kind, item] = key.split('/');
          return row.paths.includes('public_profiles/' + owner + '/public_' + kind + 's/' + item + '/ratings/' + actor);
        })
        : row?.media?.length === current.size && row.media.every(item => current.get(item.key) === item.rating);
      if (delivered && !pending.exists && row?.score === expected && matches) return row;
      await delay(150);
    } while (Date.now() < until);
    assert.fail('Credit diverged from full recomputation: ' + JSON.stringify({ expected, actual: row?.score }));
  }

  async function certifyMediaChanges() {
    // A completed block/unblock cycle provides a fresh, full reconciliation
    // after asynchronous media settings have propagated from the seed.
    const { actor, owner, route, paths } = pairs.find(pair =>
      pair.actor === actors[0] && pair.owner === blocks[0].id);
    const current = new Map(ratings);
    const photo = db.doc(paths[0]);
    const video = db.doc(paths[1]);
    const saved = (await photo.get()).data();
    await photo.update({ rating: 4 });
    current.set('photo/item0', 4);
    const single = await waitForMedia(route, actor, owner, current, [photo]);
    assert.equal(single.mediaDelta, true, JSON.stringify({
      reads: single.voteReads, completed: single.completed, retries: single.retries, reason: single.mode,
    }));
    assert.equal(single.voteReads, 1);

    // Both changes must survive either trigger order or a single coalesced job.
    await db.batch().delete(photo).update(video, { rating: 2 }).commit();
    current.delete('photo/item0');
    current.set('video/item1', 2);
    await waitForMedia(route, actor, owner, current, [photo, video]);
    await db.batch().create(photo, saved).update(video, { rating: 5 }).commit();
    await waitForMedia(route, actor, owner, ratings, [photo, video]);
    await expectScores(false);
  }

  async function certifyNinthVote() {
    const { actor, owner, route } = pairs.find(pair => pair.actor === actors[0] && pair.owner === authors[2]);
    const rollup = track('users/' + owner + '/author_rating_observations/v1');
    const contribution = track(rollup.path + '/contributors/' + actor);
    const current = new Map(ratings);
    const events = media.map((kind, i) => ({ kind, actorUid: actor, itemId: 'item' + i }));
    const batch = db.batch();
    let ninth;
    for (let i = 5; i <= 8; i++) {
      const kind = i % 2 ? 'photo' : 'video';
      const id = 'item' + i;
      const common = {
        ownerUid: owner, assetVersion: since, visibility: 'PUBLIC', moderationStatus: 'APPROVED',
        ...(kind === 'photo' ? { reactionsEnabled: true } : { ratingsEnabled: true }),
      };
      const path = 'public_profiles/' + owner + '/public_' + kind + 's/' + id;
      batch.create(track('users/' + owner + '/' + kind + '_publications/' + id),
        { ...common, [kind + 'Id']: id, isPublished: true });
      batch.create(track(path), { ...common, id, mediaType: kind.toUpperCase(), publishedAt: since });
      const vote = track(path + '/ratings/' + actor);
      if (i === 8) {
        ninth = vote;
        continue;
      }
      batch.create(vote, { uid: actor, rating: 5, assetVersion: since, createdAt: since });
      current.set(kind + '/' + id, 5);
      events.push({ kind, actorUid: actor, itemId: id });
    }
    await batch.commit();
    await waitForMedia(route, actor, owner, current);
    const eight = await reconcileAuthorRatings(db, owner, events);
    assert.equal(eight.sampleCredit, 0.153);
    const change = { actorUid: actor, kind: 'video', itemId: 'item8' };
    await ninth.create({ uid: actor, rating: 5, assetVersion: since, createdAt: since });
    current.set('video/item8', 5);
    const nine = await reconcileAuthorRatings(db, owner, change);
    assert.equal(nine.sampleCredit, eight.sampleCredit);
    assert.equal((await contribution.get()).get('rescan'), true);
    await waitForMedia(route, actor, owner, current, [ninth]);
    await ninth.update({ rating: 1 });
    current.set('video/item8', 1);
    const revised = await reconcileAuthorRatings(db, owner, change);
    assert.equal(revised.sampleCredit, calculateAuthorRatingCredit(new Map([[actor, current]])));
    assert.ok(revised.sampleCredit > 0 && revised.sampleCredit < nine.sampleCredit);
    await waitForMedia(route, actor, owner, current, [ninth]);

    // An older exclusion did not retain keys. Recover the real votes on rotation.
    await db.batch().set(rollup, { photos: 0, videos: 0, checkedAt: since })
      .set(contribution, { excludedUntil: Date.now() + 60000, checkedAt: since }).commit();
    assert.equal((await reconcileAuthorRatings(db, owner)).sampleCredit, revised.sampleCredit);
    await ninth.delete();
    current.delete('video/item8');
    assert.equal((await reconcileAuthorRatings(db, owner, change)).sampleCredit, eight.sampleCredit);
    assert.equal((await contribution.get()).get('keys').length, 8);
    await waitForMedia(route, actor, owner, current, [ninth]);
    console.log('[SCORING-R1.6.23] PASS ninth vote and community continuity', JSON.stringify({
      eight: eight.sampleCredit, nine: nine.sampleCredit, revised: revised.sampleCredit,
      community: certifyParticipantWeight(),
    }));
  }

  async function certifyContinuation() {
    // The first 256 votes reference removed assets. Only the last two votes
    // have live publications, one for each author, with the same timestamp.
    const [firstOwner, lastOwner] = authors;
    const votes = db.batch();
    const vote = (owner, id) => {
      const ref = track('public_profiles/' + owner + '/public_photos/' + id + '/ratings/' + returning);
      votes.create(ref, { uid: returning, rating: 5, assetVersion: since, createdAt: since });
    };
    for (let i = 0; i < 256; i++) vote(firstOwner, 'gone' + String(i).padStart(3, '0'));
    vote(firstOwner, 'item0');
    vote(lastOwner, 'item0');
    await votes.commit();

    const launch = async () => {
      const worker = await startCreditLifecycle(db, returning, since, scope);
      workers.push(worker);
      return worker;
    };
    const expected = owner => bestCurrentCredit({
      ratings: new Map([[returning, new Map([['photo/item0', 5]])]]), events: [],
    }, new Set(), true, { owner, now: Date.now() });
    const first = await launch();
    const initial = await first.stop();
    assert.equal(initial.discoveryReads, 256);
    assert.equal(initial.checkpointWrites, 1);
    assert.equal(initial.opened, 1);
    const before = (await first.routeFor(firstOwner).get()).data();
    assert.ok(before.score > 0);
    assert.equal(before.score, expected(firstOwner), 'vote 257 must count on the first complete pair calculation');
    assert.equal((await first.routeFor(lastOwner).get()).exists, false);

    const second = await launch();
    const resumed = await second.stop();
    assert.equal(resumed.resumed, true);
    assert.equal(resumed.discoveryReads, 2, 'do not reread the first discovery slice');
    assert.equal(resumed.opened, 1);
    assert.equal(resumed.checkpointWrites, 1);
    const after = (await second.routeFor(firstOwner).get()).data();
    assert.equal(after.id, before.id);
    assert.equal(after.score, before.score);
    const tail = (await second.routeFor(lastOwner).get()).data();
    assert.equal(tail.score, expected(lastOwner));
    assert.equal(tail.score, before.score);
    const route = second.routeFor(firstOwner);
    const activeVote = db.doc('public_profiles/' + firstOwner + '/public_photos/item0/ratings/' + returning);
    await route.update({ failFirst: true });
    await activeVote.update({ rating: 4 });
    const recovered = await waitForMedia(route, returning, firstOwner, new Map([['photo/item0', 4]]), [activeVote]);
    assert.ok(recovered.retries > after.retries);
    assert.equal(recovered.mediaDelta, true);
    assert.equal(recovered.voteReads, 1);
    assert.equal(recovered.id, before.id);
    assert.equal((await second.routeFor(lastOwner).get()).get('score'), tail.score);
    console.log('[SCORING-R1.6.22] PASS incremental media recovery', JSON.stringify({
      openingVotes: initial.ratingReads, updateVotesPerAttempt: recovered.voteReads,
      retries: recovered.retries - after.retries, before: before.score, after: recovered.score,
    }));
    console.log('[SCORING-R1.6.21] PASS continuation', JSON.stringify({
      before: initial.discoveryReads, after: resumed.discoveryReads, scores: [after.score, tail.score],
      firstPairVotes: initial.ratingReads, checkpointWrites: initial.checkpointWrites + resumed.checkpointWrites,
    }));
  }

  try {
    // All records tie, including the two on opposite sides of a slice.
    const boundary = db.batch();
    for (let i = 0; i < 257; i++) boundary.create(probes.doc(), { createdAt: since });
    await boundary.commit();
    try {
      const read = page => page.get();
      const full = await readCreditSource(probes, read);
      assert.equal(new Set(full.map(doc => doc.id)).size, 257);
      const first = await readCreditBatch(probes, read);
      assert.equal(first.rows.length, 256);
      await first.rows.at(-1).ref.delete();
      const last = await readCreditBatch(probes, read, first.next);
      assert.equal(last.next, null);
      assert.deepEqual(last.rows.map(doc => doc.id), [full.at(-1).id]);
    } finally {
      const cleanup = db.batch();
      for (const doc of (await probes.get()).docs) cleanup.delete(doc.ref);
      await cleanup.commit();
    }
    const seed = db.batch();
    for (const uid of all) {
      seed.create(track('users/' + uid), eligibleUserDocument(uid, uid + '@example.test', 'user' + uid.slice(0, 10)));
      seed.create(track('public_profiles/' + uid), { uid });
      track('age_eligibility_records/' + uid);
    }
    await seed.commit();
    await seedPublicMediaCompliance(db, all);
    const assets = db.batch();
    const votes = actors.map(() => db.batch());
    authors.forEach((owner, index) => {
      media.forEach((kind, i) => {
        const id = 'item' + i;
        const photo = kind === 'photo';
        const common = {
          ownerUid: owner, assetVersion: since, visibility: 'PUBLIC', moderationStatus: 'APPROVED',
          ...(photo ? { reactionsEnabled: true } : { ratingsEnabled: true }),
        };
        const path = 'public_profiles/' + owner + '/public_' + kind + 's/' + id;
        assets.create(track('users/' + owner + '/' + kind + '_publications/' + id),
          { ...common, [kind + 'Id']: id, isPublished: true });
        assets.create(track(path), { ...common, id, mediaType: photo ? 'PHOTO' : 'VIDEO', publishedAt: since });
        actors.forEach((uid, voter) => {
          // Reverse recipient order. Five votes tie on each timestamp, including
          // votes 64 and 65 at the page boundary.
          const createdAt = since + (voter ? authors.length - index : index);
          votes[voter].create(track(path + '/ratings/' + uid), { uid, rating: 5, assetVersion: since, createdAt });
        });
      });
    });
    await assets.commit();
    await Promise.all(votes.map(batch => batch.commit()));

    const start = performance.now();
    const cpu = process.cpuUsage();
    const rss = process.memoryUsage.rss();
    const launches = await Promise.allSettled(actors.map(async actor => {
      const worker = await startCreditLifecycle(db, actor, since, scope, { intervalMs: 250 });
      workers.push(worker);
      for (const owner of authors) {
        const expected = bestCurrentCredit({ ratings: new Map([[actor, ratings]]), events: [] },
          new Set(), true, { owner, now: Date.now() });
        const paths = media.map((kind, i) =>
          'public_profiles/' + owner + '/public_' + kind + 's/item' + i + '/ratings/' + actor);
        pairs.push({ actor, owner, expected, paths, route: worker.routeFor(owner) });
      }
    }));
    for (const result of launches) if (result.status === 'rejected') throw result.reason;
    assert.equal(pairs.length, 26);
    assert.equal(new Set(pairs.map(pair => pair.expected)).size, 1);
    assert.ok(pairs[0].expected > 0);
    await expectScores(false);
    const stats = await Promise.all(workers.map(worker => worker.stop()));
    const elapsedMs = Math.round(performance.now() - start);
    const used = process.cpuUsage(cpu);
    const rssDelta = process.memoryUsage.rss() - rss;
    for (const stat of stats) {
      assert.equal(stat.opened, authors.length);
      assert.equal(stat.discoveryReads, 65);
      assert.equal(stat.ratingReads, stat.transactions * media.length, 'only five votes per pair and attempt');
      assert.ok(stat.ticks >= 2);
      assert.equal(stat.writes, authors.length * 3);
    }
    const baselineReads = 2314; // R1.6.19, commit e7f2a6a0, same fixture and counters.
    const reads = stats.reduce((sum, stat) => sum + stat.discoveryReads + stat.routeReads + stat.reads, 0);
    const writes = stats.reduce((sum, stat) => sum + stat.writes, 0);
    assert.ok(reads < baselineReads, 'opening cost regressed');
    assert.equal(writes, 78);
    assert.equal(pairs[0].expected, 0.153);
    // Independent event workers must revoke only the two affected pairs.
    await Promise.all(blocks.map(ref => ref.set({ isBlocked: true })));
    await expectScores(true);
    await Promise.all(blocks.map(ref => ref.delete()));
    await expectScores(false);
    await certifyMediaChanges();
    console.log('[SCORING-R1.6.20] PASS pair reads', JSON.stringify({
      baselineReads, reads, writes, saved: baselineReads - reads, readsPerPair: reads / pairs.length,
    }));
    console.log('[SCORING-R1.6.19] PASS scale', JSON.stringify({
      authors: authors.length, actors: actors.length, votes: 130, pairs: pairs.length, score: pairs[0].expected,
      elapsedMs, cpuMs: Math.round((used.user + used.system) / 1000), rssDelta, stats,
    }));
    await certifyNinthVote();
    await certifyContinuation();
  } finally {
    await Promise.allSettled(workers.map(worker => worker.stop()));
    // Remove routes first to fence off late deliveries before deleting sources.
    for (const owner of authors) {
      for (const worker of workers) {
        const route = worker.routeFor(owner);
        const id = (await route.get()).get('id');
        if (!id) continue;
        await route.delete();
        const saved = sessions(db, route.id).doc(id);
        const cleanup = db.batch().delete(saved).delete(saved.parent.parent.collection('pending').doc(id));
        for (const name of ['fixed', 'receipts']) {
          for (const doc of (await saved.collection(name).get()).docs) cleanup.delete(doc.ref);
        }
        await cleanup.commit();
      }
    }
    const refs = [...fixture.values()];
    for (let i = 0; i < refs.length; i += 400) {
      const cleanup = db.batch();
      for (const ref of refs.slice(i, i + 400)) cleanup.delete(ref);
      await cleanup.commit();
    }
  }
}
