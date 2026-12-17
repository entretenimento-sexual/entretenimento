import { describe, expect, it } from 'vitest';

import type { MatchProfile, MatchProfileSearchData } from '../../preferences/models/match-profile.model';
import { calculateProfileCompatibilityPreviewScore } from './profile-compatibility-preview-score';

function profile(search: Partial<MatchProfileSearchData> = {}): MatchProfile {
  return {
    userId: 'fixture',
    search: {
      gender: null, relationshipIntents: [], sexualPractices: [],
      city: null, state: null, geohash: null, age: null,
      availableNow: false, discoveryMode: 'standard',
      profileCompleted: false, emailVerified: false, isSubscriber: false,
      ...search,
    },
    ranking: { responseScore: 0, trustScore: 0, activityScore: 0, compatibilityBoosts: [] },
    updatedAt: 0,
  };
}

describe('calculateProfileCompatibilityPreviewScore', () => {
  it('preserves the empty baseline and rounding', () => {
    expect(calculateProfileCompatibilityPreviewScore(profile(), profile())).toEqual({
      overallScore: 16, intentScore: 0, practiceScore: 0, availabilityScore: 25,
      discoveryModeScore: 75, geographyScore: 50, readinessScore: 0,
    });
  });

  it('preserves the maximum score', () => {
    const complete = profile({
      relationshipIntents: ['dating'], sexualPractices: ['vanilla'],
      availableNow: true, discoveryMode: 'priority', city: 'Rio', state: 'RJ',
      profileCompleted: true, emailVerified: true, isSubscriber: true,
    });
    expect(calculateProfileCompatibilityPreviewScore(complete, complete).overallScore).toBe(100);
  });

  it('preserves rounded Jaccard overlap, not directional affinity', () => {
    const a = profile({ relationshipIntents: ['dating', 'dating', 'serious'] });
    const b = profile({ relationshipIntents: ['dating', 'friendship'] });
    expect(calculateProfileCompatibilityPreviewScore(a, b).intentScore).toBe(33);
    expect(calculateProfileCompatibilityPreviewScore(b, a).intentScore).toBe(33);
  });

  it('preserves historical availability and discovery mode values', () => {
    const a = profile({ availableNow: true, discoveryMode: 'discreet' });
    const b = profile({ discoveryMode: 'priority' });
    const result = calculateProfileCompatibilityPreviewScore(a, b);
    expect(result.availabilityScore).toBe(60);
    expect(result.discoveryModeScore).toBe(45);
    expect(calculateProfileCompatibilityPreviewScore(a, a).discoveryModeScore).toBe(85);
    expect(calculateProfileCompatibilityPreviewScore(a, profile()).discoveryModeScore).toBe(60);
    expect(calculateProfileCompatibilityPreviewScore(b, profile()).discoveryModeScore).toBe(70);
  });

  it('preserves city-first geography even with differing states', () => {
    const a = profile({ city: ' Rio ', state: 'RJ' });
    const b = profile({ city: 'rio', state: 'SP' });
    expect(calculateProfileCompatibilityPreviewScore(a, b).geographyScore).toBe(100);
    expect(calculateProfileCompatibilityPreviewScore(a, profile({ state: 'rj' })).geographyScore).toBe(70);
    expect(calculateProfileCompatibilityPreviewScore(a, profile()).geographyScore).toBe(40);
  });

  it('preserves subscription contribution and aggregate weights', () => {
    const a = profile({ isSubscriber: true, relationshipIntents: ['dating'] });
    const b = profile({ relationshipIntents: ['dating'] });
    const result = calculateProfileCompatibilityPreviewScore(a, b);
    expect(result.readinessScore).toBe(17);
    expect(result.overallScore).toBe(46);
  });
});
