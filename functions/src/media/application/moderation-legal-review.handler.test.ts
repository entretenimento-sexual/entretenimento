import assert from 'node:assert/strict';
import { test } from 'node:test';

import { resolveModerationLegalReviewReason } from './moderation-legal-review.handler';

test('legal review reason follows the shared restricted evidence policy', () => {
  for (const reason of [
    'non_consensual_sexual_content', 'illegal_content', 'sexual_boundary',
    'minor_exposure_safety', 'minor_content_safety',
  ]) {
    assert.equal(resolveModerationLegalReviewReason(reason), reason);
  }
  assert.equal(resolveModerationLegalReviewReason(' NON_CONSENSUAL_SEXUAL_CONTENT '),
    'non_consensual_sexual_content');
  for (const reason of ['spam', 'privacy', 'fake_profile', 'harassment', 'hate_or_abuse',
    'other', 'minor_safety', 'unknown', '', null, undefined, ['illegal_content']]) {
    assert.equal(resolveModerationLegalReviewReason(reason), null);
  }
});
