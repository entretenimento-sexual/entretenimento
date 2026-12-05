import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync, mkdirSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { collectUsage, initialCssContributions } from './audit-vendor-css.mjs';
import { removedLiteralReferences } from './verify-vendor-css-candidate.mjs';
import { parseInitialTable, reconcileInitialBundle } from './reconcile-initial-bundle.mjs';

const { parse } = createRequire(import.meta.url)('postcss');
const vendor = 'node_modules/bootstrap/dist/css/bootstrap.min.css';
const generated = 'generated/vendor-css/bootstrap-experiment.css';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// Only standalone utility/grid names with an enumerated Bootstrap grammar.
// Never remove component rules, base/reboot, compound selectors, pseudo
// selectors, keyframes, custom-property roots or non-media at-rules.
const bp = '(?:(?:sm|md|lg|xl|xxl)-)?';
const families = [
  new RegExp('^(?:m[tesbxy]?|p[tesbxy]?|gap|row-gap|column-gap|g|gx|gy)-' + bp + '(?:[0-5]|auto|n[1-5])$'),
  new RegExp('^col-' + bp + '(?:[1-9]|1[0-2]|auto)$'),
  new RegExp('^offset-' + bp + '(?:[0-9]|1[01])$'),
  new RegExp('^row-cols-' + bp + '(?:[1-6]|auto)$'),
  new RegExp('^d-' + bp + '(?:none|inline|inline-block|block|grid|inline-grid|table|table-row|table-cell|flex|inline-flex)$'),
  new RegExp('^flex-' + bp + '(?:row|column|row-reverse|column-reverse|wrap|nowrap|wrap-reverse|fill|grow-[01]|shrink-[01])$'),
  new RegExp('^justify-content-' + bp + '(?:start|end|center|between|around|evenly)$'),
  new RegExp('^align-(?:items|self|content)-' + bp + '(?:start|end|center|baseline|stretch|between|around|auto)$'),
  new RegExp('^order-' + bp + '(?:first|last|[0-5])$'),
  new RegExp('^float-' + bp + '(?:start|end|none)$'),
];
export function eligibleUtility(name) { return families.some(re => re.test(name)); }
export function reduceBootstrapUtilities(css, tokens) {
  const ast = parse(css);
  const candidates = new Set(), preserved = new Set();
  let removedRules = 0;
  ast.walkRules(rule => {
    const selectors = rule.selectors.map(s => s.trim());
    const names = selectors.map(s => /^\.([a-z][a-z0-9-]*)$/.exec(s)?.[1]);
    const eligible = (rule.parent.type === 'root' || (rule.parent.type === 'atrule' && rule.parent.name === 'media' && rule.parent.parent.type === 'root'))
      && names.length > 0 && names.every(name => name && eligibleUtility(name) && !tokens.has(name));
    if (eligible) {
      for (const name of names) candidates.add(name);
      rule.remove();
      removedRules++;
    } else {
      // Conservatively retain names also present in any surviving selector.
      for (const selector of selectors) for (const m of selector.matchAll(/\.([a-z][a-z0-9-]*)/g)) preserved.add(m[1]);
    }
  });
  return { css: ast.toString(), removedRules, removed: [...candidates].filter(name => !preserved.has(name)).sort(), partiallyRemoved: [...candidates].filter(name => preserved.has(name)).sort() };
}
function walk(dir, predicate) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const filename = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(filename, predicate) : entry.isFile() && predicate(filename) ? [filename] : [];
  });
}
export function collectBootstrapCandidate(baselineBrowserDirectory) {
  const sources = ['src', 'node_modules/@ng-bootstrap/ng-bootstrap/fesm2022'].flatMap(dir => walk(path.join(root, dir), file => /\.(?:html|[cm]?[jt]sx?|css|scss|sass|json|svg)$/i.test(file)));
  const compiled = walk(baselineBrowserDirectory, file => /\.(?:js|html)$/i.test(file));
  assert.ok(compiled.length > 0, 'No baseline compiled assets');
  const { tokens, dynamicFiles } = collectUsage([...sources, ...compiled].map(name => ({ name: path.relative(root, name).replaceAll('\\', '/'), source: readFileSync(name, 'utf8') })));
  const original = readFileSync(path.join(root, vendor), 'utf8');
  const result = reduceBootstrapUtilities(original, tokens);
  const retained = new Set();
  parse(result.css).walkRules(rule => {
    for (const selector of rule.selectors) {
      const name = /^\.([a-z][a-z0-9-]*)$/.exec(selector.trim())?.[1];
      if (name && eligibleUtility(name)) retained.add(name);
    }
  });
  return { original, result, retained: [...retained].sort(), sources, compiled, dynamicFiles };
}
function run(logDir) {
  assert.equal(process.env.CI, 'true');
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const logs = path.resolve(logDir);
  const baselineStats = JSON.parse(readFileSync(path.join(logs, 'angular-stats.json'), 'utf8'));
  const baseline = reconcileInitialBundle(parseInitialTable(readFileSync(path.join(logs, 'angular-build.log'), 'utf8')), baselineStats);
  const beforeCss = initialCssContributions(baselineStats);
  assert.ok((beforeCss.contributions.get(vendor) ?? 0) > 0, 'Bootstrap absent from baseline');
  const { result, sources, compiled, dynamicFiles } = collectBootstrapCandidate(path.join(root, 'dist/entretenimento/browser'));
  assert.ok(result.removedRules > 0, 'No eligible utility rules');
  const angularPath = path.join(root, 'angular.json');
  const configOriginal = readFileSync(angularPath);
  const config = JSON.parse(configOriginal);
  const styles = config.projects.entretenimento.architect.build.configurations.production.styles;
  assert.equal(styles.filter(name => name === vendor).length, 1);
  config.projects.entretenimento.architect.build.configurations.production.styles = styles.map(name => name === vendor ? generated : name);
  const candidatePath = path.join(root, generated);
  assert.ok(!existsSync(candidatePath), 'Candidate CSS path already exists');
  mkdirSync(path.dirname(candidatePath), { recursive: true });
  mkdirSync(path.join(root, 'dist'), { recursive: true });
  const output = mkdtempSync(path.join(root, 'dist', 'bootstrap-experiment-'));
  try {
    writeFileSync(candidatePath, result.css);
    writeFileSync(angularPath, JSON.stringify(config, null, 2) + '\n');
    const build = spawnSync(process.execPath, [path.join(root, 'node_modules/@angular/cli/bin/ng.js'), 'build', '--configuration', 'production', '--stats-json', '--output-path', output], { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    const log = (build.stdout ?? '') + '\n' + (build.stderr ?? '');
    writeFileSync(path.join(logs, 'bootstrap-experiment-build.log'), log);
    if (build.error || build.status !== 0) throw build.error ?? new Error('Bootstrap candidate build failed: ' + build.status);
    const statFiles = walk(output, file => path.basename(file) === 'stats.json');
    assert.equal(statFiles.length, 1);
    const candidateStats = JSON.parse(readFileSync(statFiles[0], 'utf8'));
    const candidate = reconcileInitialBundle(parseInitialTable(log), candidateStats);
    const afterCss = initialCssContributions(candidateStats);
    assert.ok((afterCss.contributions.get(generated) ?? 0) > 0, 'Candidate stylesheet missing');
    assert.ok(!afterCss.contributions.has(vendor), 'Original Bootstrap still bundled');
    const removed = new Set([...result.removed, ...result.partiallyRemoved]);
    const references = walk(output, file => /\.(?:js|html)$/i.test(file)).flatMap(file => {
      const names = removedLiteralReferences(readFileSync(file, 'utf8'), removed);
      return names.length ? [{ file: path.relative(output, file), names }] : [];
    });
    const report = {
      status: references.length ? 'CANDIDATE_REJECTED' : 'EXPERIMENT_ONLY_NOT_APPROVED_FOR_RELEASE',
      note: 'Source and compiled literals are not proof of dynamic class coverage. Runtime and visual review required.',
      baseline: { rawBytes: baseline.rawBytes, cssBytes: beforeCss.bytes, bootstrapBytes: beforeCss.contributions.get(vendor), transferBytesRounded: baseline.estimatedTransferBytesRounded },
      candidate: { rawBytes: candidate.rawBytes, cssBytes: afterCss.bytes, bootstrapBytes: afterCss.contributions.get(generated), transferBytesRounded: candidate.estimatedTransferBytesRounded },
      rawBytesSaved: baseline.rawBytes - candidate.rawBytes,
      cssBytesSaved: beforeCss.bytes - afterCss.bytes,
      javascriptBytesDelta: (candidate.rawBytes - afterCss.bytes) - (baseline.rawBytes - beforeCss.bytes),
      distanceToTargetBytes: Math.max(0, candidate.rawBytes - 2600000),
      sourceFiles: sources.length, compiledFiles: compiled.length, dynamicFiles,
      removedRules: result.removedRules, removedClasses: result.removed, partiallyRemovedClasses: result.partiallyRemoved, references,
    };
    writeFileSync(path.join(logs, 'bootstrap-experiment.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ ...report, dynamicFiles: dynamicFiles.length, removedClasses: result.removed.length, partiallyRemovedClasses: result.partiallyRemoved.length, references: references.length }, null, 2));
    assert.deepEqual(references, [], 'Removed Bootstrap classes referenced in compiled assets');
    assert.ok(report.rawBytesSaved > 0 && report.cssBytesSaved > 0, 'No savings');
    assert.equal(report.javascriptBytesDelta, 0, 'Unexpected JavaScript delta');
  } finally {
    writeFileSync(angularPath, configOriginal);
    rmSync(candidatePath, { force: true });
    rmSync(output, { recursive: true, force: true });
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  assert.ok(process.argv[2], 'Usage: node experiment-bootstrap-utilities.mjs <logs-directory>');
  run(process.argv[2]);
}
