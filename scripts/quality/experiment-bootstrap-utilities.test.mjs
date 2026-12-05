import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reduceBootstrapUtilities, eligibleUtility } from './experiment-bootstrap-utilities.mjs';

test('only enumerated standalone utility families are eligible', () => {
  for (const name of ['mt-md-3','px-5','col-xl-12','d-md-none','align-items-lg-center','gap-xxl-4','row-cols-3']) assert.ok(eligibleUtility(name), name);
  for (const name of ['btn','modal','row','col','container','text-danger','d-print-none','fa-user','visually-hidden','position-fixed']) assert.ok(!eligibleUtility(name), name);
});
test('preserves referenced classes, shared selectors, components and compound rules', () => {
  const css = '.mt-1{a:b}.mt-2{a:c}.p-1,.p-2{a:d}.btn{a:e}.mt-3:hover{a:f}.row>.col-2{a:g}';
  const r = reduceBootstrapUtilities(css, new Set(['mt-1','p-1']));
  assert.equal(r.removedRules, 1);
  assert.deepEqual(r.removed, ['mt-2']);
  assert.equal(r.css, '.mt-1{a:b}.p-1,.p-2{a:d}.btn{a:e}.mt-3:hover{a:f}.row>.col-2{a:g}');
});
test('removes only eligible unreferenced media rules; preserves nested at-rules', () => {
  const css = '@media(min-width:768px){.d-md-flex{a:b}.d-md-none{a:c}}@supports(display:grid){.d-grid{a:d}}';
  const r = reduceBootstrapUtilities(css, new Set(['d-md-flex']));
  assert.equal(r.removedRules, 1);
  assert.deepEqual(r.removed, ['d-md-none']);
  assert.equal(r.css, '@media(min-width:768px){.d-md-flex{a:b}}@supports(display:grid){.d-grid{a:d}}');
});
test('records partial class removal when a surviving selector uses the same name', () => {
  const r = reduceBootstrapUtilities('.mt-1{a:b}.mt-1:hover{a:c}', new Set());
  assert.deepEqual(r.removed, []);
  assert.deepEqual(r.partiallyRemoved, ['mt-1']);
});
