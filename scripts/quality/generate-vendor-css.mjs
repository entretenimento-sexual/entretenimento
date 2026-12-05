import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { collectUsage, inventoryVendor } from './audit-vendor-css.mjs';
import { reduceGlyphCatalog } from './experiment-vendor-css.mjs';
import { glyphClasses } from './verify-vendor-css-candidate.mjs';
import { generateBootstrapCatalog } from './generate-bootstrap-catalog.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const vendor = 'node_modules/@fortawesome/fontawesome-free/css';
const target = 'generated/vendor-css';
function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(file) : entry.isFile() && /\.(?:html|[cm]?[jt]sx?|css|scss|sass|json|svg)$/i.test(file) ? [file] : [];
  });
}
export function generateCatalog(css, tokens, full = false) {
  const original = glyphClasses(css);
  const result = full ? { css, removedRules: 0 } : reduceGlyphCatalog(css, new Set(inventoryVendor(css, tokens).unreferencedClasses));
  const retained = glyphClasses(result.css);
  return { css: result.css.replaceAll('../webfonts/', '../../node_modules/@fortawesome/fontawesome-free/webfonts/'), original, retained, removedRules: result.removedRules };
}
export function generateVendorCss({ full = process.env.FONT_AWESOME_FULL_CATALOG === '1', fullBootstrap = process.env.BOOTSTRAP_FULL_CATALOG === '1' } = {}) {
  const policy = JSON.parse(readFileSync(path.join(root, 'scripts/quality/fontawesome-certified-glyphs.json'), 'utf8'));
  assert.equal(policy.retained.length, new Set(policy.retained).size, 'Duplicate certified glyph');
  const sources = ['src', 'node_modules/@ng-bootstrap/ng-bootstrap/fesm2022'].flatMap(dir => walk(path.join(root, dir)));
  const { tokens } = collectUsage(sources.map(name => ({ name, source: readFileSync(name, 'utf8') })));
  for (const name of policy.retained) tokens.add(name);
  const original = new Set(), retained = new Set(), changes = [], generated = [];
  for (const file of ['fontawesome.css', 'brands.css']) {
    const css = readFileSync(path.join(root, vendor, file), 'utf8');
    const result = generateCatalog(css, tokens, full);
    for (const name of result.original) original.add(name);
    for (const name of result.retained) retained.add(name);
    generated.push({ file, css: result.css });
    changes.push({ file, removedRules: result.removedRules, sourceBytesRemoved: Buffer.byteLength(css) - Buffer.byteLength(result.css) });
  }
  for (const name of policy.retained) assert.ok(retained.has(name), 'Certified glyph missing after vendor update: ' + name);
  const removed = [...original].filter(name => !retained.has(name)).sort();
  if (!full) assert.ok(removed.length > 0, 'No glyph classes removed');
  const manifest = { status: full ? 'FULL_CATALOG_FALLBACK' : 'REDUCED_CATALOG', sourceFiles: sources.length, changes, removed, retained: [...retained].sort() };
  const bootstrapPolicy = JSON.parse(readFileSync(path.join(root, 'scripts/quality/bootstrap-certified-utilities.json'), 'utf8'));
  const bootstrapVersion = JSON.parse(readFileSync(path.join(root, 'node_modules/bootstrap/package.json'), 'utf8')).version;
  const bootstrapOriginal = readFileSync(path.join(root, 'node_modules/bootstrap/dist/css/bootstrap.min.css'), 'utf8');
  const bootstrap = generateBootstrapCatalog(bootstrapOriginal, tokens, bootstrapPolicy, bootstrapVersion, fullBootstrap);
  const { css: bootstrapCss, ...bootstrapManifest } = bootstrap;
  manifest.bootstrap = { ...bootstrapManifest, version: bootstrapVersion, sourceBytesRemoved: Buffer.byteLength(bootstrapOriginal) - Buffer.byteLength(bootstrapCss) };
  generated.push({ file: 'bootstrap.css', css: bootstrapCss });
  mkdirSync(path.join(root, target), { recursive: true });
  for (const { file, css } of generated) writeFileSync(path.join(root, target, file), css);
  writeFileSync(path.join(root, target, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(JSON.stringify({ status: manifest.status, retained: retained.size, removed: removed.length, changes, bootstrap: { status: bootstrapManifest.status, retained: bootstrapManifest.retained.length, removed: bootstrapManifest.removed.length, removedRules: bootstrapManifest.removedRules } }));
  return manifest;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) generateVendorCss();
