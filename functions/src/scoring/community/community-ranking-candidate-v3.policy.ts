// functions/src/scoring/community/community-ranking-candidate-v3.policy.ts
// -----------------------------------------------------------------------------
// COMMUNITY DISCOVERY RANKING CANDIDATE V3
// -----------------------------------------------------------------------------
// Candidato shadow-only. O score v2 continua sendo o discoveryScore autoritativo.
// Esta policy mede atividade por deltas entre métricas acumuladas e mantém apenas
// momento agregado com decaimento temporal; não cria histórico por usuário.
// Sinais positivos recentes passam por shrinkage de confiança para impedir que
// amostras mínimas recebam o mesmo peso de atividade sustentada.
// -----------------------------------------------------------------------------

import { HALF_LIFE_DAYS, signalSnapshot, projectSignal } from '../signal-relevance.shadow';
import { commentPulses } from '../comment-relevance.shadow';
import type { CommentEvidence } from '../comment-relevance.shadow';
import { buildCommunityDiscoveryRanking } from './community-ranking.policy';

export const COMMUNITY_DISCOVERY_CANDIDATE_SCORE_VERSION = 3;
export const COMMUNITY_ACTIVITY_MOMENTUM_MODEL_VERSION = 2;
export const COMMUNITY_ACTIVITY_CONFIDENCE_MODEL_VERSION = 1;

export interface CommunityRankingActivityBaselineV3 {
  memberCount: number;
  postCount: number;
  mediaCount: number;
  interactionCount: number;
  measuredAt: number;
}

export interface CommunityRankingActivityMomentumV3 {
  shortTerm: number;
  mediumTerm: number;
  churnShortTerm: number;
  churnMediumTerm: number;
}

export interface CommunityRankingActivityDeltaV3 {
  memberGrowth: number;
  memberLoss: number;
  postGrowth: number;
  mediaGrowth: number;
  interactionGrowth: number;
}

export interface CommunityRankingActivityConfidenceV3 {
  modelVersion: 1;
  effectiveEvidence: number;
  confidence: number;
}

export interface CommunityDiscoveryRankingCandidateV3 {
  discoveryScore: number;
  qualityScore: number;
  activityScore: number;
  freshnessScore: number;
  safetyScore: number;
  scoreVersion: 3;
  activityMomentumModelVersion: typeof COMMUNITY_ACTIVITY_MOMENTUM_MODEL_VERSION;
  scoreUpdatedAt: number;
  activityBaseline: CommunityRankingActivityBaselineV3;
  activityMomentum: CommunityRankingActivityMomentumV3;
  activityDelta: CommunityRankingActivityDeltaV3;
  activityConfidence: CommunityRankingActivityConfidenceV3;
}

export interface CommunityDiscoveryRankingCandidateV3Input {
  rawCommunity: unknown;
  rawDiscovery?: unknown;
  now: number;
}

const DAY_MS = 24 * 60 * 60 * 1_000;
const SHORT_HALF_LIFE_DAYS = HALF_LIFE_DAYS.communityShort;
const MEDIUM_HALF_LIFE_DAYS = HALF_LIFE_DAYS.communityMedium;
const SHORT_SATURATION = 80;
const MEDIUM_SATURATION = 300;
const MAX_MOMENTUM = 10_000;
const ACTIVITY_CONFIDENCE_PRIOR_UNITS = 18;
const MEDIUM_TERM_EVIDENCE_WEIGHT = 0.20;
const V3_SCORE_WEIGHTS = Object.freeze({
  quality: 0.15,
  activity: 0.55,
  freshness: 0.30,
});

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object'
    ? value as Record<string, unknown>
    : {};
}

function normalizeCount(value: unknown): number {
  const parsed = Math.trunc(Number(value));
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.min(parsed, 1_000_000_000);
}

function normalizeTimestamp(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : null;
}

function normalizeScore(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.min(100, Math.round(parsed)));
}

function normalizeMomentum(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return Math.min(parsed, MAX_MOMENTUM);
}

function roundMomentum(value: number): number {
  return Math.round(Math.max(0, Math.min(value, MAX_MOMENTUM)) * 10_000) / 10_000;
}

