// Pure discovery composition; not an eligibility or access decision.
// Preserve the historical percentage normalization and neutral fallback.
// SCORING-R1.4.11: no recalibration of the 70/30 composition.
export function calculateProfileContextualCompatibilityScore(
  compatibility: unknown,
  preferenceScore: number
): number {
  const canonicalCompatibility = toUnitScore(compatibility, 0.5);
  return clamp01(canonicalCompatibility * 0.7 + preferenceScore * 0.3);
}

function toUnitScore(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return clamp01(value > 1 ? value / 100 : value);
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}
