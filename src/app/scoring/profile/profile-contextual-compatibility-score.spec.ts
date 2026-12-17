import { describe, expect, it } from 'vitest';

import { calculateProfileContextualCompatibilityScore } from './profile-contextual-compatibility-score';

describe('calculateProfileContextualCompatibilityScore', () => {
  it('preserves the 70/30 composition and endpoints', () => {
    expect(calculateProfileContextualCompatibilityScore(1, 0)).toBeCloseTo(0.7);
    expect(calculateProfileContextualCompatibilityScore(0, 1)).toBeCloseTo(0.3);
    expect(calculateProfileContextualCompatibilityScore(0, 0)).toBe(0);
    expect(calculateProfileContextualCompatibilityScore(1, 1)).toBe(1);
  });

  it('normalizes legacy percentage scores before composing', () => {
    expect(calculateProfileContextualCompatibilityScore(80, 0.4)).toBeCloseTo(0.68);
    expect(calculateProfileContextualCompatibilityScore(0.8, 0.4)).toBeCloseTo(0.68);
    expect(calculateProfileContextualCompatibilityScore(1.01, 0)).toBeCloseTo(0.00707);
  });

  it.each([undefined, null, '80', NaN, Infinity, -Infinity])(
    'uses the historical neutral fallback for %s',
    (value) => {
      expect(calculateProfileContextualCompatibilityScore(value, 0.5)).toBeCloseTo(0.5);
    }
  );

  it('clamps the input compatibility and final composition', () => {
    expect(calculateProfileContextualCompatibilityScore(-5, 1)).toBeCloseTo(0.3);
    expect(calculateProfileContextualCompatibilityScore(200, 0)).toBeCloseTo(0.7);
    expect(calculateProfileContextualCompatibilityScore(0, -1)).toBe(0);
    expect(calculateProfileContextualCompatibilityScore(1, 2)).toBe(1);
  });

  it('does not convert the composition into an eligibility decision', () => {
    expect(calculateProfileContextualCompatibilityScore(0, 0.5)).toBeCloseTo(0.15);
  });

  it('preserves NaN propagation from a non-finite preference score', () => {
    expect(calculateProfileContextualCompatibilityScore(0.5, NaN)).toBeNaN();
  });
});
