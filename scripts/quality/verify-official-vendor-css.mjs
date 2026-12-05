import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { initialCssContributions } from './audit-vendor-css.mjs';
import { removedLiteralReferences } from './verify-vendor-css-candidate.mjs';
import { parseInitialTable, reconcileInitialBundle } from './reconcile-initial-bundle.mjs';

const [buildLog, statsFile, reportPath] = process.argv.slice(2);
assert.ok(buildLog && statsFile && reportPath, 'Expected build log, stats and report path');
const manifest = JSON.parse(readFileSync('generated/vendor-css/manifest.json', 'utf8'));
assert.equal(manifest.status, 'REDUCED_CATALOG', 'Canonical CI must certify reduced catalog');
assert.ok(manifest.removed.length > 0);
const stats = JSON.parse(readFileSync(statsFile, 'utf8'));
const bundle = reconcileInitialBundle(parseInitialTable(readFileSync(buildLog, 'utf8')), stats);
const { bytes, contributions } = initialCssContributions(stats);
for (const name of ['fontawesome.css', 'brands.css']) {
  const generated = 'generated/vendor-css/' + name;
  assert.ok((contributions.get(generated) ?? 0) > 0, 'Missing generated CSS contribution: ' + generated);
  assert.ok(!contributions.has('node_modules/@fortawesome/fontawesome-free/css/' + name), 'Full vendor catalog unexpectedly bundled: ' + name);
}
assert.equal(manifest.bootstrap.status, 'REDUCED_BOOTSTRAP_CATALOG', 'Canonical CI must certify reduced Bootstrap');
assert.ok((contributions.get('generated/vendor-css/bootstrap.css') ?? 0) > 0, 'Missing generated Bootstrap contribution');
assert.ok(!contributions.has('node_modules/bootstrap/dist/css/bootstrap.min.css'), 'Full Bootstrap unexpectedly bundled');
const removed = new Set([...manifest.removed, ...manifest.bootstrap.removed]), references = [];
function scan(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const filename = path.join(dir, entry.name);
    if (entry.isDirectory()) scan(filename);
    else if (entry.isFile() && /\.(?:js|html)$/i.test(entry.name)) {
      const names = removedLiteralReferences(readFileSync(filename, 'utf8'), removed);
      if (names.length) references.push({ filename, names });
    }
  }
}
scan('dist/entretenimento/browser');
const report = { status: references.length ? 'REJECTED' : 'OFFICIAL_REDUCED_CATALOG_VERIFIED', rawBytes: bundle.rawBytes, initialCssBytes: bytes, transferBytesRounded: bundle.estimatedTransferBytesRounded, initialFiles: bundle.initialFiles, retainedGlyphClasses: manifest.retained.length, removedGlyphClasses: manifest.removed.length, retainedBootstrapClasses: manifest.bootstrap.retained.length, removedBootstrapClasses: manifest.bootstrap.removed.length, bootstrapBytes: contributions.get('generated/vendor-css/bootstrap.css'), targetReached: bundle.rawBytes <= 2600000, references };
writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
assert.deepEqual(references, [], 'Removed vendor classes found in official compiled output');
