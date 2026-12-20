import {
  accumulateComments, commentPulses, MEDIA_COMMENT_HALF_LIFE_DAYS, projectCommentUnits,
} from '../comment-relevance.shadow';
import type { CommentEvidence, CommentMomentum, CommentPulse } from '../comment-relevance.shadow';

function engagementWeight(reactionsCount: number, commentsCount: number, ratingWeight: number): number {
  return reactionsCount * 2 + commentsCount * 4 + ratingWeight;
}

const COMMENT_WEIGHT = engagementWeight(0, 1, 0);
const ENGAGEMENT_SCALE = 18;
const ENGAGEMENT_CAP = Math.expm1(100 / ENGAGEMENT_SCALE);
export const MEDIA_SIGNAL_LIMITS = Object.freeze({
  reaction: ENGAGEMENT_CAP / engagementWeight(1, 0, 0),
  reactionWeight: engagementWeight(1, 0, 0),
  ratingWeight: ENGAGEMENT_CAP,
});

export function mediaRatingWeight(ratingsCount: number, ratingAverage: number) {
  return ratingsCount * (ratingAverage / 5) * 3;
}

export interface MediaScoreBreakdown {
  rankingScore: number;
  qualityScore: number;
  engagementScore: number;
  /** null significa conteúdo ainda não avaliado; nunca equivale a segurança máxima. */
  safetyScore: number | null;
  /** Sinal opcional de audiência qualificada usado por vídeos. */
  audienceScore?: number;
  /** Retenção confiável agregada por viewer, usada somente por vídeos. */
  retentionScore?: number;
}

export interface MediaEngagementInput {
  reactionsCount: number;
  commentsCount: number;
  ratingsCount?: number;
  ratingAverage?: number;
  currentBreakdown?: Partial<MediaScoreBreakdown> | null;
}

export interface MediaEngagementResult {
  score: number;
  engagementScore: number;
  scoreBreakdown: MediaScoreBreakdown;
}

export function normalizeMediaCount(value: unknown): number {
  const count = Number(value ?? 0);

  if (!Number.isFinite(count) || count < 0) {
    return 0;
  }

  return Math.floor(count);
}

export function normalizeMediaScore(value: unknown): number {
  const score = Number(value ?? 0);

  if (!Number.isFinite(score)) {
    return 0;
  }

  return Math.max(0, Math.min(100, Math.round(score)));
}

export function normalizeMediaRatingAverage(value: unknown): number {
  const rating = Number(value ?? 0);

  if (!Number.isFinite(rating)) {
    return 0;
  }

  return Math.max(0, Math.min(5, rating));
}

export function buildMediaEngagementScore(
  input: MediaEngagementInput
): MediaEngagementResult {
  return composeEngagement(input, normalizeMediaCount(input.commentsCount));
}

function composeEngagement(input: MediaEngagementInput, commentsCount: number): MediaEngagementResult {
  const reactionsCount = normalizeMediaCount(input.reactionsCount);
  const ratingsCount = normalizeMediaCount(input.ratingsCount);
  const ratingAverage = normalizeMediaRatingAverage(input.ratingAverage);
  return composeMediaSignals(input, reactionsCount, commentsCount, mediaRatingWeight(ratingsCount, ratingAverage));
}

function composeMediaSignals(
  input: MediaEngagementInput, reactionsCount: number, commentsCount: number, ratingWeight: number
): MediaEngagementResult {
  const weightedEngagement = engagementWeight(reactionsCount, commentsCount, ratingWeight);
  const engagementScore = normalizeMediaScore(
    Math.round(Math.log1p(weightedEngagement) * ENGAGEMENT_SCALE)
  );
  const currentBreakdown = input.currentBreakdown ?? {};
  const hasAudienceScore =
    currentBreakdown.audienceScore !== undefined &&
    currentBreakdown.audienceScore !== null;
  const hasRetentionScore =
    currentBreakdown.retentionScore !== undefined &&
    currentBreakdown.retentionScore !== null;
  const audienceScore = hasAudienceScore
    ? normalizeMediaScore(currentBreakdown.audienceScore)
    : undefined;
  const retentionScore = hasRetentionScore
    ? normalizeMediaScore(currentBreakdown.retentionScore)
    : undefined;
  const hasVideoSignals = audienceScore !== undefined || retentionScore !== undefined;
  const safetyScore =
    currentBreakdown.safetyScore === undefined ||
    currentBreakdown.safetyScore === null
      ? null
      : normalizeMediaScore(currentBreakdown.safetyScore);
  const scoreBreakdown: MediaScoreBreakdown = {
    qualityScore: normalizeMediaScore(currentBreakdown.qualityScore ?? 0),
    safetyScore,
    engagementScore,
    rankingScore: 0,
    ...(audienceScore === undefined ? {} : { audienceScore }),
    ...(retentionScore === undefined ? {} : { retentionScore }),
  };

  scoreBreakdown.rankingScore = scoreBreakdown.safetyScore === null
    ? 0
    : normalizeMediaScore(
      Math.round(
        hasVideoSignals
          ? scoreBreakdown.qualityScore * 0.20 +
            scoreBreakdown.engagementScore * 0.30 +
            (audienceScore ?? 0) * 0.10 +
            (retentionScore ?? 0) * 0.10 +
            scoreBreakdown.safetyScore * 0.30
          : scoreBreakdown.qualityScore * 0.25 +
            scoreBreakdown.engagementScore * 0.45 +
            scoreBreakdown.safetyScore * 0.30
      )
    );

  return {
    score: scoreBreakdown.rankingScore,
    engagementScore,
    scoreBreakdown,
  };
}

export function mediaCommentMomentum(
  target: string, owner: string, events: readonly CommentEvidence[], now: number
): CommentMomentum {
  return advanceMediaComments(commentPulses(target, owner, events, now));
}

// Incremental input is an ordered, deduplicated stream of eligible pulses.
// Rebuild from the canonical snapshot for corrections or reordered deliveries.
export function advanceMediaComments(pulses: readonly CommentPulse[], initial?: CommentMomentum) {
  if (initial && pulses.length && pulses[0].at <= initial.at) throw new Error('Rebuild comment momentum');
  const cap = ENGAGEMENT_CAP / COMMENT_WEIGHT;
  return accumulateComments(pulses, MEDIA_COMMENT_HALF_LIFE_DAYS, cap, COMMENT_WEIGHT, initial);
}

// No counter backfill: a lifetime total cannot tell us the age of comments.
export function buildMediaCommentShadow(input: MediaEngagementInput, state: CommentMomentum, now: number) {
  const units = projectCommentUnits(state, now, MEDIA_COMMENT_HALF_LIFE_DAYS, COMMENT_WEIGHT);
  const effective = Math.min(normalizeMediaCount(input.commentsCount), units);
  return composeEngagement(input, effective);
}

export function composeMediaSignalShadow(
  breakdown: Partial<MediaScoreBreakdown>, reactions: number, ratingWeight: number,
  comments: CommentMomentum, now: number
) {
  const units = projectCommentUnits(comments, now, MEDIA_COMMENT_HALF_LIFE_DAYS, COMMENT_WEIGHT);
  return composeMediaSignals({ currentBreakdown: breakdown, reactionsCount: 0, commentsCount: 0 },
    reactions, units, ratingWeight);
}
