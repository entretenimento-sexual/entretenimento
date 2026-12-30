// R4.17. Synthetic server snapshots only. Evidence is trusted test input.
import test from 'node:test';
import assert from 'node:assert/strict';
import { visitSimulation } from './discovery-visit-ranking.simulation.mjs';
import { exposureWindow } from './discovery-visit-exposure.simulation.mjs';

const { cooldown, now, session, pool, readOrder, ids } = visitSimulation(exposureWindow);
const event = { ...session, target: 10, qualified: true, promoted: true };

function server() {
  const docs = new Map();
  const cost = { reads: 0, writes: 0, retries: 0 };
  let at = now;
  let online = true;
  function seed(active, entries = [[10, at]], records = new Map()) {
    if (entries.length > 50) throw new RangeError('Synthetic history limit');
    docs.set(active.viewer, { ...active, entries, records });
  }
  function read(active) {
    if (!online) return;
    cost.reads++;
    const doc = docs.get(active.viewer);
    if (active.authorized && doc?.authorized && doc.generation === active.generation)
      return doc;
  }
  function position(active) {
    const doc = read(active) ?? { ...active, entries: [], records: new Map() };
    const page = readOrder(pool(0.005), doc, active, at, doc, cooldown);
    return ids([0, 1].flatMap(i => page(i, active).visible)).indexOf(10) + 1;
  }
  async function confirm(e) {
    if (!e.qualified || !e.promoted) return false;
    for (let attempt = 0; attempt < 3; attempt++) {
      const doc = read(e);
      if (!doc) return false;
      await Promise.resolve(); // Other tabs or revocation can replace the snapshot.
      if (!online) return false;
      if (docs.get(e.viewer) !== doc) {
        if (attempt < 2) cost.retries++;
        continue;
      }
      if (!doc.entries.some(([id, t]) => id === e.target && t <= at && at - t < cooldown))
        return false;
      const last = doc.records.get(e.target);
      if (last !== undefined && at - last < cooldown) return false;
      const records = new Map(doc.records);
      records.set(e.target, at);
      docs.set(e.viewer, { ...doc, records });
      cost.writes++;
      return true;
    }
    return false;
  }
  return { seed, cost, position, confirm, tick(ms) { at += ms; },
    offline() { online = false; },
    revisit() { seed(session, [[10, at]], docs.get(session.viewer).records); } };
}

test('R4.17: concurrent tabs, reload, replay and exact server expiry', async () => {
  const s = server();
  s.seed(session);
  assert.equal(s.position(session), 9);
  assert.equal(s.position({ ...session }), 9);
  assert.deepEqual(await Promise.all([s.confirm(event), s.confirm(event)]), [true, false]);
  assert.deepEqual(s.cost, { reads: 5, writes: 1, retries: 1 });
  s.tick(cooldown - 1);
  s.revisit();
  assert.equal(await s.confirm(event), false);
  assert.equal(s.position({ ...session }), 11);
  s.tick(1);
  assert.equal(s.position(session), 9);
  assert.equal(s.cost.writes, 1);
});

test('R4.17: natural or incomplete impressions, stale visits and outage', async () => {
  const s = server();
  s.seed(session);
  for (const patch of [{ promoted: false }, { qualified: false }, { target: 61 }])
    assert.equal(await s.confirm({ ...event, ...patch }), false);
  const pending = s.confirm(event);
  s.tick(cooldown);
  assert.equal(await pending, false);
  s.revisit();
  const next = s.confirm(event);
  s.offline();
  assert.equal(await next, false);
  assert.equal(s.position(session), 11);
  assert.equal(s.cost.writes, 0);
});

test('R4.17: revocation, history reset and target removal during commit', async () => {
  for (const change of [{ authorized: false }, { generation: 2 }, {}]) {
    const s = server();
    s.seed(session);
    const pending = s.confirm(event);
    s.seed({ ...session, ...change }, Object.keys(change).length ? [[10, now]] : []);
    assert.equal(await pending, false);
    s.seed({ ...session, generation: 3 });
    assert.equal(await s.confirm(event), false);
    assert.equal(s.position(session), 11);
    assert.equal(s.cost.writes, 0);
  }
});

test('R4.17: 1000 independent viewers with two simultaneous confirmations each', async () => {
  const s = server();
  const pending = [];
  for (let viewer = 0; viewer < 1000; viewer++) {
    const e = { ...event, viewer };
    s.seed(e);
    pending.push(s.confirm(e), s.confirm(e));
  }
  assert.equal((await Promise.all(pending)).filter(Boolean).length, 1000);
  assert.deepEqual(s.cost, { reads: 3000, writes: 1000, retries: 1000 });
});
