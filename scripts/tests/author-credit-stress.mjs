// R1.6.10. Run each synthetic audience in a fresh Node process with --expose-gc.
// stdout carries one JSON result for the emulator harness. No Firebase client.
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import {
  incrementalCredit, now, owner, responseEvidence, thread,
} from '../../functions/lib/scoring/profile/author-evidence.test.js';

const [scenario, countText] = process.argv.slice(2);
const count = Number(countText);
assert.ok(['balanced', 'two-groups', 'skewed'].includes(scenario));
assert.ok([2048, 4096, 16384].includes(count));
const state = incrementalCredit();
const round = value => Math.round(value * 1000) / 1000;
const heap = () => process.memoryUsage().heapUsed;

function add(index) {
  const uid = 'peer' + index;
  const pair = Math.floor(index / 2);
  const votes = new Map();
  if (scenario === 'two-groups') {
    const video = index % 8 === 0;
    votes.set(video ? 'video/a' : 'photo/a', video ? 4 : 5);
  } else {
    // Mirrored pairs keep the same rating distribution across media.
    // In the skewed case the same notes usually go to photos.
    let seed = Math.imul(pair + 1, 2654435761) >>> 0;
    for (let j = 0; j <= pair % 8; j++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const video = scenario === 'balanced' ? (seed >>> 31) !== index % 2 : seed % 23 === 0;
      votes.set((video ? 'video/' : 'photo/') + j, [1, 2, 3, 4, 4, 5, 5, 5][(seed >>> 16) % 8]);
    }
  }
  const events = scenario !== 'two-groups' && pair % 13 === 0
    ? [] : responseEvidence(thread('comment', uid, 'group' + index), owner, now);
  state.replace(uid, votes, events);
}

global.gc();
const initial = heap();
const started = performance.now();
for (let i = 0; i < count; i++) add(i);
const buildMs = round(performance.now() - started);
global.gc();
const loaded = heap();
const { summary } = state.snapshot('extra');
const metrics = {
  scenario, count, buildMs, groups: summary.shared.length,
  overlaps: summary.shared.reduce((n, row) => n + row.count, 0),
  summaryBytes: Buffer.byteLength(JSON.stringify(summary)),
  retainedKiB: Math.round((loaded - initial) / 1024),
};
assert.ok(metrics.overlaps > 1000);
assert.ok(metrics.groups >= (scenario === 'two-groups' ? 2 : 10));

// Instrument only this experiment. Never return a partial estimate on exhaustion.
const exhausted = new Error('R1.6.11 benchmark budget reached');
let peak = loaded;
let transitions = 0;
let states = 0;
function probe(steps, live) {
  transitions = Math.max(transitions, steps);
  states = Math.max(states, live);
  peak = Math.max(peak, heap());
  if (steps >= 4000000 || live >= 50000) throw exhausted;
}

const begin = performance.now();
let seed;
const score = state.score(probe);
metrics.firstMs = round(performance.now() - begin);
peak = Math.max(peak, heap());
assert.ok(score > 0 && score <= 2.52);
if (scenario === 'skewed' || scenario === 'two-groups') {
  // Mirror the reservations without changing any participation counts.
  const swap = row => ({ ...row, photo: row.video, video: row.photo });
  const mirror = { ...swap(summary), shared: summary.shared.map(swap) };
  const reversed = incrementalCredit({ summary: mirror, uid: 'extra' });
  assert.equal(reversed.score(probe), score);
  assert.equal(score, scenario === 'two-groups' ? 2.48 : count === 4096 ? 2.498 : 2.515);
  metrics.mirrored = true;
}
const durations = [];
const extra = new Map([['photo/a', 5]]);
let changed;
for (let i = 0; i < 24; i++) {
  const start = performance.now();
  const copy = incrementalCredit({ summary, uid: 'extra' });
  copy.replace('extra', extra, []);
  const updated = copy.score(i === 0 ? probe : undefined);
  const elapsed = performance.now() - start;
  if (i >= 3) durations.push(elapsed);
  assert.ok(updated >= score);
  changed ??= updated;
  assert.equal(updated, changed);
  peak = Math.max(peak, heap());
}
durations.sort((a, b) => a - b);
metrics.updateP50Ms = round(durations[10]);
metrics.updateP95Ms = round(durations[19]);
metrics.score = score;
metrics.status = 'complete';
if (scenario === 'balanced' && count === 16384) seed = { summary, changed };
Object.assign(metrics, {
  transitions, states, sampledHeapGrowthKiB: Math.round((peak - loaded) / 1024),
  processMaxRssKiB: process.resourceUsage().maxRSS,
});
console.log(JSON.stringify({ metrics, seed }));
