import { readFileSync, writeFileSync, readdirSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseInitialTable, reconcileInitialBundle } from './reconcile-initial-bundle.mjs';
import { initialCssContributions } from './audit-vendor-css.mjs';
import { glyphClasses, verifyGlyphCandidate } from './verify-vendor-css-candidate.mjs';

const { parse } = createRequire(import.meta.url)('postcss');
const files = [
  'node_modules/@fortawesome/fontawesome-free/css/fontawesome.css',
  'node_modules/@fortawesome/fontawesome-free/css/brands.css',
];

// Limit the experiment to top-level icon glyph mappings. Do not touch base
// styles, font faces, sizing, animations, utility classes or complex selectors.
export function reduceGlyphCatalog(css, absentClasses) {
  const ast = parse(css);
  let removedRules = 0;
  ast.walkRules(rule => {
    if (rule.parent.type !== 'root' || !rule.nodes || rule.nodes.length !== 1) return;
    const declaration = rule.nodes[0];
    if (declaration.type !== 'decl' || !['--fa', '--fa-content'].includes(declaration.prop)) return;
    if (!/^(['"])\\[0-9a-f]{1,6}\1$/i.test(declaration.value.trim()) || declaration.important) return;
    const selectors = rule.selectors.map(s => s.trim());
    if (!selectors.length || !selectors.every(s => /^\.fa-[a-z0-9-]+$/.test(s) && absentClasses.has(s.slice(1)))) return;
    rule.remove();
    removedRules++;
  });
  return { css: ast.toString(), removedRules };
}

function statsFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? statsFiles(file) : entry.name === 'stats.json' ? [file] : [];
  });
}

async function run(logDir) {
  // This deliberately edits installed vendor files only inside an ephemeral
  // CI checkout. It is NOT a production build step or a deployable artifact.
  if (process.env.GITHUB_ACTIONS !== 'true' || process.env.CI !== 'true') throw new Error('Experiment requires ephemeral GitHub Actions CI');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const logs = path.resolve(logDir);
  const baselineStats = JSON.parse(readFileSync(path.join(logs, 'angular-stats.json'), 'utf8'));
  const baseline = reconcileInitialBundle(parseInitialTable(readFileSync(path.join(logs, 'angular-build.log'), 'utf8')), baselineStats);
  const inventory = JSON.parse(readFileSync(path.join(logs, 'vendor-css-inventory.json'), 'utf8'));
  if (inventory.status !== 'REVIEW_REQUIRED' || inventory.initialCssBytes !== initialCssContributions(baselineStats).bytes) throw new Error('Inventory does not match baseline');
  const backups = new Map();
  const changes = [];
  const catalogs = [];
  mkdirSync(path.join(root, 'dist'), { recursive: true });
  const output = mkdtempSync(path.join(root, 'dist', 'vendor-css-experiment-'));
  try {
    for (const file of files) {
      const item = inventory.vendors.find(v => v.file === file);
      if (!item || !Array.isArray(item.unreferencedClasses) || !item.unreferencedClasses.every(x => typeof x === 'string')) throw new Error('Invalid inventory for ' + file);
      const filename = path.join(root, file);
      const original = readFileSync(filename);
      backups.set(filename, original);
      const result = reduceGlyphCatalog(original.toString('utf8'), new Set(item.unreferencedClasses));
      if (result.removedRules === 0) throw new Error('No eligible glyph mappings in ' + file);
      catalogs.push({ family: file.endsWith('/brands.css') ? 'fa-brands' : 'fa-solid', original: glyphClasses(original.toString('utf8')), retained: glyphClasses(result.css) });
      writeFileSync(filename, result.css);
      changes.push({ file, removedRules: result.removedRules, sourceBytesRemoved: original.length - Buffer.byteLength(result.css) });
    }

    const build = spawnSync(process.execPath, [path.join(root, 'node_modules/@angular/cli/bin/ng.js'), 'build', '--configuration', 'production', '--stats-json', '--output-path', output], {
      cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
    });
    const buildLog = (build.stdout ?? '') + '\n' + (build.stderr ?? '');
    writeFileSync(path.join(logs, 'vendor-css-experiment-build.log'), buildLog);
    if (build.error || build.status !== 0) throw build.error ?? new Error('Experimental Angular build failed: ' + build.status);
    const stats = statsFiles(output);
    if (stats.length !== 1) throw new Error('Expected one experimental stats.json');
    const candidateStats = JSON.parse(readFileSync(stats[0], 'utf8'));
    const candidate = reconcileInitialBundle(parseInitialTable(buildLog), candidateStats);
    const beforeCss = initialCssContributions(baselineStats).bytes;
    const afterCss = initialCssContributions(candidateStats).bytes;
    const report = {
      status: 'EXPERIMENT_ONLY_NOT_APPROVED_FOR_RELEASE',
      note: 'Static references are not proof of runtime coverage. Visual and dynamic icon review remains mandatory.',
      changes,
      baseline: { rawBytes: baseline.rawBytes, cssBytes: beforeCss, transferBytesRounded: baseline.estimatedTransferBytesRounded, initialFiles: baseline.initialFiles },
      candidate: { rawBytes: candidate.rawBytes, cssBytes: afterCss, transferBytesRounded: candidate.estimatedTransferBytesRounded, initialFiles: candidate.initialFiles },
      rawBytesSaved: baseline.rawBytes - candidate.rawBytes,
      cssBytesSaved: beforeCss - afterCss,
      transferBytesSavedRounded: baseline.estimatedTransferBytesRounded - candidate.estimatedTransferBytesRounded,
      javascriptBytesDelta: (candidate.rawBytes - afterCss) - (baseline.rawBytes - beforeCss),
    };
    writeFileSync(path.join(logs, 'vendor-css-experiment.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2));
    if (report.rawBytesSaved <= 0 || report.cssBytesSaved <= 0) throw new Error('No measured savings');
    const parity = await verifyGlyphCandidate({
      baselineRoot: path.join(root, 'dist', 'entretenimento'), candidateRoot: output,
      baselineStats, candidateStats, catalogs, playwrightPath: process.env.CSS_EXPERIMENT_PLAYWRIGHT,
    });
    writeFileSync(path.join(logs, 'vendor-css-candidate-parity.json'), JSON.stringify(parity, null, 2) + '\n');
    console.log(JSON.stringify({ ...parity, compiledLiteralReferences: parity.compiledLiteralReferences.length, browserMismatches: parity.browserMismatches.length }, null, 2));
    if (parity.status !== 'GLYPH_FIXTURE_PARITY_PASSED') throw new Error('Reduced glyph candidate rejected by compatibility checks');
  } finally {
    for (const [file, content] of backups) writeFileSync(file, content);
    rmSync(output, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) throw new Error('Usage: node experiment-vendor-css.mjs <logs-directory>');
  await run(process.argv[2]);
}
