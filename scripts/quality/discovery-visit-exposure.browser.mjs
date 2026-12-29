// R4.6 — headed Chrome, isolated synthetic content, no application or network.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { exposureWindow } from './discovery-visit-exposure.simulation.mjs';

const { chromium } = createRequire(import.meta.url)('playwright-core');
const context = await chromium.launchPersistentContext('', {
  channel: 'chrome', headless: false, viewport: { width: 1280, height: 800 },
});
try {
  const page = context.pages()[0];
  const cdp = await context.newCDPSession(page);
  // Playwright emulates focus. Restore native document visibility for tab tests.
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false });
  const opened = context.waitForEvent('page');
  await cdp.send('Target.createTarget', { url: 'about:blank', newWindow: false, background: true });
  const other = await opened;
  await page.bringToFront();
  await page.setContent(`<style>
    body { margin: 0; height: 400vh; }
    article { margin: 120vh auto 0; width: min(360px, 90vw); height: 400px; background: #ddd; }
  </style><article>Perfil de teste</article>`);
  await page.addScriptTag({ content: exposureWindow.toString() });
  await page.evaluate(() => {
    const card = document.querySelector('article');
    const clock = {
      now: () => performance.now(),
      after(ms, fn) {
        const timer = setTimeout(fn, ms);
        return () => clearTimeout(timer);
      },
    };
    const log = window.log = { events: [], ratio: -1, since: null, hidden: 0 };
    let state, observer;
    const model = window.exposureWindow(clock, () => state, (_, at) => {
      log.events.push({ order: state.order, duration: at - log.since, hidden: document.hidden });
    });
    function bind(order) {
      observer?.disconnect();
      log.ratio = -1;
      log.since = null;
      state = { viewer: 'A', session: 1, generation: 1, order, authorized: true,
        surface: 'recommended', visible: !document.hidden, eligible: new Set([1]) };
      model.reset(state);
      if (document.hidden) return;
      const origin = state;
      const slot = model.observe(1, true);
      observer = new IntersectionObserver(entries => {
        if (origin !== state) return;
        slot.entries(entries.map(entry => {
          log.ratio = entry.intersectionRatio;
          if (log.ratio < 0.6) log.since = null;
          else log.since ??= performance.now();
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
    window.reorder = () => bind(state.order + 1);
    window.showRatio = ratio => scrollTo(0, card.offsetTop - innerHeight + card.offsetHeight * ratio);
    bind(1);
  });
  page.setDefaultTimeout(7000);
  await page.waitForFunction(() => window.log.ratio === 0);
  await page.evaluate(() => window.showRatio(0.59));
  await page.waitForFunction(() => window.log.ratio > 0.58 && window.log.ratio < 0.6);
  await page.waitForTimeout(1100);
  assert.equal(await page.evaluate(() => window.log.events.length), 0);
  await page.evaluate(() => window.showRatio(1));
  await page.waitForFunction(() => window.log.ratio === 1);
  await page.evaluate(() => window.showRatio(0));
  await page.waitForFunction(() => window.log.ratio === 0);
  await page.waitForTimeout(1100);
  assert.equal(await page.evaluate(() => window.log.events.length), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.showRatio(0.6));
  await page.waitForFunction(() => window.log.ratio >= 0.6 && window.log.ratio < 0.61);
  await other.bringToFront();
  // Poll from Node because timers in the hidden renderer can be throttled.
  for (let i = 0; i < 40; i++) {
    if (await page.evaluate(() => document.hidden && window.log.hidden > 0)) break;
    await other.waitForTimeout(100);
  }
  assert.deepEqual(await page.evaluate(() => [document.hidden, window.log.hidden > 0]), [true, true]);
  await other.waitForTimeout(1200);
  await page.bringToFront();
  await page.waitForFunction(() => !document.hidden && window.log.ratio >= 0.6);
  assert.equal(await page.evaluate(() => window.log.events.length), 0);
  await page.evaluate(() => window.reorder());
  await page.waitForFunction(() => window.log.events.length > 0);
  const result = await page.evaluate(() => window.log.events);
  assert.equal(result.length, 1);
  assert.equal(result[0].order, 2);
  assert.equal(result[0].hidden, false);
  assert.ok(result[0].duration >= 999, JSON.stringify(result));
  console.log('[SCORING-R4.6] OBSERVE_ONLY', context.browser()?.version(), result);
} finally {
  await context.close();
}
