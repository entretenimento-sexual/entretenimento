// Synthetic controls only. Match the real Angular grid's intersecting slots
// against the offline permutation without rendering or logging any profile IDs.
import assert from 'node:assert/strict';
import { simulateExploreDiversity } from './discovery-explore-diversity.simulation.mjs';

const sample = Object.freeze(['a', 'b', 'c', 'd', 'e', 'f']);
const baseline = sample.map((_, index) => index);
const permutation = simulateExploreDiversity(sample, sample, new Map([['c', 90], ['d', 88]]))
  .map(id => sample.indexOf(id));
assert.deepEqual(permutation, [0, 1, 3, 2, 4, 5]);

let cases = 0;
let swaps = 0;
for (const size of [0, 1, 2, 3, 4, 5, 6, 12, 24, 60]) {
  const ids = Object.freeze(Array.from({ length: size }, (_, i) => String(i)));
  for (const gap of [0, 0.5, 1, 1.99, 2, 2.01, 3, 10]) {
    const scores = new Map(ids.map((id, i) => [id, i < 3 ? 92 - i : 90 - gap - (i - 3)]));
    for (const same of [true, false]) {
      const reference = same ? ids : ['outside', ...ids.slice(0, 2)];
      const result = simulateExploreDiversity(ids, reference, scores);
      const expected = [...ids];
      if (same && size >= 4 && gap <= 2) {
        [expected[2], expected[3]] = [expected[3], expected[2]];
        swaps++;
      }
      assert.deepEqual(result, expected);
      assert.deepEqual(simulateExploreDiversity(result, reference, scores), result);
      cases++;
    }
  }
}

async function measure(page) {
  const original = ORIGINAL;
  const reordered = REORDERED;
  const screens = [];
  for (const [width, height] of [[360, 800], [390, 844], [768, 1024], [1024, 768], [1440, 1000]]) {
    await page.setViewportSize({ width, height });
    const cards = page.locator('app-user-card.public-profiles__item');
    await cards.nth(5).waitFor({ state: 'visible' });
    const read = target => cards.evaluateAll(async (elements, index) => {
      if (elements.length !== 6) throw new Error('Expected six synthetic cards');
      await document.fonts.ready;
      if (index >= 0) {
        elements[index].scrollIntoView({ block: 'center', behavior: 'instant' });
      } else for (let node = elements[0].parentElement; node; node = node.parentElement) {
        if (node.scrollTop) node.scrollTop = 0;
      }
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return new Promise((resolve, reject) => {
        const ratios = new Map();
        const timer = setTimeout(() => {
          observer.disconnect();
          reject(new Error('Missing card intersection evidence'));
        }, 5000);
        const observer = new IntersectionObserver(entries => {
          for (const entry of entries) ratios.set(entry.target, entry.intersectionRatio);
          if (ratios.size !== elements.length) return;
          clearTimeout(timer);
          observer.disconnect();
          resolve(elements.map(element => ratios.get(element)));
        }, { threshold: [0, 0.5, 1] });
        elements.forEach(element => observer.observe(element));
      });
    }, target);
    const fractions = await read(-1);
    const impact = threshold => {
      const visible = original.filter(i => fractions[i] > 0 && fractions[i] >= threshold);
      return {
        count: visible.length,
        moved: visible.filter(i => reordered[i] !== i).length,
        added: visible.filter(i => !visible.includes(reordered[i])).length,
      };
    };
    // Equal scroll paths on initially identical lists isolate the swap.
    const seen = new Set();
    const trail = [];
    for (const target of [-1, ...original]) {
      const ratios = target < 0 ? fractions : await read(target);
      const slots = original.filter(i => ratios[i] >= 0.5);
      for (const i of slots) seen.add(i);
      trail.push({
        windowAdded: slots.filter(i => !slots.includes(reordered[i])).length,
        reached: seen.size,
        cumulativeAdded: [...seen].filter(i => !seen.has(reordered[i])).length,
      });
    }
    if (seen.size !== original.length || trail.at(-1).cumulativeAdded !== 0) {
      throw new Error('Incomplete six-card scroll evidence');
    }
    await read(-1);
    screens.push({ width, height, any: impact(0), half: impact(0.5), trail });
  }
  return { assessment: 'explore-diversity', cases: CASES, swaps: SWAPS, screens };
}

process.stdout.write(measure.toString().replace('async function measure(page)', 'async (page) =>')
  .replace('ORIGINAL', JSON.stringify(baseline)).replace('REORDERED', JSON.stringify(permutation))
  .replace('CASES', String(cases)).replace('SWAPS', String(swaps)));
