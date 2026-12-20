// OBSERVE_ONLY. Supply a complete, authorized snapshot for this asset version.
// A removal or correction rebuilds its projection. A time-only read is O(1).
import { HALF_LIFE_DAYS as days, projectSignal, remainingSignal, signalSnapshot } from '../signal-relevance.shadow';
import { mediaCommentMomentum, composeMediaSignalShadow, MEDIA_SIGNAL_LIMITS, mediaRatingWeight,
  type MediaScoreBreakdown } from './media-engagement-score';
import type { CommentEvidence } from '../comment-relevance.shadow';
import { calculateMediaViewScore } from './media-audience-score';
import { normalizeVideoAudienceScore, VIDEO_AUDIENCE_CAP } from './video-audience-score';
import { RETENTION_FULL_CONFIDENCE_VIEWERS, retentionWithConfidence,
  VIDEO_RETENTION_MAX_BASIS_POINTS } from './video-retention-score';
import {
  calculatePublicProfileEngagementScore, PROFILE_VIEW_LOG_SCALE, PROFILE_REACTION_LOG_SCALE,
} from '../profile/profile-engagement-score';

export interface ActivityEvidence extends CommentEvidence {
  readonly kind: 'like' | 'reaction' | 'rating' | 'view' | 'retention';
  readonly value?: number;
}

interface Scope {
  readonly owner: string;
  readonly target: string;
  readonly kind: 'photo' | 'video';
}

function add(rows: Map<number, number>, at: number, value = 1) {
  rows.set(at, (rows.get(at) ?? 0) + value);
}

function collect(owner: string, targets: ReadonlySet<string>, events: readonly ActivityEvidence[], now: number) {
  if (!owner || !Number.isSafeInteger(now) || now <= 0) throw new Error('Invalid activity scope');
  const seen = new Map<string, ActivityEvidence>();
  const best = new Map<string, ActivityEvidence>();
  const firstView = new Map<string, number>();
  const reactions = new Map<number, number>();
  const ratings = new Map<number, number>();
  const views = new Map<number, number>();
  const unique = new Map<number, number>();
  for (const event of events) {
    const { target, id, actor, createdAt, value } = event;
    if (!target || !targets.has(target) || !id || !actor || actor === owner || event.eligible !== true ||
        !Number.isSafeInteger(createdAt) || createdAt <= 0 || createdAt > now) continue;
    const kind = event.kind === 'like' ? 'reaction' : event.kind;
    // One active reaction and one current vote per participant and asset.
    const key = JSON.stringify([target, kind, kind === 'view' || kind === 'retention' ? id : actor]);
    const prior = seen.get(key);
    if (prior) {
      if (prior.actor !== actor || prior.createdAt !== createdAt || prior.value !== value) {
        throw new Error('Conflicting activity snapshot');
      }
      continue;
    }
    seen.set(key, event);
    if (kind === 'reaction') add(reactions, createdAt);
    if (kind === 'rating') {
      if (!value || !Number.isInteger(value) || value < 1 || value > 5) throw new Error('Invalid rating');
      add(ratings, createdAt, mediaRatingWeight(1, value));
    }
    if (kind === 'view') {
      add(views, createdAt);
      firstView.set(actor, Math.min(createdAt, firstView.get(actor) ?? createdAt));
    }
    if (kind === 'retention') {
      if (!value || !Number.isInteger(value) || value < 1 || value > VIDEO_RETENTION_MAX_BASIS_POINTS) {
        throw new Error('Invalid retention');
      }
      const old = best.get(actor);
      if (!old || value > Number(old.value) || (value === old.value && createdAt < old.createdAt)) {
        best.set(actor, event);
      }
    }
  }
  for (const at of firstView.values()) add(unique, at);
  return { reactions, ratings, views, unique, best };
}