function roundRatio(value: number): number {
  return Math.round(Math.max(0, Math.min(value, 1)) * 10_000) / 10_000;
}

function logarithmicSignal(value: number, saturationAt: number): number {
  if (value <= 0) return 0;
  const capped = Math.min(value, saturationAt);
  return Math.log1p(capped) / Math.log1p(saturationAt);
}

function decayForHalfLife(elapsedDays: number, halfLifeDays: number): number {
  if (elapsedDays <= 0) return 1;
  return Math.pow(0.5, elapsedDays / halfLifeDays);
}

function currentBaseline(
  rawCommunity: unknown,
  measuredAt: number
): CommunityRankingActivityBaselineV3 {
  const community = asRecord(rawCommunity);
  const metrics = asRecord(community['metrics']);

  return {
    memberCount: normalizeCount(metrics['memberCount']),
    postCount: normalizeCount(metrics['postCount']),
    mediaCount: normalizeCount(metrics['mediaCount']),
    interactionCount: normalizeCount(metrics['interactionCount']),
    measuredAt,
  };
}

function previousCandidate(rawDiscovery: unknown): Record<string, unknown> | null {
  const discovery = asRecord(rawDiscovery);
  const candidate = asRecord(discovery['rankingCandidate']);

  return Number(candidate['scoreVersion']) === COMMUNITY_DISCOVERY_CANDIDATE_SCORE_VERSION
    && Number(candidate['activityMomentumModelVersion'])
      === COMMUNITY_ACTIVITY_MOMENTUM_MODEL_VERSION
    ? candidate
    : null;
}

function previousBaseline(
  candidate: Record<string, unknown> | null
): CommunityRankingActivityBaselineV3 | null {
  if (!candidate) return null;

  const baseline = asRecord(candidate['activityBaseline']);
  const measuredAt = normalizeTimestamp(baseline['measuredAt']);
  if (!measuredAt) return null;

  return {
    memberCount: normalizeCount(baseline['memberCount']),
    postCount: normalizeCount(baseline['postCount']),
    mediaCount: normalizeCount(baseline['mediaCount']),
    interactionCount: normalizeCount(baseline['interactionCount']),
    measuredAt,
  };
}

function previousMomentum(
  candidate: Record<string, unknown> | null
): CommunityRankingActivityMomentumV3 {
  const momentum = asRecord(candidate?.['activityMomentum']);

  return {
    shortTerm: normalizeMomentum(momentum['shortTerm']),
    mediumTerm: normalizeMomentum(momentum['mediumTerm']),
    churnShortTerm: normalizeMomentum(momentum['churnShortTerm']),
    churnMediumTerm: normalizeMomentum(momentum['churnMediumTerm']),
  };
}

