// R4.6 — headed Chrome, isolated synthetic content, no application or network.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { visitSimulation } from './discovery-visit-ranking.simulation.mjs';
import { exposureWindow } from './discovery-visit-exposure.simulation.mjs';

// Native Chrome pipe avoids the persistent focus override of automation drivers.
// No debugging port, existing browser profile or user pages.
const dir = await mkdtemp(join(tmpdir(), 'exposure-'));
const chrome = spawn('google-chrome', ['--user-data-dir=' + dir, '--remote-debugging-pipe',
  '--no-first-run', '--no-default-browser-check', '--disable-background-networking', 'about:blank'],
  { stdio: ['ignore', 'ignore', 'inherit', 'pipe', 'pipe'] });
const exited = once(chrome, 'exit');
const pending = new Map();
let seq = 0, buffer = '';
chrome.stdio[4].setEncoding('utf8').on('data', chunk => {
  const parts = (buffer + chunk).split('\0');
  buffer = parts.pop();
  for (const part of parts) {
    const msg = JSON.parse(part);
    pending.get(msg.id)?.(msg);
  }
});
function send(method, params = {}, sessionId) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    // R4.17: allow cold startup only, preserving all scenario deadlines.
    const limit = method === 'Browser.getVersion' ? 45000 : 10000;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(method + ' timed out after ' + limit + 'ms'));
    }, limit);
    pending.set(id, msg => {
      pending.delete(id);
      clearTimeout(timer);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    });
    chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
  });
}
try {
  const version = (await send('Browser.getVersion')).product;
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const command = (method, params) => send(method, params, sessionId);
  async function evaluate(fn) {
    const expression = typeof fn === 'string' ? fn : '(' + fn.toString() + ')()';
    const result = await command('Runtime.evaluate', { expression, returnByValue: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  }
  async function waitFor(fn) {
    for (let i = 0; i < 100; i++) {
      if (await evaluate(fn)) return;
      await sleep(50);
    }
    throw new Error(fn.toString() + JSON.stringify(await evaluate(() => window.log)));
  }
  const resize = (width, height) => command('Emulation.setDeviceMetricsOverride',
    { width, height, mobile: false, deviceScaleFactor: 1 });
  const front = () => send('Target.activateTarget', { targetId });
  await front();
  await resize(1280, 800);
  const html = `<style>
    body { margin: 0; height: 400vh; }
    article { margin: 120vh auto 0; width: min(360px, 90vw); height: 400px; background: #ddd; }
  </style><article>Perfil de teste</article>`;
  await evaluate('document.open();document.write(' + JSON.stringify(html) + ');document.close();');
  await evaluate(exposureWindow.toString());
  await evaluate(visitSimulation.toString());
  await evaluate(() => {
    const card = document.querySelector('article');
    const clock = {
      // Keep the same fractional time base as IntersectionObserverEntry.time.
      // Rounding down can incorrectly classify a fresh entry as future data.
      now: () => performance.now(),
      after(ms, fn) {
        const timer = setTimeout(fn, ms);
        return () => clearTimeout(timer);
      },
    };
    const log = window.log = { events: [], ratio: -1, since: null, hidden: 0 };
    let state, observer, model;
    const { pool, history, exposureLedger, qualifiedOrder, session, now, cooldown, ids } =
      window.visitSimulation(window.exposureWindow);
    const ledger = exposureLedger(session);
    const rows = pool(0.005);
    const target = 10;
    const snapshot = history([[target, now]]);
    function confirmed(_, at) {
      log.events.push({ order: state.order, duration: at - log.since, hidden: document.hidden });
    }
    function bind(order) {
      observer?.disconnect();
      model?.dispose();
      log.ratio = -1;
      log.since = null;
      state = { viewer: 'A', session: 1, generation: 1, order, authorized: true,
        surface: 'recommended', visible: !document.hidden, eligible: new Set([target]) };
      model = qualifiedOrder(rows, snapshot, () => state, ledger, clock, now, confirmed);
      if (document.hidden) return;
      const origin = state;
      const first = model.page(0);
      if (ids(first.visible)[8] !== target) throw new Error('Missing initial promotion');
      const slot = first.mount(target);
      observer = new IntersectionObserver(entries => {
        if (origin !== state) return;
        slot.entries(entries.map(entry => {
          log.ratio = entry.intersectionRatio;
          if (log.ratio < 0.6) log.since = null;
          else log.since ??= clock.now();
          return { time: entry.time, ratio: log.ratio, isIntersecting: entry.isIntersecting,
            area: entry.boundingClientRect.width * entry.boundingClientRect.height };
        }));
      }, { threshold: [0, 0.59, 0.6, 1] });
      observer.observe(card);
    }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) log.hidden++;
      bind(state.order);
    });
    window.cycle = () => {
      const at = ledger.records.get(target);
      if (!Number.isFinite(at)) throw new Error('Missing confirmed exposure');
      const frozen = ids(model.page(0).visible).indexOf(target) + 1;
      observer.disconnect();
      model.dispose();
      function position(elapsed, fresh) {
        const instant = at + elapsed;
        const next = { ...state, order: state.order + 1 };
        const visits = fresh ? history([[target, instant]]) : snapshot;
        const view = qualifiedOrder(rows, visits, () => next, ledger, { ...clock, now: () => 0 }, instant);
        const all = Array.from({ length: 6 }, (_, i) => ids(view.page(i).visible)).flat();
        view.dispose();
        if (all.length !== 60 || new Set(all).size !== 60) throw new Error('Unstable pagination');
        return all.indexOf(target) + 1;
      }
      return { frozen, next: position(0, false), before: position(cooldown - 1, true),
        expired: position(cooldown, false), fresh: position(cooldown, true) };
    };
    window.reorder = () => bind(state.order + 1);
    window.showRatio = ratio => scrollTo(0, card.offsetTop - innerHeight + card.offsetHeight * ratio);
    bind(1);
  });
  await waitFor(() => window.log.ratio === 0);
  await evaluate(() => window.showRatio(0.59));
  await waitFor(() => window.log.ratio > 0.58 && window.log.ratio < 0.6);
  await sleep(1100);
  assert.equal(await evaluate(() => window.log.events.length), 0);
  await evaluate(() => window.showRatio(1));
  await waitFor(() => window.log.ratio === 1);
  await evaluate(() => window.showRatio(0));
  await waitFor(() => window.log.ratio === 0);
  await sleep(1100);
  assert.equal(await evaluate(() => window.log.events.length), 0);
  await resize(390, 844);
  await evaluate(() => window.showRatio(0.6));
  await waitFor(() => window.log.ratio >= 0.6 && window.log.ratio < 0.61);
  const other = await send('Target.createTarget', { url: 'about:blank', newWindow: false });
  await send('Target.activateTarget', { targetId: other.targetId });
  // Poll from Node because timers in the hidden renderer can be throttled.
  for (let i = 0; i < 40; i++) {
    if (await evaluate(() => document.hidden && window.log.hidden > 0)) break;
    await sleep(100);
  }
  assert.deepEqual(await evaluate(() => [document.hidden, window.log.hidden > 0]), [true, true]);
  await sleep(1200);
  await front();
  await waitFor(() => !document.hidden && window.log.ratio >= 0.6);
  assert.equal(await evaluate(() => window.log.events.length), 0);
  await evaluate(() => window.reorder());
  await waitFor(() => window.log.events.length > 0);
  const result = await evaluate(() => window.log.events);
  assert.equal(result.length, 1);
  assert.equal(result[0].order, 2);
  assert.equal(result[0].hidden, false);
  assert.ok(result[0].duration >= 999, JSON.stringify(result));
  const cycle = await evaluate(() => window.cycle());
  assert.deepEqual(cycle, { frozen: 9, next: 11, before: 11, expired: 11, fresh: 9 });
  console.log('[SCORING-R4.8] OBSERVE_ONLY', JSON.stringify(cycle));
  console.log('[SCORING-R4.6] OBSERVE_ONLY', version, result);
} finally {
  // Wait for profile writes on graceful shutdown before removing the fixture.
  if (chrome.exitCode === null && !chrome.signalCode) {
    const fallback = setTimeout(() => chrome.kill(), 5000);
    try {
      await Promise.race([send('Browser.close').then(() => exited), exited]);
    } finally {
      clearTimeout(fallback);
    }
  }
  await exited;
  await rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
}
