// SCORING-R4.1 OBSERVE_ONLY. Synthetic ordinary candidates in suggested order.
// No application imports, user data, persistence or changes to production ranking.
import assert from 'node:assert/strict';
import test from 'node:test';
import { exposureWindow } from './discovery-visit-exposure.simulation.mjs';

const now = Date.UTC(2026, 11, 29, 12);
const hour = 3600000;
const pageSize = 10;
const session = { viewer: 'A', generation: 1, authorized: true };
const weights = new Map([['one', 0.01], ['two', 0.02], ['three', 0.03]]);
const modes = ['baseline', 'current', 'weighted', ...weights.keys()];

// R4.2: start from the frozen reference. Only promote a visited candidate
// over an unvisited neighbor. A boundary can be crossed once per snapshot.
function boundedOrder(items) {
  const crossed = new Set();
  for (let i = 1; i < items.length; i++) {
    const item = items[i];
    if (!item.freshness) continue;
    for (let j = i; j > 0 && i - j < 2; j--) {
      const previous = items[j - 1];
      if (previous.freshness || item.key >= previous.key) break;
      if (j % pageSize === 0) {
        if (crossed.has(j)) break;
        crossed.add(j);
      }
      items[j] = previous;
      items[j - 1] = item;
    }
  }
  return items.map(item => item.row);
}

function rank(rows, mode, snapshot, active = session) {
  const weight = weights.get(mode) ?? (mode === 'weighted' ? 0.05 : 0);
  const valid = active.authorized === true && active.viewer === snapshot.viewer &&
    active.generation === snapshot.generation;
  const visits = new Map();
  if (mode === 'current' || (weight && valid)) {
    for (const [id, at] of snapshot.entries) {
      if (Number.isFinite(at) && at <= now && now - at < 24 * hour)
        visits.set(id, Math.max(at, visits.get(id) ?? -Infinity));
    }
  }
  const candidates = rows.filter(row => row.eligible && !row.blocked);
  const items = candidates.map((row, index) => {
    const age = visits.has(row.id) ? (now - visits.get(row.id)) / hour : 24;
    const freshness = 1 - age / 24;
    // Mirror discoveryRecentVisitRankBoost and the ordinary slot comparator at 4804646e.
    const boost = mode === 'current' ? Math.ceil(3 * freshness) : 0;
    const key = weight ? -((1 - weight) * row.score + weight * freshness) : index - boost;
    return { row, index, key, boost, freshness };
  });
  if (weights.has(mode)) return boundedOrder(items);
  return items.sort((a, b) => a.key - b.key || b.boost - a.boost || a.index - b.index)
    .map(item => item.row);
}

function pool(step) {
  return Array.from({ length: 62 }, (_, id) => ({
    id, score: 1 - step * Math.floor(id / 2), group: id % 6,
    eligible: id !== 60, blocked: id === 61,
  }));
}
const history = entries => ({ ...session, entries });
const ids = rows => rows.map(row => row.id);

test('current boundaries, linear decay, stable ties and invalid dates', () => {
  const rows = pool(0.015);
  for (const [age, current, weighted] of [[0, 9, 6], [8, 10, 8], [16, 11, 10], [24, 12, 12]]) {
    const h = history([[12, now - age * hour]]);
    assert.equal(ids(rank(rows, 'current', h)).indexOf(12), current);
    assert.equal(ids(rank(rows, 'weighted', h)).indexOf(12), weighted);
  }
  for (const mode of modes)
    assert.deepEqual(rank(rows, mode, history([[12, now + 1], [14, NaN]])), rows.slice(0, 60));
});

test('clear, revocation, delayed response, account switch, duplicates and excluded targets', () => {
  const rows = pool(0.01);
  const h = history([[12, now], [60, now], [61, now]]);
  const base = rank(rows, 'baseline', h);
  const result = rank(rows, 'weighted', h);
  assert.notDeepEqual(result, base);
  for (const active of [{ authorized: false }, { generation: 2 }, { viewer: 'B' }])
    assert.deepEqual(rank(rows, 'weighted', h, { ...session, ...active }), base);
  assert.deepEqual(rank(rows, 'weighted', history([])), base);
  assert.deepEqual(rank(rows, 'weighted', history([[12, now], [12, now - hour], [12, now]])), result);
  assert.deepEqual(ids(result).sort((a, b) => a - b), ids(base));
});