function resolveActivityState(
  rawCommunity: unknown,
  rawDiscovery: unknown,
  now: number
): {
  baseline: CommunityRankingActivityBaselineV3;
  momentum: CommunityRankingActivityMomentumV3;
  delta: CommunityRankingActivityDeltaV3;
} {
  const baseline = currentBaseline(rawCommunity, now);
  const candidate = previousCandidate(rawDiscovery);
  const previous = previousBaseline(candidate);

  if (!previous) {
    return {
      baseline,
      momentum: {
        shortTerm: 0,
        mediumTerm: 0,
        churnShortTerm: 0,
        churnMediumTerm: 0,
      },
      delta: {
        memberGrowth: 0,
        memberLoss: 0,
        postGrowth: 0,
        mediaGrowth: 0,
        interactionGrowth: 0,
      },
    };
  }

  const priorMomentum = previousMomentum(candidate);
  const elapsedDays = Math.max(0, now - Math.min(previous.measuredAt, now)) / DAY_MS;
  const shortDecay = decayForHalfLife(elapsedDays, SHORT_HALF_LIFE_DAYS);
  const mediumDecay = decayForHalfLife(elapsedDays, MEDIUM_HALF_LIFE_DAYS);
  const memberGrowth = Math.max(baseline.memberCount - previous.memberCount, 0);
  const memberLoss = Math.max(previous.memberCount - baseline.memberCount, 0);
  const postGrowth = Math.max(baseline.postCount - previous.postCount, 0);
  const mediaGrowth = Math.max(baseline.mediaCount - previous.mediaCount, 0);
  const interactionGrowth = Math.max(
    baseline.interactionCount - previous.interactionCount,
    0
  );

  // Publicação é o sinal principal. Interação entra com peso menor e saturação.
  // memberGrowth permanece no delta para observabilidade, mas memberCount é estoque
  // reversível: saída e reentrada do mesmo membro não provam aquisição nova.
  // Enquanto não houver sinal monotônico/canônico de primeira ativação, crescimento
  // de membros não compra momento positivo; saúde estrutural continua no baseline.
  const engagementUnits = communityUnits(postGrowth, mediaGrowth, interactionGrowth);
  const churnUnits = memberLoss * 3;

  return {
    baseline,
    momentum: {
      shortTerm: roundMomentum(
        priorMomentum.shortTerm * shortDecay + engagementUnits
      ),
      mediumTerm: roundMomentum(
        priorMomentum.mediumTerm * mediumDecay + engagementUnits
      ),
      churnShortTerm: roundMomentum(
        priorMomentum.churnShortTerm * shortDecay + churnUnits
      ),
      churnMediumTerm: roundMomentum(
        priorMomentum.churnMediumTerm * mediumDecay + churnUnits
      ),
    },
    delta: {
      memberGrowth,
      memberLoss,
      postGrowth,
      mediaGrowth,
      interactionGrowth,
    },
  };
}

function resolveActivityConfidence(
  momentum: Readonly<CommunityRankingActivityMomentumV3>
): CommunityRankingActivityConfidenceV3 {
  // O curto prazo representa a evidência principal. Uma fração do médio prazo
  // mantém continuidade sem contabilizar duas vezes, com peso cheio, o mesmo
  // conjunto de eventos. O prior equivalente exige evidência sustentada antes de
  // liberar integralmente o bônus positivo de atividade.
  const effectiveEvidence = roundMomentum(
    momentum.shortTerm
    + momentum.mediumTerm * MEDIUM_TERM_EVIDENCE_WEIGHT
  );
  const confidence = effectiveEvidence > 0
    ? effectiveEvidence / (effectiveEvidence + ACTIVITY_CONFIDENCE_PRIOR_UNITS)
    : 0;

  return {
    modelVersion: COMMUNITY_ACTIVITY_CONFIDENCE_MODEL_VERSION,
    effectiveEvidence,
    confidence: roundRatio(confidence),
  };
}

function resolveActivityScore(
  baseline: Readonly<CommunityRankingActivityBaselineV3>,
  momentum: Readonly<CommunityRankingActivityMomentumV3>,
  activityConfidence: Readonly<CommunityRankingActivityConfidenceV3>
): number {
  const shortSignal = logarithmicSignal(momentum.shortTerm, SHORT_SATURATION) * 60;
  const mediumSignal = logarithmicSignal(momentum.mediumTerm, MEDIUM_SATURATION) * 25;
  const positiveMomentumSignal =
    (shortSignal + mediumSignal) * activityConfidence.confidence;
  const memberHealthSignal = logarithmicSignal(baseline.memberCount, 250) * 15;
  const churnPenalty =
    logarithmicSignal(momentum.churnShortTerm, 40) * 20
    + logarithmicSignal(momentum.churnMediumTerm, 150) * 10;

  // Shrinkage só reduz bônus positivo incerto. Saúde estrutural de membros e
  // churn continuam independentes para que uma amostra pequena não esconda risco.
  return normalizeScore(
    positiveMomentumSignal + memberHealthSignal - churnPenalty
  );
}

