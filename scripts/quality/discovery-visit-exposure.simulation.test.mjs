import test from 'node:test';
import assert from 'node:assert/strict';
import { exposureWindow } from './discovery-visit-exposure.simulation.mjs';

function setup(overrides = {}) {
  let at = 0;
  const timers = new Map();
  const events = [];
  const clock = {
    now: () => at,
    after(delay, callback) {
      timers.set(callback, at + delay);
      return () => timers.delete(callback);
    },
  };
  let state = { viewer: 'A', session: 1, generation: 1, order: 1, visible: true,
    authorized: true, eligible: new Set([1, 2]), surface: 'recommended', ...overrides };
  const window = exposureWindow(clock, () => state, (id, time) => events.push([id, time]));
  window.reset(state);
  return {
    ...window, events, timers,
    change(patch, notify = true) {
      state = { ...state, ...patch };
      if (notify) window.reset(state);
    },
    tick(ms) {
      const end = at + ms;
      while (timers.size) {
        const [callback, due] = [...timers].sort((a, b) => a[1] - b[1])[0];
        if (due > end) break;
        at = due;
        timers.delete(callback);
        callback();
      }
      at = end;
    },
    entry: (ratio = 0.6, time = at) => ({ ratio, time, area: 100, isIntersecting: true }),
  };
}

test('no observer, preload, zero area, offscreen and 59% never qualify', () => {
  const s = setup();
  const card = s.observe(1, true);
  s.tick(2000);
  for (const entry of [s.entry(0.59), { ...s.entry(), area: 0 },
    { ...s.entry(), isIntersecting: false }, s.entry(NaN), s.entry('1')]) {
    card.entries([{ ...entry, time: s.entry().time }]);
    s.tick(2000);
  }
  assert.equal(s.events.length, 0);
});

test('60% for 1000 continuous ms, one confirmation even after remount', () => {
  const s = setup();
  const card = s.observe(1, true);
  card.entries([s.entry()]);
  s.tick(999);
  assert.deepEqual(s.events, []);
  card.entries([s.entry(1)]);
  s.tick(1);
  s.observe(1, true).entries([s.entry()]);
  s.change({ visible: false });
  s.change({ visible: true });
  s.observe(1, true).entries([s.entry()]);
  s.tick(2000);
  assert.deepEqual(s.events, [[1, 1000]]);
});

test('batch order, interrupted dwell and cancelled callback', () => {
  const s = setup();
  const card = s.observe(1, true);
  s.tick(200);
  card.entries([s.entry(0.4, 150), s.entry(1, 100)]);
  assert.equal(s.timers.size, 0);
  card.entries([s.entry()]);
  const [late] = s.timers.keys();
  s.tick(900);
  card.entries([s.entry(0.1), s.entry()]);
  late();
  s.tick(999);
  assert.deepEqual(s.events, []);
  s.tick(1);
  assert.deepEqual(s.events, [[1, 2100]]);
});

test('hidden tab cancels dwell and requires fresh geometry on return', () => {
  const s = setup();
  const old = s.observe(1, true);
  old.entries([s.entry()]);
  s.tick(999);
  s.change({ visible: false });
  assert.equal(s.timers.size, 0);
  s.tick(3000);
  s.change({ visible: true });
  old.entries([s.entry()]);
  const fresh = s.observe(1, true);
  fresh.entries([s.entry(1, 500)]);
  s.tick(1000);
  assert.deepEqual(s.events, []);
  fresh.entries([s.entry()]);
  s.tick(1000);
  assert.deepEqual(s.events, [[1, 5999]]);
});

test('revocation before notification fences pending timers even for the same UID', () => {
  for (const patch of [{ session: 2 }, { viewer: 'B' }, { authorized: false },
    { generation: 2 }, { order: 2 }, { eligible: new Set() }, { visible: false }]) {
    const s = setup();
    s.observe(1, true).entries([s.entry()]);
    s.tick(999);
    s.change(patch, false);
    s.tick(1);
    assert.deepEqual(s.events, []);
  }
});

test('ordinary position, other surfaces and excluded candidates consume nothing', () => {
  for (const patch of [null, { surface: 'visited' }, { surface: 'search' },
    { authorized: false }, { eligible: new Set() }]) {
    const s = setup(patch ?? {});
    s.observe(1, patch !== null).entries([s.entry()]);
    assert.equal(s.timers.size, 0);
  }
});

test('independent cards, replacement, teardown and late delivery', () => {
  const s = setup();
  s.observe(1, true).entries([s.entry()]);
  s.observe(2, true).entries([s.entry()]);
  s.tick(500);
  s.observe(1, true).entries([s.entry()]);
  s.tick(500);
  assert.deepEqual(s.events, [[2, 1000]]);
  const [late] = s.timers.keys();
  s.dispose();
  late();
  assert.equal(s.timers.size, 0);
  assert.deepEqual(s.events, [[2, 1000]]);
});
