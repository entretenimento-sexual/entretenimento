// Generate a Playwright CLI callback using the same dwell model as R4.6.
import { exposureWindow } from './discovery-visit-exposure.simulation.mjs';

async function exercise(page) {
  await page.waitForSelector('app-user-card.public-profiles__item');
  const metrics = await page.evaluate(async () => {
    const createWindow = MODEL_FACTORY;
    const cards = document.querySelectorAll('app-user-card.public-profiles__item');
    if (cards.length !== 6) throw new Error('Expected six synthetic Angular cards');
    const card = cards[0];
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
    const stats = { width: innerWidth, mounts: 0, stops: 0, ratio: -1, confirmations: 0 };
    let context, observer, wrongHost = false;
    const clock = {
      now: () => performance.now(),
      after(ms, callback) {
        const handle = setTimeout(callback, ms);
        return () => clearTimeout(handle);
      },
    };
    const model = createWindow(clock, () => context, () => stats.confirmations++);
    function mount(event) {
      stats.mounts++;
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
    const enable = detail => document.dispatchEvent(new CustomEvent('discovery-test-scope', { detail }));
    const center = node => node.scrollIntoView({ block: 'center', behavior: 'instant' });
    document.addEventListener('discovery-test-mount', mount);
    document.addEventListener('discovery-test-stop', stop);
    try {
      center(card);
      enable(true);
      await until(() => stats.ratio >= 0.6, 'Missing Angular card exposure');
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
      enable(false);
      if (wrongHost || stats.mounts !== 2 || stats.stops !== 2 || stats.confirmations !== 1)
        throw new Error('Unexpected Angular subscription lifecycle ' + JSON.stringify(stats));
      return stats;
    } finally {
      enable(false);
      observer?.disconnect();
      model.dispose();
      document.removeEventListener('discovery-test-mount', mount);
      document.removeEventListener('discovery-test-stop', stop);
      spacer.remove();
    }
  });
  return { marker: 'SCORING-R4.10', ...metrics };
}

process.stdout.write(exercise.toString().replace('async function exercise(page) {', 'async (page) => {')
  .replace('MODEL_FACTORY', exposureWindow.toString()));
