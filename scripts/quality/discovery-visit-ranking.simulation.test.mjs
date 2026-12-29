// SCORING-R4.1 OBSERVE_ONLY. Synthetic ordinary candidates in suggested order.
// No application imports, user data, persistence or changes to production ranking.
import assert from 'node:assert/strict';
import test from 'node:test';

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

test('paired first-page exposure across score densities and fixed snapshots', () => {
  let seed = 42;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const samples = Array.from({ length: 100 }, () => {
    const targets = new Set();
    while (targets.size < 12) targets.add(Math.floor(random() * 60));
    return [...targets];
  });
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