function pairedSamples() {
  let seed = 42;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  return Array.from({ length: 100 }, () => {
    const targets = new Set();
    while (targets.size < 12) targets.add(Math.floor(random() * 60));
    return [...targets];
  });
}

test('paired first-page exposure across score densities and fixed snapshots', () => {
  const samples = pairedSamples();
  for (const step of [0.03, 0.015, 0.005]) {
    const rows = pool(step);
    for (const mode of modes) {
      let visited = 0, replaced = 0, groups = 0, peak = 0, repeated = 0;
      for (const targets of samples) {
        let previous;
        for (const age of [0, 8, 16, 24]) {
          const h = history(targets.map(id => [id, now - age * hour]));
          const order = rank(rows, mode, h);
          const pages = Array.from({ length: 6 }, (_, i) => order.slice(i * pageSize, (i + 1) * pageSize));
          assert.deepEqual(ids(pages.flat()).sort((a, b) => a - b), ids(rows.slice(0, 60)));
          if (age === 24) assert.deepEqual(order, rows.slice(0, 60));
          if (weights.has(mode)) {
            assert.ok(order.every((row, i) => row.id - i <= 2));
            pages.forEach((page, n) => {
              const end = (n + 1) * pageSize;
              const incoming = page.filter(row => row.id >= end);
              assert.ok(incoming.length <= 1 && incoming.every(row => targets.includes(row.id)));
            });
          }
          const first = pages[0];
          if (age === 0) {
            visited += first.filter(row => targets.includes(row.id)).length;
            replaced += first.filter(row => row.id >= pageSize).length;
            groups += new Set(first.map(row => row.group)).size;
            peak = Math.max(peak, ...order.map((row, i) => row.id - i));
          }
          if (previous) repeated += first.filter(row => previous.includes(row)).length;
          previous = first;
        }
      }
      if (mode === 'current') assert.equal(peak, 3);
      if (mode === 'weighted' && step === 0.005) {
        assert.equal(peak, 21);
        assert.equal(visited, 515);
      }
      console.log(JSON.stringify({ step, mode, visited: visited / 100, replaced: replaced / 100,
        groups: groups / 100, peak, repeated: +(repeated / 300).toFixed(2) }));
    }
  }
});

test('bounded modes isolate sessions and cap competing visits at a page boundary', () => {
  const rows = pool(0.005);
  const base = rows.slice(0, 60);
  for (const mode of weights.keys()) {
    const h = history([[10, now], [11, now], [60, now], [61, now]]);
    const order = rank(rows, mode, h);
    assert.equal(order[8].id, 10);
    assert.equal(order[10].id, 11);
    assert.deepEqual(rank(rows, mode, history([...h.entries, [10, now - hour]])), order);
    for (const change of [{ authorized: false }, { generation: 2 }, { viewer: 'B' }])
      assert.deepEqual(rank(rows, mode, h, { ...session, ...change }), base);
    assert.deepEqual(rank(rows, mode, history([])), base);
  }
});

test('mixed ages, exact expiry and partial final pages preserve the frozen reference', () => {
  const rows = pool(0.005).slice(0, 23);
  const h = history([[10, now - 24 * hour], [11, now - 23 * hour],
    [20, now - 8 * hour], [21, now - 16 * hour], [22, now + 1]]);
  for (const mode of weights.keys()) {
    const order = rank(rows, mode, h);
    assert.deepEqual(ids(order).sort((a, b) => a - b), ids(rows));
    assert.deepEqual(order.slice(0, 10), rows.slice(0, 10));
    assert.equal(order[10].id, 11);
    assert.equal(order[18].id, 20);
    // At 16h, 1% contributes 0.00333, below the weighted 0.005 gap.
    assert.equal(order.indexOf(rows[21]), mode === 'one' ? 21 : 20);
    assert.equal(order[22].id, 22);
    assert.deepEqual(rank([], mode, h), []);
  }
});

// R4.3: one ephemeral ledger per simulated viewer and history generation.
// Only confirmed appearances with a positive displacement consume the cooldown.
function exposureLedger(active) {
  return { viewer: active.viewer, generation: active.generation, records: new Map() };
}

