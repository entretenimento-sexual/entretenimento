import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const { parse } = createRequire(import.meta.url)('postcss');

export function glyphClasses(css) {
  const names = new Set();
  parse(css).walkRules(rule => {
    if (rule.parent.type !== 'root' || rule.nodes?.length !== 1) return;
    const d = rule.nodes[0];
    if (d.type !== 'decl' || !['--fa', '--fa-content'].includes(d.prop) || !/^(['"])\\[0-9a-f]{1,6}\1$/i.test(d.value.trim()) || d.important) return;
    const selectors = rule.selectors.map(s => s.trim());
    if (!selectors.every(s => /^\.fa-[a-z0-9-]+$/.test(s))) return;
    for (const selector of selectors) names.add(selector.slice(1));
  });
  return names;
}

export function removedLiteralReferences(source, removed) {
  return [...new Set([...source.matchAll(/[\w-]+/g)].map(m => m[0]).filter(token => removed.has(token)))].sort();
}

function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(file) : entry.isFile() && /\.(?:js|html)$/i.test(entry.name) ? [file] : [];
  });
}

function stylesLocation(root, stats) {
  const names = Object.keys(stats.outputs ?? {}).filter(name => /(?:^|[/\\])styles(?:-[\w]+)?\.css$/.test(name));
  assert.equal(names.length, 1, 'Expected unique global stylesheet');
  const basename = path.basename(names[0].replaceAll('\\', '/'));
  const matches = [path.join(root, 'browser', basename), path.join(root, basename)].filter(existsSync);
  assert.equal(matches.length, 1, 'Expected unique compiled stylesheet on disk');
  return { directory: path.dirname(matches[0]), basename };
}

async function snapshot(browser, location, icons) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  const origin = 'http://127.0.0.1:41719';
  const failed = [];
  try {
    // Only synthetic documents and build files are exposed; no real app,
    // credentials, Firebase traffic, CDN or other external network.
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/') return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><html><head><link rel="stylesheet" href="/' + location.basename + '"></head><body></body></html>',
      });
      const filename = path.resolve(location.directory, '.' + decodeURIComponent(url.pathname));
      const ext = path.extname(filename).toLowerCase();
      const mime = { '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf' }[ext];
      if (!filename.startsWith(location.directory + path.sep) || !mime || !existsSync(filename)) {
        if (mime) failed.push(url.pathname);
        return route.abort();
      }
      return route.fulfill({ path: filename, contentType: mime });
    });
    await page.goto(origin + '/', { waitUntil: 'load' });
    const result = await page.evaluate(async items => {
      const elements = items.map(({ family, name }) => {
        const el = document.createElement('i');
        el.className = family + ' ' + name;
        document.body.append(el);
        return el;
      });
      // Trigger style/layout before waiting for local fonts.
      for (const el of elements) void el.offsetWidth;
      await document.fonts.ready;
      return elements.map(el => {
        const own = getComputedStyle(el);
        const before = getComputedStyle(el, '::before');
        return {
          fa: own.getPropertyValue('--fa').trim(),
          faContent: own.getPropertyValue('--fa-content').trim(),
          before: before.content,
          fontFamily: before.fontFamily,
          fontWeight: before.fontWeight,
        };
      });
    }, icons);
    assert.deepEqual(failed, [], 'Local font or stylesheet resource missing');
    assert.ok(result.some(x => x.fa || x.faContent), 'Fixture did not exercise glyph mappings');
    assert.ok(result.some(x => x.before !== 'none' && x.before !== 'normal' && x.before !== '""'), 'Fixture did not exercise rendered glyphs');
    return result;
  } finally {
    await context.close();
  }
}

export async function verifyGlyphCandidate({ baselineRoot, candidateRoot, baselineStats, candidateStats, catalogs, playwrightPath }) {
  assert.ok(playwrightPath, 'Isolated Playwright path required');
  const original = new Set(catalogs.flatMap(c => [...c.original]));
  const retained = new Set(catalogs.flatMap(c => [...c.retained]));
  const removed = new Set([...original].filter(name => !retained.has(name)));
  assert.ok(removed.size > 0, 'No glyph classes removed');
  const baseline = stylesLocation(baselineRoot, baselineStats);
  const candidate = stylesLocation(candidateRoot, candidateStats);
  const references = [];
  for (const file of walk(candidate.directory)) {
    const names = removedLiteralReferences(readFileSync(file, 'utf8'), removed);
    if (names.length) references.push({ file: path.relative(candidate.directory, file), names });
  }
  const icons = catalogs.flatMap(({ family, retained: names }) => [...names].sort().map(name => ({ family, name })));
  assert.ok(icons.length > 0, 'Empty retained glyph fixture');
  const { chromium } = await import(pathToFileURL(path.resolve(playwrightPath)).href);
  const browser = await chromium.launch({ headless: true });
  try {
    const before = await snapshot(browser, baseline, icons);
    const after = await snapshot(browser, candidate, icons);
    const mismatches = icons.flatMap((icon, index) => JSON.stringify(before[index]) === JSON.stringify(after[index]) ? [] : [{ ...icon, before: before[index], after: after[index] }]);
    return {
      status: references.length || mismatches.length ? 'CANDIDATE_REJECTED' : 'GLYPH_FIXTURE_PARITY_PASSED',
      retainedGlyphCases: icons.length, removedGlyphClasses: removed.size,
      compiledLiteralReferences: references, browserMismatches: mismatches,
      note: 'Synthetic Chromium glyph fixture and compiled literal scan only; not full application route coverage or release authorization.',
    };
  } finally { await browser.close(); }
}
