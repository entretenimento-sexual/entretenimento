// R1.6.34-46: OBSERVE_ONLY storage proof. No production caller, ranking or access authority.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { execFile } from 'node:child_process';
import { isDeepStrictEqual, promisify } from 'node:util';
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
if (mode !== undefined && (!['--commit-first-page', '--repair-first-page', '--evidence-page'].includes(mode) || !/^[a-f0-9]{32}$/.test(suppliedRun ?? ''))) {
  throw new Error('Invalid synthetic run');
}
const { initializeApp, deleteApp } = await import('firebase-admin/app');
const { FieldPath, FieldValue, getFirestore } = await import('firebase-admin/firestore');
const run = suppliedRun ?? randomUUID().replaceAll('-', '');
const app = initializeApp({ projectId: PROJECT }, 'reach-' + run);
const db = getFirestore(app);
const root = db.collection('scoring_emulator_eligible_reach').doc(run);
const targets = root.collection('targets');
const refs = root.collection('viewerRefs');
// Synthetic decision scoped to this profile. Raw reference counts retain per-media eligibility.
const actorDecisions = root.collection('actorDecisions');
const actorDecision = row => row.exists ? validateDecision(row.data()) : { revision: 0, allowed: true };

async function excludedActors(tx, rows) {
  if (!rows.length) return new Set();
  const decisions = await tx.getAll(...rows.map(row => actorDecisions.doc(row.id)));
  return new Set(decisions.filter(row => !actorDecision(row).allowed).map(row => row.id));
}
const counters = root.collection('reachCounters');
const partitionOf = (actor, partitions) => createHash('sha256').update(actor).digest().readUInt32BE(0) % partitions;
const shard = actor => partitionOf(actor, SHARDS);
const counter = index => counters.doc(String(index).padStart(2, '0'));
const shardRefs = Array.from({ length: SHARDS }, (_, index) => counter(index));
const photo = targets.doc('photo-shared');
const video = targets.doc('video-shared');
const evidence = (target, version) => target.collection('versions').doc(String(version)).collection('viewers');
// Decisions received before any view are outside the evidence stream. Never count them as history.
const pendingDecision = link => link.parent.parent.collection('pendingViewerDecisions').doc(link.id);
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
async function stageCounters(tx, changes, metrics, strategy = 'increment') {
  const deltas = new Map();
  for (const change of changes) {
    const index = shard(change.actor);
    deltas.set(index, addCounts(deltas.get(index) ?? zero(), change));
  }
  const slots = [...deltas.keys()].sort((a, b) => a - b);
  if (!slots.length) return;
  if (metrics) metrics.counterWrites += slots.length;
  if (strategy === 'increment') {
    // The per-viewer reference and cursor are still transactionally read.
    // No read lock on the shared partition: transforms merge signed deltas at commit.
    // update (not set/merge) refuses an absent partition and aborts the entire transaction.
    for (const index of slots) {
      const delta = deltas.get(index);
      tx.update(counter(index), {
        historical: FieldValue.increment(delta.historical),
        eligible: FieldValue.increment(delta.eligible),
        links: FieldValue.increment(delta.links),
      });
    }
    return;
  }
  // Retain R1.6.35 only as the controlled benchmark baseline.
  assert.equal(strategy, 'read-modify-write');
  if (metrics) metrics.counterReads += slots.length;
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
    if (!metrics?.audit) return operation(tx);
    // Count requested documents and staged writes separately for each SDK callback.
    // Only point operations use this adapter. No query cost or billing estimate.
    const sample = { reads: 0, writes: 0, batches: 0 };
    metrics.audit.push(sample);
    const observed = {};
    for (const method of ['get', 'getAll', 'set', 'update', 'create', 'delete']) {
      observed[method] = (...args) => {
        if (method === 'get' || method === 'getAll') {
          sample.reads += method === 'get' ? 1 : args.length;
          sample.batches++;
        } else sample.writes++;
        return tx[method](...args);
      };
    }
    return operation(observed);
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
    if ((await tx.get(root)).get('repair')) return 'blocked';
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
    if ((await tx.get(root)).get('repair')) return work('blocked');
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
    const active = page.filter(creditedEvidence);
    const accounts = active.length ? await tx.getAll(...active.map(row => refs.doc(row.id))) : [];
    const excluded = await excludedActors(tx, accounts);
    const changes = accounts.map(account => {
      assert.ok(account.exists, 'Missing historical viewer');
      const before = account.get('count');
      const after = before + task.delta;
      assert.ok(Number.isSafeInteger(after) && after >= 0, 'Invalid eligible reference count');
      return difference(account.id, before, after);
    });
    // Cursor, viewer refs and increments commit together; no shard pre-read in the candidate.
    await stageCounters(tx, changes.filter(change => !excluded.has(change.actor)), metrics);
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

async function observe(target, revision, actor, metrics, strategy = 'increment', decisionRevision = 0, actorRevision = 0) {
  return measuredTransaction(async tx => {
    const repair = (await tx.get(root)).get('repair');
    if (repair && (repair.slot === null || repair.slot === shard(actor))) return 'blocked';
    const [media, scope] = await tx.getAll(target, actorDecisions.doc(actor));
    const current = media.data();
    if (current.pending) return 'blocked';
    if (!current.eligible || !same(current, revision)) return 'stale';
    const policy = actorDecision(scope);
    if (!policy.allowed) return 'revoked';
    if (actorRevision !== policy.revision) return 'stale';
    const link = evidence(target, current.version).doc(actor);
    const account = refs.doc(actor);
    const pending = pendingDecision(link);
    const [prior, history, marker] = await tx.getAll(link, account, pending);
    assert.ok(!(prior.exists && marker.exists), 'Duplicate viewer decision');
    if (prior.exists) return 'replay';
    const decision = marker.exists ? validateDecision(marker.data()) : null;
    if (decision && !decision.allowed) return 'revoked';
    if (decisionRevision !== (decision?.revision ?? 0)) return 'stale';
    const before = history.exists ? checkedReference(history, actor) : 0;
    await stageCounters(tx, [difference(actor, before, before + 1, history.exists)], metrics, strategy);
    tx.create(link, decision ? { synthetic: true, decision } : { synthetic: true });
    if (decision) tx.delete(pending);
    tx.set(account, { count: before + 1, slot: shard(actor) });
    return 'applied';
  }, metrics);
}

// Candidate: one consistent snapshot, bounded reads regardless of number of viewer references.
// This is not a published score or an authorization decision.
async function project() {
  return db.runTransaction(async tx => {
    if ((await tx.get(root)).get('repair')) return { status: 'pending' };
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
    if ((await tx.get(root)).get('repair')) return { status: 'pending' };
    const pending = await tx.get(targets.where('pending', '==', true).limit(1));
    if (!pending.empty) return { status: 'pending' };
    const audience = (await tx.get(refs)).docs;
    const denied = new Set((await tx.get(actorDecisions)).docs
      .filter(row => !validateDecision(row.data()).allowed).map(row => row.id));
    const counts = audience.map(row => denied.has(row.id) ? 0 : row.get('count'));
    const byShard = Array.from({ length: SHARDS }, zero);
    for (const row of audience) {
      const count = denied.has(row.id) ? 0 : row.get('count');
      assert.ok(Number.isSafeInteger(count) && count >= 0);
      const index = shard(row.id);
      assert.equal(row.get('slot'), index);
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
    await put(refs.doc(actor), { count, slot: shard(actor) });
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
  return { operations: 0, attempts: 0, retries: 0, durations: [], counterReads: 0, counterWrites: 0 };
}

function reportMetrics(metrics) {
  const sorted = [...metrics.durations].sort((a, b) => a - b);
  const pct = p => Math.round(sorted[Math.ceil(p * sorted.length) - 1]);
  return { operations: metrics.operations, attempts: metrics.attempts, retries: metrics.retries,
    counterReads: metrics.counterReads, counterWrites: metrics.counterWrites,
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

async function contentionCase(name, partitionFor, shareActors, strategy) {
  const scope = name + '-' + strategy;
  const workers = 4;
  const rounds = 4;
  const before = await checkedProject();
  const targetsForCase = Array.from({ length: workers }, (_, i) => targets.doc(scope + '-' + i));
  await Promise.all(targetsForCase.map(target => target.create(ready(rev(1, true)))));
  const actors = targetsForCase.map((_, i) =>
    actorsFor(scope + '-' + (shareActors ? 0 : i), partitionFor(i), rounds));
  const metrics = metricsFor();
  const started = performance.now();
  for (let round = 0; round < rounds; round++) {
    const results = await Promise.all(targetsForCase.map((target, i) =>
      observe(target, rev(1, true), actors[i][round], metrics, strategy)));
    assert.ok(results.every(status => status === 'applied'));
  }
  const unique = shareActors ? rounds : workers * rounds;
  assert.deepEqual(await checkedProject(), expected(before.historical + unique, before.eligible + unique,
    before.links + workers * rounds));
  const elapsedMs = Math.round(performance.now() - started);
  const replayMetrics = metricsFor();
  const replays = await Promise.all(targetsForCase.map((target, i) =>
    observe(target, rev(1, true), actors[i][0], replayMetrics, strategy)));
  assert.ok(replays.every(status => status === 'replay'));
  assert.deepEqual(await checkedProject(), expected(before.historical + unique, before.eligible + unique,
    before.links + workers * rounds));
  assert.equal(metrics.operations, workers * rounds);
  assert.equal(metrics.attempts, metrics.operations + metrics.retries);
  assert.equal(replayMetrics.counterReads, 0);
  assert.equal(replayMetrics.counterWrites, 0);
  assert.equal(metrics.counterReads, strategy === 'increment' ? 0 : metrics.counterWrites);
  assert.ok(metrics.counterWrites >= workers * rounds);
  return { name, strategy, workers, rounds, partitions: new Set(actors.flat().map(shard)).size, unique,
    elapsedMs, ...reportMetrics(metrics), replay: reportMetrics(replayMetrics) };
}

// Structural estimate only: use identical ordered synthetic IDs across configurations.
// This measures fan-out/read-write shape, not Firestore latency or production cost.
function dimensioning() {
  const actors = Array.from({ length: 512 }, (_, i) => viewer(i));
  const results = [];
  for (const partitions of [32, 64, 128]) {
    for (const size of [32, 64, 128]) {
      const fanout = [];
      for (let offset = 0; offset < actors.length; offset += size) {
        fanout.push(new Set(actors.slice(offset, offset + size).map(actor => partitionOf(actor, partitions))).size);
      }
      assert.ok(fanout.every(n => n > 0 && n <= Math.min(size, partitions)));
      const counterWrites = fanout.reduce((a, b) => a + b, 0);
      results.push({ partitions, pageSize: size, pages: fanout.length, maxPartitionsPerPage: Math.max(...fanout),
        counterWrites, totalWrites: actors.length + counterWrites + fanout.length,
        projectionCounterReads: partitions });
    }
  }
  return results;
}

async function certifyMissingPartition() {
  const slot = 31;
  const ref = counter(slot);
  const saved = (await ref.get()).data();
  const target = targets.doc('missing-partition');
  const actor = actorsFor('missing-partition', slot, 1)[0];
  const original = await checkedProject();
  await target.create(ready(rev(1, true)));
  await ref.delete();
  try {
    await assert.rejects(project(), error => error.code === 'ERR_ASSERTION');
    await assert.rejects(observe(target, rev(1, true), actor),
      error => error.code === 5 || /not found|no document/i.test(error.message));
    assert.equal((await evidence(target, 1).doc(actor).get()).exists, false);
    assert.equal((await refs.doc(actor).get()).exists, false);
    assert.equal((await ref.get()).exists, false);
  } finally {
    await ref.create(saved);
  }
  assert.deepEqual(await checkedProject(), original);
}

// R1.6.37 maintenance-only consistency barrier. Ordinary operations read the fence,
// but never update it. Scoped scans admit observations outside the affected partition.
// It is not a scalable production repair scheduler and never repairs viewer evidence.
async function beginRepair(generation, slot = null, pagedEvidence = false) {
  if (pagedEvidence) assert.equal(slot, null);
  assert.ok(slot === null || (Number.isInteger(slot) && slot >= 0 && slot < SHARDS), 'Invalid repair slot');
  assert.ok(Number.isSafeInteger(generation) && generation > 0);
  return db.runTransaction(async tx => {
    const state = (await tx.get(root)).data();
    const last = state.lastRepair?.generation ?? 0;
    if (generation < last) return 'stale';
    if (generation === last) {
      assert.equal(state.lastSlot, slot, 'Conflicting repair slot');
      return 'replay';
    }
    if (state.repair) {
      if (state.repair.generation !== generation) return 'blocked';
      assert.equal(Boolean(state.repair.source), pagedEvidence, 'Conflicting repair mode');
      assert.equal(state.repair.requestedSlot, slot, 'Conflicting repair slot');
      return 'replay';
    }
    const pending = await tx.get(targets.where('pending', '==', true).limit(1));
    if (!pending.empty) return 'blocked';
    // Emulator-only preflight. A filtered query cannot prove its own completeness.
    let scope = slot;
    if (slot !== null) {
      const source = (await tx.get(refs.orderBy(FieldPath.documentId()))).docs;
      const indexed = (await tx.get(refs.where('slot', '==', slot).orderBy(FieldPath.documentId()))).docs;
      const canonicalIds = source.filter(row => shard(row.id) === slot).map(row => row.id);
      if (!isDeepStrictEqual(canonicalIds, indexed.map(row => row.id)) ||
          source.some(row => row.get('slot') !== shard(row.id))) scope = null;
    }
    const source = pagedEvidence ? { phase: 'collect', step: 0, afterOwner: null, version: 1,
      cursor: null, scanned: 0, maxPage: 0, totals: zero(), changes: { missing: 0, excess: 0, mismatched: 0 } } : null;
    tx.update(root, { repair: { generation, source, token: null, requestedSlot: slot, slot: scope, cursor: null, scanned: 0,
      totals: Array.from({ length: SHARDS }, zero), complete: false } });
    return 'pending';
  });
}

async function advanceRepair(generation, cursor, abortBeforeCommit = false, token = null) {
  return db.runTransaction(async tx => {
    const state = (await tx.get(root)).data();
    const task = state.repair;
    if (!task) return work(state.lastRepair?.generation === generation ? 'replay' : 'stale');
    if (generation !== task.generation || task.token !== token) return work('stale');
    if (task.source && task.source.phase !== 'done') return work('blocked');
    if (cursor !== task.cursor) {
      if (task.cursor !== null && (cursor === null || cursor < task.cursor)) return work('replay', task.cursor);
      return work('rejected');
    }
    if (task.complete) return work('replay', task.cursor);
    const scope = task.slot === null ? refs : refs.where('slot', '==', task.slot);
    let query = scope.orderBy(FieldPath.documentId());
    if (cursor !== null) query = query.startAfter(cursor);
    const rows = (await tx.get(query.limit(PAGE + 1))).docs;
    const page = rows.slice(0, PAGE);
    const excluded = await excludedActors(tx, page);
    for (const row of page) {
      const raw = row.get('count');
      assert.ok(Number.isSafeInteger(raw) && raw >= 0, 'Invalid source reference');
      const count = excluded.has(row.id) ? 0 : raw;
      const index = shard(row.id);
      if (task.slot !== null) {
        assert.equal(row.get('slot'), index, 'Misrouted viewer reference');
        assert.equal(index, task.slot);
      } else if (row.get('slot') !== index) {
        // Repair only the derived index, atomically with the page checkpoint.
        tx.update(row.ref, { slot: index });
      }
      task.totals[index] = addCounts(task.totals[index], {
        historical: 1, eligible: Number(count > 0), links: count,
      });
      validateCounts(task.totals[index]);
    }
    const end = page.at(-1)?.id ?? cursor;
    const complete = rows.length <= PAGE;
    tx.update(root, { repair: { ...task, cursor: end, scanned: task.scanned + page.length, complete } });
    if (abortBeforeCommit) throw new Error('Synthetic repair abort');
    return work(complete ? 'applied' : 'pending', end, page.length);
  });
}

async function finishRepair(generation, token = null) {
  return db.runTransaction(async tx => {
    const state = (await tx.get(root)).data();
    const task = state.repair;
    if (!task) {
      return state.lastRepair?.generation === generation
        ? { status: 'replay', ...state.lastRepair } : { status: 'stale' };
    }
    if (generation !== task.generation || task.token !== token) return { status: 'stale' };
    if (!task.complete) return { status: 'pending' };
    assert.equal(task.totals.length, SHARDS);
    assert.equal(task.totals.reduce((n, row) => n + row.historical, 0), task.scanned);
    const rows = task.slot === null ? await tx.getAll(...shardRefs) : [await tx.get(counter(task.slot))];
    let repaired = 0;
    for (const row of rows) {
      const expected = task.totals[Number(row.id)];
      validateCounts(expected);
      if (!isDeepStrictEqual(row.data(), expected)) {
        tx.set(row.ref, expected);
        repaired++;
      }
    }
    // All corrected counters and removal of the fence are atomic.
    const lastRepair = { generation, scanned: task.scanned, repaired };
    tx.update(root, { repair: null, lastRepair, lastSlot: task.requestedSlot });
    return { status: 'applied', ...lastRepair };
  });
}

async function drainRepair(generation, cursor, token = null) {
  let page = await advanceRepair(generation, cursor, false, token);
  while (page.status === 'pending') page = await advanceRepair(generation, page.cursor, false, token);
  assert.equal(page.status, 'applied');
}

async function certifyRepair() {
  const original = await checkedProject();
  const source = (await refs.orderBy(FieldPath.documentId()).get()).docs.map(row => [row.id, row.data()]);
  const damaged = counter(0);
  const missing = counter(1);
  const saved = (await damaged.get()).data();
  // Plausible numeric drift is not detected by a normal bounded projection.
  await damaged.update({ historical: saved.historical + 3 });
  assert.notDeepEqual(await project(), original);
  await assert.rejects(oracle(), /Partition diverged/);
  await missing.delete();
  assert.equal(await beginRepair(1), 'pending');
  assert.equal(await beginRepair(1), 'replay');
  assert.equal(await beginRepair(2), 'blocked');
  assert.deepEqual(await checkedProject(), { status: 'pending' });
  assert.equal(await begin(photo, rev(5, false, 2)), 'blocked');
  const actor = 'repair-redelivery-peer';
  assert.equal(await observe(photo, rev(4, true, 2), actor), 'blocked');
  assert.equal((await advance(photo, rev(5, false, 2), null)).status, 'blocked');
  assert.deepEqual(await finishRepair(1), { status: 'pending' });
  assert.equal((await advanceRepair(1, viewer(0))).status, 'rejected');
  assert.equal((await advanceRepair(2, null)).status, 'stale');
  await assert.rejects(advanceRepair(1, null, true), /Synthetic repair abort/);
  assert.equal((await root.get()).get('repair.scanned'), 0);
  await promisify(execFile)(process.execPath, [fileURLToPath(import.meta.url), '--repair-first-page', run],
    { timeout: 90_000 });
  const replay = await advanceRepair(1, null);
  assert.equal(replay.status, 'replay');
  assert.equal((await root.get()).get('repair.scanned'), PAGE);
  const race = await Promise.all([advanceRepair(1, replay.cursor), advanceRepair(1, replay.cursor)]);
  assert.deepEqual(race.map(row => row.status).sort(), ['pending', 'replay']);
  assert.equal(race.reduce((n, row) => n + row.touched, 0), PAGE);
  assert.equal(race[0].cursor, race[1].cursor);
  await drainRepair(1, race[0].cursor);
  assert.deepEqual(await project(), { status: 'pending' });
  const finished = await finishRepair(1);
  assert.deepEqual(finished, { status: 'applied', generation: 1, scanned: 333, repaired: 2 });
  assert.deepEqual(await finishRepair(1), { ...finished, status: 'replay' });
  assert.deepEqual(await checkedProject(), original);
  assert.deepEqual((await refs.orderBy(FieldPath.documentId()).get()).docs.map(row => [row.id, row.data()]), source);

  // Invalid reference data must stop repair; do not turn it into an authoritative count.
  // Restore only the intentionally corrupted fixture, then resume the same generation.
  const first = refs.doc(source[0][0]);
  assert.equal(await beginRepair(2), 'pending');
  await first.update({ count: -1 });
  await assert.rejects(advanceRepair(2, null), /Invalid source reference/);
  assert.equal((await root.get()).get('repair.scanned'), 0);
  assert.deepEqual(await project(), { status: 'pending' });
  await first.set(source[0][1]);
  await drainRepair(2, null);
  assert.deepEqual(await finishRepair(2), { status: 'applied', generation: 2, scanned: 333, repaired: 0 });
  assert.equal(await beginRepair(1), 'stale');
  assert.deepEqual(await checkedProject(), original);
  assert.equal(await observe(photo, rev(4, true, 2), actor), 'applied');
  assert.equal(await observe(photo, rev(4, true, 2), actor), 'replay');
  assert.deepEqual(await checkedProject(), expected(334, 203, 228));
  console.log('[SCORING-R1.6.37] counter reconciliation', JSON.stringify({
    mode: 'OBSERVE_ONLY', ...finished, pages: 3, recovery: true, invalidSourceBlocked: true,
    repeatRepairWrites: 0, redelivery: true, result: await checkedProject(),
  }));
}

async function certifyScopedRepair() {
  const slot = 0;
  const other = 1;
  const ownerRevision = rev(4, true, 2);
  const blocked = actorsFor('repair-blocked', slot, 1)[0];
  const admitted = actorsFor('repair-admitted', other, 2);
  const before = await checkedProject();
  const source = (await refs.get()).docs.filter(row => shard(row.id) === slot);
  assert.ok(source.length > 0 && source.length < before.historical);
  const saved = (await counter(slot).get()).data();
  await counter(slot).update({ links: saved.links + 7 });
  await assert.rejects(beginRepair(3, SHARDS), /Invalid repair slot/);
  assert.equal(await beginRepair(3, slot), 'pending');
  await assert.rejects(beginRepair(3, other), /Conflicting repair slot/);
  assert.equal(await observe(photo, ownerRevision, blocked), 'blocked');
  assert.equal((await refs.doc(blocked).get()).exists, false);
  assert.equal(await observe(photo, ownerRevision, admitted[0]), 'applied');
  assert.equal(await observe(photo, ownerRevision, admitted[0]), 'replay');
  await drainRepair(3, null);
  assert.equal((await root.get()).get('repair.scanned'), source.length);
  assert.equal(await observe(photo, ownerRevision, admitted[1]), 'applied');
  assert.deepEqual(await project(), { status: 'pending' });
  const untouched = await counter(other).get();
  const finished = await finishRepair(3);
  assert.deepEqual(finished, { status: 'applied', generation: 3, scanned: source.length, repaired: 1 });
  assert.ok(untouched.updateTime.isEqual((await counter(other).get()).updateTime));
  assert.deepEqual((await counter(slot).get()).data(), saved);
  assert.equal(await beginRepair(3, slot), 'replay');
  await assert.rejects(beginRepair(3, other), /Conflicting repair slot/);
  assert.deepEqual(await checkedProject(), expected(336, 205, 230));
  assert.equal(await observe(photo, ownerRevision, blocked), 'applied');
  assert.equal(await observe(photo, ownerRevision, blocked), 'replay');
  assert.deepEqual(await checkedProject(), expected(337, 206, 231));
  console.log('[SCORING-R1.6.38] scoped repair', JSON.stringify({
    mode: 'OBSERVE_ONLY', ...finished, slot, admitted: 2, redelivered: 1, result: await checkedProject(),
  }));
}

async function certifyRoutingRepair() {
  const snapshot = async () => (await refs.orderBy(FieldPath.documentId()).get()).docs;
  const source = await snapshot();
  const original = source.map(row => [row.id, row.data()]);
  const [missing, misplaced] = source;
  const slot = shard(missing.id);
  const wrong = (shard(misplaced.id) + 1) % SHARDS;
  await missing.ref.update({ slot: FieldValue.delete() });
  await misplaced.ref.update({ slot: wrong });
  const damaged = await snapshot();
  assert.equal(damaged[0].get('slot'), undefined);
  assert.equal(damaged[1].get('slot'), wrong);
  assert.equal(await beginRepair(4, slot), 'pending');
  assert.equal((await root.get()).get('repair.slot'), null);
  assert.equal(await beginRepair(4, slot), 'replay');
  await assert.rejects(beginRepair(4, null), /Conflicting repair slot/);
  assert.deepEqual(await project(), { status: 'pending' });
  await assert.rejects(advanceRepair(4, null, true), /Synthetic repair abort/);
  assert.equal((await root.get()).get('repair.scanned'), 0);
  assert.equal((await missing.ref.get()).get('slot'), undefined);
  assert.equal((await misplaced.ref.get()).get('slot'), wrong);
  await drainRepair(4, null);
  assert.deepEqual(await project(), { status: 'pending' });
  const finished = await finishRepair(4);
  assert.deepEqual(finished, { status: 'applied', generation: 4, scanned: 337, repaired: 0 });
  assert.equal(await beginRepair(4, slot), 'replay');
  const restored = await snapshot();
  assert.deepEqual(restored.map(row => [row.id, row.data()]), original);
  const changed = (before, after) => after.filter((row, i) => !row.updateTime.isEqual(before[i].updateTime));
  const corrected = changed(damaged, restored);
  assert.deepEqual(corrected.map(row => row.id), [missing.id, misplaced.id]);
  assert.equal(await beginRepair(5), 'pending');
  await drainRepair(5, null);
  assert.deepEqual(await finishRepair(5), { status: 'applied', generation: 5, scanned: 337, repaired: 0 });
  const repeated = await snapshot();
  assert.deepEqual(repeated.map(row => [row.id, row.data()]), original);
  const repeatWrites = changed(restored, repeated).length;
  assert.equal(repeatWrites, 0);
  const result = await checkedProject();
  assert.deepEqual(result, expected(337, 206, 231));
  console.log('[SCORING-R1.6.39] viewer routing repair', JSON.stringify({
    mode: 'OBSERVE_ONLY', ...finished, correctedSlots: corrected.length, repeatWrites, result,
  }));
}

// Exhaustive emulator proof only. The fixture retains all targets and versions
// from 1 through the current version, including superseded viewer evidence.
async function evidenceCounts(tx) {
  const counts = new Map();
  const owners = (await tx.get(targets)).docs;
  for (const owner of owners) {
    const { version, eligible, pending } = owner.data();
    assert.ok(pending === false && typeof eligible === 'boolean' && Number.isSafeInteger(version) && version > 0);
    for (let v = 1; v <= version; v++) {
      const links = await tx.get(evidence(owner.ref, v));
      const credit = Number(eligible && v === version);
      for (const link of links.docs) {
        assert.equal(link.get('synthetic'), true, 'Invalid synthetic evidence');
        counts.set(link.id, (counts.get(link.id) ?? 0) + (creditedEvidence(link) ? credit : 0));
      }
    }
  }
  return counts;
}

// Compare each raw reference as well as the effective total. Equal sums can hide swapped credits.
async function auditFinalReach() {
  const result = await db.runTransaction(async tx => {
    assert.ok(!(await tx.get(root)).get('repair'));
    const counts = await evidenceCounts(tx);
    const rows = (await tx.get(refs)).docs;
    assert.equal(rows.length, counts.size, 'Unexpected reference population');
    for (const row of rows) {
      assert.ok(counts.has(row.id), 'Reference without source evidence');
      assert.equal(row.get('count'), counts.get(row.id), 'Reference differs from source evidence');
    }
    for (const row of (await tx.get(actorDecisions)).docs) {
      if (!actorDecision(row).allowed && counts.has(row.id)) counts.set(row.id, 0);
    }
    const values = [...counts.values()];
    return expected(counts.size, values.filter(n => n > 0).length, values.reduce((a, b) => a + b, 0));
  });
  // Writers have stopped before these independent reads.
  assert.deepEqual(result, await checkedProject());
  assert.deepEqual(result, expected(340, 207, 233));
  console.log('[SCORING-R1.6.47] source audit', JSON.stringify({ mode: 'OBSERVE_ONLY', result }));
}

async function reconcileEvidence(generation, abortBeforeCommit = false) {
  return db.runTransaction(async tx => {
    const task = (await tx.get(root)).get('repair');
    assert.ok(task?.generation === generation && !task.source && task.slot === null && !task.complete &&
      task.cursor === null, 'Global repair must precede counter scanning');
    const counts = await evidenceCounts(tx);
    // Reject incomplete fixture totals before removing any synthetic reference.
    const values = [...counts.values()];
    assert.deepEqual([counts.size, values.filter(n => n > 0).length, values.reduce((a, b) => a + b, 0)],
      [337, 206, 231], 'Unexpected evidence totals');
    const current = (await tx.get(refs)).docs;
    const changes = { missing: 0, excess: 0, mismatched: 0 };
    for (const row of current) {
      if (!counts.has(row.id)) {
        tx.delete(row.ref);
        changes.excess++;
      } else {
        const count = counts.get(row.id);
        if (row.get('count') !== count) {
          tx.update(row.ref, { count });
          changes.mismatched++;
        }
        counts.delete(row.id);
      }
    }
    for (const [actor, count] of counts) {
      tx.create(refs.doc(actor), { count, slot: shard(actor) });
      changes.missing++;
    }
    if (abortBeforeCommit) throw new Error('Synthetic evidence abort');
    return changes;
  });
}

// Only this synthetic run owns the temporary counts. No production reader.
const stagedViewers = generation => root.collection('evidenceStage-' + generation);

async function readPage(tx, collection, cursor, limit = PAGE + 1) {
  let query = collection.orderBy(FieldPath.documentId());
  if (cursor !== null) query = query.startAfter(cursor);
  return (await tx.get(query.limit(limit))).docs;
}

async function advanceEvidence(generation, step, abortBeforeCommit = false, token = null,
  expectedTotals = { historical: 337, eligible: 206, links: 231 }) {
  return db.runTransaction(async tx => {
    const task = (await tx.get(root)).get('repair');
    if (task?.generation !== generation || !task.source || task.token !== token) return 'stale';
    const state = task.source;
    if (step < state.step || state.phase === 'done') return 'replay';
    if (step !== state.step) return 'rejected';
    const stage = stagedViewers(generation);
    if (state.phase === 'collect') {
      // A single owner and version per transaction. Never enumerate all targets.
      const [owner] = await readPage(tx, targets, state.afterOwner, 1);
      if (!owner) {
        assert.deepEqual(state.totals, expectedTotals,
          'Unexpected evidence totals');
        state.phase = 'merge';
        state.cursor = null;
      } else {
        const { version, eligible, pending } = owner.data();
        assert.ok(pending === false && typeof eligible === 'boolean' &&
          Number.isSafeInteger(version) && version >= state.version);
        const credit = Number(eligible && state.version === version);
        const rows = await readPage(tx, evidence(owner.ref, state.version), state.cursor);
        const page = rows.slice(0, PAGE);
        const prior = page.length ? await tx.getAll(...page.map(row => stage.doc(row.id))) : [];
        for (const [i, row] of page.entries()) {
          assert.equal(row.get('synthetic'), true, 'Invalid synthetic evidence');
          const old = prior[i];
          assert.equal(old.id, row.id);
          const before = old.exists ? old.get('count') : 0;
          const count = before + (creditedEvidence(row) ? credit : 0);
          state.totals = addCounts(state.totals, difference(row.id, before, count, old.exists));
          if (!old.exists || count !== before) tx.set(old.ref, { count });
        }
        state.scanned += page.length;
        state.maxPage = Math.max(state.maxPage, page.length);
        state.cursor = rows.length > PAGE ? page.at(-1).id : null;
        if (state.cursor === null) {
          if (state.version === version) {
            state.afterOwner = owner.id;
            state.version = 1;
          } else state.version++;
        }
      }
    } else {
      assert.equal(state.phase, 'merge');
      // Both ordered streams cover the first PAGE distinct IDs after the cursor.
      // Fixture IDs are ASCII. Keep the lookahead for the next transaction.
      const left = await readPage(tx, stage, state.cursor);
      const right = await readPage(tx, refs, state.cursor);
      const desired = new Map(left.map(row => [row.id, row]));
      const current = new Map(right.map(row => [row.id, row]));
      const ids = [...new Set([...desired.keys(), ...current.keys()])].sort();
      const page = ids.slice(0, PAGE);
      for (const id of page) {
        const source = desired.get(id);
        const row = current.get(id);
        if (!source) {
          tx.delete(row.ref);
          state.changes.excess++;
          continue;
        }
        const count = source.get('count');
        if (!row) {
          tx.create(refs.doc(id), { count, slot: shard(id) });
          state.changes.missing++;
        } else if (row.get('count') !== count) {
          tx.update(row.ref, { count });
          state.changes.mismatched++;
        }
        tx.delete(source.ref);
      }
      state.cursor = page.at(-1) ?? state.cursor;
      if (ids.length <= PAGE) state.phase = 'done';
    }
    state.step++;
    tx.update(root, { 'repair.source': state });
    if (abortBeforeCommit) throw new Error('Synthetic evidence page abort');
    return state.phase === 'done' ? 'applied' : 'pending';
  });
}

async function certifyPagedEvidence(original, snapshot, data) {
  const checkpoint = async () => (await root.get()).get('repair.source');
  for (const generation of [7, 8]) {
    assert.equal(await beginRepair(generation, null, true), 'pending');
    assert.equal((await advanceRepair(generation, null)).status, 'blocked');
    assert.equal(await advanceEvidence(generation - 1, 0), 'stale');
    assert.equal(await advanceEvidence(generation, 1), 'rejected');
    if (generation === 7) {
      await promisify(execFile)(process.execPath, [fileURLToPath(import.meta.url), '--evidence-page', run],
        { timeout: 90_000 });
      assert.equal((await checkpoint()).step, 1);
      assert.equal(await advanceEvidence(7, 0), 'replay');
      const race = await Promise.all([advanceEvidence(7, 1), advanceEvidence(7, 1)]);
      assert.deepEqual(race.sort(), ['pending', 'replay']);
    }
    let state = await checkpoint();
    let interrupted = false;
    while (state.phase !== 'done') {
      assert.ok(state.step < 100, 'Evidence cursor stalled');
      if (generation === 7 && state.phase === 'merge' && !interrupted) {
        const before = data(await snapshot());
        await assert.rejects(advanceEvidence(7, state.step, true), /Synthetic evidence page abort/);
        assert.deepEqual(await checkpoint(), state);
        assert.deepEqual(data(await snapshot()), before);
        interrupted = true;
      }
      const status = await advanceEvidence(generation, state.step);
      assert.ok(['pending', 'applied'].includes(status));
      state = await checkpoint();
    }
    assert.equal(interrupted, generation === 7);
    assert.equal(state.maxPage, PAGE);
    assert.deepEqual(state.changes, generation === 7 ? { missing: 1, excess: 1, mismatched: 2 } :
      { missing: 0, excess: 0, mismatched: 0 });
    assert.ok((await stagedViewers(generation).limit(1).get()).empty);
    assert.deepEqual(await project(), { status: 'pending' });
    assert.deepEqual(await finishRepair(generation), { status: 'pending' });
    const restored = await snapshot();
    assert.deepEqual(data(restored), data(original));
    if (generation === 8) assert.ok(restored.every((row, i) => row.updateTime.isEqual(original[i].updateTime)));
    original = restored;
    await drainRepair(generation, null);
    const finished = await finishRepair(generation);
    assert.deepEqual(finished, { status: 'applied', generation, scanned: 337, repaired: 0 });
    const result = await checkedProject();
    assert.deepEqual(result, expected(337, 206, 231));
    console.log('[SCORING-R1.6.41] paged evidence', JSON.stringify({
      mode: 'OBSERVE_ONLY', generation, steps: state.step, evidence: state.scanned,
      maxPage: state.maxPage, changes: state.changes, result,
    }));
  }
}

// Controlled clock in the emulator. Only a committed checkpoint refreshes
// the inactivity window. A competing claim invalidates the previous token.
const IDLE_MS = 60_000;
async function claimAbandonedRepair(generation, observed, now) {
  return db.runTransaction(async tx => {
    const current = await tx.get(root);
    const task = current.get('repair');
    if (task?.generation !== generation || !task.source || !current.updateTime.isEqual(observed)) {
      return { status: 'stale' };
    }
    if (now - current.updateTime.toMillis() < IDLE_MS) return { status: 'active' };
    const token = randomUUID();
    tx.update(root, { 'repair.token': token });
    return { status: 'claimed', token };
  });
}

// Only retired generations of this synthetic run may be swept. Deleting
// the first page makes another invocation safe after lost acknowledgement.
async function sweepStage(generation, abort = false) {
  assert.ok(Number.isSafeInteger(generation) && generation > 0);
  return db.runTransaction(async tx => {
    const state = (await tx.get(root)).data();
    if (generation > (state.lastRepair?.generation ?? 0) ||
        state.repair?.generation === generation) return work('blocked');
    const rows = await readPage(tx, stagedViewers(generation), null);
    const page = rows.slice(0, PAGE);
    for (const row of page) tx.delete(row.ref);
    if (abort) throw new Error('Synthetic sweep abort');
    return work(rows.length > PAGE ? 'pending' : 'applied', null, page.length);
  });
}

async function certifyAbandonedRepair() {
  const generation = 9;
  const retired = stagedViewers(8);
  const batch = db.batch();
  for (let i = 0; i <= PAGE; i++) batch.create(retired.doc(viewer(i)), { count: 0 });
  await batch.commit();
  assert.equal(await beginRepair(generation, null, true), 'pending');
  const initial = await root.get();
  let checkpoint = initial.get('repair.source');
  while (checkpoint.phase === 'collect' || checkpoint.cursor === null) {
    assert.ok(checkpoint.step < 100);
    assert.equal(await advanceEvidence(generation, checkpoint.step), 'pending');
    checkpoint = (await root.get()).get('repair.source');
  }
  const active = stagedViewers(generation);
  const remaining = (await active.get()).size;
  assert.ok(remaining > 0 && remaining < 337);
  const observed = (await root.get()).updateTime;
  const deadline = observed.toMillis() + IDLE_MS;
  assert.equal((await claimAbandonedRepair(generation, initial.updateTime, deadline)).status, 'stale');
  assert.equal((await claimAbandonedRepair(generation, observed, deadline - 1)).status, 'active');
  const recoveryStart = performance.now();
  const claims = await Promise.all([claimAbandonedRepair(generation, observed, deadline),
    claimAbandonedRepair(generation, observed, deadline)]);
  assert.deepEqual(claims.map(row => row.status).sort(), ['claimed', 'stale']);
  const { token } = claims.find(row => row.status === 'claimed');
  assert.equal(await advanceEvidence(generation, checkpoint.step), 'stale');
  assert.deepEqual((await root.get()).get('repair.source'), checkpoint);
  assert.equal((await sweepStage(generation)).status, 'blocked');
  assert.equal((await sweepStage(generation + 1)).status, 'blocked');
  await assert.rejects(sweepStage(8, true), /Synthetic sweep abort/);
  assert.equal((await retired.get()).size, PAGE + 1);
  const first = await sweepStage(8);
  assert.deepEqual(first, work('pending', null, PAGE));
  const last = await sweepStage(8);
  assert.deepEqual(last, work('applied', null, 1));
  assert.deepEqual(await sweepStage(8), work('applied'));
  assert.ok((await retired.limit(1).get()).empty);
  assert.equal((await active.get()).size, remaining);
  assert.deepEqual(await project(), { status: 'pending' });
  while (checkpoint.phase !== 'done') {
    assert.ok(checkpoint.step < 100);
    const status = await advanceEvidence(generation, checkpoint.step, false, token);
    assert.ok(['pending', 'applied'].includes(status));
    checkpoint = (await root.get()).get('repair.source');
  }
  assert.deepEqual(checkpoint.changes, { missing: 1, excess: 1, mismatched: 2 });
  assert.ok((await active.limit(1).get()).empty);
  assert.equal((await advanceRepair(generation, null)).status, 'stale');
  const page = await advanceRepair(generation, null, false, token);
  assert.equal(page.status, 'pending');
  const stopped = (await root.get()).updateTime;
  const next = await claimAbandonedRepair(generation, stopped, stopped.toMillis() + IDLE_MS);
  assert.equal(next.status, 'claimed');
  assert.equal((await advanceRepair(generation, page.cursor, false, token)).status, 'stale');
  await drainRepair(generation, page.cursor, next.token);
  assert.equal((await finishRepair(generation, token)).status, 'stale');
  assert.deepEqual(await project(), { status: 'pending' });
  const finished = await finishRepair(generation, next.token);
  // Includes competing claims, cleanup and fault probes. Idle time is simulated.
  const recoveryScenarioMs = Math.round(performance.now() - recoveryStart);
  assert.ok(Number.isSafeInteger(recoveryScenarioMs) && recoveryScenarioMs >= 0);
  assert.deepEqual(finished, { status: 'applied', generation, scanned: 337, repaired: 0 });
  assert.equal((await claimAbandonedRepair(generation, stopped, deadline)).status, 'stale');
  const result = await checkedProject();
  assert.deepEqual(result, expected(337, 206, 231));
  console.log('[SCORING-R1.6.42] abandoned repair', JSON.stringify({
    mode: 'OBSERVE_ONLY', generation, recovered: 2, swept: first.touched + last.touched,
    recoveryScenarioMs, remainingAtTakeover: remaining, changes: checkpoint.changes, result,
  }));
}

async function certifyEvidenceRepair() {
  const snapshot = async () => (await refs.orderBy(FieldPath.documentId()).get()).docs;
  const data = rows => rows.map(row => [row.id, row.data()]);
  const original = await snapshot();
  const retired = refs.doc(viewer(200));
  const extra = refs.doc(actorsFor('extra-history', shard(retired.id), 1)[0]);
  const shared = original.find(row => row.get('slot') === 0 && row.get('count') === 4);
  const single = original.find(row => row.get('slot') === 0 && row.get('count') === 1);
  assert.ok(shared && single);
  assert.equal((await retired.get()).get('count'), 0);
  async function injectDrift() {
    const batch = db.batch();
    batch.delete(retired);
    batch.create(extra, { count: 0, slot: shard(extra.id) });
    batch.update(shared.ref, { count: 1 });
    batch.update(single.ref, { count: 4 });
    await batch.commit();
  }
  await injectDrift();
  const damaged = await snapshot();
  assert.notDeepEqual(data(damaged), data(original));
  // Even the per-shard oracle agrees with these corrupted references.
  assert.deepEqual(await checkedProject(), expected(337, 206, 231));
  assert.equal(await beginRepair(6), 'pending');
  await assert.rejects(reconcileEvidence(6, true), /Synthetic evidence abort/);
  assert.deepEqual(data(await snapshot()), data(damaged));
  assert.deepEqual(await project(), { status: 'pending' });
  const changes = await reconcileEvidence(6);
  assert.deepEqual(changes, { missing: 1, excess: 1, mismatched: 2 });
  const restored = await snapshot();
  assert.deepEqual(data(restored), data(original));
  const repeat = await reconcileEvidence(6);
  assert.deepEqual(repeat, { missing: 0, excess: 0, mismatched: 0 });
  const repeated = await snapshot();
  assert.deepEqual(data(repeated), data(original));
  assert.ok(repeated.every((row, i) => row.updateTime.isEqual(restored[i].updateTime)));
  await drainRepair(6, null);
  await assert.rejects(reconcileEvidence(6), /Global repair must precede/);
  assert.deepEqual(await project(), { status: 'pending' });
  const finished = await finishRepair(6);
  assert.deepEqual(finished, { status: 'applied', generation: 6, scanned: 337, repaired: 0 });
  const result = await checkedProject();
  assert.deepEqual(result, expected(337, 206, 231));
  console.log('[SCORING-R1.6.40] evidence reconciliation', JSON.stringify({
    mode: 'OBSERVE_ONLY', ...finished, changes, repeat, result,
  }));
  await injectDrift();
  await certifyPagedEvidence(original, snapshot, data);
  await injectDrift();
  await certifyAbandonedRepair();
  assert.deepEqual(data(await snapshot()), data(original));
}

// A synthetic producer supplies the decision. This flag never grants access to media.
// Old fixture rows without a decision are the original admitted observations.
function creditedEvidence(row) {
  assert.equal(row.get('synthetic'), true);
  const decision = row.get('decision');
  return decision === undefined || validateDecision(decision).allowed;
}

function validateDecision(decision) {
  assert.ok(Number.isSafeInteger(decision?.revision) && decision.revision > 0 &&
    typeof decision.allowed === 'boolean', 'Invalid viewer decision');
  return decision;
}

async function reviseEvidence(target, version, actor, revision, allowed, abort = false) {
  assert.ok(Number.isSafeInteger(revision) && revision > 0 && typeof allowed === 'boolean');
  return db.runTransaction(async tx => {
    const repair = (await tx.get(root)).get('repair');
    if (repair && (repair.slot === null || repair.slot === shard(actor))) return 'blocked';
    const media = (await tx.get(target)).data();
    if (!media || media.version !== version) return 'stale';
    if (media.pending) return 'blocked';
    const link = evidence(target, version).doc(actor);
    const pending = pendingDecision(link);
    const [row, account, marker, scope] = await tx.getAll(link, refs.doc(actor), pending, actorDecisions.doc(actor));
    assert.ok(!(row.exists && marker.exists), 'Duplicate viewer decision');
    const decision = marker.exists ? validateDecision(marker.data()) : row.exists ? row.get('decision') : null;
    const prior = row.exists ? creditedEvidence(row) : decision?.allowed;
    const last = decision?.revision ?? 0;
    if (revision < last) return 'stale';
    if (revision === last) {
      assert.equal(prior, allowed, 'Conflicting viewer decision');
      return 'replay';
    }
    if (!row.exists) {
      tx.set(pending, { revision, allowed });
      if (abort) throw new Error('Synthetic viewer decision abort');
      return 'deferred';
    }
    assert.ok(account.exists && account.get('slot') === shard(actor), 'Invalid viewer reference');
    const before = account.get('count');
    const delta = media.eligible ? Number(allowed) - Number(prior) : 0;
    assert.ok(Number.isSafeInteger(before) && before >= 0 && before + delta >= 0);
    if (delta) {
      if (actorDecision(scope).allowed) await stageCounters(tx, [difference(actor, before, before + delta)]);
      tx.update(account.ref, { count: before + delta });
    }
    tx.update(link, { decision: { revision, allowed } });
    if (abort) throw new Error('Synthetic viewer decision abort');
    return 'applied';
  });
}

async function certifyIndividualRevocation() {
  const actor = viewer(0);
  const original = await checkedProject();
  assert.equal((await refs.doc(actor).get()).get('count'), 2);
  assert.equal(await reviseEvidence(photo, 1, actor, 1, false), 'stale');
  assert.equal(await reviseEvidence(photo, 2, 'absent-viewer', 1, false), 'deferred');
  assert.equal((await refs.doc('absent-viewer').get()).exists, false);
  await assert.rejects(reviseEvidence(photo, 2, actor, 1, false, true), /Synthetic viewer decision abort/);
  assert.deepEqual(await checkedProject(), original);
  const race = await Promise.all([reviseEvidence(photo, 2, actor, 1, false),
    reviseEvidence(photo, 2, actor, 1, false)]);
  assert.deepEqual(race.sort(), ['applied', 'replay']);
  assert.equal(await observe(photo, rev(4, true, 2), actor), 'replay');
  assert.deepEqual(await checkedProject(), expected(337, 206, 230));
  await assert.rejects(reviseEvidence(photo, 2, actor, 1, true), /Conflicting viewer decision/);
  assert.equal(await reviseEvidence(video, 1, actor, 1, false), 'applied');
  const revoked = expected(337, 205, 229);
  assert.deepEqual(await checkedProject(), revoked);

  // A lifecycle round trip must not restore excluded viewers.
  for (const next of [rev(4, false), rev(5, true)]) {
    assert.equal(await begin(video, next), 'pending');
    assert.equal(await reviseEvidence(video, 1, actor, 2, true), 'blocked');
    await drain(video, next, await advance(video, next, null));
  }
  assert.deepEqual(await checkedProject(), revoked);
  assert.equal(await beginRepair(10, null, true), 'pending');
  assert.equal(await reviseEvidence(photo, 2, actor, 2, true), 'blocked');
  const totals = { historical: 337, eligible: 205, links: 229 };
  let step = 0;
  while (true) {
    assert.ok(step < 100);
    const status = await advanceEvidence(10, step++, false, null, totals);
    if (status === 'applied') break;
    assert.equal(status, 'pending');
  }
  assert.deepEqual((await root.get()).get('repair.source.changes'), { missing: 0, excess: 0, mismatched: 0 });
  await drainRepair(10, null);
  assert.equal((await finishRepair(10)).repaired, 0);
  assert.deepEqual(await checkedProject(), revoked);
  assert.equal(await reviseEvidence(photo, 2, actor, 2, true), 'applied');
  assert.equal(await reviseEvidence(photo, 2, actor, 1, false), 'stale');
  assert.deepEqual(await checkedProject(), expected(337, 206, 230));
  assert.equal(await reviseEvidence(video, 1, actor, 2, true), 'applied');
  assert.deepEqual(await checkedProject(), original);
  console.log('[SCORING-R1.6.43] individual evidence revocation', JSON.stringify({
    mode: 'OBSERVE_ONLY', revoked, steps: step, restored: original,
  }));
}

async function certifyEarlyRevocation() {
  const actor = 'absent-viewer';
  const media = rev(4, true, 2);
  const link = evidence(photo, 2).doc(actor);
  const pending = pendingDecision(link);
  const before = await checkedProject();
  // The marker survived the complete generation 10 rebuild without creating historical reach.
  assert.deepEqual((await pending.get()).data(), { revision: 1, allowed: false });
  assert.equal(await observe(photo, media, actor), 'revoked');
  assert.equal(await reviseEvidence(photo, 2, actor, 1, false), 'replay');
  await assert.rejects(reviseEvidence(photo, 2, actor, 1, true), /Conflicting viewer decision/);
  await assert.rejects(reviseEvidence(photo, 2, actor, 2, true, true), /Synthetic viewer decision abort/);
  assert.equal(await observe(photo, media, actor), 'revoked');
  assert.equal(await reviseEvidence(photo, 1, actor, 2, true), 'stale');
  assert.equal(await reviseEvidence(photo, 2, actor, 2, true), 'deferred');
  assert.equal(await reviseEvidence(photo, 2, actor, 1, false), 'stale');
  const deliver = revision => observe(photo, media, actor, undefined, 'increment', revision);
  for (const revision of [0, 1, 3]) assert.equal(await deliver(revision), 'stale');
  assert.equal((await link.get()).exists, false);
  assert.equal((await refs.doc(actor).get()).exists, false);
  assert.deepEqual(await checkedProject(), before);
  const race = await Promise.all([deliver(2), deliver(2)]);
  assert.deepEqual(race.sort(), ['applied', 'replay']);
  assert.equal((await pending.get()).exists, false);
  assert.deepEqual((await link.get()).get('decision'), { revision: 2, allowed: true });
  assert.equal(await reviseEvidence(photo, 2, actor, 1, false), 'stale');
  assert.deepEqual(await checkedProject(), expected(338, 207, 232));
  assert.equal(await reviseEvidence(photo, 2, actor, 3, false), 'applied');
  assert.equal(await deliver(2), 'replay');
  const result = await checkedProject();
  assert.deepEqual(result, expected(338, 206, 231));
  console.log('[SCORING-R1.6.44] early viewer revocation', JSON.stringify({
    mode: 'OBSERVE_ONLY', deferredWithoutHistory: true, concurrentDeliveries: race, result,
  }));
}

function checkedReference(account, actor) {
  const count = account.get('count');
  assert.ok(Number.isSafeInteger(count) && count >= 0 && account.get('slot') === shard(actor),
    'Invalid actor reference');
  return count;
}

// The producer's actor decision gates all current and future versions in this fixture.
// Ref and decision reads serialize with observations and media transitions for the same actor.
async function reviseActor(actor, revision, allowed, abort = false, metrics) {
  validateDecision({ revision, allowed });
  return measuredTransaction(async tx => {
    const ref = actorDecisions.doc(actor);
    const [control, saved] = await tx.getAll(root, ref);
    const repair = control.get('repair');
    if (repair && (repair.slot === null || repair.slot === shard(actor))) return 'blocked';
    const prior = actorDecision(saved);
    if (revision < prior.revision) return 'stale';
    if (revision === prior.revision) {
      assert.equal(prior.allowed, allowed, 'Conflicting actor decision');
      return 'replay';
    }
    const account = await tx.get(refs.doc(actor));
    if (account.exists) {
      const raw = checkedReference(account, actor);
      if (raw && prior.allowed !== allowed) {
        await stageCounters(tx, [difference(actor, prior.allowed ? raw : 0, allowed ? raw : 0)]);
      }
    }
    tx.set(ref, { revision, allowed });
    if (abort) throw new Error('Synthetic actor decision abort');
    return 'applied';
  }, metrics);
}

async function certifyActorRevocation() {
  const actor = 'cross-media-peer';
  const testPhoto = targets.doc('actor-photo');
  const testVideo = targets.doc('actor-video');
  const original = expected(339, 207, 233);
  const excluded = expected(339, 206, 231);
  for (const target of [testPhoto, testVideo]) {
    await target.create(ready(rev(1, true)));
    assert.equal(await observe(target, rev(1, true), actor), 'applied');
  }
  assert.deepEqual(await checkedProject(), original);
  assert.equal((await refs.doc(actor).get()).get('count'), 2);
  await assert.rejects(reviseActor(actor, 1, false, true), /Synthetic actor decision abort/);
  assert.deepEqual(await checkedProject(), original);
  const race = await Promise.all([reviseActor(actor, 1, false), reviseActor(actor, 1, false)]);
  assert.deepEqual(race.sort(), ['applied', 'replay']);
  await assert.rejects(reviseActor(actor, 1, true), /Conflicting actor decision/);
  assert.deepEqual(await checkedProject(), excluded);
  assert.equal(await observe(testVideo, rev(1, true), actor), 'revoked');

  // Rebuild media-level references independently. Only the projection applies the actor decision.
  assert.equal(await beginRepair(11, null, true), 'pending');
  assert.equal(await reviseActor(actor, 2, true), 'blocked');
  let step = 0;
  while (true) {
    assert.ok(step < 100);
    const status = await advanceEvidence(11, step++, false, null, { historical: 339, eligible: 207, links: 233 });
    if (status === 'applied') break;
    assert.equal(status, 'pending');
  }
  await drainRepair(11, null);
  assert.equal((await finishRepair(11)).repaired, 0);
  assert.deepEqual(await checkedProject(), excluded);

  // Remove the video independently and replace the photo while the actor is excluded.
  assert.equal(await reviseEvidence(testVideo, 1, actor, 3, false), 'applied');
  const replacement = rev(2, true, 2);
  assert.equal(await begin(testPhoto, replacement), 'pending');
  await drain(testPhoto, replacement, await advance(testPhoto, replacement, null));
  assert.equal((await refs.doc(actor).get()).get('count'), 0);
  assert.deepEqual(await checkedProject(), excluded);
  assert.equal(await observe(testPhoto, replacement, actor), 'revoked');
  assert.equal(await reviseActor(actor, 2, true), 'applied');
  assert.equal(await reviseActor(actor, 1, false), 'stale');
  assert.deepEqual(await checkedProject(), excluded);
  assert.equal(await observe(testPhoto, replacement, actor), 'stale');
  assert.equal(await observe(testPhoto, replacement, actor, undefined, 'increment', 0, 2), 'applied');
  assert.deepEqual(await checkedProject(), expected(339, 207, 232));
  assert.equal(await reviseEvidence(testVideo, 1, actor, 4, true), 'applied');
  assert.deepEqual(await checkedProject(), original);
  assert.equal(await reviseActor(actor, 3, false), 'applied');
  assert.deepEqual(await checkedProject(), excluded);
  assert.equal(await reviseActor(actor, 4, true), 'applied');
  assert.deepEqual(await checkedProject(), original);
  console.log('[SCORING-R1.6.45] coordinated actor revocation', JSON.stringify({
    mode: 'OBSERVE_ONLY', excluded, rebuildSteps: step, independentVideoDecision: true, restored: original,
  }));
}

async function certifyActorCosts() {
  const samples = {};
  async function check(name, execute, status, reads, writes, batches) {
    const metrics = { ...metricsFor(), audit: [] };
    assert.equal(await execute(metrics), status);
    assert.equal(metrics.audit.length, metrics.attempts);
    assert.deepEqual(metrics.audit.at(-1), { reads, writes, batches }, name);
    samples[name] = { attempts: metrics.attempts, ...metrics.audit.at(-1) };
  }
  const actor = 'cross-media-peer';
  const target = targets.doc('actor-photo');
  const media = rev(2, true, 2);
  const original = await checkedProject();
  const decide = (revision, allowed) => metrics => reviseActor(actor, revision, allowed, false, metrics);
  const deliver = revision => metrics => observe(target, media, actor, metrics, 'increment', 0, revision);
  await check('excludeTwoLinks', decide(5, false), 'applied', 3, 2, 2);
  await check('duplicateDecision', decide(5, false), 'replay', 2, 0, 1);
  await check('staleDecision', decide(4, true), 'stale', 2, 0, 1);
  await check('revokedView', deliver(4), 'revoked', 3, 0, 2);
  assert.deepEqual(await checkedProject(), expected(339, 206, 231));
  await check('restoreTwoLinks', decide(6, true), 'applied', 3, 2, 2);
  await check('staleView', deliver(4), 'stale', 3, 0, 2);
  await check('duplicateView', deliver(6), 'replay', 6, 0, 3);
  assert.deepEqual(await checkedProject(), original);

  // A malformed derived reference must never transfer credit to another partition.
  const account = refs.doc(actor);
  const saved = (await account.get()).data();
  const scope = actorDecisions.doc(actor);
  const previous = await scope.get();
  const partitions = async () => (await db.getAll(...shardRefs)).map(row => row.data());
  const before = await partitions();
  try {
    for (const defect of [{ count: -1 }, { slot: (saved.slot + 1) % SHARDS }]) {
      await account.set({ ...saved, ...defect });
      await assert.rejects(reviseActor(actor, 7, false), /Invalid actor reference/);
      assert.ok(previous.updateTime.isEqual((await scope.get()).updateTime));
      assert.deepEqual(await partitions(), before);
    }
  } finally {
    await account.set(saved);
  }
  assert.deepEqual(await checkedProject(), original);
  const fresh = 'actor-cost-first';
  await check('firstView', metrics => observe(target, media, fresh, metrics), 'applied', 6, 3, 3);
  await check('excludeOneLink', metrics => reviseActor(fresh, 1, false, false, metrics), 'applied', 3, 2, 2);
  assert.deepEqual(await checkedProject(), expected(340, 207, 233));
  console.log('[SCORING-R1.6.46] actor transaction costs', JSON.stringify({
    mode: 'OBSERVE_ONLY', samples, rejectedCorruptions: 2, result: await checkedProject(),
  }));
}

async function certify() {
  await root.create({ mode: 'OBSERVE_ONLY' });
  await seed();
  assert.deepEqual(await checkedProject(), expected(260, 260, 390));
  const revoke = rev(2, false);
  const restore = rev(3, true);
  assert.equal(await begin(photo, revoke), 'pending');
  assert.equal(await beginRepair(1), 'blocked');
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
  scenarios.push(await contentionCase('different-shards', i => i, false, 'read-modify-write'));
  scenarios.push(await contentionCase('same-shard', () => 0, false, 'read-modify-write'));
  scenarios.push(await contentionCase('shared-actors', () => 0, true, 'read-modify-write'));
  assert.deepEqual(scenarios.map(row => [row.partitions, row.unique]), [[4, 16], [1, 16], [1, 4]]);
  assert.deepEqual(await checkedProject(), expected(297, 166, 179));
  console.log('[SCORING-R1.6.35] partitioned eligible reach', JSON.stringify({
    mode: 'OBSERVE_ONLY', shards: SHARDS, scenarios, pageStrategy: 'increment',
    pageContention: { duplicatePage: reportMetrics(duplicatePage), sharedPage: reportMetrics(sharedPage) },
    result: await checkedProject(),
  }));

  const candidate = [];
  candidate.push(await contentionCase('different-shards', i => i, false, 'increment'));
  candidate.push(await contentionCase('same-shard', () => 0, false, 'increment'));
  candidate.push(await contentionCase('shared-actors', () => 0, true, 'increment'));
  assert.deepEqual(candidate.map(row => [row.partitions, row.unique]), [[4, 16], [1, 16], [1, 4]]);
  assert.equal(duplicatePage.counterReads + sharedPage.counterReads, 0);
  assert.deepEqual(await checkedProject(), expected(333, 202, 227));
  await certifyMissingPartition();
  console.log('[SCORING-R1.6.36] atomic counter transforms', JSON.stringify({
    mode: 'OBSERVE_ONLY', shards: SHARDS, baseline: scenarios, candidate,
    pageContention: { duplicatePage: reportMetrics(duplicatePage), sharedPage: reportMetrics(sharedPage) },
    missingPartitionAborted: true, dimensioning: dimensioning(), result: await checkedProject(),
  }));
  await certifyRepair();
  await certifyScopedRepair();
  await certifyRoutingRepair();
  await certifyEvidenceRepair();
  await certifyIndividualRevocation();
  await certifyEarlyRevocation();
  await certifyActorRevocation();
  await certifyActorCosts();
  await auditFinalReach();
}

try {
  if (mode === '--commit-first-page') {
    assert.equal((await root.get()).get('mode'), 'OBSERVE_ONLY');
    assert.deepEqual(await advance(photo, rev(2, false), null), work('pending', viewer(127), PAGE));
  } else if (mode === '--evidence-page') {
    assert.equal((await root.get()).get('mode'), 'OBSERVE_ONLY');
    assert.equal(await advanceEvidence(7, 0), 'pending');
  } else if (mode === '--repair-first-page') {
    assert.equal((await root.get()).get('mode'), 'OBSERVE_ONLY');
    const result = await advanceRepair(1, null);
    assert.equal(result.status, 'pending');
    assert.equal(result.touched, PAGE);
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