function readOrder(rows, snapshot, active, at, scope, delay) {
  assert.equal(scope.viewer, active.viewer);
  assert.equal(scope.generation, active.generation);
  const ledger = scope.records;
  const entries = snapshot.entries
    .filter(([id]) => !ledger.has(id) || at - ledger.get(id) >= delay)
    .map(([id, visited]) => [id, now - (at - visited)]);
  const order = rank(rows, 'two', { ...snapshot, entries }, active);
  const base = rank(rows, 'baseline', snapshot);
  return (page, current) => {
    if (current.viewer !== active.viewer || current.generation !== active.generation ||
        current.authorized !== active.authorized || current.revision !== active.revision) return null;
    const start = page * pageSize;
    const visible = order.slice(start, start + pageSize);
    const promoted = visible.filter((row, i) => base.indexOf(row) > start + i);
    return { visible, promoted };
  };
}

// Historical R4.3 comparator only: assume every loaded card was seen.
function assumeFullPage(rows, snapshot, active, at, scope, delay) {
  const read = readOrder(rows, snapshot, active, at, scope, delay);
  const seen = new Set();
  return (page, current) => {
    const result = read(page, current);
    if (!result) return null;
    const { visible, promoted } = result;
    if (!seen.has(page)) {
      for (const row of promoted) scope.records.set(row.id, at);
      seen.add(page);
    }
    return { visible, promoted };
  };
}

test('repeated first-page impressions across six visits to discovery', () => {
  for (const step of [0.03, 0.015, 0.005]) {
    for (const delay of [0, 8, 24]) {
      let total = 0, repeats = 0, distinct = 0, groups = 0, entries = 0;
      for (const targets of pairedSamples()) {
        const rows = pool(step);
        const h = history(targets.map(id => [id, now]));
        const ledger = exposureLedger(session);
        const exposed = new Set(), boosted = new Set();
        for (const elapsed of [0, 1, 4, 8, 12, 20]) {
          const page = assumeFullPage(rows, h, session, now + elapsed * hour, ledger, delay * hour);
          const { visible, promoted } = page(0, session);
          assert.deepEqual(page(0, session).visible, visible);
          groups += new Set(visible.map(row => row.group)).size;
          for (const row of visible) exposed.add(row.id);
          entries += visible.filter(row => row.id >= pageSize).length;
          for (const row of promoted) {
            total++;
            if (boosted.has(row.id)) repeats++;
            boosted.add(row.id);
          }
        }
        distinct += exposed.size;
      }
      if (delay === 24) assert.equal(repeats, 0);
      else assert.ok(repeats > 0);
      console.log('R4.3', { step, delay, total, repeats, entries, distinct: distinct / 100, groups: groups / 600 });
    }
  }
});

test('freeze pages, reject obsolete cursors and release a fresh visit after 24h', () => {
  const rows = pool(0.005);
  const ledger = exposureLedger(session);
  const h = history([[10, now], [20, now]]);
  const active = { ...session, revision: 1 };
  const page = assumeFullPage(rows, h, active, now, ledger, 24 * hour);
  for (const change of [{ viewer: 'B' }, { generation: 2 }]) {
    const other = { ...active, ...change };
    assert.throws(() => assumeFullPage(rows, h, other, now, ledger, 24 * hour), assert.AssertionError);
    const reset = assumeFullPage(rows, h, other, now, exposureLedger(other), 24 * hour);
    assert.deepEqual(reset(0, other).visible, rows.slice(0, pageSize));
  }
  assert.equal(ledger.records.size, 0);
  assert.deepEqual(ids(page(0, active).promoted), [10]);
  assert.equal(ledger.records.has(20), false);
  for (const change of [{ revision: 2 }, { generation: 2 }, { authorized: false }, { viewer: 'B' }])
    assert.equal(page(1, { ...active, ...change }), null);
  assert.equal(ledger.records.has(20), false);
  const all = Array.from({ length: 6 }, (_, i) => page(i, active).visible).flat();
  assert.deepEqual(ids(all).sort((a, b) => a - b), ids(rows.slice(0, 60)));
  for (const elapsed of [1, 23, 24]) {
    const at = now + elapsed * hour;
    const fresh = history([[10, at]]);
    const next = assumeFullPage(rows, fresh, active, at, ledger, 24 * hour);
    assert.deepEqual(ids(next(0, active).promoted), elapsed === 24 ? [10] : []);
  }
});

