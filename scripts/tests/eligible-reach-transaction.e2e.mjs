// R1.6.34-35: OBSERVE_ONLY storage proof. No production caller, ranking or access authority.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const PROJECT = 'demo-entretenimento-media-e2e';
const PAGE = 128;
const SHARDS = 32;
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
const counters = root.collection('reachCounters');
const shard = actor => createHash('sha256').update(actor).digest().readUInt32BE(0) % SHARDS;
const counter = index => counters.doc(String(index).padStart(2, '0'));
const shardRefs = Array.from({ length: SHARDS }, (_, index) => counter(index));
const photo = targets.doc('photo-shared');
const video = targets.doc('video-shared');
const evidence = (target, version) => target.collection('versions').doc(String(version)).collection('viewers');
const rev = (revision, eligible, version = 1) => ({ revision, eligible, version });
const same = (a, b) => a.revision === b.revision && a.version === b.version && a.eligible === b.eligible;
const viewer = i => 'peer-' + String(i).padStart(4, '0');
const ready = state => ({ ...state, pending: false, transition: null });
const work = (status, cursor = null, touched = 0) => ({ status, cursor, touched });

const zero = () => ({ historical: 0, eligible: 0, links: 0 });
const difference = (actor, before, after, exists = true) => ({
  actor, historical: exists ? 0 : 1, eligible: Number(after > 0) - Number(before > 0), links: after - before,
});
const addCounts = (a, b) => ({
  historical: a.historical + b.historical, eligible: a.eligible + b.eligible, links: a.links + b.links,
});
function validateCounts(row) {
  assert.ok(row && [row.historical, row.eligible, row.links].every(n => Number.isSafeInteger(n) && n >= 0));
  assert.ok(row.historical >= row.eligible && row.links >= row.eligible);
}

// Each viewer belongs to exactly one partition, independent of media and version.
// Apply only the boundary crossings 0 -> positive / positive -> 0, not the sum of distinct viewers per media.
async function stageCounters(tx, changes) {
  const deltas = new Map();
  for (const change of changes) {
    const index = shard(change.actor);
    deltas.set(index, addCounts(deltas.get(index) ?? zero(), change));
  }
  const slots = [...deltas.keys()].sort((a, b) => a - b);
  if (!slots.length) return;
  const rows = await tx.getAll(...slots.map(counter));
  for (const row of rows) {
    assert.ok(row.exists, 'Missing reach partition');
    validateCounts(row.data());
    const delta = deltas.get(Number(row.id));
    assert.ok(delta, 'Unexpected reach partition');
    const next = addCounts(row.data(), delta);
    validateCounts(next);
    tx.set(row.ref, next);
  }
}

// Count SDK callback attempts including repeats, not just successful logical operations.
// Pessimistic blocking can increase elapsed time without an observable callback retry.
async function measuredTransaction(operation, metrics) {
  let attempts = 0;
  const start = performance.now();
  const result = await db.runTransaction(async tx => {
    attempts++;
    return operation(tx);
  });
  if (metrics) {
    metrics.operations++;
    metrics.attempts += attempts;
    metrics.retries += attempts - 1;
    metrics.durations.push(performance.now() - start);
  }
  return result;
}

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

async function advance(target, next, cursor, abortBeforeCommit = false, metrics) {
  return measuredTransaction(async tx => {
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
    const changes = accounts.map(account => {
      assert.ok(account.exists, 'Missing historical viewer');
      const before = account.get('count');
      const after = before + task.delta;
      assert.ok(Number.isSafeInteger(after) && after >= 0, 'Invalid eligible reference count');
      return difference(account.id, before, after);
    });
    // Read all affected partitions before staging any writes. Cursor, viewer refs and counts commit together.
    await stageCounters(tx, changes);
    for (const account of accounts) {
      tx.update(account.ref, { count: account.get('count') + task.delta });
    }
    const end = page.at(-1)?.id ?? cursor;
    if (rows.length > PAGE) tx.update(target, { 'transition.cursor': end });
    else tx.set(target, ready(next));
    if (abortBeforeCommit) throw new Error('Synthetic abort before commit');
    return work(rows.length > PAGE ? 'pending' : 'applied', end, page.length);
  }, metrics);
}

async function observe(target, revision, actor, metrics) {
  return measuredTransaction(async tx => {
    const current = (await tx.get(target)).data();
    if (current.pending) return 'blocked';
    if (!current.eligible || !same(current, revision)) return 'stale';
    const link = evidence(target, current.version).doc(actor);
    const account = refs.doc(actor);
    const [prior, history] = await tx.getAll(link, account);
    if (prior.exists) return 'replay';
    const before = history.exists ? history.get('count') : 0;
    await stageCounters(tx, [difference(actor, before, before + 1, history.exists)]);
    tx.create(link, { synthetic: true });
    tx.set(account, { count: before + 1 });
    return 'applied';
  }, metrics);
}

