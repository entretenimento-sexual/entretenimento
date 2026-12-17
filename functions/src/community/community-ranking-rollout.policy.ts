// functions/src/community/community-ranking-rollout.policy.ts
// -----------------------------------------------------------------------------
// COMMUNITY RANKING ROLLOUT POLICY
// -----------------------------------------------------------------------------
// Cutover canônico de ranking. Durante OBSERVE_ONLY, v3 permanece shadow mesmo
// que a evidência técnica já esteja pronta. Rollback para v2/legacy continua
// explícito e disponível.
// -----------------------------------------------------------------------------

import {
  isCommunityCalibrationChangeAllowed,
} from './community-calibration-stage.policy';
import {
  COMMUNITY_DISCOVERY_CANDIDATE_SCORE_VERSION,
} from '../scoring/community/community-ranking-candidate-v3.policy';
import {
  COMMUNITY_DISCOVERY_RANKING_MODE,
  COMMUNITY_DISCOVERY_SCORE_VERSION,
} from '../scoring/community/community-ranking.policy';
import {
  COMMUNITY_DISCOVERY_V3_RANKING_MODE,
  resolveCommunityRankingV2Readiness,
  resolveCommunityRankingV3Readiness,
} from './community-ranking-readiness.policy';

export { COMMUNITY_DISCOVERY_V3_RANKING_MODE } from './community-ranking-readiness.policy';

export type CommunityRankingRolloutAction =
  | 'enable_current'
  | 'promote_v3'
  | 'rollback_v2'
  | 'rollback_legacy';

export type CommunityRankingRolloutDenialReason =
  | 'score_index_not_ready'
  | 'score_backfill_not_ready'
  | 'score_version_mismatch'
  | 'candidate_index_not_ready'
  | 'candidate_runtime_not_ready'
  | 'candidate_shadow_acceptance_not_ready'
  | 'candidate_real_data_not_ready'
  | 'calibration_observation_only'
  | null;

export interface CommunityRankingRolloutDecision {
  allowed: boolean;
  action: CommunityRankingRolloutAction;
  targetMode:
    | 'legacy'
    | typeof COMMUNITY_DISCOVERY_RANKING_MODE
    | typeof COMMUNITY_DISCOVERY_V3_RANKING_MODE;
  scoreVersion: number;
  denialReason: CommunityRankingRolloutDenialReason;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

export function evaluateCommunityRankingRollout(input: {
  action: CommunityRankingRolloutAction;
  rawConfig: unknown;
  rawRuntime: unknown;
  rawShadowRuntime?: unknown;
}): Readonly<CommunityRankingRolloutDecision> {
  if (input.action === 'rollback_legacy') {
    return {
      allowed: true,
      action: input.action,
      targetMode: 'legacy',
      scoreVersion: COMMUNITY_DISCOVERY_SCORE_VERSION,
      denialReason: null,
    };
  }

  const config = asRecord(input.rawConfig);
  const runtime = asRecord(input.rawRuntime);
  const shadowRuntime = asRecord(input.rawShadowRuntime);
  const v2Denial = resolveCommunityRankingV2Readiness(config, runtime);

  if (input.action === 'enable_current' || input.action === 'rollback_v2') {
    if (v2Denial) {
      return {
        allowed: false,
        action: input.action,
        targetMode: COMMUNITY_DISCOVERY_RANKING_MODE,
        scoreVersion: COMMUNITY_DISCOVERY_SCORE_VERSION,
        denialReason: v2Denial,
      };
    }

    return {
      allowed: true,
      action: input.action,
      targetMode: COMMUNITY_DISCOVERY_RANKING_MODE,
      scoreVersion: COMMUNITY_DISCOVERY_SCORE_VERSION,
      denialReason: null,
    };
  }

  if (v2Denial) {
    return {
      allowed: false,
      action: input.action,
      targetMode: COMMUNITY_DISCOVERY_V3_RANKING_MODE,
      scoreVersion: COMMUNITY_DISCOVERY_CANDIDATE_SCORE_VERSION,
      denialReason: v2Denial,
    };
  }

  const v3Denial = resolveCommunityRankingV3Readiness(config, runtime, shadowRuntime);
  if (v3Denial) {
    return {
      allowed: false,
      action: input.action,
      targetMode: COMMUNITY_DISCOVERY_V3_RANKING_MODE,
      scoreVersion: COMMUNITY_DISCOVERY_CANDIDATE_SCORE_VERSION,
      denialReason: v3Denial,
    };
  }

  // Mesmo com evidência suficiente, o cutover permanece congelado até decisão
  // explícita de saída da fase OBSERVE_ONLY.
  if (!isCommunityCalibrationChangeAllowed()) {
    return {
      allowed: false,
      action: input.action,
      targetMode: COMMUNITY_DISCOVERY_V3_RANKING_MODE,
      scoreVersion: COMMUNITY_DISCOVERY_CANDIDATE_SCORE_VERSION,
      denialReason: 'calibration_observation_only',
    };
  }

  return {
    allowed: true,
    action: input.action,
    targetMode: COMMUNITY_DISCOVERY_V3_RANKING_MODE,
    scoreVersion: COMMUNITY_DISCOVERY_CANDIDATE_SCORE_VERSION,
    denialReason: null,
  };
}
