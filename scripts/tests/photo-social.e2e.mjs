import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import {
  deleteApp as deleteClientApp,
  initializeApp as initializeClientApp,
} from 'firebase/app';
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  deleteUser,
  getAuth,
} from 'firebase/auth';
import {
  connectFunctionsEmulator,
  getFunctions,
  httpsCallable,
} from 'firebase/functions';
import {
  applicationDefault,
  deleteApp as deleteAdminApp,
  initializeApp as initializeAdminApp,
} from 'firebase-admin/app';
import { FieldPath, getFirestore } from 'firebase-admin/firestore';
import {
  connectFirestoreEmulator, doc, getDocFromServer, getFirestore as clientFirestore, setDoc, terminate,
} from 'firebase/firestore';

import { seedPublicMediaCompliance } from './media-e2e-compliance-fixture.mjs';

const PROJECT_ID = 'demo-entretenimento-media-e2e';
const STORAGE_BUCKET = `${PROJECT_ID}.appspot.com`;
const HOST = '127.0.0.1';
const AUTH_PORT = 19099;
const FIRESTORE_PORT = 18080;
const FUNCTIONS_PORT = 15001;
const WAIT_TIMEOUT_MS = 20_000;
const WAIT_INTERVAL_MS = 150;

process.env.GCLOUD_PROJECT = PROJECT_ID;
process.env.GCP_PROJECT = PROJECT_ID;
process.env.FIRESTORE_EMULATOR_HOST = `${HOST}:${FIRESTORE_PORT}`;
process.env.FIREBASE_AUTH_EMULATOR_HOST = `${HOST}:${AUTH_PORT}`;

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

// Exercise recovery with a fresh Firestore client and only the durable records.
async function certifyMediaRecovery(db, media, window, events) {
  const { advanceMediaWindow, buildMediaFragment, mediaSignalSnapshot, openMediaWindowShadow } =
    await import('../../functions/lib/scoring/media/media-signal-relevance.shadow.js');
  const { mediaPartition, MEDIA_PARTITIONS, MEDIA_REBUILD_PAGE_SIZE } =
    await import('../../functions/lib/scoring/media/media-signal-window.shadow.js');
  const split = (interval, rows) => Array.from({ length: MEDIA_PARTITIONS }, (_, i) =>
    buildMediaFragment(interval, i, rows.filter(event => mediaPartition(event.actor) === i), [], () => ({})));
  const fragments = split(window, events);
  const state = mediaSignalSnapshot(window, events, [], window.through);
  const records = media.collection('testSignalWindows');
  const refs = fragments.map(part => records.doc(part.partition + '-' + part.windowId));
  const recoveryApp = initializeAdminApp({ projectId: PROJECT_ID }, 'media-recovery-' + randomUUID());
  try {
    const writer = openMediaWindowShadow(db, window);
    const index = mediaPartition(events[0].actor);
    const partial = fragments.filter(part => part.partition !== index);
    await Promise.all(partial.map(writer.persist));
    const restart = getFirestore(recoveryApp);
    const recovered = openMediaWindowShadow(restart, window);
    assert.deepEqual(await recovered.close(), { status: 'pending', missing: [index] });
    assert.equal((await records.get()).size, MEDIA_PARTITIONS - 1);
    const saved = await Promise.all(fragments.map(recovered.persist));
    assert.equal(saved.filter(status => status === 'created').length, 1);
    assert.equal(saved.filter(status => status === 'replayed').length, MEDIA_PARTITIONS - 1);
    await assert.rejects(refs[0].create(fragments[0]), error => error.code === 6);
    await assert.rejects(recovered.persist({ ...fragments[index], pulses: [] }), /Conflicting media fragment/);
    const stored = (await db.getAll(...refs)).map(doc => doc.data());
    const checkpoint = advanceMediaWindow(window, stored.reverse());
    assert.deepEqual(checkpoint.state, state);
    assert.equal(advanceMediaWindow(window, stored, checkpoint), checkpoint);
    const results = await Promise.all([writer.close(), recovered.close()]);
    assert.deepEqual(results.map(row => row.status).sort(), ['closed', 'replayed']);
    for (const row of results) assert.deepEqual(row.checkpoint, checkpoint);
    assert.equal((await records.get()).size, MEDIA_PARTITIONS + 2);

    const next = { ...window, after: window.through, through: window.through + 1000 };
    const newLike = {
      target: window.target, actor: 'synthetic-second', id: 'second', eligible: true,
      kind: 'like', createdAt: next.through,
    };
    const second = openMediaWindowShadow(restart, next);
    await Promise.all(split(next, [newLike]).map(second.persist));
    await assert.rejects(openMediaWindowShadow(db, { ...next, after: next.after + 1 }).close(), /predecessor/);
    await assert.rejects(openMediaWindowShadow(db, { ...window, assetVersion: window.assetVersion + 1 }).close(),
      /Stale media version/);
    await assert.rejects(openMediaWindowShadow(db, { ...window, through: next.through }).close(),
      /Conflicting media successor/);
    await second.close(); // Simulate loss of the acknowledgement after commit.
    const receipt = await openMediaWindowShadow(db, next).close();
    assert.equal(receipt.status, 'replayed');
    assert.deepEqual(receipt.checkpoint.state, mediaSignalSnapshot(next, [...events, newLike], [], next.through));
    assert.deepEqual((await writer.close()).checkpoint, checkpoint);
    assert.equal((await records.get()).size, 2 * (MEDIA_PARTITIONS + 2));
    console.log('[SCORING-R1.6.27]', window.kind, 'recovered 15/16, single close, replay, two linked windows');
    const vote = events.find(row => row.kind === 'rating');
    const revised = { ...vote, value: 2 };
    const correction = {
      target: window.target, assetVersion: window.assetVersion, through: next.through,
      complete: true, eligible: true, events: [revised, newLike], comments: [],
    };
    const expected = receipt.checkpoint.digest;
    const third = { ...next, after: next.through, through: next.through + 1000 };
    const staged = openMediaWindowShadow(db, third);
    const future = { ...newLike, actor: 'third', id: 'third', createdAt: third.through };
    const staleParts = split(third, [future]);
    await Promise.all(staleParts.map(staged.persist));
    await assert.rejects(second.rebuild(expected, { ...correction, complete: false }), /scope/);
    const ordered = [...correction.events].sort((a, b) => a.actor < b.actor ? -1 : 1);
    const source = { target: next.target, assetVersion: next.assetVersion, through: next.through,
      eligible: true, snapshotId: 'frozen-correction', count: ordered.length };
    const pages = second.pages(expected, source);
    await assert.rejects(pages.finish(), /Incomplete/);
    await pages.append(0, ordered.slice(0, 1));
    const restartPages = openMediaWindowShadow(db, next).pages(expected, source);
    assert.equal((await restartPages.progress()).offset, 1);
    await assert.rejects(restartPages.append(0, ordered), /offset/);
    await assert.rejects(restartPages.reduce(), /Incomplete/);
    await restartPages.append(1, ordered.slice(1));
    assert.equal(await restartPages.reduce(1), false);
    await assert.rejects(pages.finish(), /Incomplete/);
    assert.equal((await pages.progress()).consumed, 1);
    assert.equal(await pages.reduce(1), true);
    assert.deepEqual((await second.close()).checkpoint, receipt.checkpoint);
    const updated = await restartPages.finish();
    assert.equal((await pages.finish()).status, 'replayed');
    console.log('[SCORING-R1.6.29]', window.kind, 'resumed input and chronological pass, atomic publication');
    assert.equal(updated.status, 'corrected');
    const reopened = openMediaWindowShadow(db, next);
    assert.equal((await reopened.rebuild(expected, correction)).status, 'replayed');
    assert.deepEqual((await reopened.close()).checkpoint, updated.checkpoint);
    assert.deepEqual(updated.checkpoint.state, mediaSignalSnapshot(next, [revised, newLike], [], next.through));
    assert.equal(updated.checkpoint.state.ratings.at, vote.createdAt);
    await assert.rejects(reopened.rebuild(expected, { ...correction, events: [] }), /Stale media correction/);
    await assert.rejects(writer.close(), /Superseded/);
    await assert.rejects(staged.close(), /Stale media baseline/);
    const blocked = await reopened.rebuild(updated.digest, { ...correction, eligible: false });
    assert.equal(blocked.checkpoint, null);
    await assert.rejects(pages.finish(), /Stale media correction/);
    await assert.rejects(second.close(), /Media unavailable/);
    await assert.rejects(staged.close(), /Media unavailable/);
    const restored = await second.rebuild(blocked.digest, correction);
    assert.deepEqual(restored.checkpoint.state, updated.checkpoint.state);
    const active = { ...third, revision: restored.digest };
    const resumed = openMediaWindowShadow(db, active);
    await assert.rejects(resumed.persist(staleParts[0]), /Invalid media fragment/);
    await Promise.all(split(active, [future]).map(resumed.persist));
    const advanced = await resumed.close();
    assert.equal(advanced.status, 'closed');
    assert.deepEqual(advanced.checkpoint.state,
      mediaSignalSnapshot(active, [revised, newLike, future], [], active.through));
    await assert.rejects(second.rebuild(restored.digest, correction), /latest media window/);
    assert.deepEqual((await resumed.close()).checkpoint, advanced.checkpoint);
    if (window.kind === 'photo') {
      // R3.6. The first and second comments by one actor straddle a page.
      // Moderating the older one must promote the next eligible time, not today.
      const day = 86_400_000;
      const origin = Math.floor(active.through / day) * day - 45 * day;
      const activity = [revised, newLike, future];
      const comments = Array.from({ length: 130 }, (_, i) => ({
        target: active.target, id: 'c-' + i, eligible: true,
        actor: '!-fixture-' + String(Math.min(i, 127)).padStart(3, '0'),
        createdAt: i < 127 ? origin - 60 * day : origin + (i - 127) * 3600000,
      }));
      const initial = await resumed.rebuild(advanced.checkpoint.digest, {
        ...correction, through: active.through, events: activity, comments,
      });
      const moderated = comments.map((entry, i) => i === 127 ? { ...entry, eligible: false } : entry);
      const input = [...activity, ...moderated.map(entry => ({ ...entry, kind: 'comment' }))]
        .sort((a, b) => a.actor < b.actor ? -1 : a.actor > b.actor ? 1 : a.createdAt - b.createdAt);
      const boundary = input.findIndex(entry => entry.id === 'c-127') + 1;
      assert.equal(input[boundary].id, 'c-128');
      const originPage = { ...source, through: active.through, count: input.length,
        snapshotId: 'moderated-old-comment' };
      const start = resumed.pages(initial.digest, originPage);
      const cut = 128;
      assert.equal(boundary, cut);
      await start.append(0, input.slice(0, cut));
      const continued = openMediaWindowShadow(restart, active).pages(initial.digest, originPage);
      assert.equal((await continued.progress()).offset, cut);
      await assert.rejects(continued.finish(), /Incomplete/);
      assert.deepEqual((await resumed.close()).checkpoint, initial.checkpoint);
      await continued.append(cut, input.slice(cut));
      assert.equal(await continued.reduce(1), false);
      const finalPass = resumed.pages(initial.digest, originPage);
      assert.equal(await finalPass.reduce(), true);
      const result = await finalPass.finish();
      assert.equal(result.status, 'corrected');
      const reference = mediaSignalSnapshot(active, activity, comments.filter((_, i) => i !== 127), active.through);
      assert.deepEqual(result.checkpoint.state, reference);
      assert.equal(reference.comments.at, origin + 3600000);
      assert.equal((await continued.finish()).status, 'replayed');
      assert.deepEqual((await resumed.close()).checkpoint, result.checkpoint);
      console.log('[SCORING-R3.6] OBSERVE_ONLY comments=130 removed=1 inputPages=2 resumed=2 replayed=1');
      // R3.7. Independent frozen source in canonical actor/time order. The
      // committed offset is also the next ordinal, so no second cursor write.
      const snapshotId = 'persisted-comments-' + randomUUID();
      const sourceRows = records.doc(snapshotId).collection('input');
      const key = index => String(index).padStart(12, '0');
      const limit = MEDIA_REBUILD_PAGE_SIZE;
      const historySize = 3 * limit + 1;
      const tail = [...activity].sort((a, b) => a.actor < b.actor ? -1 : a.actor > b.actor ? 1 : a.createdAt - b.createdAt);
      const frozen = { ...originPage, snapshotId, count: historySize + tail.length };
      const eventAt = index => {
        if (index >= historySize) return tail[index - historySize];
        const group = Math.floor(index / (limit + 1));
        return {
          kind: 'comment', target: active.target, actor: '!-history-' + group,
          id: 'history-' + key(index), createdAt: origin + group * day + index * 1000,
          eligible: index !== limit + 1,
        };
      };
      for (let base = 0; base < frozen.count; base += limit) {
        const batch = db.batch();
        for (let i = base; i < Math.min(base + limit, frozen.count); i++) {
          batch.create(sourceRows.doc(key(i)), eventAt(i));
        }
        await batch.commit();
      }
      // R3.8. The manifest is created only once the fixture is complete.
      const manifest = records.doc(snapshotId);
      const sealed = await manifest.create({ revision: 1 });
      let version = sealed.writeTime;
      const open = client => openMediaWindowShadow(client, active).pages(result.digest, {
        ...frozen, manifestVersion: version,
      });
      let peak = 0;
      let read = 0;
      let pageCount = 0;
      let progressChecks = 0;
      async function readNext(client, expectedOffset) {
        const job = open(client);
        progressChecks++;
        const { offset } = await job.progress();
        assert.equal(offset, expectedOffset, 'Unexpected persisted cursor');
        if (offset === frozen.count) return false;
        const query = client.collection(sourceRows.path).orderBy(FieldPath.documentId());
        const page = await (offset ? query.startAfter(key(offset - 1)) : query).limit(limit).get();
        read += page.size;
        pageCount++;
        assert.equal(page.size, Math.min(limit, frozen.count - offset));
        const events = page.docs.map((doc, i) => {
          assert.equal(doc.id, key(offset + i), 'Missing or repeated source row');
          return doc.data();
        });
        const committed = await job.append(offset, events);
        assert.equal(committed, offset + page.size);
        peak = Math.max(peak, page.size);
        // R3.10. A committed final page already proves input completion.
        return committed < frozen.count;
      }
      assert.equal(await readNext(db, 0), true);
      const staleJob = open(restart);
      assert.equal((await staleJob.progress()).offset, limit);
      const change = db.batch();
      change.update(sourceRows.doc(key(0)), { eligible: false });
      change.update(manifest, { revision: 2 });
      await change.commit();
      // R3.9. Stop before fetching the next page. A page already in flight
      // must also fail its transactional version check.
      await assert.rejects(readNext(restart, limit), /Stale media history/);
      assert.equal(read, limit);
      assert.equal(pageCount, 1);
      await assert.rejects(staleJob.append(limit, [eventAt(limit)]), /Stale media history/);
      await assert.rejects(staleJob.reduce(), /Stale media history/);
      const skipped = frozen.count - read;
      await assert.rejects(staleJob.finish(), /Stale media history/);
      assert.deepEqual((await resumed.close()).checkpoint, result.checkpoint);
      version = (await manifest.get()).updateTime;
      assert.ok(version && !version.isEqual(sealed.writeTime));
      peak = read = pageCount = progressChecks = 0;
      assert.equal(await readNext(db, 0), true);
      await assert.rejects(open(restart).finish(), /Incomplete/);
      while (await readNext(restart, read)) assert.ok(pageCount <= Math.ceil(frozen.count / limit));
      assert.equal(read, frozen.count);
      assert.equal(progressChecks, pageCount, 'Redundant input progress lookup');
      assert.equal(peak, limit);
      assert.equal(pageCount, Math.ceil(frozen.count / limit));
      assert.deepEqual((await resumed.close()).checkpoint, result.checkpoint);
      const job = open(db);
      assert.equal(await job.reduce(1), false);
      assert.equal(await open(restart).reduce(), true);
      const published = await job.finish();
      // Only the earliest eligible contribution per actor/day survives.
      const representatives = [1, limit + 2, 2 * (limit + 1)].map(eventAt);
      const expectedState = mediaSignalSnapshot(active, activity, representatives, active.through);
      assert.deepEqual(published.checkpoint.state, expectedState);
      assert.equal((await open(restart).finish()).status, 'replayed');
      assert.deepEqual((await resumed.close()).checkpoint, published.checkpoint);
      await assert.rejects(staleJob.finish(), /Stale media history/);
      await manifest.update({ revision: 3 });
      await assert.rejects(job.reduce(), /Stale media history/);
      await assert.rejects(job.finish(), /Stale media history/);
      assert.deepEqual((await resumed.close()).checkpoint, published.checkpoint);
      console.log('[SCORING-R3.10] OBSERVE_ONLY', JSON.stringify({
        progressChecks, pageCount, read, terminalLookups: progressChecks - pageCount,
      }));
      console.log('[SCORING-R3.9] OBSERVE_ONLY', JSON.stringify({ stoppedAt: limit, skipped }));
      console.log('[SCORING-R3.8] OBSERVE_ONLY staleRejected=2 restarted=1 sameCount=1');
      console.log('[SCORING-R3.7] OBSERVE_ONLY', JSON.stringify({
        read, peak, pageCount, resumed: true, replayed: true,
      }));
    }
    console.log('[SCORING-R1.6.28]', window.kind, 'corrected, blocked, restored, stale fragments fenced, resumed');
    return state;
  } finally {
    await deleteAdminApp(recoveryApp);
    await db.recursiveDelete(records);
  }
}

