import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyGlyphEvidence, summarizeBootstrapRuntime } from './chat-integrated-browser-css-observation.mjs';

test('classifies exact retained and removed glyph observations, not unrelated tokens', () => {
  const result = classifyGlyphEvidence({ retained: ['fa-user'], removed: ['fa-address-book'] }, new Set(['fa-user', 'fa-address-book', 'fa-user-alt', 'secret']));
  assert.deepEqual(result, { retainedObserved: ['fa-user'], removedObserved: ['fa-address-book'] });
});

test('separates control evidence from natural runtime coverage and rejects removed classes', () => {
  const manifest = { retained: ['d-flex'], removed: ['d-md-none'] };
  const control = { status: 'BOOTSTRAP_OBSERVER_CONTROL_PASSED', retainedObserved: ['d-flex'], removedObserved: ['d-md-none'] };
  const empty = summarizeBootstrapRuntime(manifest, new Set(), 2, control);
  assert.equal(empty.status, 'NO_NATURAL_BOOTSTRAP_UTILITY_MATCHES');
  assert.deepEqual(empty.retainedObserved, []);
  assert.deepEqual(empty.removedObserved, []);
  assert.equal(summarizeBootstrapRuntime(manifest, new Set(['d-flex']), 2, control).status, 'NATURAL_BOOTSTRAP_UTILITIES_OBSERVED');
  assert.equal(summarizeBootstrapRuntime(manifest, new Set(['d-md-none']), 2, control).status, 'BOOTSTRAP_RUNTIME_REJECTED');
  assert.equal(summarizeBootstrapRuntime(manifest, new Set(), 0, control).status, 'BOOTSTRAP_RUNTIME_REJECTED');
  assert.equal(summarizeBootstrapRuntime(manifest, new Set(), 2, null).status, 'BOOTSTRAP_RUNTIME_REJECTED');
});