export function buildCommunityDiscoveryRankingCandidateV3(
  input: Readonly<CommunityDiscoveryRankingCandidateV3Input>
): CommunityDiscoveryRankingCandidateV3 {
  const now = Number.isFinite(input.now) && input.now > 0
    ? Math.trunc(input.now)
    : Date.now();
  const v2 = buildCommunityDiscoveryRanking({
    rawCommunity: input.rawCommunity,
    rawDiscovery: input.rawDiscovery,
    now,
  });
  const activityState = resolveActivityState(
    input.rawCommunity,
    input.rawDiscovery,
    now
  );
  const activityConfidence = resolveActivityConfidence(
    activityState.momentum
  );
  const activityScore = resolveActivityScore(
    activityState.baseline,
    activityState.momentum,
    activityConfidence
  );
  const discoveryScore = v2.safetyScore === 100
    ? normalizeScore(
      v2.qualityScore * V3_SCORE_WEIGHTS.quality
      + activityScore * V3_SCORE_WEIGHTS.activity
      + v2.freshnessScore * V3_SCORE_WEIGHTS.freshness
    )
    : 0;

  return {
    discoveryScore,
    qualityScore: v2.qualityScore,
    activityScore,
    freshnessScore: v2.freshnessScore,
    safetyScore: v2.safetyScore,
    scoreVersion: COMMUNITY_DISCOVERY_CANDIDATE_SCORE_VERSION,
    activityMomentumModelVersion: COMMUNITY_ACTIVITY_MOMENTUM_MODEL_VERSION,
    scoreUpdatedAt: now,
    activityBaseline: activityState.baseline,
    activityMomentum: activityState.momentum,
    activityDelta: activityState.delta,
    activityConfidence,
  };
}

// Isolated diagnostic for the comment share of community activity. Do not
// add to V3, where interactionGrowth can already include these responses.
export function communityCommentShadow(
  target: string, owner: string, events: readonly CommentEvidence[], now: number
) {
  const pulses = commentPulses(target, owner, events, now);
  const rows = new Map<number, number>();
  for (const { at, count } of pulses) rows.set(at, (rows.get(at) ?? 0) + count);
  return timedActivityScore(rows, now);
}

function communityUnits(postGrowth: number, mediaGrowth: number, interactionGrowth: number) {
  return postGrowth * 4 + mediaGrowth * 2 + interactionGrowth;
}

interface CommunityEvent extends CommentEvidence {
  readonly kind: 'post' | 'media' | 'interaction';
}

// Authorized individual events only. Never add the comment diagnostic again.
export function communityActivityShadow(
  target: string, owner: string, events: readonly CommunityEvent[], now: number
) {
  if (!target || !owner || !Number.isSafeInteger(now) || now <= 0) throw new Error('Invalid community scope');
  const seen = new Map<string, CommunityEvent>();
  const rows = new Map<number, number>();
  for (const event of events) {
    const { id, actor, createdAt, kind } = event;
    if (target !== event.target || !id || !actor || actor === owner || event.eligible !== true ||
        !Number.isSafeInteger(createdAt) || createdAt <= 0 || createdAt > now) continue;
    const key = JSON.stringify([kind, id]);
    const prior = seen.get(key);
    if (prior && (prior.createdAt !== createdAt || prior.actor !== actor)) throw new Error('Conflicting activity');
    if (prior) continue;
    seen.set(key, event);
    const units = communityUnits(Number(kind === 'post'), Number(kind === 'media'), Number(kind === 'interaction'));
    rows.set(createdAt, (rows.get(createdAt) ?? 0) + units);
  }
  return timedActivityScore(rows, now);
}

function timedActivityScore(rows: Map<number, number>, now: number) {
  const short = signalSnapshot(rows, SHORT_HALF_LIFE_DAYS, SHORT_SATURATION);
  const medium = signalSnapshot(rows, MEDIUM_HALF_LIFE_DAYS, MEDIUM_SATURATION);
  const momentum = {
    shortTerm: projectSignal(short, now, SHORT_HALF_LIFE_DAYS),
    mediumTerm: projectSignal(medium, now, MEDIUM_HALF_LIFE_DAYS),
    churnShortTerm: 0, churnMediumTerm: 0,
  };
  const baseline = { memberCount: 0, postCount: 0, mediaCount: 0, interactionCount: 0, measuredAt: now };
  return resolveActivityScore(baseline, momentum, resolveActivityConfidence(momentum));
}