// R4.7: a frozen page supplies promotion evidence, never an impression.
// The clock used by the observer can restart on a new browser session.
const cooldown = 24 * hour;
function qualifiedOrder(rows, snapshot, current, scope, clock, epoch) {
  const origin = current();
  const read = readOrder(rows, snapshot, origin, epoch + clock.now(), scope, cooldown);
  const observer = exposureWindow(clock, current, (id, elapsed) => {
    const at = epoch + elapsed;
    const last = scope.records.get(id);
    // Two surfaces may have opened before either one qualified.
    if (last === undefined || at - last >= cooldown) scope.records.set(id, at);
  });
  observer.reset(origin);
  let disposed = false;
  return {
    page(index) {
      if (disposed || current() !== origin) return null;
      const { visible, promoted } = read(index, origin);
      const targets = new Set(ids(promoted));
      return { visible, promoted, mount: id => observer.observe(id, targets.has(id)) };
    },
    dispose() { disposed = true; observer.dispose(); },
  };
}

function fixture(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 0 });
  const clock = {
    now: () => Date.now(),
    after(ms, fn) {
      const handle = setTimeout(fn, ms);
      return () => clearTimeout(handle);
    },
  };
  let active = { ...session, session: 1, order: 1, revision: 1,
    eligible: new Set([1, 10, 20]), visible: true, surface: 'recommended' };
  const ledger = exposureLedger(active);
  return {
    ledger, tick: ms => t.mock.timers.tick(ms),
    change: patch => { active = { ...active, ...patch }; },
    open: (epoch = now) => qualifiedOrder(pool(0.005),
      history([[10, epoch + clock.now()], [20, epoch + clock.now()]]),
      () => active, ledger, clock, epoch),
    show: (slot, ratio = 0.6) => slot.entries([{ time: clock.now(), area: 100, ratio, isIntersecting: true }]),
  };
}

test('R4.7: preload, natural position and brief scroll preserve the next opportunity', t => {
  const s = fixture(t);
  const order = s.open();
  const first = order.page(0);
  assert.deepEqual(ids(first.promoted), [10]);
  assert.deepEqual(ids(order.page(1).promoted), [20]);
  s.show(first.mount(1));
  const card = first.mount(10);
  s.show(card);
  s.tick(999);
  s.show(card, 0.59);
  s.tick(2000);
  assert.equal(s.ledger.records.size, 0);
  order.dispose();
  assert.deepEqual(ids(s.open().page(0).promoted), [10]);
});

test('R4.7: cooldown starts at confirmation, preserves frozen order and expires exactly at 24h', t => {
  const s = fixture(t);
  const order = s.open();
  const first = order.page(0);
  s.tick(5000);
  s.show(first.mount(10));
  s.tick(999);
  assert.equal(s.ledger.records.size, 0);
  s.tick(1);
  assert.deepEqual([...s.ledger.records], [[10, now + 6000]]);
  assert.deepEqual(order.page(0).visible, first.visible);
  order.dispose();
  assert.equal(order.page(0), null);
  s.change({ session: 2, order: 2 });
  const next = s.open();
  assert.deepEqual(ids(next.page(0).promoted), []);
  assert.ok(ids(next.page(1).visible).includes(10));
  assert.deepEqual(ids(next.page(1).promoted), [20]);
  s.tick(cooldown - 1);
  assert.deepEqual(ids(s.open().page(0).promoted), []);
  s.tick(1);
  assert.deepEqual(ids(s.open().page(0).promoted), [10]);
});

test('R4.7: stale orders, hidden tabs and revoked access never debit the ledger', t => {
  const s = fixture(t);
  for (const patch of [{ visible: false }, { order: 2 }, { revision: 2 }, { viewer: 'B' },
    { authorized: false }, { generation: 2 }, { eligible: new Set() }]) {
    s.change({ ...session, order: 1, revision: 1, visible: true, eligible: new Set([10]) });
    const order = s.open();
    s.show(order.page(0).mount(10));
    s.tick(999);
    s.change(patch);
    s.tick(1);
    assert.equal(order.page(0), null);
    assert.equal(s.ledger.records.size, 0);
    order.dispose();
  }
});

test('R4.7: concurrent simulated views do not extend the first confirmed interval', t => {
  const s = fixture(t);
  const a = s.open(), b = s.open();
  s.show(a.page(0).mount(10));
  s.tick(300);
  s.show(b.page(0).mount(10));
  s.tick(700);
  s.tick(300);
  assert.deepEqual([...s.ledger.records], [[10, now + 1000]]);
});
