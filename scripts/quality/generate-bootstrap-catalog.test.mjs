import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootstrapRemovedDigest, generateBootstrapCatalog } from './generate-bootstrap-catalog.mjs';

const css = '.d-flex{display:flex!important}.d-md-none{display:none!important}.mt-2{margin-top:.5rem!important}.btn{color:red}';
const policy = { version: '5.3.8', retained: ['d-flex'], removedCount: 2, removedSha256: bootstrapRemovedDigest(['d-md-none','mt-2']) };
test('certified catalog retains new references and never expands removal set', () => {
  const base = generateBootstrapCatalog(css, new Set(), policy, '5.3.8');
  assert.deepEqual(base.removed, ['d-md-none','mt-2']);
  const current = generateBootstrapCatalog(css, new Set(['mt-2']), policy, '5.3.8');
  assert.deepEqual(current.removed, ['d-md-none']);
  assert.deepEqual(current.retained, ['d-flex','mt-2']);
  assert.match(current.css, /\.btn\{/);
});
test('fails closed on changed vendor version or removal set', () => {
  assert.throws(() => generateBootstrapCatalog(css, new Set(), policy, '5.3.9'), /version changed/);
  assert.throws(() => generateBootstrapCatalog(css.replace('mt-2','mt-3'), new Set(), policy, '5.3.8'), /removal set changed/);
});
test('explicit fallback returns unmodified full vendor CSS', () => {
  const result = generateBootstrapCatalog(css, new Set(), policy, '5.3.9', true);
  assert.equal(result.css, css);
  assert.deepEqual(result.removed, []);
  assert.equal(result.status, 'FULL_BOOTSTRAP_FALLBACK');
});
