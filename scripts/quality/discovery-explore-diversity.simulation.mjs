// Offline experiment only. Pass already eligible organic cards from the same
// viewer, revision and filters. IDs from the reference can never supply cards.
export function simulateExploreDiversity(explore, recommended, scores) {
  const width = 3;
  const maxScoreGap = 2;
  if (explore.length <= width || recommended.length < width) return explore;
  const reference = new Set(recommended.slice(0, width));
  const boundary = explore.slice(0, width + 1);
  if (reference.size !== width || new Set(boundary).size !== boundary.length
    || boundary.some(id => typeof id !== 'string' || !id.trim())
    || !boundary.slice(0, width).every(id => reference.has(id))) return explore;

  const left = scores.get(boundary[width - 1]);
  const right = scores.get(boundary[width]);
  if (!Number.isFinite(left) || !Number.isFinite(right) || Math.abs(left - right) > maxScoreGap) return explore;
  const result = explore.slice();
  [result[width - 1], result[width]] = [result[width], result[width - 1]];
  return result;
}
