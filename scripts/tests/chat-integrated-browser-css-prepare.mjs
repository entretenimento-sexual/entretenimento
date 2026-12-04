import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { collectUsage, inventoryVendor } from '../quality/audit-vendor-css.mjs';
import { reduceGlyphCatalog } from '../quality/experiment-vendor-css.mjs';
import { glyphClasses } from '../quality/verify-vendor-css-candidate.mjs';

assert.equal(process.env.CI, 'true');
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.CHAT_BROWSER_CSS_CANDIDATE, 'true');
const out = process.env.CHAT_BROWSER_ARTIFACTS;
assert.ok(out, 'Browser artifact directory required');
function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(file) : entry.isFile() && /\.(?:html|[cm]?[jt]sx?|css|scss|sass|json|svg)$/i.test(file) ? [file] : [];
  });
}
const sources = ['src', 'node_modules/@ng-bootstrap/ng-bootstrap/fesm2022'].flatMap(walk);
const { tokens } = collectUsage(sources.map(name => ({ name, source: readFileSync(name, 'utf8') })));
const files = ['fontawesome.css', 'brands.css'];
const original = new Set(), retained = new Set(), changes = [];
// Only the disposable candidate job changes these installed styles. Other
// matrix replicas and the official production build are untouched.
for (const file of files) {
  const filename = path.join('node_modules/@fortawesome/fontawesome-free/css', file);
  const css = readFileSync(filename, 'utf8');
  const result = reduceGlyphCatalog(css, new Set(inventoryVendor(css, tokens).unreferencedClasses));
  assert.ok(result.removedRules > 0, 'No glyph rules removed in ' + file);
  for (const name of glyphClasses(css)) original.add(name);
  for (const name of glyphClasses(result.css)) retained.add(name);
  writeFileSync(filename, result.css);
  changes.push({ file, removedRules: result.removedRules, sourceBytesRemoved: Buffer.byteLength(css) - Buffer.byteLength(result.css) });
}
const removed = [...original].filter(name => !retained.has(name)).sort();
assert.ok(removed.length > 0 && retained.size > 0, 'Invalid candidate catalog');
const manifest = { status: 'CANDIDATE_ONLY', sourceFiles: sources.length, changes, removed, retained: [...retained].sort() };
writeFileSync(path.join(out, 'css-candidate-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(JSON.stringify({ status: manifest.status, sourceFiles: sources.length, removed: removed.length, retained: retained.size, changes }));
