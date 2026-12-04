import { test } from 'node:test';
import assert from 'node:assert/strict';
import { glyphClasses, removedLiteralReferences } from './verify-vendor-css-candidate.mjs';

test('collects literal glyph mappings, including aliases, but not utilities', () => {
  const css = '.fa-a,.fa-b{--fa:"\\f001"}.fa-spin{animation:spin}.fa-c{--fa-content:"\\e001"}';
  assert.deepEqual([...glyphClasses(css)], ['fa-a', 'fa-b', 'fa-c']);
});
test('does not treat nested, complex or computed properties as simple glyph mappings', () => {
  assert.equal(glyphClasses('.fa-a::before{--fa:"\\f001"}@media print{.fa-b{--fa:"\\f001"}}.fa-c{--fa:var(--custom)}').size, 0);
});
test('compiled reference scan matches complete literal tokens and deduplicates', () => {
  assert.deepEqual(removedLiteralReferences('fa-a fa-ab "fa-a" [fa-b]', new Set(['fa-a','fa-b','fa-c'])), ['fa-a','fa-b']);
});
