import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectUsage, inventoryVendor, initialCssContributions } from './audit-vendor-css.mjs';

test('literal tokens include dynamic class values and flag dynamic consumers', () => {
  const usage = collectUsage([{ name: 'app.html', source: '<i class="fa-solid" [ngClass]="icon"></i>' }, { name: 'app.ts', source: 'const icon = "fa-user";' }]);
  assert.equal(usage.tokens.has('fa-user'), true);
  assert.equal(usage.tokens.has('fa'), false);
  assert.deepEqual(usage.dynamicFiles, ['app.html']);
});

test('only rules with an unreferenced class in every branch become candidates', () => {
  const result = inventoryVendor('.used,.unused{color:red}.missing,.absent{color:blue}body,.unused{color:green}@media(max-width:500px){.missing{display:none}}', new Set(['used']));
  assert.deepEqual(result.candidates.map(item => item.selector), ['.missing,.absent', '.missing']);
  assert.deepEqual(result.unreferencedClasses, ['absent', 'missing', 'unused']);
  assert.ok(result.candidateSourceBytes > 0);
});

test('escaped selectors, attribute selectors and functional pseudos are uncertain', () => {
  const result = inventoryVendor('.x\\:y{color:red}.foo[data-value=".x"]{color:blue}:not(.unused){color:green}', new Set());
  assert.equal(result.candidates.length, 0);
  assert.equal(result.uncertainRules, 3);
});

test('compiled bytes come from global styles output only', () => {
  const result = initialCssContributions({ outputs: { 'browser/styles-ABC.css': { bytes: 100, inputs: { 'node_modules\\vendor.css': { bytesInOutput: 80 } } }, 'lazy.css': { bytes: 200, inputs: {} } } });
  assert.equal(result.bytes, 100);
  assert.equal(result.contributions.get('node_modules/vendor.css'), 80);
});

test('missing or ambiguous output and invalid contributions fail closed', () => {
  assert.throws(() => initialCssContributions({ outputs: {} }), /exactly one/);
  assert.throws(() => initialCssContributions({ outputs: { 'styles.css': {}, 'styles-ABC.css': {} } }), /exactly one/);
  assert.throws(() => initialCssContributions({ outputs: { 'styles.css': { bytes: 10, inputs: { a: { bytesInOutput: -1 } } } } }), /Invalid CSS contribution/);
});
