// Generate a Playwright CLI callback using the same dwell model as R4.6.
import { exposureWindow } from './discovery-visit-exposure.simulation.mjs';

async function exercise(page) {
  // R4.16: compare the same synthetic target in one browser context.
  const url = page.url();
  async function measure(tab, probe = null) {
    await tab.bringToFront();
    await tab.waitForSelector('app-user-card.public-profiles__item');
    const visited = tab.getByRole('button', { name: 'Ver perfis visitados recentemente' });
    const recommended = await tab.getByRole('button', { name: 'Ver perfis selecionados para você' }).elementHandle();
    return visited.evaluate(async (button, { back, probe }) => {
      const createWindow = MODEL_FACTORY;
      const cards = document.querySelectorAll('app-user-card.public-profiles__item');
      if (cards.length !== 6) throw new Error('Expected six synthetic Angular cards');
      let card = cards[0];
      const spacer = document.createElement('div');
      spacer.style.height = '160vh';
      card.parentElement.after(spacer);
      const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
      const until = async (predicate, reason) => {
        for (let i = 0; i < 100; i++) {
          if (predicate()) return;
          await delay(40);
        }
        throw new Error(reason + ' ' + JSON.stringify(stats));
      };
      const stats = { width: innerWidth, mounts: 0, stops: 0, ratio: -1, confirmations: 0, attempts: 0 };
      let context, observer, confirm, wrongHost = false;
      const clock = {
        now: () => performance.now(),
        after(ms, callback) {
          const handle = setTimeout(callback, ms);
          return () => clearTimeout(handle);
        },
      };
      const model = createWindow(clock, () => context, () => { stats.attempts++; if (confirm()) stats.confirmations++; });
      function mount(event) {
        stats.mounts++;
        confirm = event.detail;
        if (event.target !== card) { wrongHost = true; return; }
        context = { viewer: 'fixture', session: 1, order: stats.mounts, generation: 1,
          visible: !document.hidden, authorized: true, surface: 'recommended', eligible: new Set([1]) };
        model.reset(context);
        const slot = model.observe(1, true);
        stats.ratio = -1;
        observer = new IntersectionObserver(batch => {
          slot.entries(batch.map(entry => {
            stats.ratio = entry.intersectionRatio;
            return { time: entry.time, ratio: stats.ratio, isIntersecting: entry.isIntersecting,
              area: entry.boundingClientRect.width * entry.boundingClientRect.height };
          }));
        }, { threshold: [0, 0.6, 1] });
        observer.observe(card);
      }
      function stop() {
        stats.stops++;
        observer?.disconnect();
        context = null;
        model.reset(null);
      }
      const initial = { viewer: 'fixture', session: 1, generation: 1, blocked: false, authorized: true };
      const publish = detail => document.dispatchEvent(new CustomEvent('discovery-test-scope', { detail }));
      const enable = active => publish(active ? initial : null);
      const center = node => node.scrollIntoView({ block: 'center', behavior: 'instant' });
      document.addEventListener('discovery-test-mount', mount);
      document.addEventListener('discovery-test-stop', stop);
      try {
        center(card);
        enable(true);
        await until(() => stats.ratio >= 0.6, 'Missing Angular card exposure');
        if (probe) {
          await until(() => stats.attempts === 1, 'Missing dwell in continuity probe');
          enable(false);
          if (wrongHost || stats.mounts !== 1 || stats.stops !== 1 ||
              stats.width !== probe.width || document.hidden)
            throw new Error('Invalid continuity probe ' + JSON.stringify(stats));
          return stats.confirmations;
        }
        center(spacer);
        await until(() => stats.ratio < 0.6, 'Scroll did not interrupt exposure');
        await delay(1100);
        if (stats.confirmations) throw new Error('Brief scroll consumed exposure');
        center(card);
        await until(() => stats.ratio >= 0.6, 'Card did not reappear');
        enable(false);
        await delay(1100);
        if (stats.stops !== 1 || stats.confirmations) throw new Error('Revocation failed');
        enable(true);
        await until(() => stats.confirmations === 1, 'Dwell did not qualify');
        if (confirm()) throw new Error('Duplicate confirmation accepted');
        enable(false);
        if (wrongHost || stats.mounts !== 2 || stats.stops !== 2 || stats.confirmations !== 1)
          throw new Error('Unexpected Angular subscription lifecycle ' + JSON.stringify(stats));
        // Switch the Angular filter to destroy the host, then measure a fresh
        // dwell on the replacement. The list provider must retain the deadline.
        const original = card;
        button.click();
        await until(() => !original.isConnected, 'Original host retained');
        back.click();
        const list = () => document.querySelectorAll('app-user-card.public-profiles__item');
        await until(() => list().length === 6, 'Recommended cards did not return');
        card = list()[0];
        if (card === original) throw new Error('Expected a new host');
        center(card);
        enable(true);
        await until(() => stats.attempts === 2, 'Replacement did not complete dwell');
        enable(false);
        if (stats.confirmations !== 1 || stats.stops !== 3 || wrongHost)
          throw new Error('Duplicate exposure after remount ' + JSON.stringify(stats));
        const cases = [];
        async function interrupt(name, invalidate) {
          center(card);
          const before = stats.mounts;
          enable(true);
          await until(() => stats.mounts === before + 1 && stats.ratio >= 0.6, 'Missing mount ' + name);
          await delay(120);
          const late = confirm;
          invalidate();
          await until(() => stats.stops === stats.mounts, 'Missing teardown ' + name);
          if (stats.mounts !== before + 1 || wrongHost) throw new Error('Unexpected remount ' + name);
          if (late()) throw new Error('Stale confirmation accepted ' + name);
          cases.push(name);
        }
        for (const [name, patch] of [
          ['account', { viewer: 'other' }], ['logout', { viewer: null }],
          ['same-user', { session: 2 }], ['block', { blocked: true }],
          ['clear', { generation: 2 }], ['revoke', { authorized: false }],
        ]) {
          await interrupt(name, () => publish({ ...initial, ...patch }));
          await delay(1000);
          if (stats.confirmations !== 1) throw new Error('Late exposure ' + name);
        }
        // Navigate within the same component. The router must cancel even if
        // Angular reuses the host and the subscription would otherwise survive.
        await interrupt('route', () => {
          const address = new URL(location.href);
          // A reload between widths preserves the last query. Always navigate
          // to a different URL or Angular can skip navigation altogether.
          const prior = address.searchParams.get('exposureTest');
          address.searchParams.set('exposureTest', prior === 'first' ? 'second' : 'first');
          history.pushState({}, '', address);
          history.pushState({}, '', location.href + '&step=2');
          history.back();
        });
        await delay(1100);
        if (!card.isConnected || stats.confirmations !== 1) throw new Error('Stale route exposure');
        await interrupt('visited', () => {
          button.click();
        });
        await until(() => !card.isConnected, 'Promoted card retained in Visitados');
        await delay(1100);
        if (stats.confirmations !== 1 || stats.mounts !== stats.stops)
          throw new Error('Late exposure after navigation ' + JSON.stringify(stats));
        return { ...stats, cases, lateConfirmations: stats.confirmations - 1 };
      } finally {
        enable(false);
        observer?.disconnect();
        model.dispose();
        document.removeEventListener('discovery-test-mount', mount);
        document.removeEventListener('discovery-test-stop', stop);
        spacer.remove();
      }
    }, { back: recommended, probe });
  }

  const metrics = await measure(page);
  const probe = { width: metrics.width };
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await page.reload();
  const first = await measure(page, probe);
  const second = await page.context().newPage();
  let otherTab, originalTab;
  try {
    await second.setViewportSize(viewport);
    await second.goto(url, { waitUntil: 'domcontentloaded' });
    otherTab = await measure(second, probe);
    originalTab = await measure(page, probe);
  } finally {
    await second.close();
    await page.bringToFront();
  }
  await page.reload();
  const reloaded = await measure(page, probe);
  const continuity = { first, otherTab, originalTab, reloaded };
  // A second acceptance in another document is a measured gap, not a
  // requirement. Future cross-document protection may change either count.
  if (first !== 1 || originalTab !== 0 || ![otherTab, reloaded].every(n => n === 0 || n === 1))
    throw new Error('Invalid continuity control ' + JSON.stringify(continuity));
  return { assessment: 'SCORING-R4.16', continuity, remount: 'SCORING-R4.15', marker: 'SCORING-R4.10', isolation: 'SCORING-R4.11', authority: 'SCORING-R4.14', ...metrics };
}

process.stdout.write(exercise.toString().replace('async function exercise(page) {', 'async (page) => {')
  .replace('MODEL_FACTORY', exposureWindow.toString()));
