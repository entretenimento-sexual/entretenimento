import { mkdirSync, writeFileSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import assert from 'node:assert/strict';
import { generateVendorCss } from '../quality/generate-vendor-css.mjs';
import { collectBootstrapCandidate } from '../quality/experiment-bootstrap-utilities.mjs';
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

// Build the same official production baseline used by the measurement.
// Only this isolated matrix checkout changes the dev-emu certification styles.
mkdirSync('dist', { recursive: true });
const output = mkdtempSync(path.resolve('dist/bootstrap-browser-baseline-'));
try {
  const build = spawnSync(process.execPath, ['node_modules/@angular/cli/bin/ng.js', 'build', '--configuration=production', '--output-path', output], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  writeFileSync(path.join(out, 'bootstrap-baseline-build.log'), (build.stdout ?? '') + '\n' + (build.stderr ?? ''));
  if (build.error || build.status !== 0) throw build.error ?? new Error('Bootstrap baseline build failed: ' + build.status);
  const { original, result, retained, sources, compiled } = collectBootstrapCandidate(path.join(output, 'browser'));
  assert.ok(result.removedRules > 0 && retained.length > 0);
  assert.deepEqual(result.partiallyRemoved, [], 'Partially removed Bootstrap utilities require review');
  const referenceSources = new Map(retained.map(name => [name, []]));
  for (const file of sources) {
    const source = readFileSync(file, 'utf8');
    const tokens = new Set(source.match(/[\w-]+/g) ?? []);
    for (const name of retained) if (tokens.has(name)) referenceSources.get(name).push(path.relative(process.cwd(), file).replaceAll('\\', '/'));
  }
  const bootstrapManifest = { status: 'BOOTSTRAP_CANDIDATE_ONLY', removed: result.removed, retained, removedRules: result.removedRules, sourceFiles: sources.length, compiledFiles: compiled.length, referenceSources: Object.fromEntries([...referenceSources].map(([name, files]) => [name, files.sort()])) };
  writeFileSync(path.join(out, 'bootstrap-candidate-manifest.json'), JSON.stringify(bootstrapManifest, null, 2) + '\n');
  const parity = await verifyBootstrapParity({ original, candidate: result.css, retained, playwrightPath: process.env.CHAT_BROWSER_PLAYWRIGHT });
  writeFileSync(path.join(out, 'bootstrap-responsive-parity.json'), JSON.stringify(parity, null, 2) + '\n');
  console.log('Bootstrap responsive parity ' + JSON.stringify({ status: parity.status, cases: parity.cases, mismatches: parity.mismatches.length }));
  assert.equal(parity.status, 'RESPONSIVE_FIXTURE_PARITY_PASSED');
  const config = JSON.parse(readFileSync('angular.json', 'utf8'));
  const buildConfig = config.projects.entretenimento.architect.build.configurations['dev-emu-chat-certification'];
  const vendor = 'node_modules/bootstrap/dist/css/bootstrap.min.css';
  const generated = 'generated/vendor-css/bootstrap-browser-candidate.css';
  assert.equal(buildConfig.styles.filter(name => name === vendor).length, 1);
  writeFileSync(generated, result.css);
  buildConfig.styles = buildConfig.styles.map(name => name === vendor ? generated : name);
  writeFileSync('angular.json', JSON.stringify(config, null, 2) + '\n');
  console.log('Bootstrap candidate prepared ' + JSON.stringify({ retained: retained.length, removed: result.removed.length, removedRules: result.removedRules }));
} finally {
  rmSync(output, { recursive: true, force: true });
}
