import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  resolveModerationLegalReviewCandidate,
  resolveModerationLegalReviewReason,
} from './moderation-legal-review.handler';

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

test('initialization requires current eligible REMOVE and no existing review', () => {
  const report = {
    status: 'resolved', moderationAction: 'REMOVE', targetType: 'photo',
    reason: 'non_consensual_sexual_content',
  };
  assert.deepEqual(resolveModerationLegalReviewCandidate(report, false, true), {
    targetType: 'photo', reason: 'non_consensual_sexual_content',
  });
  assert.equal(resolveModerationLegalReviewCandidate(report, true, true), null);
  assert.equal(resolveModerationLegalReviewCandidate(report, false, false), null);
  assert.equal(resolveModerationLegalReviewCandidate(undefined, false, true), null);
  for (const legalReviewStatus of ['PENDING_LEGAL_REVIEW', 'COMPLETED', 'REJECTED', 'UNKNOWN']) {
    assert.equal(resolveModerationLegalReviewCandidate({ ...report, legalReviewStatus }, false, true), null);
  }
  for (const patch of [
    { moderationAction: 'KEEP' }, { status: 'pending' }, { reason: 'spam' },
    { targetType: 'profile' },
  ]) {
    assert.equal(resolveModerationLegalReviewCandidate({ ...report, ...patch }, false, true), null);
  }
  assert.deepEqual(resolveModerationLegalReviewCandidate({
    ...report, targetType: 'video', reviewSafetyReason: 'illegal_content',
  }, false, true), { targetType: 'video', reason: 'illegal_content' });
});
