// SCORING-R1.4.12.1: pure affinity, without eligibility or subscription decisions.
export const NEUTRAL_SCORE = 0.5;

export function calculateProfilePreferenceAffinityScore(
  selected: readonly string[],
  candidateValues: readonly string[] | null | undefined
): { active: boolean; score: number; availableCount: number; matches: number } {
  const wanted = uniqueTokens(selected);
  if (wanted.length === 0) {
    return { active: false, score: NEUTRAL_SCORE, availableCount: 0, matches: 0 };
  }

  const available = uniqueTokens(candidateValues ?? []);
  const availableSet = new Set(available);
  const matches = wanted.filter((value) => availableSet.has(value)).length;
  return { active: true, score: matches / wanted.length, availableCount: available.length, matches };
}

export function averageOrNeutral(values: readonly number[]): number {
  return values.length
    ? Math.max(0, Math.min(1, values.reduce((sum, value) => sum + value, 0) / values.length))
    : NEUTRAL_SCORE;
}

export function uniqueTokens(values: readonly unknown[]): string[] {
  return Array.from(new Set(values
    .filter((value): value is string => typeof value === 'string')
    .map((value) => value.trim())
    .filter(Boolean)));
}
