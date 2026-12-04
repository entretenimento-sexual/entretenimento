import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCatalog } from './generate-vendor-css.mjs';

test('preserves aliases and new literal icons and rewrites local font paths', () => {
  const css = '@font-face{src:url("../webfonts/fa.woff2")}.fa-user,.fa-person{--fa:"\\f001"}.fa-new{--fa:"\\f002"}.fa-unused{--fa:"\\f003"}';
  const r = generateCatalog(css, new Set(['fa-user', 'fa-new']));
  assert.equal(r.removedRules, 1);
  assert.deepEqual([...r.retained], ['fa-user', 'fa-person', 'fa-new']);
  assert.ok(r.css.includes('../../node_modules/@fortawesome/fontawesome-free/webfonts/fa.woff2'));
  assert.ok(!r.css.includes('.fa-unused'));
});
test('full fallback preserves all glyphs and utilities', () => {
  const css = '.fa-a{--fa:"\\f001"}.fa-spin{animation:spin}';
  const r = generateCatalog(css, new Set(), true);
  assert.equal(r.css, css);
  assert.equal(r.removedRules, 0);
  assert.deepEqual([...r.retained], ['fa-a']);
});
