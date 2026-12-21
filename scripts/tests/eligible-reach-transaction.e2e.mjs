// R1.6.34: OBSERVE_ONLY storage proof. No production caller, ranking or access authority.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const PROJECT = 'demo-entretenimento-media-e2e';
const PAGE = 128;
const [mode, suppliedRun] = process.argv.slice(2);
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:18080' ||
    !process.env.FIREBASE_EMULATOR_HUB ||
    [process.env.GCLOUD_PROJECT, process.env.GCP_PROJECT].some(id => id && id !== PROJECT)) {
  throw new Error('Eligible reach requires the isolated demo Firestore emulator');
}
if (mode !== undefined && (mode !== '--commit-first-page' || !/^[a-f0-9]{32}$/.test(suppliedRun ?? ''))) {
  throw new Error('Invalid synthetic run');
}
const { initializeApp, deleteApp } = await import('firebase-admin/app');
const { FieldPath, getFirestore } = await import('firebase-admin/firestore');
const run = suppliedRun ?? randomUUID().replaceAll('-', '');
const app = initializeApp({ projectId: PROJECT }, 'reach-' + run);
const db = getFirestore(app);
const root = db.collection('scoring_emulator_eligible_reach').doc(run);
const targets = root.collection('targets');
const refs = root.collection('viewerRefs');
const photo = targets.doc('photo-shared');
const video = targets.doc('video-shared');
const evidence = (target, version) => target.collection('versions').doc(String(version)).collection('viewers');
const rev = (revision, eligible, version = 1) => ({ revision, eligible, version });
const same = (a, b) => a.revision === b.revision && a.version === b.version && a.eligible === b.eligible;
const viewer = i => 'peer-' + String(i).padStart(4, '0');
const ready = state => ({ ...state, pending: false, transition: null });
const work = (status, cursor = null, touched = 0) => ({ status, cursor, touched });

async function begin(target, next) {
  return db.runTransaction(async tx => {
    const current = (await tx.get(target)).data();
    assert.ok(current);
    if (current.pending) {
      const active = current.transition.next;
      if (next.revision < active.revision) return 'stale';
      if (next.revision > active.revision) return 'blocked';
      assert.ok(same(next, active), 'Conflicting revision');
      return 'replay';
    }
    if (next.revision < current.revision) return 'stale';
    if (next.revision === current.revision) {
      assert.ok(same(next, current), 'Conflicting revision');
      return 'replay';
    }
    assert.ok(next.version >= current.version, 'Regressive version');
    const replaced = next.version !== current.version;
    const delta = current.eligible && (replaced || !next.eligible) ? -1 :
      !current.eligible && next.eligible && !replaced ? 1 : 0;
    // Current target/version is fenced against new evidence for the entire scan.
    if (delta) {
      tx.update(target, { pending: true, transition: { next, delta, cursor: null } });
      return 'pending';
    }
    tx.set(target, ready(next));
    return 'applied';
  });
}

async function advance(target, next, cursor, abortBeforeCommit = false) {
  return db.runTransaction(async tx => {
    const current = (await tx.get(target)).data();
    assert.ok(current);
    if (!current.pending) return work(same(current, next) ? 'replay' : 'stale');
    const task = current.transition;
    if (!same(task.next, next)) return work('stale');
    if (cursor !== task.cursor) {
      if (task.cursor !== null && (cursor === null || cursor < task.cursor)) return work('replay', task.cursor);
      return work('rejected');
    }
    let query = evidence(target, current.version).orderBy(FieldPath.documentId());
    if (cursor !== null) query = query.startAfter(cursor);
    const rows = (await tx.get(query.limit(PAGE + 1))).docs;
    const page = rows.slice(0, PAGE);
    const accounts = page.length ? await tx.getAll(...page.map(row => refs.doc(row.id))) : [];
    // All reads precede all writes. Cursor and per-viewer deltas share the same commit.
    for (const account of accounts) {
      assert.ok(account.exists, 'Missing historical viewer');
      const count = account.get('count') + task.delta;
      assert.ok(Number.isSafeInteger(count) && count >= 0, 'Invalid eligible reference count');
      tx.update(account.ref, { count });
    }
    const end = page.at(-1)?.id ?? cursor;
    if (rows.length > PAGE) tx.update(target, { 'transition.cursor': end });
    else tx.set(target, ready(next));
    if (abortBeforeCommit) throw new Error('Synthetic abort before commit');
    return work(rows.length > PAGE ? 'pending' : 'applied', end, page.length);
  });
}

async function observe(target, revision, actor) {
  return db.runTransaction(async tx => {
    const current = (await tx.get(target)).data();
    if (current.pending) return 'blocked';
    if (!current.eligible || !same(current, revision)) return 'stale';
    const link = evidence(target, current.version).doc(actor);
    const account = refs.doc(actor);
    const [prior, history] = await tx.getAll(link, account);
    if (prior.exists) return 'replay';
    tx.create(link, { synthetic: true });
    tx.set(account, { count: (history.exists ? history.get('count') : 0) + 1 });
    return 'applied';
  });
}

// Diagnostic oracle only: consistent read of all viewer refs, not a scalable score publisher.
// There is no global profile document updated by interactions.
async function project() {
  return db.runTransaction(async tx => {
    const pending = await tx.get(targets.where('pending', '==', true).limit(1));
    if (!pending.empty) return { status: 'pending' };
    const audience = (await tx.get(refs)).docs;
    const counts = audience.map(row => row.get('count'));
    return { status: 'ready', historical: counts.length, eligible: counts.filter(n => n > 0).length,
      links: counts.reduce((a, b) => a + b, 0) };
  });
}