// Age the confidence mass. At equal timestamps use the full cohort mean
// before capping its influence. A repeated playback cannot renew a best result.
function retentionSnapshot(best: Map<string, ActivityEvidence>) {
  const rows = new Map<number, { sum: number; count: number }>();
  for (const event of best.values()) {
    const row = rows.get(event.createdAt) ?? { sum: 0, count: 0 };
    row.sum += Number(event.value);
    row.count++;
    rows.set(event.createdAt, row);
  }
  let at = 0;
  let mass = 0;
  let mean = 0;
  for (const [time, row] of [...rows].sort(([a], [b]) => a - b)) {
    mass *= remainingSignal(at, time, days.retention);
    mean = (mean * mass + row.sum) / (mass + row.count);
    mass = Math.min(RETENTION_FULL_CONFIDENCE_VIEWERS, mass + row.count);
    at = time;
  }
  return { at, mass, mean };
}

export function mediaSignalSnapshot(
  scope: Scope, events: readonly ActivityEvidence[], comments: readonly CommentEvidence[], now: number
) {
  const { target, owner, kind } = scope;
  if (!target) throw new Error('Missing media target');
  const rows = collect(owner, new Set([target]), events, now);
  const audience = new Map<number, number>();
  for (const [at, viewsCount] of rows.views) {
    audience.set(at, calculateMediaViewScore({ viewsCount, uniqueViewersCount: rows.unique.get(at) ?? 0 }));
  }
  return {
    target, kind, measuredAt: now,
    reactions: signalSnapshot(rows.reactions, days.reaction, MEDIA_SIGNAL_LIMITS.reaction,
      MEDIA_SIGNAL_LIMITS.reactionWeight),
    ratings: signalSnapshot(rows.ratings, days.rating, MEDIA_SIGNAL_LIMITS.ratingWeight),
    comments: mediaCommentMomentum(target, owner, comments, now),
    audience: signalSnapshot(audience, days.view, VIDEO_AUDIENCE_CAP),
    retention: retentionSnapshot(rows.best),
  };
}

export function projectMediaSignals(
  state: ReturnType<typeof mediaSignalSnapshot>,
  quality: Pick<MediaScoreBreakdown, 'qualityScore' | 'safetyScore'>,
  now: number
) {
  if (now < state.measuredAt) throw new Error('Projection precedes snapshot');
  const reactions = projectSignal(state.reactions, now, days.reaction, MEDIA_SIGNAL_LIMITS.reactionWeight);
  const ratings = projectSignal(state.ratings, now, days.rating);
  const audienceScore = normalizeVideoAudienceScore(projectSignal(state.audience, now, days.view));
  const { at, mass, mean } = state.retention;
  const retentionScore = retentionWithConfidence(
    Math.round(mean / 100), mass * remainingSignal(at, now, days.retention)
  );
  const breakdown = {
    qualityScore: quality.qualityScore, safetyScore: quality.safetyScore,
    ...(state.kind === 'video' ? { audienceScore, retentionScore } : {}),
  };
  return composeMediaSignalShadow(breakdown, reactions, ratings, state.comments, now);
}

// Profile exposure is derived from eligible media. Inventory stays structural,
// and the same person viewing several assets is unique only once per profile.
export function profileActivityShadow(
  owner: string, media: ReadonlyMap<string, 'photo' | 'video'>, events: readonly ActivityEvidence[], now: number
) {
  const rows = collect(owner, new Set(media.keys()), events, now);
  const counts = (values: Map<number, number>, lifetime: number, cap: number) =>
    projectSignal(signalSnapshot(values, lifetime, cap), now, lifetime);
  const videosCount = [...media.values()].filter(kind => kind === 'video').length;
  return calculatePublicProfileEngagementScore({
    mediaCount: media.size, videosCount, photosCount: media.size - videosCount,
    viewsCount: counts(rows.views, days.view, 10 ** PROFILE_VIEW_LOG_SCALE - 1),
    uniqueViewersCount: counts(rows.unique, days.view, 10 ** PROFILE_VIEW_LOG_SCALE - 1),
    reactionsCount: counts(rows.reactions, days.reaction, 10 ** PROFILE_REACTION_LOG_SCALE - 1),
  });
}
