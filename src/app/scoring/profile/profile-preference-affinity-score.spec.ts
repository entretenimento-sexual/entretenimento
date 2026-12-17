import { describe, expect, it } from 'vitest';

import {
  averageOrNeutral,
  calculateProfilePreferenceAffinityScore,
  NEUTRAL_SCORE,
  uniqueTokens,
} from './profile-preference-affinity-score';

describe('profile preference affinity', () => {
  it('preserves neutral inactive selection', () => {
    expect(calculateProfilePreferenceAffinityScore([], ['a'])).toEqual({
      active: false, score: 0.5, availableCount: 0, matches: 0,
    });
  });

  it.each([undefined, null, []])('reports missing candidate values: %s', (values) => {
    expect(calculateProfilePreferenceAffinityScore(['a'], values)).toEqual({
      active: true, score: 0, availableCount: 0, matches: 0,
    });
  });

  it('distinguishes mismatch from missing values', () => {
    expect(calculateProfilePreferenceAffinityScore(['a'], ['b'])).toEqual({
      active: true, score: 0, availableCount: 1, matches: 0,
    });
  });

  it('uses unique wanted count, not union or available count', () => {
    expect(calculateProfilePreferenceAffinityScore([' a ', 'a', 'b', ''], ['a', 'a', 'c'])).toEqual({
      active: true, score: 0.5, availableCount: 2, matches: 1,
    });
  });

  it('keeps exact case-sensitive matching', () => {
    expect(calculateProfilePreferenceAffinityScore(['A'], ['a']).score).toBe(0);
    expect(calculateProfilePreferenceAffinityScore(['a'], ['a', 'b']).score).toBe(1);
  });

  it('preserves normalization of unknown values', () => {
    expect(uniqueTokens([' a ', null, 1, 'a', '', 'B'])).toEqual(['a', 'B']);
  });

  it('averages active components equally and preserves neutral fallback', () => {
    expect(averageOrNeutral([])).toBe(NEUTRAL_SCORE);
    expect(averageOrNeutral([0, 0.5, 1])).toBe(0.5);
    expect(averageOrNeutral([0, 1])).toBe(0.5);
    expect(averageOrNeutral([-2])).toBe(0);
    expect(averageOrNeutral([2])).toBe(1);
    expect(averageOrNeutral([NaN])).toBeNaN();
  });
});