async function waitFor(label, readValue, predicate) {
  const deadline = Date.now() + WAIT_TIMEOUT_MS;
  let lastValue;

  while (Date.now() < deadline) {
    lastValue = await readValue();
    if (predicate(lastValue)) {
      return lastValue;
    }
    await delay(WAIT_INTERVAL_MS);
  }

  throw new Error(`Timeout aguardando ${label}: ${JSON.stringify(lastValue)}`);
}

async function readDocumentData(reference) {
  const snapshot = await reference.get();
  return snapshot.exists ? snapshot.data() : null;
}

// Only for sequential setup after the concurrent assertions. Never replay a pair.
async function rateAfterConcurrentChecks(callable, payload) {
  try {
    return await callable(payload);
  } catch (error) {
    const wait = error?.details?.retryAfterMs;
    if (error?.code !== 'functions/resource-exhausted' ||
        !Number.isSafeInteger(wait) || wait <= 0 || wait > 60_000) throw error;
    console.log('[SCORING-R2.13.1] ratePhoto retryAfterMs=' + wait);
    await delay(wait + 250);
    return callable(payload);
  }
}

async function expectCallableFailure(callable, payload) {
  try {
    await callable(payload);
  } catch (error) {
    // Quota exhaustion cannot prove that access was denied.
    if (error?.code === 'functions/resource-exhausted') throw error;
    assert.ok(error, 'A Callable deveria rejeitar a operação.');
    return error;
  }

  assert.fail('A Callable aceitou uma operação que deveria ser rejeitada.');
}

function createClientApp(name) {
  const app = initializeClientApp(
    {
      apiKey: 'fake-api-key',
      authDomain: `${PROJECT_ID}.firebaseapp.com`,
      projectId: PROJECT_ID,
      storageBucket: STORAGE_BUCKET,
    },
    name
  );
  const auth = getAuth(app);
  const functions = getFunctions(app, 'us-central1');

  connectAuthEmulator(auth, `http://${HOST}:${AUTH_PORT}`, {
    disableWarnings: true,
  });
  connectFunctionsEmulator(functions, HOST, FUNCTIONS_PORT);

  return { app, auth, functions };
}


// R2.18. Use an explicit clock and copies of the isolated votes. Never
// change persisted ratings or advance the emulator's global clock.
async function auditAuthorRatingAge(store, ownerUid, visitorUid, changes) {
  const { AUTHOR_RATING_WINDOW_MS: limit, buildAuthorRatingPlan, resolveAuthorRatingItems } =
    await import('../../functions/lib/media/application/author-rating-observation.service.js');
  const { calculateAuthorRatingCredit } =
    await import('../../functions/lib/scoring/profile/author-rating-credit.policy.js');
  const day = 86_400_000;
  assert.equal(limit, 30 * day);
  const refs = new Map();
  const keys = new Set(changes.map(c => c.kind + '/' + c.itemId));
  const plan = buildAuthorRatingPlan(store, ownerUid, visitorUid, keys, refs);
  const docs = await store.getAll(...refs.values());
  const base = new Map(docs.map(doc => [doc.ref.path, doc.data()]));
  const start = Math.max(...plan.entries.map(entry => base.get(entry.vote).createdAt));
  let samples = 0;
  for (const older of plan.entries) {
    const other = plan.entries.find(entry => entry.kind !== older.kind);
    function sample(age, rating, offset, expected) {
      const now = start + age;
      const data = new Map(base);
      data.set(older.vote, { ...base.get(older.vote), rating, createdAt: start, updatedAt: now });
      if (offset === null) data.delete(other.vote);
      else data.set(other.vote, { ...base.get(other.vote), rating: 5, createdAt: start + offset });
      const { items, retained } = resolveAuthorRatingItems(ownerUid, visitorUid, plan, data, now);
      const label = [older.kind, age, rating, offset].join('/');
      assert.equal(items.has(older.key), age < limit, label);
      assert.equal(items.has(other.key), offset !== null && age - offset < limit, label);
      assert.equal(retained.length, items.size, label);
      assert.equal(calculateAuthorRatingCredit(new Map([[visitorUid, items]])), expected, label);
      samples++;
    }
    for (const age of [0, 7 * day, 15 * day, 29 * day, limit - 1]) sample(age, 5, null, 0.14);
    sample(limit, 5, null, 0);
    sample(limit + 1, 5, null, 0);
    for (const age of [limit - 1, limit]) {
      sample(age, 5, day, age < limit ? 0.153 : 0.14);
      sample(age, 4, day, age < limit ? 0.116 : 0.14);
      sample(age, 5, 0, age < limit ? 0.153 : 0);
    }
  }
  assert.equal(samples, 26);
  const { compareAuthorRatingDecay, verifyStoredShares } = await import('./author-rating-decay.shadow.mjs');
  compareAuthorRatingDecay(limit);
  await verifyStoredShares(store, limit);
  console.log('[SCORING-R2.18] OBSERVE_ONLY samples=' + samples +
    ' solo=0.140->0 paired=0.153->0.140 rebound=0.116->0.140 simultaneous=0.153->0');
}