// Candidate: one consistent snapshot, bounded reads regardless of number of viewer references.
// This is not a published score or an authorization decision.
async function project() {
  return db.runTransaction(async tx => {
    const pending = await tx.get(targets.where('pending', '==', true).limit(1));
    if (!pending.empty) return { status: 'pending' };
    const rows = await tx.getAll(...shardRefs);
    let total = zero();
    for (const row of rows) {
      validateCounts(row.data());
      total = addCounts(total, row.data());
    }
    return { status: 'ready', ...total };
  });
}

// Exhaustive oracle only; called by the test at settled checkpoints, never by project().
async function oracle() {
  return db.runTransaction(async tx => {
    const pending = await tx.get(targets.where('pending', '==', true).limit(1));
    if (!pending.empty) return { status: 'pending' };
    const audience = (await tx.get(refs)).docs;
    const counts = audience.map(row => row.get('count'));
    const byShard = Array.from({ length: SHARDS }, zero);
    for (const row of audience) {
      const count = row.get('count');
      assert.ok(Number.isSafeInteger(count) && count >= 0);
      const index = shard(row.id);
      byShard[index].historical++;
      byShard[index].eligible += Number(count > 0);
      byShard[index].links += count;
    }
    const partitions = await tx.getAll(...shardRefs);
    for (const row of partitions) {
      assert.deepEqual(row.data(), byShard[Number(row.id)], 'Partition diverged from viewer reference oracle');
    }
    return { status: 'ready', historical: counts.length, eligible: counts.filter(n => n > 0).length,
      links: counts.reduce((a, b) => a + b, 0) };
  });
}