const expected = (historical, eligible, links) => ({ status: 'ready', historical, eligible, links });

async function seed() {
  // Synthetic complete source: photo 260, video 130, all video viewers overlap.
  let batch = db.batch();
  let writes = 0;
  async function put(ref, data) {
    batch.set(ref, data);
    if (++writes === 400) {
      await batch.commit();
      batch = db.batch();
      writes = 0;
    }
  }
  await put(photo, ready(rev(1, true)));
  await put(video, ready(rev(1, true)));
  for (let i = 0; i < 260; i++) {
    const actor = viewer(i);
    await put(evidence(photo, 1).doc(actor), { synthetic: true });
    if (i < 130) await put(evidence(video, 1).doc(actor), { synthetic: true });
    await put(refs.doc(actor), { count: i < 130 ? 2 : 1 });
  }
  if (writes) await batch.commit();
}

async function drain(target, next, page) {
  let total = page.touched;
  while (page.status === 'pending') {
    assert.equal(page.touched, PAGE);
    page = await advance(target, next, page.cursor);
    total += page.touched;
  }
  assert.equal(page.status, 'applied');
  return total;
}

async function certify() {
  await root.create({ mode: 'OBSERVE_ONLY' });
  await seed();
  assert.deepEqual(await project(), expected(260, 260, 390));
  const revoke = rev(2, false);
  const restore = rev(3, true);
  assert.equal(await begin(photo, revoke), 'pending');
  assert.deepEqual(await project(), { status: 'pending' });
  assert.equal(await begin(photo, restore), 'blocked');
  assert.equal(await begin(photo, revoke), 'replay');
  await assert.rejects(begin(photo, rev(2, true)), /Conflicting revision/);
  assert.equal((await advance(photo, restore, null)).status, 'stale');
  assert.equal(await observe(photo, restore, viewer(260)), 'blocked');
  assert.equal((await advance(photo, revoke, viewer(0))).status, 'rejected');
  await assert.rejects(advance(photo, revoke, null, true), /Synthetic abort/);
  assert.equal((await photo.get()).get('transition.cursor'), null);
  assert.equal((await refs.doc(viewer(0)).get()).get('count'), 2);

  // A separate OS process commits one page, exits, and gives no cursor acknowledgement.
  await promisify(execFile)(process.execPath, [fileURLToPath(import.meta.url), '--commit-first-page', run],
    { timeout: 90_000 });
  const replay = await advance(photo, revoke, null);
  assert.deepEqual(replay, work('replay', viewer(127)));
  assert.equal((await refs.doc(viewer(0)).get()).get('count'), 1);
  assert.deepEqual(await project(), { status: 'pending' });

  // Duplicate workers contend for the same revision and cursor; only one commits deltas.
  const races = await Promise.all([advance(photo, revoke, replay.cursor), advance(photo, revoke, replay.cursor)]);
  assert.deepEqual(races.map(row => row.status).sort(), ['pending', 'replay']);
  assert.equal(races.reduce((sum, row) => sum + row.touched, 0), PAGE);
  assert.ok(races.every(row => row.cursor === viewer(255)));
  assert.deepEqual(await advance(photo, revoke, viewer(255)), work('applied', viewer(259), 4));
  assert.equal((await advance(photo, revoke, viewer(255))).status, 'replay');
  assert.deepEqual(await project(), expected(260, 130, 130));

  // Re-deliver the blocked revision, interleave with another target on overlapping viewers.
  assert.equal(await begin(photo, restore), 'pending');
  assert.equal(await begin(video, revoke), 'pending');
  const [p, v] = await Promise.all([advance(photo, restore, null), advance(video, revoke, null)]);
  assert.equal(await drain(photo, restore, p), 260);
  assert.deepEqual(await project(), { status: 'pending' });
  assert.equal(await drain(video, revoke, v), 130);
  assert.deepEqual(await project(), expected(260, 260, 260));
  assert.equal(await observe(photo, restore, viewer(260)), 'applied');
  assert.equal(await observe(photo, restore, viewer(260)), 'replay');
  assert.deepEqual(await project(), expected(261, 261, 261));

  const replacement = rev(4, true, 2);
  assert.equal(await begin(photo, replacement), 'pending');
  assert.equal(await drain(photo, replacement, await advance(photo, replacement, null)), 261);
  assert.deepEqual(await project(), expected(261, 0, 0));
  assert.equal(await observe(photo, rev(4, true), viewer(0)), 'stale');
  assert.equal(await observe(photo, replacement, viewer(0)), 'applied');
  assert.equal(await begin(video, restore), 'pending');
  assert.equal(await drain(video, restore, await advance(video, restore, null)), 130);
  assert.deepEqual(await project(), expected(261, 130, 131));
  console.log('[SCORING-R1.6.34] eligible reach transaction recovery', JSON.stringify({
    pageSize: PAGE, firstRevocationPages: 3, aborted: true, childProcessRecovery: true,
    competingWorkers: 2, blockedEvidenceRedelivered: true, result: await project(),
  }));
}

try {
  if (mode === '--commit-first-page') {
    assert.equal((await root.get()).get('mode'), 'OBSERVE_ONLY');
    assert.deepEqual(await advance(photo, rev(2, false), null), work('pending', viewer(127), PAGE));
  } else {
    await certify();
  }
} finally {
  try {
    if (mode === undefined) await db.recursiveDelete(root);
  } finally {
    await deleteApp(app);
  }
}
