import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildMediaEngagementScore } from './media-engagement-score';
import {
  buildMediaEngagementScore as legacyBuild,
} from '../../media/application/media-engagement-score';

describe('canonical media engagement score', () => {
  it('preserves the legacy export identity', () => {
    assert.equal(legacyBuild, buildMediaEngagementScore);
  });

  it('preserves the historical interaction weights', () => {
    const result = buildMediaEngagementScore({
      reactionsCount: 10,
      commentsCount: 5,
    });
    assert.equal(result.engagementScore, 67);
  });

  it('saturates engagement at 100', () => {
    const result = buildMediaEngagementScore({
      reactionsCount: 100000,
      commentsCount: 100000,
    });
    assert.equal(result.engagementScore, 100);
  });

  it('keeps unassessed safety fail-closed', () => {
    const result = buildMediaEngagementScore({
      reactionsCount: 100,
      commentsCount: 100,
      currentBreakdown: { qualityScore: 100, safetyScore: null },
    });
    assert.equal(result.score, 0);
    assert.equal(result.scoreBreakdown.safetyScore, null);
  });
});