// R2.27. Use the scheduler's real collection-group queries and repair commits.
// Stop only the cursor transaction, after independently committed repairs.
async function certifyMaintenanceResume(store, owner, root, actor, publication) {
  const { runAuthorRatingMaintenance } =
    await import('../../functions/lib/media/application/author-rating-maintenance.schedule.js');
  const cursor = store.doc('author_rating_maintenance/v1');
  const contributors = root.collection('contributors');
  assert.equal((await cursor.get()).exists, false);
  const orphans = Array.from({ length: 8 }, (_, i) =>
    store.doc('users/page-' + i + '/author_rating_observations/v1'));
  const residual = Array.from({ length: 65 }, (_, i) =>
    store.doc('public_profiles/absent-page/public_photos/old/ratings/peer-' + i));
  const seed = store.batch();
  for (const ref of orphans) seed.create(ref, { photos: 1, videos: 0 });
  for (const ref of residual) seed.create(ref, { rating: 5 });
  for (let i = 0; i < 100; i++) {
    seed.create(contributors.doc('page-stale-' + i), { keys: [], photos: 1, videos: 0, checkedAt: 1 });
  }
  seed.update(owner, { accountLocked: true });
  await seed.commit();

  async function run() {
    const result = await runAuthorRatingMaintenance(store);
    assert.equal(result.failed ?? 0, 0);
    assert.equal(result.deferredOwners, 0);
    return result;
  }
  async function drainedTo(size) {
    const summary = (await root.get()).data();
    assert.deepEqual([summary.photos, summary.videos, !!summary.draining], [0, 0, size > 0]);
    assert.equal((await contributors.get()).size, size);
  }
  const first = await run();
  assert.deepEqual([first.author_rating_observationsProcessed, first.contributorsProcessed,
    first.ratingsProcessed, first.draining], [4, 16, 64, 1]);
  await drainedTo(81);
  const saved = await cursor.get();
  for (const group of ['author_rating_observations', 'contributors', 'ratings']) {
    assert.ok(saved.get(group)?.includes('/' + group + '/'));
  }
  const resume = store.batch();
  resume.update(owner, { accountLocked: false });
  resume.update(publication, { isPublished: false });
  await resume.commit();

  const stop = new Error('R2.27 interrupted before cursor commit');
  const interrupted = {
    doc: store.doc.bind(store),
    collection: store.collection.bind(store),
    collectionGroup: store.collectionGroup.bind(store),
    runTransaction: callback => store.runTransaction(tx => callback(new Proxy(tx, {
      get(target, property) {
        if (property === 'get') return (ref, ...args) => {
          if (ref.path === cursor.path) throw stop;
          return target.get(ref, ...args);
        };
        const value = target[property];
        return typeof value === 'function' ? value.bind(target) : value;
      },
    }))),
  };
  await assert.rejects(runAuthorRatingMaintenance(interrupted), error => error === stop);
  assert.ok((await cursor.get()).updateTime.isEqual(saved.updateTime));
  await drainedTo(61);

  const resumed = await run();
  assert.equal(resumed.ratingsProcessed, 3);
  await drainedTo(41);
  const cleanup = store.batch();
  for (const ref of residual) cleanup.delete(ref);
  await cleanup.commit();
  for (const size of [21, 1, 0]) {
    assert.equal((await run()).draining, 1);
    await drainedTo(size);
  }
  assert.ok((await store.getAll(...orphans)).every(doc => !doc.exists));
  async function assertFinished() {
    const snapshot = await cursor.get();
    assert.deepEqual(snapshot.data(), {
      author_rating_observations: null, contributors: null, ratings: null,
    });
    return snapshot;
  }
  await assertFinished();
  assert.equal((await run()).repaired, 1);
  assert.deepEqual((await contributors.get()).docs.map(doc => doc.id), [actor.id]);
  const onlyVideo = (await actor.get()).data();
  assert.deepEqual([onlyVideo.photos, onlyVideo.videos], [0, 1]);
  assert.equal((await run()).verified, 1);
  await publication.update({ isPublished: true });
  assert.equal((await run()).repaired, 1);
  const both = (await actor.get()).data();
  assert.deepEqual([both.photos, both.videos], [0.5, 0.5]);
  assert.equal((await run()).verified, 1);
  await assertFinished();
  console.log('[SCORING-R2.27] OBSERVE_ONLY pages=4/16/64 resumed=3 drained=101 orphans=8 recovered=1');
  // R2.28. Pause after page selection, before any transaction acquires locks.
  // A faster invocation commits two pages before the delayed one resumes.
  const extra = Array.from({ length: 193 }, (_, i) =>
    store.doc('public_profiles/absent-page/public_photos/old/ratings/race-' + i));
  const insert = store.batch();
  for (const ref of extra) insert.create(ref, { rating: 5 });
  await insert.commit();
  async function delayedPage(passes = 2) {
    let winner;
    const pages = [];
    const delayed = {
      doc: store.doc.bind(store),
      collection: store.collection.bind(store),
      collectionGroup: store.collectionGroup.bind(store),
      async runTransaction(callback, ...options) {
        if (!winner) {
          for (let i = 0; i < passes; i++) pages.push((await run()).ratingsProcessed);
          winner = await cursor.get();
        }
        return store.runTransaction(callback, ...options);
      },
    };
    const late = await runAuthorRatingMaintenance(delayed);
    assert.equal(late.failed ?? 0, 0);
    assert.equal(late.ratingsProcessed, 64);
    const after = await cursor.get();
    assert.equal(after.exists, winner.exists);
    if (winner.exists) {
      assert.ok(after.updateTime.isEqual(winner.updateTime));
      assert.deepEqual(after.data(), winner.data());
    }
    return pages;
  }
  try {
    await cursor.delete();
    assert.equal((await cursor.get()).exists, false);
    assert.deepEqual(await delayedPage(), [64, 64]);
    assert.deepEqual(await delayedPage(), [64, 3]);
    await assertFinished();
    assert.equal((await run()).ratingsProcessed, 64);
    const firstPage = await cursor.get();
    assert.deepEqual(await delayedPage(), [64, 64]);
    const thirdPage = await cursor.get();
    assert.ok(thirdPage.get('ratings') > firstPage.get('ratings'));
    assert.equal((await run()).ratingsProcessed, 3);
    await assertFinished();
    // R2.29. Simulate a legacy installation with no cursor, then a warm cycle.
    await cursor.delete();
    assert.deepEqual(await delayedPage(4), [64, 64, 64, 3]);
    const cold = await assertFinished();
    assert.deepEqual(await delayedPage(4), [64, 64, 64, 3]);
    const warm = await assertFinished();
    assert.equal(warm.updateTime.isEqual(cold.updateTime), false);
    assert.deepEqual((await actor.get()).data(), both);
  } finally {
    const remove = store.batch();
    for (const ref of extra) remove.delete(ref);
    await remove.commit();
  }
  const idle = await assertFinished();
  await run();
  assert.ok((await assertFinished()).updateTime.isEqual(idle.updateTime));
  console.log('[SCORING-R2.29] OBSERVE_ONLY fullCycles=2 stale=2 idleWrites=0');
  console.log('[SCORING-R2.28] OBSERVE_ONLY stale=3 pages=64/64/64/3 stable=1');

}

// R2.16. Keep votes intact in a disposable project without cleanup triggers.
// Test each side of the publication/projection boundary independently.
async function certifySelectiveRatingRevocation(source, runId, ownerUid, visitorUid, changes) {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, HOST + ':' + FIRESTORE_PORT);
  const { reconcileAuthorRatings, readAuthorRatingObservation, repairAuthorRatings } =
    await import('../../functions/lib/media/application/author-rating-observation.service.js');
  const app = initializeAdminApp({
    credential: applicationDefault(), projectId: 'demo-selective-' + runId.slice(0, 8),
  }, 'selective-ratings-' + runId);
  try {
    const store = getFirestore(app);
    const owner = store.doc('users/' + ownerUid);
    const profile = store.doc('public_profiles/' + ownerUid);
    const root = owner.collection('author_rating_observations').doc('v1');
    const actor = root.collection('contributors').doc(visitorUid);
    const assets = changes.map(({ kind, itemId }) => {
      const media = profile.collection('public_' + kind + 's').doc(itemId);
      const publication = owner.collection(kind + '_publications').doc(itemId);
      return { kind, media, publication, vote: media.collection('ratings').doc(visitorUid) };
    });
    const refs = [owner, profile, store.doc('users/' + visitorUid),
      ...assets.flatMap(asset => [asset.media, asset.publication, asset.vote])];
    const snapshots = await source.getAll(...refs.map(ref => source.doc(ref.path)));
    const seed = store.batch();
    for (const snapshot of snapshots) {
      assert.ok(snapshot.exists);
      seed.create(store.doc(snapshot.ref.path), snapshot.data());
    }
    await seed.commit();
    let checkpoints = 0;
    async function check(label, excluded, event, scanned = excluded ? 1 : 2) {
      const credit = excluded ? 0.14 : 0.153;
      const units = excluded === 'photo' ? [0, 1] : excluded === 'video' ? [1, 0] : [0.5, 0.5];
      const delta = await reconcileAuthorRatings(store, ownerUid, event);
      assert.equal(delta.sampleCredit, credit, label);
      const full = await readAuthorRatingObservation(store, ownerUid);
      assert.deepEqual(full, {
        status: 'observed', scanned, unversioned: 0, eligibleActors: 1, credit,
      }, label);
      const [total, contributor, ...votes] = await store.getAll(root, actor, ...assets.map(a => a.vote));
      for (const row of [total, contributor]) {
        assert.deepEqual([row.get('photos'), row.get('videos')], units, label);
      }
      assert.deepEqual(votes.map(vote => vote.get('rating')), [5, 5], label);
      checkpoints++;
    }
    await check('both eligible', null, changes);
    for (const { kind, media, publication } of assets) {
      await publication.update({ isPublished: false });
      await check(kind + ' unpublished', kind);
      await publication.update({ isPublished: true });
      await check(kind + ' republished');
      await media.update({ moderationStatus: 'PENDING' });
      await check(kind + ' pending moderation', kind);
      await media.update({ moderationStatus: 'APPROVED' });
      await check(kind + ' approved');
      const original = (await media.get()).data();
      await media.delete();
      await check(kind + ' removed with residual vote', kind);
      assert.deepEqual((await actor.get()).get('keys'),
        changes.filter(c => c.kind !== kind).map(c => c.kind + '/' + c.itemId));
      // Removal prunes the key. Supply the real reference on recreation.
      await media.create(original);
      await check(kind + ' recreated', null, changes.find(c => c.kind === kind));
    }
    assert.equal(checkpoints, 13);
    console.log('[SCORING-R2.16] OBSERVE_ONLY selective checkpoints=' + checkpoints + ' actors=1');

    // R2.25. Replay the original references after overlapping revocations.
    const visitor = store.doc('users/' + visitorUid);
    const outgoing = owner.collection('blocks').doc(visitorUid);
    const incoming = visitor.collection('blocks').doc(ownerUid);
    const photo = assets.find(asset => asset.kind === 'photo');
    async function checkExcluded(label, scanned) {
      const delta = await reconcileAuthorRatings(store, ownerUid, changes);
      assert.equal(delta.sampleCredit, 0, label);
      const full = await readAuthorRatingObservation(store, ownerUid);
      assert.deepEqual(full, {
        status: 'observed', scanned, unversioned: 0, eligibleActors: 0, credit: 0,
      }, label);
      for (const row of await store.getAll(root, actor)) {
        assert.deepEqual([row.get('photos'), row.get('videos')], [0, 0], label);
      }
    }
    await outgoing.set({ isBlocked: true });
    await checkExcluded('owner blocks voter', 2);
    await incoming.set({ isBlocked: true });
    await photo.publication.update({ isPublished: false });
    await outgoing.delete();
    await checkExcluded('reverse block remains', 1);
    await visitor.update({ accountLocked: true });
    await incoming.delete();
    await checkExcluded('unblocked but voter locked', 1);
    await visitor.update({ accountLocked: false });
    await check('voter restored but photo still unpublished', 'photo', changes);
    await photo.publication.update({ isPublished: true });
    await check('both restored', null, changes);

    await owner.update({ accountLocked: true });
    const denied = await reconcileAuthorRatings(store, ownerUid, changes);
    assert.deepEqual([denied.status, denied.writes], ['ineligible', 0]);
    assert.deepEqual((await store.getAll(root, actor)).map(row => row.exists), [true, true]);
    assert.equal((await readAuthorRatingObservation(store, ownerUid)).status, 'ineligible');
    assert.equal(await repairAuthorRatings(store, ownerUid), 'purged');
    assert.equal((await reconcileAuthorRatings(store, ownerUid, changes)).status, 'ineligible');
    assert.deepEqual((await store.getAll(root, actor)).map(row => row.exists), [false, false]);
    await owner.update({ accountLocked: false });
    assert.equal(await repairAuthorRatings(store, ownerUid), 'repaired');
    await check('owner restored from current votes', null, changes);
    console.log('[SCORING-R2.25] OBSERVE_ONLY blocked=3 partial=0.140 purged=1 restored=0.153');

    // R2.26. Orphaned projections, not extra votes. No event delivers the
    // owner's return or the change of publication during the drain.
    const contributors = root.collection('contributors');
    const stale = store.batch();
    for (let i = 0; i < 100; i++) {
      stale.set(contributors.doc('stale-' + i), { photos: 1, videos: 0, keys: [], checkedAt: 1 });
    }
    stale.update(owner, { accountLocked: true });
    await stale.commit();
    assert.equal((await contributors.get()).size, 101);
    for (const remaining of [81, 61, 41, 21, 1, 0]) {
      assert.equal(await repairAuthorRatings(store, ownerUid), 'draining');
      const summary = (await root.get()).data();
      assert.deepEqual([summary.photos, summary.videos], [0, 0]);
      assert.equal((await contributors.get()).size, remaining);
      if (remaining === 81) {
        const resume = store.batch();
        resume.update(owner, { accountLocked: false });
        resume.update(photo.publication, { isPublished: false });
        await resume.commit();
      }
      if (remaining) {
        assert.equal(summary.draining, true);
        const late = await reconcileAuthorRatings(store, ownerUid, changes);
        assert.deepEqual([late.status, late.writes], ['draining', 0]);
      }
    }
    assert.equal(await repairAuthorRatings(store, ownerUid), 'repaired');
    assert.equal(await repairAuthorRatings(store, ownerUid), 'verified');
    assert.deepEqual((await contributors.get()).docs.map(doc => doc.id), [visitorUid]);
    await check('repair after missed unpublication', 'photo', changes);
    await photo.publication.update({ isPublished: true });
    assert.equal(await repairAuthorRatings(store, ownerUid), 'repaired');
    await check('repair after missed republication', null, changes);
    console.log('[SCORING-R2.26] OBSERVE_ONLY drained=101 batches=6 late=5 recovered=1');
    await certifyMaintenanceResume(store, owner, root, actor, photo.publication);

    // R2.17. Keep media IDs stable and change only the asset revision.
    // Force each vote guard independently, then replay the reference after
    // a fresh vote to prove the event cannot restore a previous value.
    const beforeReplacement = checkpoints;
    for (const { kind, media, publication, vote } of assets) {
      const event = changes.find(change => change.kind === kind);
      const oldVote = (await vote.get()).data();
      const revision = Date.now();
      assert.ok(revision > oldVote.createdAt && revision > oldVote.assetVersion);
      await publication.update({ assetVersion: revision });
      assert.deepEqual(await readAuthorRatingObservation(store, ownerUid),
        { status: 'unverified_asset' }, kind + ' split publication');
      assert.equal((await reconcileAuthorRatings(store, ownerUid, event)).sampleCredit, 0.14,
        kind + ' split projection must not keep credit');

      await media.update({ assetVersion: revision });
      await check(kind + ' previous vote', kind, event, 2);
      assert.deepEqual((await vote.get()).data(), oldVote);
      await vote.update({ createdAt: revision });
      await check(kind + ' recent date but old version', kind, event, 2);
      await vote.update({ assetVersion: revision, createdAt: oldVote.createdAt });
      await check(kind + ' new version but old date', kind, event, 2);
      assert.deepEqual((await actor.get()).get('keys'),
        changes.filter(c => c.kind !== kind).map(c => c.kind + '/' + c.itemId));

      await vote.update({ createdAt: revision });
      await check(kind + ' first current vote', null, event);
      await check(kind + ' repeated notification', null, event);
    }
    assert.equal(checkpoints - beforeReplacement, 10);
    console.log('[SCORING-R2.17] OBSERVE_ONLY replacement checkpoints=10 split=2 actors=1');
    await auditAuthorRatingAge(store, ownerUid, visitorUid, changes);
  } finally {
    await deleteAdminApp(app);
  }
}