async function checkedProject() {
  const candidate = await project();
  assert.deepEqual(candidate, await oracle());
  return candidate;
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
  const totals = Array.from({ length: SHARDS }, zero);
  await put(photo, ready(rev(1, true)));
  await put(video, ready(rev(1, true)));
  for (let i = 0; i < 260; i++) {
    const actor = viewer(i);
    await put(evidence(photo, 1).doc(actor), { synthetic: true });
    if (i < 130) await put(evidence(video, 1).doc(actor), { synthetic: true });
    const count = i < 130 ? 2 : 1;
    await put(refs.doc(actor), { count });
    const index = shard(actor);
    totals[index] = addCounts(totals[index], { historical: 1, eligible: 1, links: count });
  }
  for (const [index, total] of totals.entries()) {
    await put(counter(index), total);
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

function metricsFor() {
  return { operations: 0, attempts: 0, retries: 0, durations: [] };
}

function reportMetrics(metrics) {
  const sorted = [...metrics.durations].sort((a, b) => a - b);
  const pct = p => Math.round(sorted[Math.ceil(p * sorted.length) - 1]);
  return { operations: metrics.operations, attempts: metrics.attempts, retries: metrics.retries,
    p50Ms: pct(0.5), p95Ms: pct(0.95) };
}

// Generate disjoint synthetic actor IDs in selected partitions without depending on hash accidents.
function actorsFor(prefix, partition, count) {
  const result = [];
  for (let i = 0; result.length < count; i++) {
    assert.ok(i < 100000, 'Synthetic partition fixture exhausted');
    const actor = prefix + '-' + i;
    if (shard(actor) === partition) result.push(actor);
  }
  return result;
}

async function contentionCase(name, partitionFor, shareActors) {
  const workers = 4;
  const rounds = 4;
  const before = await checkedProject();
  const targetsForCase = Array.from({ length: workers }, (_, i) => targets.doc(name + '-' + i));
  await Promise.all(targetsForCase.map(target => target.create(ready(rev(1, true)))));
  const actors = targetsForCase.map((_, i) =>
    actorsFor(name + '-' + (shareActors ? 0 : i), partitionFor(i), rounds));
  const metrics = metricsFor();
  const started = performance.now();
  for (let round = 0; round < rounds; round++) {
    const results = await Promise.all(targetsForCase.map((target, i) =>
      observe(target, rev(1, true), actors[i][round], metrics)));
    assert.ok(results.every(status => status === 'applied'));
  }
  const unique = shareActors ? rounds : workers * rounds;
  assert.deepEqual(await checkedProject(), expected(before.historical + unique, before.eligible + unique,
    before.links + workers * rounds));
  const elapsedMs = Math.round(performance.now() - started);
  const replayMetrics = metricsFor();
  const replays = await Promise.all(targetsForCase.map((target, i) =>
    observe(target, rev(1, true), actors[i][0], replayMetrics)));
  assert.ok(replays.every(status => status === 'replay'));
  assert.deepEqual(await checkedProject(), expected(before.historical + unique, before.eligible + unique,
    before.links + workers * rounds));
  assert.equal(metrics.operations, workers * rounds);
  assert.equal(metrics.attempts, metrics.operations + metrics.retries);
  return { name, workers, rounds, partitions: new Set(actors.flat().map(shard)).size, unique,
    elapsedMs, ...reportMetrics(metrics), replay: reportMetrics(replayMetrics) };
}

async function certify() {
  await root.create({ mode: 'OBSERVE_ONLY' });
  await seed();
  assert.deepEqual(await checkedProject(), expected(260, 260, 390));
  const revoke = rev(2, false);
  const restore = rev(3, true);
  assert.equal(await begin(photo, revoke), 'pending');
  assert.deepEqual(await checkedProject(), { status: 'pending' });
  assert.equal(await begin(photo, restore), 'blocked');
  assert.equal(await begin(photo, revoke), 'replay');
  await assert.rejects(begin(photo, rev(2, true)), /Conflicting revision/);
  assert.equal((await advance(photo, restore, null)).status, 'stale');
  assert.equal(await observe(photo, restore, viewer(260)), 'blocked');
  assert.equal((await advance(photo, revoke, viewer(0))).status, 'rejected');
  const initialCounters = (await db.getAll(...shardRefs)).map(row => row.data());
  await assert.rejects(advance(photo, revoke, null, true), /Synthetic abort/);
  assert.equal((await photo.get()).get('transition.cursor'), null);
  assert.equal((await refs.doc(viewer(0)).get()).get('count'), 2);
  assert.deepEqual((await db.getAll(...shardRefs)).map(row => row.data()), initialCounters);

  // A separate OS process commits one page, exits, and gives no cursor acknowledgement.
  await promisify(execFile)(process.execPath, [fileURLToPath(import.meta.url), '--commit-first-page', run],
    { timeout: 90_000 });
  const replay = await advance(photo, revoke, null);
  assert.deepEqual(replay, work('replay', viewer(127)));
  assert.equal((await refs.doc(viewer(0)).get()).get('count'), 1);
  assert.deepEqual(await checkedProject(), { status: 'pending' });

  // Duplicate workers contend for the same revision and cursor; only one commits deltas.
  const duplicatePage = metricsFor();
  const races = await Promise.all([
    advance(photo, revoke, replay.cursor, false, duplicatePage),
    advance(photo, revoke, replay.cursor, false, duplicatePage),
  ]);
  assert.deepEqual(races.map(row => row.status).sort(), ['pending', 'replay']);
  assert.equal(races.reduce((sum, row) => sum + row.touched, 0), PAGE);
  assert.ok(races.every(row => row.cursor === viewer(255)));
  assert.deepEqual(await advance(photo, revoke, viewer(255)), work('applied', viewer(259), 4));
  assert.equal((await advance(photo, revoke, viewer(255))).status, 'replay');
  assert.deepEqual(await checkedProject(), expected(260, 130, 130));

  // Re-deliver the blocked revision, interleave with another target on overlapping viewers.
  assert.equal(await begin(photo, restore), 'pending');
  assert.equal(await begin(video, revoke), 'pending');
  const sharedPage = metricsFor();
  const [p, v] = await Promise.all([
    advance(photo, restore, null, false, sharedPage),
    advance(video, revoke, null, false, sharedPage),
  ]);
  assert.equal(await drain(photo, restore, p), 260);
  assert.deepEqual(await checkedProject(), { status: 'pending' });
  assert.equal(await drain(video, revoke, v), 130);
  assert.deepEqual(await checkedProject(), expected(260, 260, 260));
  assert.equal(await observe(photo, restore, viewer(260)), 'applied');
  assert.equal(await observe(photo, restore, viewer(260)), 'replay');
  assert.deepEqual(await checkedProject(), expected(261, 261, 261));

  const replacement = rev(4, true, 2);
  assert.equal(await begin(photo, replacement), 'pending');
  assert.equal(await drain(photo, replacement, await advance(photo, replacement, null)), 261);
  assert.deepEqual(await checkedProject(), expected(261, 0, 0));
  assert.equal(await observe(photo, rev(4, true), viewer(0)), 'stale');
  assert.equal(await observe(photo, replacement, viewer(0)), 'applied');
  assert.equal(await begin(video, restore), 'pending');
  assert.equal(await drain(video, restore, await advance(video, restore, null)), 130);
  assert.deepEqual(await checkedProject(), expected(261, 130, 131));
  // Preserve the previously certified recovery checkpoint before adding benchmark fixtures.
  console.log('[SCORING-R1.6.34] eligible reach transaction recovery', JSON.stringify({
    pageSize: PAGE, firstRevocationPages: 3, aborted: true, childProcessRecovery: true,
    competingWorkers: 2, blockedEvidenceRedelivered: true, result: await checkedProject(),
  }));

  const scenarios = [];
  scenarios.push(await contentionCase('different-shards', i => i, false));
  scenarios.push(await contentionCase('same-shard', () => 0, false));
  scenarios.push(await contentionCase('shared-actors', () => 0, true));
  assert.deepEqual(scenarios.map(row => [row.partitions, row.unique]), [[4, 16], [1, 16], [1, 4]]);
  assert.deepEqual(await checkedProject(), expected(297, 166, 179));
  console.log('[SCORING-R1.6.35] partitioned eligible reach', JSON.stringify({
    mode: 'OBSERVE_ONLY', shards: SHARDS, scenarios,
    pageContention: { duplicatePage: reportMetrics(duplicatePage), sharedPage: reportMetrics(sharedPage) },
    result: await checkedProject(),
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
