import assert from 'node:assert/strict';
import test from 'node:test';
import { COMMUNITY_DISCOVERY_SCORE_VERSION } from '../scoring/community/community-ranking.policy';
import {
  COMMUNITY_ACTIVITY_MOMENTUM_MODEL_VERSION,
  COMMUNITY_DISCOVERY_CANDIDATE_SCORE_VERSION,
} from '../scoring/community/community-ranking-candidate-v3.policy';
import { resolveCommunityDiscoveryRankingMode } from './community-discovery-ranking-mode.policy';
import { evaluateCommunityRankingRollout } from './community-ranking-rollout.policy';
import { COMMUNITY_DISCOVERY_V3_RANKING_MODE } from './community-ranking-readiness.policy';

test('mode and rollout share ordered readiness denials', () => {
  const config = {
    discoveryRankingMode: COMMUNITY_DISCOVERY_V3_RANKING_MODE,
    discoveryScoreIndexReady: true,
    discoveryCandidateV3IndexReady: true,
  };
  const runtime = {
    ready: true,
    completedScoreVersion: COMMUNITY_DISCOVERY_SCORE_VERSION,
    completedCandidateActivityMomentumModelVersion: COMMUNITY_ACTIVITY_MOMENTUM_MODEL_VERSION,
  };
  const shadow = {
    candidateScoreVersion: COMMUNITY_DISCOVERY_CANDIDATE_SCORE_VERSION,
    promotionReady: true,
  };
  const cases = [
    {
      config: { ...config, discoveryScoreIndexReady: false },
      runtime: {}, shadow: {}, reason: 'score_index_not_ready',
    },
    { config, runtime: {}, shadow: {}, reason: 'score_backfill_not_ready' },
    { config, runtime: { ...runtime, completedScoreVersion: 0 }, shadow: {}, reason: 'score_version_mismatch' },
    {
      config: { ...config, discoveryCandidateV3IndexReady: false },
      runtime, shadow, reason: 'candidate_index_not_ready',
    },
    {
      config, runtime: { ...runtime, completedCandidateActivityMomentumModelVersion: 0 },
      shadow, reason: 'candidate_runtime_not_ready',
    },
    { config, runtime, shadow: {}, reason: 'candidate_shadow_acceptance_not_ready' },
    { config, runtime, shadow, reason: 'candidate_real_data_not_ready' },
  ];
  for (const entry of cases) {
    assert.equal(
      resolveCommunityDiscoveryRankingMode(entry.config, entry.runtime, entry.shadow).fallbackReason,
      entry.reason
    );
    assert.equal(
      evaluateCommunityRankingRollout({
        action: 'promote_v3',
        rawConfig: entry.config,
        rawRuntime: entry.runtime,
        rawShadowRuntime: entry.shadow,
      }).denialReason,
      entry.reason
    );
  }
});
