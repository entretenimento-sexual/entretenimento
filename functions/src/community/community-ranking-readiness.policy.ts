// Shared operational readiness; callers retain their own normalization and decisions.
import {
  COMMUNITY_ACTIVITY_MOMENTUM_MODEL_VERSION,
  COMMUNITY_DISCOVERY_CANDIDATE_SCORE_VERSION,
} from '../scoring/community/community-ranking-candidate-v3.policy';
import { COMMUNITY_DISCOVERY_SCORE_VERSION } from '../scoring/community/community-ranking.policy';
import { isCommunityRankingV3ProductionEvidenceReady } from './community-ranking-v3-promotion-evidence.policy';

export const COMMUNITY_DISCOVERY_V3_RANKING_MODE =
  `score_v${COMMUNITY_DISCOVERY_CANDIDATE_SCORE_VERSION}` as const;

export function resolveCommunityRankingV2Readiness(
  config: Record<string, unknown>,
  runtime: Record<string, unknown>
) {
  if (config['discoveryScoreIndexReady'] !== true) {
    return 'score_index_not_ready' as const;
  }
  if (runtime['ready'] !== true) {
    return 'score_backfill_not_ready' as const;
  }
  if (
    Number(runtime['completedScoreVersion'])
      !== COMMUNITY_DISCOVERY_SCORE_VERSION
  ) {
    return 'score_version_mismatch' as const;
  }
  return null;
}

export function resolveCommunityRankingV3Readiness(
  config: Record<string, unknown>,
  runtime: Record<string, unknown>,
  shadowRuntime: Record<string, unknown>
) {
  if (config['discoveryCandidateV3IndexReady'] !== true) {
    return 'candidate_index_not_ready' as const;
  }
  if (Number(runtime['completedCandidateActivityMomentumModelVersion'])
    !== COMMUNITY_ACTIVITY_MOMENTUM_MODEL_VERSION) {
    return 'candidate_runtime_not_ready' as const;
  }
  if (Number(shadowRuntime['candidateScoreVersion'])
    !== COMMUNITY_DISCOVERY_CANDIDATE_SCORE_VERSION
    || shadowRuntime['promotionReady'] !== true) {
    return 'candidate_shadow_acceptance_not_ready' as const;
  }
  if (!isCommunityRankingV3ProductionEvidenceReady(shadowRuntime)) {
    return 'candidate_real_data_not_ready' as const;
  }
  return null;
}
