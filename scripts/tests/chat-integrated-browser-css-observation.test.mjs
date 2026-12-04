import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyGlyphEvidence } from './chat-integrated-browser-css-observation.mjs';

test('classifies exact retained and removed glyph observations, not unrelated tokens', () => {
  const result = classifyGlyphEvidence({ retained: ['fa-user'], removed: ['fa-address-book'] }, new Set(['fa-user', 'fa-address-book', 'fa-user-alt', 'secret']));
  assert.deepEqual(result, { retainedObserved: ['fa-user'], removedObserved: ['fa-address-book'] });
});