// Keep sweep fixtures isolated from all concurrent product scenarios.
async function certifyRatingMaintenance(source, ownerUid, visitorUid, photoId, runId) {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, HOST + ':' + FIRESTORE_PORT);
  const maintenance = await import('../../functions/lib/media/application/author-rating-maintenance.schedule.js');
  const service = await import('../../functions/lib/media/application/author-rating-observation.service.js');
  const app = initializeAdminApp({
    credential: applicationDefault(), projectId: 'demo-rating-' + runId.slice(0, 8),
  }, 'rating-maintenance-' + runId);
  const store = getFirestore(app);
  const owner = store.doc('users/' + ownerUid);
  const voter = store.doc('users/' + visitorUid);
  const profile = store.doc('public_profiles/' + ownerUid);
  const item = profile.collection('public_photos').doc(photoId);
  const publication = owner.collection('photo_publications').doc(photoId);
  const vote = item.collection('ratings').doc(visitorUid);
  const root = owner.collection('author_rating_observations').doc('v1');
  const actor = root.collection('contributors').doc(visitorUid);
  const run = async () => {
    const counts = await maintenance.runAuthorRatingMaintenance(store);
    assert.equal(counts.failed, undefined);
    return counts;
  };
  try {
    for (const ref of [owner, voter, profile, item, publication, vote]) {
      await ref.set((await source.doc(ref.path).get()).data());
    }
    // Lost first delivery: no root or contributor exists.
    assert.equal((await run()).repaired, 1);
    assert.equal((await root.get()).get('photos'), 1);
    assert.equal((await run()).verified, 1);
    await root.update({ photos: 99 });
    await actor.update({ photos: 77 });
    await vote.update({ rating: 4 });
    assert.equal((await run()).repaired, 1);
    assert.equal((await root.get()).get('photos'), 0.5);
    assert.equal((await actor.get()).get('photos'), 0.5);
    await vote.delete();
    assert.equal((await run()).purged, 1);
    assert.equal((await root.get()).exists, false);
    assert.equal((await actor.get()).exists, false);

    const original = (await source.doc(vote.path).get()).data();
    await vote.set(original);
    await run();
    const old = Date.now() - 31 * 86400000;
    await item.update({ assetVersion: old });
    await publication.update({ assetVersion: old });
    await vote.update({ assetVersion: old, createdAt: old + 1 });
    assert.equal((await run()).purged, 1);
    assert.equal((await vote.get()).exists, true);
    await item.update({ assetVersion: original.assetVersion });
    await publication.update({ assetVersion: original.assetVersion });
    await vote.set(original);
    await run();
    await voter.delete();
    assert.equal((await run()).purged, 1);
    await voter.set((await source.doc(voter.path).get()).data());
    await run();
    const batch = store.batch();
    for (let i = 0; i < 21; i++) batch.set(item.collection('ratings').doc('extra' + i), { rating: 1 });
    await batch.commit();
    assert.equal(await service.repairAuthorRatings(store, ownerUid), 'vote_limit');
    assert.equal((await root.get()).get('photos'), 1);
    await root.delete();
    await owner.delete();
    await item.collection('ratings').get().then(snap => Promise.all(snap.docs.map(row => row.ref.delete())));
    assert.equal((await run()).purged, 1);
    assert.equal((await actor.get()).exists, false);
    assert.equal((await item.get()).exists, true);
    const orphans = Array.from({ length: 5 }, (_, i) =>
      store.doc('users/absent-' + i + '/author_rating_observations/v1/contributors/old'));
    await Promise.all(orphans.map(ref => ref.set({ checkedAt: old })));
    assert.equal((await run()).purged, 4);
    assert.equal((await run()).purged, 1);
    assert.ok((await store.getAll(...orphans)).every(doc => !doc.exists));
    await certifyRatingScale(source, ownerUid, visitorUid, runId, maintenance);
    console.log('✔ manutenção autoral recuperou evento perdido, divergência, expiração, exclusão e órfãos');
  } finally {
    await deleteAdminApp(app);
  }
}


// Run actual maintenance pages against an isolated emulator namespace.
// The independent full calculation uses all generated votes, never a page prefix.
async function certifyRatingScale(source, ownerUid, visitorUid, runId, maintenance) {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, HOST + ':' + FIRESTORE_PORT);
  const { calculateAuthorRatingCredit, authorRatingPoints } = await import(
    '../../functions/lib/scoring/profile/author-rating-credit.policy.js'
  );
  const app = initializeAdminApp({
    credential: applicationDefault(), projectId: 'demo-scale-' + runId.slice(0, 8),
  }, 'rating-scale-' + runId);
  const store = getFirestore(app);
  try {
    const owner = store.doc('users/' + ownerUid);
    const profile = store.doc('public_profiles/' + ownerUid);
    const root = owner.collection('author_rating_observations').doc('v1');
    const contributors = root.collection('contributors');
    const account = (await source.doc('users/' + visitorUid).get()).data();
    const fixtures = [];
    const expected = new Map();
    const version = Date.now() - 60000;
    for (const ref of [owner, profile]) fixtures.push([ref, (await source.doc(ref.path).get()).data()]);
    for (let i = 0; i < 400; i++) {
      const uid = 'actor' + i;
      expected.set(uid, new Map());
      fixtures.push([store.doc('users/' + uid), {
        accountStatus: 'active', profileCompleted: true, acceptedTerms: account.acceptedTerms,
      }]);
    }
    for (let i = 0; i < 200; i++) {
      const kind = i < 100 ? 'photo' : 'video';
      const id = 'item' + String(i).padStart(3, '0');
      const item = profile.collection('public_' + kind + 's').doc(id);
      const common = {
        ownerUid, moderationStatus: 'APPROVED', visibility: 'PUBLIC', assetVersion: version,
        reactionsEnabled: true, ratingsEnabled: true,
      };
      fixtures.push([item, { ...common, id }], [
        owner.collection(kind + '_publications').doc(id), { ...common, [kind + 'Id']: id, isPublished: true },
      ]);
      for (let j = 0; j < 10; j++) {
        const uid = 'actor' + ((i * 10 + j) % 400);
        const rating = 5 - (j % 3);
        expected.get(uid).set(kind + '/' + id, rating);
        fixtures.push([item.collection('ratings').doc(uid), {
          uid, rating, assetVersion: version, createdAt: version + 1,
        }]);
      }
    }
    for (let i = 0; i < fixtures.length; i += 300) {
      const batch = store.batch();
      for (const [ref, data] of fixtures.slice(i, i + 300)) batch.set(ref, data);
      await batch.commit();
    }
    let processed = 0;
    let reads = 0;
    let writes = 0;
    let peakReads = 0;
    let maxMs = 0;
    const start = Date.now();
    for (let round = 0; round < 32; round++) {
      const tick = Date.now();
      const counts = await maintenance.runAuthorRatingMaintenance(store);
      maxMs = Math.max(maxMs, Date.now() - tick);
      assert.equal(counts.failed, undefined);
      assert.equal(counts.deferredOwners, 0);
      assert.equal(counts.item_limit, 1);
      assert.ok(counts.ratingsProcessed <= 64 && counts.scanned <= 84);
      assert.ok(counts.batches <= 10);
      // This fixture always hits the first 6-photo sentinel. Add 3 header
      // reads, two cursor reads and the document names returned by the pages.
      const logical = counts.replayReads + counts.scanned + 6 + 3 + 2;
      peakReads = Math.max(peakReads, logical);
      reads += logical;
      writes += counts.replayWrites;
      processed += counts.ratingsProcessed;
    }
    const elapsedMs = Date.now() - start;
    assert.equal(processed, 2000);
    const result = (await root.get()).data();
    const actual = authorRatingPoints(result.photos, result.videos);
    assert.equal(actual, calculateAuthorRatingCredit(expected));
    const stored = await contributors.get();
    assert.equal(stored.size, 400);
    for (const doc of stored.docs) {
      assert.deepEqual(doc.get('keys').sort(), [...expected.get(doc.id).keys()].sort());
    }
    assert.ok(peakReads <= 2900);
    console.log('✔ escala autoral', JSON.stringify({
      media: 200, processed, actors: stored.size, rounds: 32, reads, writes, peakReads, elapsedMs, maxMs, actual,
    }));
    // A second pass must recover a missed withdrawal and a disabled account.
    const nextActor = (await contributors.orderBy('checkedAt').limit(1).get()).docs[0];
    const [kind, id] = nextActor.get('keys')[0].split('/');
    await profile.collection('public_' + kind + 's').doc(id).collection('ratings').doc(nextActor.id).delete();
    await store.doc('users/actor1').update({ accountLocked: true });
    const replay = await maintenance.runAuthorRatingMaintenance(store);
    assert.equal(replay.failed, undefined);
    assert.equal((await nextActor.ref.get()).get('keys').length, 4);
    assert.equal((await contributors.doc('actor1').get()).get('photos'), 0);
    assert.ok(replay.replayWrites < replay.replayReads);
  } finally {
    await deleteAdminApp(app);
  }
}

// R1.6.30. Characterize the real media projection without prescribing
// whether lifetime reach should be kept as an active ranking signal.
async function auditViewerScope(runId) {
  const { db } = await import('../../functions/lib/firebaseApp.js');
  const { refreshPublicProfileMediaMetrics } =
    await import('../../functions/lib/media/application/public-profile-media-metrics.js');
  const { calculatePublicProfileEngagementScore } =
    await import('../../functions/lib/scoring/profile/profile-engagement-score.js');
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, HOST + ':' + FIRESTORE_PORT);
  assert.equal(db.projectId, PROJECT_ID);
  const owner = 'scope-' + runId;
  const profile = db.doc('public_profiles/' + owner);
  const photo = profile.collection('public_photos').doc('scope-photo');
  const viewer = 'visitor-' + runId;
  const read = async () => {
    await refreshPublicProfileMediaMetrics(owner);
    const data = (await profile.get()).data();
    const { mediaCount, viewsCount, uniqueViewersCount, engagementScore } = data;
    const activeOnly = calculatePublicProfileEngagementScore({
      photosCount: mediaCount, videosCount: 0, mediaCount, viewsCount,
      uniqueViewersCount: mediaCount ? 1 : 0, reactionsCount: 0,
    });
    return { mediaCount, viewsCount, uniqueViewersCount, engagementScore, activeOnly };
  };
  try {
    const seed = db.batch();
    seed.create(profile, { uid: owner });
    seed.create(photo, {
      id: photo.id, ownerUid: owner, visibility: 'PUBLIC', moderationStatus: 'APPROVED',
      viewsCount: 1, uniqueViewersCount: 1, reactionsCount: 0, assetVersion: Date.now(),
    });
    seed.create(photo.collection('views').doc(viewer), {
      viewerUid: viewer, viewsCount: 1, firstViewedAt: Date.now(), lastViewedAt: Date.now(),
    });
    await seed.commit();
    const active = await read();
    assert.equal(active.mediaCount, 1);
    assert.equal(active.uniqueViewersCount, 1);
    assert.equal(active.engagementScore, active.activeOnly);
    await photo.update({ moderationStatus: 'PENDING' });
    const pending = await read();
    assert.equal(pending.mediaCount, 0);
    assert.equal(pending.viewsCount, 0);
    assert.equal(pending.activeOnly, 0);
    await photo.update({ moderationStatus: 'APPROVED' });
    const restored = await read();
    assert.deepEqual(restored, active);
    console.log('[R1.6.30] profile projection', JSON.stringify({ active, pending, restored }));
  } finally {
    await db.recursiveDelete(profile);
  }
}

