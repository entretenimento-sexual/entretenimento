import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reduceGlyphCatalog } from './experiment-vendor-css.mjs';

test('removes only unreferenced top-level glyph declarations', () => {
  const css = String.raw`.fa-unused{--fa:"\f001"}.fa-used{--fa:"\f002"}.fa-unused2{--fa-content:'\f003'}`;
  const result = reduceGlyphCatalog(css, new Set(['fa-unused', 'fa-unused2']));
  assert.equal(result.removedRules, 2);
  assert.equal(result.css, String.raw`.fa-used{--fa:"\f002"}`);
});

test('preserves shared glyph aliases with at least one referenced class', () => {
  const css = String.raw`.fa-unused,.fa-used{--fa:"\f001"}`;
  assert.deepEqual(reduceGlyphCatalog(css, new Set(['fa-unused'])), { css, removedRules: 0 });
});

test('preserves structural, complex, important and nested rules', () => {
  const css = String.raw`@font-face{font-family:FA;src:url(../webfonts/fa.woff2)}.fa-unused{display:block}.fa-unused::before{--fa:"\f001"}.fa-unused{--fa:"\f001"!important}.fa-unused{--fa:"\f001";color:red}@media print{.fa-unused{--fa:"\f001"}}`;
  assert.deepEqual(reduceGlyphCatalog(css, new Set(['fa-unused'])), { css, removedRules: 0 });
});

test('preserves utilities and unknown custom property values', () => {
  const css = '.fa-spin{animation:spin 2s infinite}.fa-unknown{--fa:var(--custom)}';
  assert.deepEqual(reduceGlyphCatalog(css, new Set(['fa-spin', 'fa-unknown'])), { css, removedRules: 0 });
});
