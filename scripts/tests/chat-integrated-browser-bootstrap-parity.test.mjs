import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareResponsiveSamples, responsiveWidths } from './chat-integrated-browser-bootstrap-parity.mjs';
test('all responsive breakpoints have adjacent boundary cases', () => {
  for (const width of [576,768,992,1200,1400]) {
    assert.ok(responsiveWidths.includes(width));
    assert.ok(responsiveWidths.includes(width - 1));
  }
});
test('parity detects changed computed values and rejects incomplete evidence', () => {
  const rows = [{ key: '576:ltr:d-sm-flex', values: ['flex'] }];
  assert.deepEqual(compareResponsiveSamples(rows, rows), []);
  assert.equal(compareResponsiveSamples(rows, [{ key: rows[0].key, values: ['block'] }]).length, 1);
  assert.throws(() => compareResponsiveSamples(rows, []));
  assert.throws(() => compareResponsiveSamples(rows, [{ key: 'other', values: ['flex'] }]));
});