// R1.6.31. The historical index and active media aggregate describe different
// scopes. Recompute the exact eligible-media union ONLY in the disposable
// test fixture. Never scan per-viewer histories from a productive refresh.
async function auditEligibleViewerScope(runId) {
  const { db } = await import('../../functions/lib/firebaseApp.js');
  const { refreshPublicProfileMediaMetrics, PROFILE_VIEWERS_COLLECTION } =
    await import('../../functions/lib/media/application/public-profile-media-metrics.js');
  const { calculatePublicProfileEngagementScore } =
    await import('../../functions/lib/scoring/profile/profile-engagement-score.js');
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, HOST + ':' + FIRESTORE_PORT);
  assert.equal(db.projectId, PROJECT_ID);
  const owner = 'eligible-scope-' + runId;
  const profile = db.doc('public_profiles/' + owner);
  const shared = 'shared-' + runId;
  const photoOnly = 'photo-' + runId;
  const secondOnly = 'second-' + runId;
  const videoOnly = 'video-' + runId;
  // Equal document IDs across media kinds are distinct assets, not duplicate views.
  const photo = profile.collection('public_photos').doc('shared-id');
  const second = profile.collection('public_photos').doc('second-photo');
  const video = profile.collection('public_videos').doc('shared-id');
  const when = Date.now();
  const projection = (ref, viewers) => ({
    id: ref.id, ownerUid: owner, visibility: 'PUBLIC', moderationStatus: 'APPROVED',
    viewsCount: viewers.length, uniqueViewersCount: viewers.length,
    reactionsCount: 0, assetVersion: when,
  });

  // Exhaustive reference for the fixture, matching the current aggregate's
  // PUBLIC/APPROVED predicates. This is not an authorization or exposure oracle:
  // actor/account restrictions and asset-version revocation remain distinct.
  const eligibleUnion = async () => {
    const snapshots = await Promise.all(['public_photos', 'public_videos'].map(kind =>
      profile.collection(kind)
        .where('visibility', '==', 'PUBLIC')
        .where('moderationStatus', '==', 'APPROVED').get()));
    const eligible = new Set();
    let mediaUniqueViewersCount = 0;
    for (const snapshot of snapshots) {
      for (const media of snapshot.docs) {
        const viewers = await media.ref.collection('views').get();
        const perMedia = new Set();
        for (const row of viewers.docs) {
          const uid = String(row.get('viewerUid') ?? '').trim() || row.id;
          if (uid && uid !== owner) perMedia.add(uid);
        }
        mediaUniqueViewersCount += perMedia.size;
        for (const uid of perMedia) eligible.add(uid);
      }
    }
    return { eligibleUniqueViewersCount: eligible.size, mediaUniqueViewersCount };
  };
  const read = async () => {
    await refreshPublicProfileMediaMetrics(owner);
    const [snapshot, history, eligible] = await Promise.all([
      profile.get(), profile.collection(PROFILE_VIEWERS_COLLECTION).count().get(), eligibleUnion(),
    ]);
    const { mediaCount, photosCount, videosCount, viewsCount, uniqueViewersCount,
      profileUniqueViewersCount, mediaUniqueViewersCount, reactionsCount, engagementScore } = snapshot.data();
    const historicalIndexedCount = history.data().count;
    const activeOnly = calculatePublicProfileEngagementScore({
      mediaCount, photosCount, videosCount, viewsCount,
      uniqueViewersCount: eligible.eligibleUniqueViewersCount, reactionsCount,
    });
    assert.equal(uniqueViewersCount, profileUniqueViewersCount);
    assert.equal(mediaUniqueViewersCount, eligible.mediaUniqueViewersCount);
    assert.equal(engagementScore, calculatePublicProfileEngagementScore({
      mediaCount, photosCount, videosCount, viewsCount, uniqueViewersCount, reactionsCount,
    }));
    return { mediaCount, photosCount, videosCount, viewsCount, uniqueViewersCount,
      historicalIndexedCount, eligibleUniqueViewersCount: eligible.eligibleUniqueViewersCount,
      mediaUniqueViewersCount, engagementScore, activeOnly };
  };
  const assertScope = (state, photos, videos, perMedia, eligible) => {
    assert.equal(state.photosCount, photos);
    assert.equal(state.videosCount, videos);
    assert.equal(state.mediaCount, photos + videos);
    assert.equal(state.viewsCount, perMedia);
    assert.equal(state.mediaUniqueViewersCount, perMedia);
    assert.equal(state.eligibleUniqueViewersCount, eligible);
    assert.equal(state.historicalIndexedCount, 4);
    assert.equal(state.uniqueViewersCount, 4); // Characterize, not activate, current ranking.
    assert.ok(state.activeOnly <= state.engagementScore);
  };
  try {
    const seed = db.batch();
    seed.create(profile, { uid: owner });
    for (const [ref, viewers] of [
      [photo, [shared, photoOnly]],
      [second, [shared, secondOnly]],
      [video, [shared, videoOnly]],
    ]) {
      seed.create(ref, projection(ref, viewers));
      for (const viewer of viewers) {
        seed.create(ref.collection('views').doc(viewer), {
          viewerUid: viewer, viewsCount: 1, firstViewedAt: when, lastViewedAt: when,
        });
      }
    }
    await seed.commit();

    const active = await read();
    assertScope(active, 2, 1, 6, 4);
    assert.equal(active.engagementScore, active.activeOnly);

    // The shared person remains eligible via the other assets.
    await photo.update({ moderationStatus: 'PENDING' });
    const pending = await read();
    assertScope(pending, 1, 1, 4, 3);

    await second.update({ visibility: 'PRIVATE' });
    const hidden = await read();
    assertScope(hidden, 0, 1, 2, 2);

    // Remove the public projection (not a real deletion command). Its child
    // view evidence intentionally stays in this fixture for same-version restore.
    await video.delete();
    const absent = await read();
    assertScope(absent, 0, 0, 0, 0);
    assert.equal(absent.activeOnly, 0);
    assert.ok(absent.engagementScore > 0, 'Current historical reach remains observable');

    // Restoring in a different order must not double-count a shared viewer.
    await video.create(projection(video, [shared, videoOnly]));
    const videoRestored = await read();
    assert.deepEqual(videoRestored, hidden);
    await photo.update({ moderationStatus: 'APPROVED' });
    const partial = await read();
    assertScope(partial, 1, 1, 4, 3);
    await second.update({ visibility: 'PUBLIC' });
    const restored = await read();
    assert.deepEqual(restored, active);
    assert.deepEqual(await read(), restored, 'Replaying refresh must not increase reach');
    console.log('[SCORING-R1.6.31] OBSERVE_ONLY profile projection', JSON.stringify({
      active, pending, hidden, absent, videoRestored, partial, restored,
    }));
  } finally {
    await db.recursiveDelete(profile);
  }
}

// R3.2. Emulator-only projection. Fixed non-comment inputs make the score
// monotone between events. Never infer the age of a real lifetime counter.
async function certifySelectivePhotoRanking(db) {
  assert.match(PROJECT_ID, /^demo-/);
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, HOST + ':' + FIRESTORE_PORT);
  const { advanceMediaComments, buildMediaCommentShadow } =
    await import('../../functions/lib/scoring/media/media-engagement-score.js');
  const { COMMENT_DAY_MS: day } = await import('../../functions/lib/scoring/comment-relevance.shadow.js');
  const at = 1_800_000_000_000;
  const now = at + 30 * day;
  const rows = db.collection('scoring_shadow_tests').doc(randomUUID()).collection('photos');
  function project(state, total, clock) {
    const input = { commentsCount: total, reactionsCount: 0,
      currentBreakdown: { qualityScore: 70, safetyScore: 100 } };
    const scoreAt = time => buildMediaCommentShadow(input, state, time).score;
    const score = scoreAt(clock);
    // First daily checkpoint that changes the rounded score, up to one year.
    let lo = 0;
    let hi = 365;
    if (scoreAt(clock + hi * day) === score) return { state, total, score };
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (scoreAt(clock + mid * day) === score) lo = mid;
      else hi = mid;
    }
    return { state, total, score, dueAt: clock + hi * day };
  }
  const leader = async () => (await rows.orderBy('score', 'desc').limit(1).get()).docs[0].id;
  async function refreshCandidate(candidate, clock) {
    return db.runTransaction(async tx => {
      const live = await tx.get(candidate.ref);
      if (!live.exists || !live.updateTime.isEqual(candidate.updateTime) ||
          !(live.get('dueAt') <= clock)) return false;
      tx.set(candidate.ref, project(live.get('state'), live.get('total'), clock));
      return true;
    });
  }
  async function refresh(clock = now) {
    const due = await rows.where('dueAt', '<=', clock).orderBy('dueAt').limit(2).get();
    const written = [];
    for (const candidate of due.docs) {
      if (await refreshCandidate(candidate, clock)) written.push(candidate.id);
    }
    return written;
  }
  try {
    const old = advanceMediaComments([{ at, count: 100000 }]);
    const fresh = advanceMediaComments([{ at: now, count: 10 }]);
    const batch = db.batch();
    batch.set(rows.doc('a'), project(old, 100000, at));
    batch.set(rows.doc('b'), project(fresh, 10, now));
    for (let i = 0; i < 32; i++) {
      batch.set(rows.doc('control-' + i), project(advanceMediaComments([{ at: now, count: 1 }]), 1, now));
    }
    await batch.commit();
    const before = await rows.doc('b').get();
    assert.ok(before.get('dueAt') > now);
    assert.equal(await leader(), 'a');
    assert.deepEqual(await refresh(), ['a']);
    assert.equal(await leader(), 'b');
    const aged = await rows.doc('a').get();
    assert.ok(aged.get('dueAt') > now);
    assert.deepEqual(await refresh(), []);
    assert.ok((await rows.doc('a').get()).updateTime.isEqual(aged.updateTime));
    assert.ok((await rows.doc('b').get()).updateTime.isEqual(before.updateTime));
    const tomorrow = now + day;
    const revived = advanceMediaComments([{ at: tomorrow, count: 20 }], old);
    await rows.doc('a').set(project(revived, 100020, tomorrow));
    const processed = new Set();
    for (let round = 0; round < 18; round++) {
      const nextDue = await refresh(tomorrow);
      if (!nextDue.length) break;
      assert.ok(nextDue.length <= 2);
      for (const id of nextDue) {
        assert.ok(id !== 'a' && !processed.has(id));
        processed.add(id);
      }
    }
    assert.deepEqual(await refresh(tomorrow), []);
    assert.equal(await leader(), 'a');
    console.log('[SCORING-R3.2] OBSERVE_ONLY rows=34 due=1 replay=0 leaders=a,b,a nextDay=' + processed.size);
    // R3.3. The selection is a snapshot, not permission to replace a newer row.
    const pulse = [{ at: tomorrow, count: 20 }];
    const expected = project(advanceMediaComments(pulse, old), 100020, tomorrow);
    for (const order of ['event-first', 'refresh-first', 'parallel']) {
      const ref = rows.doc('race-' + order);
      await ref.set(project(old, 100000, at));
      const selected = await ref.get();
      assert.ok(selected.get('dueAt') <= tomorrow);
      const cool = () => refreshCandidate(selected, tomorrow);
      const interact = () => db.runTransaction(async tx => {
        const current = await tx.get(ref);
        const updated = advanceMediaComments(pulse, current.get('state'));
        tx.set(ref, project(updated, current.get('total') + 20, tomorrow));
      });
      if (order === 'event-first') {
        await interact();
        assert.equal(await cool(), false);
      } else if (order === 'refresh-first') {
        assert.equal(await cool(), true);
        await interact();
      } else {
        await Promise.all([cool(), interact()]);
      }
      const result = await ref.get();
      assert.deepEqual(result.data(), expected, order);
      assert.equal(await cool(), false);
      assert.ok((await ref.get()).updateTime.isEqual(result.updateTime), order);
    }
    // A newer version can still be due. Defer it to a fresh selection.
    const pending = rows.doc('race-still-due');
    await pending.set(project(old, 100000, at));
    const stale = await pending.get();
    const revised = project(advanceMediaComments([{ at: at + day, count: 1 }], old),
      100001, at + day);
    assert.ok(revised.dueAt <= tomorrow);
    await pending.set(revised);
    const current = await pending.get();
    assert.equal(await refreshCandidate(stale, tomorrow), false);
    assert.ok((await pending.get()).updateTime.isEqual(current.updateTime));
    assert.equal(await refreshCandidate(current, tomorrow), true);
    assert.deepEqual((await pending.get()).data(), project(revised.state, 100001, tomorrow));
    console.log('[SCORING-R3.3] OBSERVE_ONLY orders=3 total=100020 staleWrites=0');
    // R3.4. Key by the canonical comment within this photo, never by delivery.
    const photo = rows.doc('replay');
    await photo.set(project(old, 100000, at));
    const deliver = (commentId, createdAt, clock) => db.runTransaction(async tx => {
      const receipt = photo.collection('receipts').doc(commentId);
      const seen = await tx.get(receipt);
      if (seen.exists) {
        if (seen.get('createdAt') !== createdAt) throw new Error('Conflicting comment time');
        return false;
      }
      const snapshot = await tx.get(photo);
      const state = advanceMediaComments([{ at: createdAt, count: 1 }], snapshot.get('state'));
      tx.create(receipt, { createdAt });
      tx.set(photo, project(state, snapshot.get('total') + 1, clock));
      return true;
    });
    const results = await Promise.all([
      deliver('first', now, now), deliver('first', now, now),
    ]);
    assert.equal(results.filter(Boolean).length, 1);
    const once = await photo.get();
    const firstState = advanceMediaComments([{ at: now, count: 1 }], old);
    assert.deepEqual(once.data(), project(firstState, 100001, now));
    const later = now + 60 * day;
    assert.equal(await refreshCandidate(once, later), true);
    const cooled = await photo.get();
    assert.ok(cooled.get('score') < once.get('score'));
    assert.equal(await deliver('first', now, later), false);
    await assert.rejects(deliver('first', later, later), /Conflicting comment time/);
    const unchanged = await photo.get();
    assert.deepEqual(unchanged.data(), cooled.data());
    assert.ok(unchanged.updateTime.isEqual(cooled.updateTime));
    assert.equal(await deliver('second', later, later), true);
    const second = await photo.get();
    const secondState = advanceMediaComments([{ at: later, count: 1 }], firstState);
    assert.deepEqual(second.data(), project(secondState, 100002, later));
    assert.ok(second.get('score') > cooled.get('score'));
    assert.equal(await deliver('first', now, later + day), false);
    assert.ok((await photo.get()).updateTime.isEqual(second.updateTime));
    console.log('[SCORING-R3.4] OBSERVE_ONLY simultaneous=2 accepted=1 replayWrites=0 total=100002');
    // R3.5. Three eligible comments from distinct actors after a fixed checkpoint.
    // Rebuild the bounded suffix because subtracting from a decayed cap is lossy.
    const thirdAt = later + day;
    const reviewAt = thirdAt + 7 * day;
    assert.equal(await deliver('third', thirdAt, thirdAt), true);
    const beforeReview = await photo.get();
    const receipts = ['first', 'second', 'third'].map(id => photo.collection('receipts').doc(id));
    const removeSecond = () => db.runTransaction(async tx => {
      const live = await tx.get(photo);
      const entries = await tx.getAll(...receipts);
      assert.ok(entries.every(entry => entry.exists));
      if (entries[1].get('removed') === true) return false;
      assert.equal(live.get('total'), 100003);
      const remaining = entries.filter(entry =>
        entry.id !== 'second' && entry.get('removed') !== true
      ).map(entry => ({ at: entry.get('createdAt'), count: 1 })).sort((a, b) => a.at - b.at);
      const rebuilt = advanceMediaComments(remaining, old);
      tx.set(receipts[1], { createdAt: entries[1].get('createdAt'), removed: true });
      tx.set(photo, project(rebuilt, 100000 + remaining.length, reviewAt));
      return true;
    });
    assert.equal(await removeSecond(), true);
    const moderated = await photo.get();
    const survivors = advanceMediaComments([{ at: thirdAt, count: 1 }], firstState);
    assert.deepEqual(moderated.data(), project(survivors, 100002, reviewAt));
    assert.equal(moderated.get('state').at, thirdAt);
    assert.ok(moderated.get('score') < project(beforeReview.get('state'), 100003, reviewAt).score);
    assert.equal(await removeSecond(), false);
    assert.equal(await deliver('second', later, reviewAt + day), false);
    assert.equal(await refreshCandidate(beforeReview, reviewAt + 60 * day), false);
    assert.ok((await photo.get()).updateTime.isEqual(moderated.updateTime));
    console.log('[SCORING-R3.5] OBSERVE_ONLY removed=1 preserved=2 replayWrites=0 total=100002');
  } finally {
    await db.recursiveDelete(rows);
  }
}

