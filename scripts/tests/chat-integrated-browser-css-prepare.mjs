import { mkdirSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { generateVendorCss } from '../quality/generate-vendor-css.mjs';
import { verifyBootstrapParity } from './chat-integrated-browser-bootstrap-parity.mjs';

assert.equal(process.env.CI, 'true');
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.CHAT_BROWSER_CSS_CANDIDATE, 'true');
const out = process.env.CHAT_BROWSER_ARTIFACTS;
assert.ok(out, 'Browser artifact directory required');
const manifest = generateVendorCss();
assert.equal(manifest.status, 'REDUCED_CATALOG');
mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, 'css-candidate-manifest.json'), JSON.stringify({ ...manifest, status: 'CANDIDATE_ONLY' }, null, 2) + '\n');

// Certify the exact generated stylesheet used by production and this replica.
// Do not rewrite Angular configuration or installed vendor files.
assert.equal(manifest.bootstrap.status, 'REDUCED_BOOTSTRAP_CATALOG');
const { retained, removed, removedRules } = manifest.bootstrap;
assert.ok(retained.length && removed.length && removedRules > 0);
const original = readFileSync('node_modules/bootstrap/dist/css/bootstrap.min.css', 'utf8');
const candidate = readFileSync('generated/vendor-css/bootstrap.css', 'utf8');
const config = JSON.parse(readFileSync('angular.json', 'utf8'));
for (const name of ['production', 'dev-emu-chat-certification']) {
  const styles = config.projects.entretenimento.architect.build.configurations[name].styles;
  assert.equal(styles.filter(style => style === 'generated/vendor-css/bootstrap.css').length, 1);
  assert.ok(!styles.includes('node_modules/bootstrap/dist/css/bootstrap.min.css'));
}
function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(file) : entry.isFile() && /\.(?:html|[cm]?[jt]sx?|css|scss|sass|json|svg)$/i.test(file) ? [file] : [];
  });
}
const sources = ['src', 'node_modules/@ng-bootstrap/ng-bootstrap/fesm2022'].flatMap(walk);
const referenceSources = new Map(retained.map(name => [name, []]));
for (const file of sources) {
  const tokens = new Set(readFileSync(file, 'utf8').match(/[\w-]+/g) ?? []);
  for (const name of retained) if (tokens.has(name)) referenceSources.get(name).push(file.replaceAll('\\', '/'));
}
const bootstrapManifest = { status: 'BOOTSTRAP_CANDIDATE_ONLY', removed, retained, removedRules, sourceFiles: sources.length, referenceSources: Object.fromEntries([...referenceSources].map(([name, files]) => [name, files.sort()])) };
writeFileSync(path.join(out, 'bootstrap-candidate-manifest.json'), JSON.stringify(bootstrapManifest, null, 2) + '\n');
const parity = await verifyBootstrapParity({ original, candidate, retained, playwrightPath: process.env.CHAT_BROWSER_PLAYWRIGHT });
writeFileSync(path.join(out, 'bootstrap-responsive-parity.json'), JSON.stringify(parity, null, 2) + '\n');
console.log('Bootstrap responsive parity ' + JSON.stringify({ status: parity.status, cases: parity.cases, mismatches: parity.mismatches.length }));
assert.equal(parity.status, 'RESPONSIVE_FIXTURE_PARITY_PASSED');
console.log('Bootstrap candidate prepared ' + JSON.stringify({ retained: retained.length, removed: removed.length, removedRules }));
