// SCORING-R1.4.13.1: historical preview mathematics only, not eligibility or ranking.
import type { MatchProfile } from '../../preferences/models/match-profile.model';

export interface ProfileCompatibilityPreviewScore {
  overallScore: number;
  intentScore: number;
  practiceScore: number;
  availabilityScore: number;
  discoveryModeScore: number;
  geographyScore: number;
  readinessScore: number;
}

export function calculateProfileCompatibilityPreviewScore(
  current: MatchProfile,
  target: MatchProfile
): ProfileCompatibilityPreviewScore {
  const intentScore = computeOverlapScore(
    current.search.relationshipIntents,
    target.search.relationshipIntents
  );

  const practiceScore = computeOverlapScore(
    current.search.sexualPractices,
    target.search.sexualPractices
  );

  const availabilityScore = computeAvailabilityScore(
    current.search.availableNow,
    target.search.availableNow
  );

  const discoveryModeScore = computeDiscoveryModeScore(
    current.search.discoveryMode,
    target.search.discoveryMode
  );

  const geographyScore = computeGeographyScore(
    current.search.city,
    current.search.state,
    target.search.city,
    target.search.state
  );

  const readinessScore = computeReadinessScore(current, target);

  const overallScore = Math.round(
    intentScore * 0.28 +
    practiceScore * 0.24 +
    availabilityScore * 0.14 +
    discoveryModeScore * 0.10 +
    geographyScore * 0.10 +
    readinessScore * 0.14
  );

  return {
    overallScore,
    intentScore,
    practiceScore,
    availabilityScore,
    discoveryModeScore,
    geographyScore,
    readinessScore,
  };
}

function computeOverlapScore(current: string[], target: string[]): number {
  const a = new Set((current ?? []).filter(Boolean));
  const b = new Set((target ?? []).filter(Boolean));

  if (a.size === 0 || b.size === 0) return 0;

  const intersection = [...a].filter((item) => b.has(item)).length;
  const union = new Set([...a, ...b]).size;

  if (union === 0) return 0;
  return Math.round((intersection / union) * 100);
}

function computeAvailabilityScore(currentAvailable: boolean, targetAvailable: boolean): number {
  if (currentAvailable && targetAvailable) return 100;
  if (currentAvailable || targetAvailable) return 60;
  return 25;
}

function computeDiscoveryModeScore(
  currentMode: MatchProfile['search']['discoveryMode'],
  targetMode: MatchProfile['search']['discoveryMode']
): number {
  if (currentMode === targetMode) {
    if (currentMode === 'priority') return 100;
    if (currentMode === 'discreet') return 85;
    return 75;
  }

  if (
    (currentMode === 'standard' && targetMode === 'discreet') ||
    (currentMode === 'discreet' && targetMode === 'standard')
  ) {
    return 60;
  }

  if (
    (currentMode === 'standard' && targetMode === 'priority') ||
    (currentMode === 'priority' && targetMode === 'standard')
  ) {
    return 70;
  }

  return 45;
}

function computeGeographyScore(
  currentCity: string | null,
  currentState: string | null,
  targetCity: string | null,
  targetState: string | null
): number {
  const cityA = (currentCity ?? '').trim().toLowerCase();
  const cityB = (targetCity ?? '').trim().toLowerCase();
  const stateA = (currentState ?? '').trim().toLowerCase();
  const stateB = (targetState ?? '').trim().toLowerCase();

  if (cityA && cityB && cityA === cityB) return 100;
  if (stateA && stateB && stateA === stateB) return 70;
  if (cityA || cityB || stateA || stateB) return 40;
  return 50;
}

function computeReadinessScore(current: MatchProfile, target: MatchProfile): number {
  const currentReady =
    Number(current.search.profileCompleted) +
    Number(current.search.emailVerified) +
    Number(current.search.isSubscriber);

  const targetReady =
    Number(target.search.profileCompleted) +
    Number(target.search.emailVerified) +
    Number(target.search.isSubscriber);

  return Math.round(((currentReady + targetReady) / 6) * 100);
}