async function run() {
  assert.match(PROJECT_ID, /^demo-/);

  const runId = randomUUID();
  await auditViewerScope(runId);
  await auditEligibleViewerScope(runId);
  const photoId = `social-photo-${runId}`;
  const ownerClient = createClientApp(`photo-social-owner-${runId}`);
  const visitorClient = createClientApp(`photo-social-visitor-${runId}`);
  const adminApp = initializeAdminApp(
    {
      credential: applicationDefault(),
      projectId: PROJECT_ID,
      storageBucket: STORAGE_BUCKET,
    },
    `photo-social-admin-${runId}`
  );
  const db = getFirestore(adminApp);
  let ownerUser = null;
  let visitorUser = null;
  let ownerUid = '';
  let visitorUid = '';

  try {
    await certifySelectivePhotoRanking(db);
    const [ownerCredential, visitorCredential] = await Promise.all([
      createUserWithEmailAndPassword(
        ownerClient.auth,
        `photo-owner-${runId}@example.test`,
        `Owner-${runId}-Aa1!`
      ),
      createUserWithEmailAndPassword(
        visitorClient.auth,
        `photo-visitor-${runId}@example.test`,
        `Visitor-${runId}-Aa1!`
      ),
    ]);

    ownerUser = ownerCredential.user;
    visitorUser = visitorCredential.user;
    ownerUid = ownerUser.uid;
    visitorUid = visitorUser.uid;

    const ownerUserRef = db.doc(`users/${ownerUid}`);
    const visitorUserRef = db.doc(`users/${visitorUid}`);

    await waitFor(
      'documentos base dos usuários sociais de foto',
      async () => ({
        owner: await readDocumentData(ownerUserRef),
        visitor: await readDocumentData(visitorUserRef),
      }),
      (state) => Boolean(state.owner && state.visitor)
    );

    const publicPhotoRef = db.doc(
      `public_profiles/${ownerUid}/public_photos/${photoId}`
    );
    const likeRef = publicPhotoRef.collection('likes').doc(visitorUid);

    await Promise.all([
      publicPhotoRef.set({
        id: photoId,
        ownerUid,
        mediaType: 'PHOTO',
        visibility: 'PUBLIC',
        moderationStatus: 'APPROVED',
        reactionsEnabled: true,
        commentsEnabled: false,
        commentsPolicy: 'EVERYONE',
        reactionsCount: 0,
        likesCount: 0,
        commentsCount: 0,
        score: 0,
        scoreBreakdown: {
          rankingScore: 0,
          qualityScore: 60,
          engagementScore: 0,
          safetyScore: 100,
        },
        publishedAt: Date.now(),
        updatedAt: Date.now(),
      }),
    ]);

    const togglePhotoReaction = httpsCallable(
      visitorClient.functions,
      'togglePhotoReaction'
    );
    const createVisitorComment = httpsCallable(
      visitorClient.functions,
      'createPhotoComment'
    );

    await expectCallableFailure(togglePhotoReaction, { ownerUid, photoId });

    await seedPublicMediaCompliance(db, [ownerUid, visitorUid]);

    // Compliance/user creation dispara projeções assíncronas. A fixture social
    // precisa alinhar a identidade canônica e a projeção pública depois disso,
    // para que triggers tardios convirjam para os mesmos nicknames.
    await Promise.all([
      ownerUserRef.set(
        {
          nickname: 'Autor da foto',
          nicknameNormalized: 'autor_da_foto',
        },
        { merge: true }
      ),
      visitorUserRef.set(
        {
          nickname: 'Visitante',
          nicknameNormalized: 'visitante',
        },
        { merge: true }
      ),
      db.doc(`public_profiles/${ownerUid}`).set(
        {
          uid: ownerUid,
          nickname: 'Autor da foto',
          nicknameNormalized: 'autor_da_foto',
        },
        { merge: true }
      ),
      db.doc(`public_profiles/${visitorUid}`).set(
        {
          uid: visitorUid,
          nickname: 'Visitante',
          nicknameNormalized: 'visitante',
        },
        { merge: true }
      ),
    ]);

    await waitFor(
      'identidade pública estável dos usuários sociais de foto',
      async () => ({
        owner: await readDocumentData(
          db.doc(`public_profiles/${ownerUid}`)
        ),
        visitor: await readDocumentData(
          db.doc(`public_profiles/${visitorUid}`)
        ),
      }),
      (state) =>
        state.owner?.nickname === 'Autor da foto'
        && state.visitor?.nickname === 'Visitante'
    );

    const ratePhoto = httpsCallable(visitorClient.functions, 'ratePhoto');
    const ownerRating = httpsCallable(ownerClient.functions, 'ratePhoto');
    const publicationRef = ownerUserRef.collection('photo_publications').doc(photoId);
    const assetVersion = Date.now();
    await publicPhotoRef.update({ assetVersion });
    await publicationRef.set({
      ownerUid, photoId, assetVersion, isPublished: false, visibility: 'PUBLIC',
      moderationStatus: 'APPROVED', reactionsEnabled: true,
    });
    // Publication starts inactive. A true-to-false transition schedules recursive cleanup.
    const request = { ownerUid, photoId, assetVersion, action: 'set', rating: 5 };
    const voteRef = publicPhotoRef.collection('ratings').doc(visitorUid);
    await expectCallableFailure(ownerRating, request);
    await expectCallableFailure(ratePhoto, { ...request, rating: 1.5 });
    await expectCallableFailure(ratePhoto, request);
    await publicationRef.update({ isPublished: true, moderationStatus: 'PENDING' });
    await expectCallableFailure(ratePhoto, request);
    await publicationRef.update({ moderationStatus: 'APPROVED', visibility: 'FRIENDS' });
    await expectCallableFailure(ratePhoto, request);
    await publicationRef.update({ visibility: 'PUBLIC' });
    await expectCallableFailure(ratePhoto, { ...request, assetVersion: assetVersion - 1 });
    const block = ownerUserRef.collection('blocks').doc(visitorUid);
    await block.set({ isBlocked: true });
    await expectCallableFailure(ratePhoto, request);
    await block.delete();
    assert.equal(await readDocumentData(voteRef), null);
    const votes = await Promise.all([ratePhoto(request), ratePhoto(request)]);
    for (const { data } of votes) {
      assert.equal(data.ratingsCount, 1);
      assert.equal(data.ratingAverage, 5);
    }
    const { readAuthorRatingObservation, reconcileAuthorRatings } = await import(
      '../../functions/lib/media/application/author-rating-observation.service.js'
    );
    const observe = () => readAuthorRatingObservation(db, ownerUid);
    assert.deepEqual(await observe(), {
      status: 'observed', scanned: 1, unversioned: 0, eligibleActors: 1, credit: 0.14,
    });
    await certifyRatingMaintenance(db, ownerUid, visitorUid, photoId, runId);
    const photoChange = { kind: 'photo', itemId: photoId, actorUid: visitorUid };
    const update = (change = photoChange) => reconcileAuthorRatings(db, ownerUid, change);
    const rotate = () => reconcileAuthorRatings(db, ownerUid);
    const firstSample = await update();
    assert.equal(firstSample.sampleCredit, 0.14);
    assert.equal(firstSample.reads, 10);
    const copies = await Promise.all([update(), update()]);
    assert.ok(copies.every(row => row.sampleCredit === 0.14 && row.reads === 10));
    const shadow = ownerUserRef.collection('author_rating_observations').doc('v1');
    const client = clientFirestore(ownerClient.app);
    connectFirestoreEmulator(client, HOST, FIRESTORE_PORT);
    try {
      for (const ref of [shadow, shadow.collection('contributors').doc(visitorUid)]) {
        const path = doc(client, ref.path);
        await assert.rejects(getDocFromServer(path), { code: 'permission-denied' });
        await assert.rejects(setDoc(path, { photos: 99 }), { code: 'permission-denied' });
      }
    } finally {
      await terminate(client);
    }
    // R2.9. Rebuild explicitly so trigger scheduling cannot determine the result.
    const { refreshPublicProfileMediaMetrics } =
      await import('../../functions/lib/media/application/public-profile-media-metrics.js');
    const profileRef = db.doc('public_profiles/' + ownerUid);
    async function checkOverlap(label, rating, reactions, comments, historical, credit) {
      await refreshPublicProfileMediaMetrics(ownerUid);
      const [profile, photo, observation] = await Promise.all([
        readDocumentData(profileRef), readDocumentData(publicPhotoRef), observe(),
      ]);
      assert.deepEqual(
        [photo.ratingsCount, photo.ratingTotal, photo.reactionsCount, photo.commentsCount],
        [Number(rating > 0), rating, reactions, comments], label
      );
      assert.deepEqual(
        [profile.mediaCount, profile.viewsCount, profile.uniqueViewersCount,
          profile.reactionsCount, profile.engagementScore],
        [1, 0, 0, reactions, historical], label
      );
      assert.equal(observation.status, 'observed', label);
      assert.equal(observation.credit, credit, label);
    }
    await checkOverlap('concurrent rating', 5, 0, 0, 2, 0.14);
    const peerUid = 'sample-' + runId;
    const peer = db.collection('users').doc(peerUid);
    const peerVote = publicPhotoRef.collection('ratings').doc(peerUid);
    try {
      const account = await readDocumentData(visitorUserRef);
      await peer.set({
        accountStatus: 'active', profileCompleted: true, acceptedTerms: account.acceptedTerms,
      });
      await peerVote.set({ uid: peerUid, rating: 5, createdAt: assetVersion, assetVersion });
      const peerChange = { ...photoChange, actorUid: peerUid };
      const twoActors = await update(peerChange);
      assert.equal(twoActors.sampleCredit, 0.24);
      assert.equal(twoActors.reads, 15);
      assert.equal((await observe()).credit, twoActors.sampleCredit);
      await peer.update({ accountLocked: true });
      await rotate();
      assert.equal((await rotate()).sampleCredit, 0.14);
      await peerVote.delete();
      assert.equal((await update(peerChange)).sampleCredit, 0.14);
    } finally {
      await peerVote.delete();
      await db.recursiveDelete(peer);
    }
    const reverse = visitorUserRef.collection('blocks').doc(ownerUid);
    await reverse.set({ isBlocked: true });
    assert.equal((await observe()).credit, 0);
    assert.equal((await rotate()).sampleCredit, 0);
    await reverse.delete();
    assert.equal((await rotate()).sampleCredit, 0.14);
    await voteRef.update({ assetVersion: assetVersion - 1 });
    assert.equal((await observe()).credit, 0);
    assert.equal((await rotate()).sampleCredit, 0);
    await voteRef.update({ assetVersion });
    const changed = await ratePhoto({ ...request, rating: 4 });
    assert.equal((await observe()).credit, 0.076);
    assert.equal((await update()).sampleCredit, 0.076);
    assert.equal(changed.data.ratingsCount, 1);
    assert.equal(changed.data.ratingAverage, 4);
    await checkOverlap('edited rating', 4, 0, 0, 2, 0.076);
    assert.equal((await readDocumentData(voteRef)).rating, 4);
    const read = { action: 'read', photoId, ownerUid };
    assert.equal((await ratePhoto(read)).data.rating, 4);
    assert.equal((await ownerRating(read)).data.rating, null);
    assert.equal((await readDocumentData(publicPhotoRef)).ratingTotal, 4);

    const firstLike = await togglePhotoReaction({ ownerUid, photoId });
    assert.equal(firstLike.data.liked, true);
    assert.equal(firstLike.data.reactionsCount, 1);
    await checkOverlap('like', 4, 1, 0, 4, 0.076);
    {
      const like = await readDocumentData(likeRef);
      assert.ok(like);
      const vote = await readDocumentData(voteRef);
      const { projectMediaSignals } =
        await import('../../functions/lib/scoring/media/media-signal-relevance.shadow.js');
      const { SIGNAL_DAY_MS } = await import('../../functions/lib/scoring/signal-relevance.shadow.js');
      const target = publicPhotoRef.path;
      const now = Math.max(like.createdAt, vote.createdAt);
      const window = { target, owner: ownerUid, kind: 'photo', after: 0, through: now, assetVersion };
      const events = [
        { target, id: likeRef.id, actor: like.uid, eligible: true, kind: 'like', createdAt: like.createdAt },
        { target, id: voteRef.id, actor: voteRef.id, eligible: true, kind: 'rating',
          createdAt: vote.createdAt, value: vote.rating },
      ];
      const state = await certifyMediaRecovery(db, publicPhotoRef, window, events);
      const photo = await readDocumentData(publicPhotoRef);
      const scoreAt = time => projectMediaSignals(state, photo.scoreBreakdown, time).engagementScore;
      assert.equal(scoreAt(now), photo.engagementScore);
      assert.ok(scoreAt(now + 90 * SIGNAL_DAY_MS) < scoreAt(now));
      assert.equal((await readDocumentData(publicPhotoRef)).reactionsCount, 1);
    }

    const removedLike = await togglePhotoReaction({ ownerUid, photoId });
    assert.equal(removedLike.data.liked, false);
    assert.equal(removedLike.data.reactionsCount, 0);
    await checkOverlap('unlike', 4, 0, 0, 2, 0.076);
    assert.equal(await readDocumentData(likeRef), null);

    await expectCallableFailure(createVisitorComment, {
      ownerUid,
      photoId,
      content: 'Comentário que ainda deve estar desabilitado.',
    });

    await publicPhotoRef.set(
      { commentsEnabled: true, updatedAt: Date.now() },
      { merge: true }
    );

    const commentResponse = await createVisitorComment({
      ownerUid,
      photoId,
      content: 'Comentário público da foto.',
    });
    const rootCommentId = commentResponse.data.commentId;
    const rootCommentRef = publicPhotoRef
      .collection('comments')
      .doc(rootCommentId);

    const rootState = await waitFor(
      'comentário raiz de foto e contador',
      async () => ({
        comment: await readDocumentData(rootCommentRef),
        photo: await readDocumentData(publicPhotoRef),
      }),
      (state) =>
        state.comment?.status === 'VISIBLE' &&
        state.photo?.commentsCount === 1
    );
    const { mediaCommentMomentum, buildMediaCommentShadow } =
      await import('../../functions/lib/scoring/media/media-engagement-score.js');
    const { COMMENT_DAY_MS } = await import('../../functions/lib/scoring/comment-relevance.shadow.js');
    const originalAt = rootState.comment.createdAt;
    const shadowAt = originalAt + 30 * COMMENT_DAY_MS;
    async function observeCommentAge() {
      const comment = await readDocumentData(rootCommentRef);
      const photo = await readDocumentData(publicPhotoRef);
      const state = mediaCommentMomentum(publicPhotoRef.path, ownerUid, [{
        target: publicPhotoRef.path, id: rootCommentId, actor: comment.authorUid, createdAt: comment.createdAt,
        eligible: comment.status === 'VISIBLE' && !comment.isOwnerReply && !comment.parentCommentId,
      }], shadowAt);
      // Isolate comments from the changing rating and account fixtures.
      const score = buildMediaCommentShadow({ reactionsCount: 0, commentsCount: photo.commentsCount }, state, shadowAt);
      return score.engagementScore;
    }
    const agedComment = await observeCommentAge();
    assert.equal(agedComment, 14);
    assert.equal(rootState.photo.ratingsCount, 1);
    await checkOverlap('comment', 4, 0, 1, 2, 0.076);
    assert.equal(rootState.photo.engagementScore, Math.round(18 * Math.log1p(4 + 3 * 4 / 5)));
    const remove = { ...read, assetVersion, action: 'remove' };
    assert.equal((await ratePhoto(remove)).data.ratingsCount, 0);
    await checkOverlap('remove rating', 0, 0, 1, 2, 0);
    assert.equal((await ratePhoto(remove)).data.ratingsCount, 0);
    assert.equal(await readDocumentData(voteRef), null);
    assert.equal((await readDocumentData(publicPhotoRef)).ratingTotal, 0);
    assert.equal((await observe()).credit, 0);
    assert.equal((await update()).sampleCredit, 0);
    assert.equal((await update()).sampleCredit, 0);
    await checkOverlap('repeat removal', 0, 0, 1, 2, 0);
    console.log('[SCORING-R2.9] OBSERVE_ONLY photo checkpoints=7 historical=2,2,4,2,2,2,2');
    const videoId = 'shadow-' + runId;
    const videoRef = db.doc('public_profiles/' + ownerUid + '/public_videos/' + videoId);
    const videoPub = ownerUserRef.collection('video_publications').doc(videoId);
    const common = { ownerUid, assetVersion, visibility: 'PUBLIC', moderationStatus: 'APPROVED', ratingsEnabled: true };
    await videoPub.set({ ...common, videoId, isPublished: true });
    await videoRef.set({ ...common, id: videoId, publishedAt: assetVersion });
    const rateVideo = httpsCallable(visitorClient.functions, 'rateVideo');
    await rateVideo({ ownerUid, videoId, rating: 5 });
    const videoVote = await readDocumentData(videoRef.collection('ratings').doc(visitorUid));
    await certifyMediaRecovery(db, videoRef, {
      target: videoRef.path, owner: ownerUid, kind: 'video', assetVersion, after: 0, through: videoVote.createdAt,
    }, [{
      target: videoRef.path, id: visitorUid, actor: visitorUid, eligible: true,
      kind: 'rating', value: videoVote.rating, createdAt: videoVote.createdAt,
    }]);
    const videoChange = { actorUid: visitorUid, kind: 'video', itemId: videoId };
    // R2.10. Same voter across two assets, before injecting legacy votes.
    async function checkMixed(label, photoRating, videoRating, credit, change) {
      // Exercise the delta before a full refresh can repair the observation.
      const incremental = await update(change);
      assert.equal(incremental.sampleCredit, credit, label);
      await refreshPublicProfileMediaMetrics(ownerUid);
      const [profile, photo, video, vote, full] = await Promise.all([
        readDocumentData(profileRef), readDocumentData(publicPhotoRef), readDocumentData(videoRef),
        readDocumentData(videoRef.collection('ratings').doc(visitorUid)), observe(),
      ]);
      assert.deepEqual(
        [profile.photosCount, profile.videosCount, profile.viewsCount, profile.uniqueViewersCount,
          profile.reactionsCount, profile.engagementScore], [1, 1, 0, 0, 0, 6], label
      );
      assert.deepEqual([photo.ratingsCount, photo.ratingTotal, photo.commentsCount],
        [Number(photoRating > 0), photoRating, 1], label);
      assert.deepEqual([video.ratingsCount, video.ratingTotal, vote.rating],
        [1, videoRating, videoRating], label);
      assert.deepEqual([full.status, full.eligibleActors, full.credit], ['observed', 1, credit], label);
      return incremental;
    }
    await checkMixed('video only', 0, 5, 0.14, videoChange);
    await ratePhoto(request);
    const mixed = await checkMixed('same voter', 5, 5, 0.153, photoChange);
    assert.equal(mixed.reads, 13);
    for (const [label, rating, credit] of [
      ['edit video', 4, 0.116], ['replay video', 4, 0.116], ['restore video', 5, 0.153],
    ]) {
      await rateVideo({ ownerUid, videoId, rating });
      await checkMixed(label, 5, rating, credit, videoChange);
    }
    console.log('[SCORING-R2.10] OBSERVE_ONLY mixed checkpoints=5 actors=1 historical=6');
    // R2.11. Emulator-only counterfactual: keep both totals fixed and
    // change only the identity attached to the photo vote.
    const originalVote = await readDocumentData(voteRef);
    assert.equal(originalVote.rating, 5);
    const peerBlock = peer.collection('blocks').doc(ownerUid);
    const pair = [photoChange, { ...photoChange, actorUid: peerUid }];
    async function checkDistinct(label, actors, credit) {
      const delta = await update(pair);
      assert.equal(delta.sampleCredit, credit, label);
      const full = await observe();
      assert.deepEqual([full.status, full.scanned, full.eligibleActors, full.credit],
        ['observed', 2, actors, credit], label);
      await refreshPublicProfileMediaMetrics(ownerUid);
      const [profile, photo, video] = await Promise.all(
        [profileRef, publicPhotoRef, videoRef].map(ref => readDocumentData(ref))
      );
      assert.deepEqual([photo.ratingsCount, photo.ratingTotal, video.ratingsCount,
        video.ratingTotal, profile.engagementScore], [1, 5, 1, 5, 6], label);
    }
    try {
      const account = await readDocumentData(visitorUserRef);
      const split = db.batch();
      split.set(peer, {
        accountStatus: 'active', profileCompleted: true, acceptedTerms: account.acceptedTerms,
      });
      split.delete(voteRef);
      split.set(peerVote, { ...originalVote, uid: peerUid });
      await split.commit();
      await checkDistinct('distinct voters', 2, 0.28);
      await checkDistinct('repeat pair', 2, 0.28);
      await peerBlock.set({ isBlocked: true });
      await checkDistinct('blocked photo voter', 1, 0.14);
      await peerBlock.delete();
      await checkDistinct('eligible again', 2, 0.28);
    } finally {
      const restore = db.batch();
      restore.delete(peerBlock);
      restore.delete(peerVote);
      restore.set(voteRef, originalVote);
      restore.delete(peer);
      await restore.commit();
    }
    await checkDistinct('same voter restored', 1, 0.153);
    console.log('[SCORING-R2.11] OBSERVE_ONLY checkpoints=5 actors=2,2,1,2,1 historical=6');
    // R2.12. A separate Auth session exercises ratePhoto without seeding votes.
    const second = createClientApp('photo-social-second-' + runId);
    let secondUser;
    try {
      secondUser = (await createUserWithEmailAndPassword(
        second.auth, 'second-' + runId + '@example.test', 'Second-' + runId + '-Aa1!'
      )).user;
      const uid = secondUser.uid;
      assert.ok(uid !== ownerUid && uid !== visitorUid);
      await waitFor('segunda conta', async () => (await db.doc('users/' + uid).get()).exists, Boolean);
      await seedPublicMediaCompliance(db, [uid]);
      const secondRate = httpsCallable(second.functions, 'ratePhoto');
      const secondVote = publicPhotoRef.collection('ratings').doc(uid);
      const change = { ...photoChange, actorUid: uid };
      async function checkRatings(label, firstRating, rating, credit, changes) {
        const count = rating ? 2 : 1;
        assert.equal((await update(changes)).sampleCredit, credit, label);
        const full = await observe();
        assert.deepEqual([full.status, full.scanned, full.eligibleActors, full.credit],
          ['observed', count + 1, count, credit], label);
        await refreshPublicProfileMediaMetrics(ownerUid);
        const [first, other, photo, profile] = await Promise.all(
          [voteRef, secondVote, publicPhotoRef, profileRef].map(ref => readDocumentData(ref))
        );
        assert.deepEqual([first.uid, first.rating], [visitorUid, firstRating], label);
        if (rating) assert.deepEqual([other.uid, other.rating], [uid, rating], label);
        else assert.equal(other, null, label);
        assert.deepEqual([photo.ratingsCount, photo.ratingTotal, profile.engagementScore],
          [count, firstRating + rating, 6], label);
      }
      for (const [label, rating, credit] of [
        ['add', 5, 0.27], ['edit', 4, 0.216], ['repeat', 4, 0.216],
        ['remove', 0, 0.153], ['repeat removal', 0, 0.153],
      ]) {
        const count = rating ? 2 : 1;
        const result = await secondRate(rating ? { ...request, rating } : remove);
        assert.equal(result.data.ratingsCount, count, label);
        await checkRatings(label, 5, rating, credit, change);
      }
      console.log('[SCORING-R2.12] OBSERVE_ONLY authenticated checkpoints=5 actors=2,2,2,1,1 historical=6');
      // R2.13. Assert committed state, independent of response order.
      for (const [label, firstRating, rating, credit] of [
        ['edit and add', 4, 5, 0.244],
        ['swap equal total', 5, 4, 0.216],
        ['replay pair', 5, 4, 0.216],
        ['restore baseline', 5, 0, 0.153],
      ]) {
        await Promise.all([
          ratePhoto({ ...request, rating: firstRating }),
          secondRate(rating ? { ...request, rating } : remove),
        ]);
        await checkRatings(label, firstRating, rating, credit, [photoChange, change]);
        const photo = await readDocumentData(publicPhotoRef);
        assert.equal(photo.ratingAverage, rating ? 4.5 : 5, label);
      }
      console.log('[SCORING-R2.13] OBSERVE_ONLY concurrent checkpoints=4 historical=6');
    } finally {
      try {
        if (secondUser) {
          const uid = secondUser.uid;
          await deleteUser(secondUser);
          await Promise.all(['users', 'public_profiles', 'age_eligibility_records'].map(
            collection => db.recursiveDelete(db.doc(collection + '/' + uid))
          ));
        }
      } finally {
        await deleteClientApp(second.app);
      }
    }
    // R2.14. Respect the previous batch's quota before starting a pair.
    // Neither concurrent callable is retried. Inspect allocation even when
    // swapping ratings leaves the rounded author credit unchanged.
    await rateAfterConcurrentChecks(ratePhoto, request);
    for (const [label, photoRating, videoRating, photos, videos, credit] of [
      ['lower both', 4, 4, 0.25, 0.25, 0.08],
      ['favor photo', 5, 4, 0.5, 0.25, 0.116],
      ['swap domains', 4, 5, 0.25, 0.5, 0.116],
      ['repeat domains', 4, 5, 0.25, 0.5, 0.116],
      ['restore both', 5, 5, 0.5, 0.5, 0.153],
    ]) {
      await Promise.all([
        ratePhoto({ ...request, rating: photoRating }),
        rateVideo({ ownerUid, videoId, rating: videoRating }),
      ]);
      await checkMixed(label, photoRating, videoRating, credit, [photoChange, videoChange]);
      const [photoVote, contributor, totals] = await Promise.all([
        readDocumentData(voteRef),
        readDocumentData(shadow.collection('contributors').doc(visitorUid)),
        readDocumentData(shadow),
      ]);
      assert.equal(photoVote.rating, photoRating, label);
      for (const row of [contributor, totals]) {
        assert.ok(Math.abs(row.photos - photos) < 1e-9, label + ' photo units');
        assert.ok(Math.abs(row.videos - videos) < 1e-9, label + ' video units');
      }
    }
    console.log('[SCORING-R2.14] OBSERVE_ONLY photo+video checkpoints=5 actors=1 historical=6');
    // R2.15. Recheck the existing contributor without replaying either vote.
    // One remaining block must keep both domains at zero.
    const mixedVoteRefs = [voteRef, videoRef.collection('ratings').doc(visitorUid)];
    const readMixedVotes = () => Promise.all(mixedVoteRefs.map(ref => readDocumentData(ref)));
    const savedVotes = await readMixedVotes();
    assert.deepEqual(savedVotes.map(vote => vote.rating), [5, 5]);
    async function checkMixedBlock(label, eligible) {
      const credit = eligible ? 0.153 : 0;
      const units = eligible ? 0.5 : 0;
      const delta = await rotate();
      assert.equal(delta.sampleCredit, credit, label);
      const [full, contributor, totals, votes, profile] = await Promise.all([
        observe(), readDocumentData(shadow.collection('contributors').doc(visitorUid)),
        readDocumentData(shadow), readMixedVotes(), readDocumentData(profileRef),
      ]);
      assert.deepEqual(full, {
        status: 'observed', scanned: 2, unversioned: 0, eligibleActors: Number(eligible), credit,
      }, label);
      assert.deepEqual(votes, savedVotes, label);
      assert.deepEqual([...contributor.keys].sort(), ['photo/' + photoId, 'video/' + videoId], label);
      for (const row of [contributor, totals]) {
        assert.ok(Math.abs(row.photos - units) < 1e-9, label + ' photo units');
        assert.ok(Math.abs(row.videos - units) < 1e-9, label + ' video units');
      }
      assert.equal(profile.engagementScore, 6, label);
    }
    try {
      await block.set({ isBlocked: true });
      await checkMixedBlock('owner blocks voter', false);
      await reverse.set({ isBlocked: true });
      await checkMixedBlock('mutual block', false);
      await block.delete();
      await checkMixedBlock('voter still blocks owner', false);
      await reverse.update({ isBlocked: false });
      await checkMixedBlock('last block inactive', true);
      await reverse.delete();
      await checkMixedBlock('inactive block deleted', true);
    } finally {
      await Promise.all([block.delete(), reverse.delete()]);
    }
    console.log('[SCORING-R2.15] OBSERVE_ONLY bilateral checkpoints=5 actors=0,0,0,1,1 historical=6');
    await certifySelectiveRatingRevocation(db, runId, ownerUid, visitorUid, [photoChange, videoChange]);
    await videoRef.collection('ratings').doc(visitorUid).set({
      uid: visitorUid, rating: 5, createdAt: assetVersion,
    });
    const legacy = await observe();
    assert.equal(legacy.unversioned, 1);
    assert.equal(legacy.credit, 0.14);
    const overflow = db.batch();
    for (let i = 0; i < 20; i++) {
      overflow.set(videoRef.collection('ratings').doc('fixture-' + i), { rating: 5 });
    }
    await overflow.commit();
    assert.deepEqual(await observe(), { status: 'vote_limit' });
    const limited = await update(videoChange);
    assert.equal(limited.sampleCredit, 0.14);
    assert.equal(limited.reads, 13);
    console.log('✔ observação incremental privada: 10 leituras com uma mídia, 13 com duas, sem varrer os demais votos');
    await db.recursiveDelete(videoRef);
    await videoPub.delete();
    await rateAfterConcurrentChecks(ratePhoto, remove);
    assert.equal(await readDocumentData(voteRef), null);
    console.log('✔ crédito autoral observado sem duplicação, com revogação e limite de leitura');
    console.log('✔ notas de foto respeitam publicação, bloqueio, concorrência, alteração e retirada');
    assert.equal(rootState.comment.authorUid, visitorUid);
    assert.equal(rootState.comment.authorNickname, 'Visitante');

    const createOwnerComment = httpsCallable(
      ownerClient.functions,
      'createPhotoComment'
    );
    const replyResponse = await createOwnerComment({
      ownerUid,
      photoId,
      parentCommentId: rootCommentId,
      content: 'Resposta do autor da foto.',
    });
    const replyRef = publicPhotoRef
      .collection('comments')
      .doc(replyResponse.data.commentId);
    const reply = await waitFor(
      'resposta do autor da foto',
      () => readDocumentData(replyRef),
      (value) => value?.status === 'VISIBLE'
    );
    assert.equal(reply.isOwnerReply, true);
    assert.equal(reply.parentCommentId, rootCommentId);
    assert.equal((await readDocumentData(publicPhotoRef)).commentsCount, 1);

    await rateAfterConcurrentChecks(ratePhoto, request);
    assert.equal((await readDocumentData(voteRef)).rating, 5);
    await ownerUserRef.set(
      {
        ageReverification: { status: 'REQUIRED' },
        publicVisibility: 'hidden',
        interactionBlocked: true,
      },
      { merge: true }
    );

    await expectCallableFailure(createOwnerComment, {
      ownerUid,
      photoId,
      parentCommentId: rootCommentId,
      content: 'Nova resposta deve ser bloqueada enquanto a conta estiver restrita.',
    });

    const moderatePhotoComment = httpsCallable(
      ownerClient.functions,
      'moderatePhotoComment'
    );
    const hidden = await moderatePhotoComment({
      ownerUid,
      photoId,
      commentId: rootCommentId,
      action: 'HIDE',
    });
    assert.equal(hidden.data.status, 'HIDDEN');
    assert.equal(hidden.data.commentsCount, 0);
    assert.equal(await observeCommentAge(), 0);

    const restored = await moderatePhotoComment({
      ownerUid,
      photoId,
      commentId: rootCommentId,
      action: 'RESTORE',
    });
    assert.equal(restored.data.status, 'VISIBLE');
    assert.equal(restored.data.commentsCount, 1);
    assert.equal(await observeCommentAge(), agedComment, 'restoring a comment must not renew its age');

    await expectCallableFailure(ratePhoto, read);
    await publicationRef.update({ isPublished: false });
    await expectCallableFailure(ratePhoto, request);
    await waitFor('remoção da foto e da nota após despublicação', async () =>
      Promise.all([readDocumentData(publicPhotoRef), readDocumentData(voteRef)]),
    ([photo, vote]) => photo === null && vote === null);
    console.log('✔ despublicação removeu a árvore de avaliações da foto');
    console.log('✔ usuário sem elegibilidade adulta foi bloqueado na reação');
    console.log('✔ reação elegível alternou estado e contador no backend');
    console.log('✔ comentário respeitou preferência do autor e elegibilidade');
    console.log('✔ resposta do autor preservou contador de comentários raiz');
    console.log('✔ lifecycle da conta bloqueou nova interação social');
    console.log('✔ moderação defensiva permaneceu disponível ao proprietário');
  } finally {
    const cleanupTasks = [];

    if (ownerUid) {
      cleanupTasks.push(
        db.recursiveDelete(db.doc(`users/${ownerUid}`)).catch(() => undefined),
        db.recursiveDelete(db.doc(`public_profiles/${ownerUid}`))
          .catch(() => undefined)
      );
    }
    if (visitorUid) {
      cleanupTasks.push(
        db.recursiveDelete(db.doc(`users/${visitorUid}`)).catch(() => undefined),
        db.recursiveDelete(db.doc(`public_profiles/${visitorUid}`))
          .catch(() => undefined)
      );
    }
    if (ownerUser) {
      cleanupTasks.push(deleteUser(ownerUser).catch(() => undefined));
    }
    if (visitorUser) {
      cleanupTasks.push(deleteUser(visitorUser).catch(() => undefined));
    }

    await Promise.all(cleanupTasks);
    await Promise.all([
      deleteClientApp(ownerClient.app).catch(() => undefined),
      deleteClientApp(visitorClient.app).catch(() => undefined),
      deleteAdminApp(adminApp).catch(() => undefined),
    ]);
  }
}

run().catch((error) => {
  console.error('✖ fluxo social integrado de foto falhou');
  console.error(error);
  process.exitCode = 1;
});
