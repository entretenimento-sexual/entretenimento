// OBSERVE_ONLY. Supply a complete, authorized snapshot for this asset version.
// A removal or correction rebuilds its projection. A time-only read is O(1).
import type { Firestore } from 'firebase-admin/firestore';
import { mediaWindowStore } from './media-signal-window.store';
import {
  mediaPartition, mediaStreamId, mediaWindowId, mergeMediaFragments, validateFragment,
  type MediaFragment, type MediaPulse, type MediaWindow,
} from './media-signal-window.shadow';
import { SIGNAL_DAY_MS, HALF_LIFE_DAYS as days, projectSignal, remainingSignal, signalSnapshot,
  type SignalMomentum } from '../signal-relevance.shadow';
import { advanceMediaComments, composeMediaSignalShadow, MEDIA_SIGNAL_LIMITS, mediaRatingWeight,
  type MediaScoreBreakdown } from './media-engagement-score';
import { commentPulses, type CommentEvidence } from '../comment-relevance.shadow';
import { calculateMediaViewScore } from './media-audience-score';
import { normalizeVideoAudienceScore, VIDEO_AUDIENCE_CAP } from './video-audience-score';
import { RETENTION_FULL_CONFIDENCE_VIEWERS, retentionWithConfidence,
  VIDEO_RETENTION_MAX_BASIS_POINTS } from './video-retention-score';

export interface ActivityEvidence extends CommentEvidence {
  readonly kind: 'like' | 'reaction' | 'rating' | 'view' | 'retention';
  readonly value?: number;
}

export interface ActorBaseline {
  readonly viewed?: boolean;
  readonly reacted?: boolean;
  readonly rated?: boolean;
  readonly bestBasisPoints?: number;
  readonly lastCommentDay?: number;
}

interface Scope {
  readonly owner: string;
  readonly target: string;
  readonly kind: 'photo' | 'video';
}

function add(rows: Map<number, number>, at: number, value = 1) {
  rows.set(at, (rows.get(at) ?? 0) + value);
}

export function collectMediaActivity(
  owner: string, targets: ReadonlySet<string>, events: readonly ActivityEvidence[], now: number,
  baseline?: (actor: string) => ActorBaseline
) {
  if (!owner || !Number.isSafeInteger(now) || now <= 0) throw new Error('Invalid activity scope');
  const seen = new Map<string, ActivityEvidence>();
  const best = new Map<string, ActivityEvidence>();
  const firstView = new Map<string, number>();
  const reactions = new Map<number, number>();
  const ratingCounts = new Map<number, number>();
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
    const priorActor = baseline?.(actor);
    if ((kind === 'reaction' && priorActor?.reacted) || (kind === 'rating' && priorActor?.rated)) {
      throw new Error('Rebuild changed reaction or rating');
    }
    if (kind === 'reaction') add(reactions, createdAt);
    if (kind === 'rating') {
      if (!value || !Number.isInteger(value) || value < 1 || value > 5) throw new Error('Invalid rating');
      add(ratings, createdAt, value);
      add(ratingCounts, createdAt);
    }
    if (kind === 'view') {
      add(views, createdAt);
      if (!priorActor?.viewed) firstView.set(actor, Math.min(createdAt, firstView.get(actor) ?? createdAt));
    }
    if (kind === 'retention') {
      if (!value || !Number.isInteger(value) || value < 1 || value > VIDEO_RETENTION_MAX_BASIS_POINTS) {
        throw new Error('Invalid retention');
      }
      if (priorActor?.bestBasisPoints) {
        if (value > priorActor.bestBasisPoints) throw new Error('Rebuild improved retention');
        continue;
      }
      const old = best.get(actor);
      if (!old || value > Number(old.value) || (value === old.value && createdAt < old.createdAt)) {
        best.set(actor, event);
      }
    }
  }
  for (const at of firstView.values()) add(unique, at);
  return { reactions, ratings, ratingCounts, views, unique, best };
}

function mediaPulses(
  scope: Scope, events: readonly ActivityEvidence[], comments: readonly CommentEvidence[], now: number,
  baseline?: (actor: string) => ActorBaseline
) {
  const { target, owner } = scope;
  const rows = collectMediaActivity(owner, new Set([target]), events, now, baseline);
  const pulses = new Map<number, MediaPulse>();
  function row(at: number) {
    let value = pulses.get(at);
    if (!value) {
      value = { at, reactions: 0, ratingTotal: 0, ratingCount: 0, comments: 0,
        views: 0, unique: 0,
        retentionSum: 0, retentionCount: 0 };
      pulses.set(at, value);
    }
    return value;
  }
  for (const [at, count] of rows.reactions) row(at).reactions = count;
  for (const [at, count] of rows.ratingCounts) row(at).ratingCount = count;
  for (const [at, sum] of rows.ratings) row(at).ratingTotal = sum;
  for (const [at, count] of rows.views) row(at).views = count;
  for (const [at, count] of rows.unique) row(at).unique = count;
  for (const event of rows.best.values()) {
    row(event.createdAt).retentionSum += Number(event.value);
    row(event.createdAt).retentionCount++;
  }
  for (const { at, count } of commentPulses(target, owner, comments, now)) row(at).comments = count;
  return [...pulses.values()].sort((a, b) => a.at - b.at);
}

interface RetentionState {
  at: number;
  mass: number;
  mean: number;
}

// An equal-time cohort must be complete before applying confidence or saturation.
function foldMediaPulses(
  scope: Scope, pulses: readonly MediaPulse[], now: number,
  previous?: {
    reactions: SignalMomentum; ratings: SignalMomentum; comments: SignalMomentum;
    audience: SignalMomentum; retention: RetentionState;
  }
) {
  const reactions = new Map<number, number>();
  const ratings = new Map<number, number>();
  const audience = new Map<number, number>();
  const comments = [];
  let { at, mass, mean } = previous?.retention ?? { at: 0, mass: 0, mean: 0 };
  for (const pulse of pulses) {
    const time = pulse.at;
    if (pulse.reactions) reactions.set(time, pulse.reactions);
    if (pulse.ratingCount) {
      ratings.set(time, mediaRatingWeight(pulse.ratingCount, pulse.ratingTotal / pulse.ratingCount));
    }
    if (pulse.comments) comments.push({ at: time, count: pulse.comments });
    if (pulse.views) {
      audience.set(time, calculateMediaViewScore({ viewsCount: pulse.views, uniqueViewersCount: pulse.unique }));
    }
    if (pulse.retentionCount) {
      mass *= remainingSignal(at, time, days.retention);
      mean = (mean * mass + pulse.retentionSum) / (mass + pulse.retentionCount);
      mass = Math.min(RETENTION_FULL_CONFIDENCE_VIEWERS, mass + pulse.retentionCount);
      at = time;
    }
  }
  return {
    target: scope.target, kind: scope.kind, measuredAt: now,
    reactions: signalSnapshot(reactions, days.reaction, MEDIA_SIGNAL_LIMITS.reaction,
      MEDIA_SIGNAL_LIMITS.reactionWeight, previous?.reactions),
    ratings: signalSnapshot(ratings, days.rating, MEDIA_SIGNAL_LIMITS.ratingWeight, 1, previous?.ratings),
    comments: advanceMediaComments(comments, previous?.comments),
    audience: signalSnapshot(audience, days.view, VIDEO_AUDIENCE_CAP, 1, previous?.audience),
    retention: { at, mass, mean },
  };
}

export function mediaSignalSnapshot(
  scope: Scope, events: readonly ActivityEvidence[], comments: readonly CommentEvidence[], now: number
) {
  return foldMediaPulses(scope, mediaPulses(scope, events, comments, now), now);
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

function validateActivityKind(event: ActivityEvidence) {
  if (!['like', 'reaction', 'rating', 'view', 'retention'].includes(event.kind)) {
    throw new Error('Invalid activity kind');
  }
}

// Only new, qualified events from a sealed interval. The source provides
// the participant state at the previous watermark, never lifetime totals.
export function buildMediaFragment(
  window: MediaWindow, partition: number, events: readonly ActivityEvidence[],
  comments: readonly CommentEvidence[], baseline: (actor: string) => ActorBaseline
): MediaFragment {
  const windowId = mediaWindowId(window);
  function check(event: CommentEvidence) {
    if (event.target !== window.target || !event.id || !event.actor || event.eligible !== true ||
        event.actor === window.owner || mediaPartition(event.actor) !== partition ||
        !Number.isSafeInteger(event.createdAt) || event.createdAt <= window.after || event.createdAt > window.through) {
      throw new Error('Rebuild invalid media delta');
    }
  }
  for (const event of events) {
    check(event);
    validateActivityKind(event);
  }
  const fresh = comments.filter(event => {
    check(event);
    return baseline(event.actor).lastCommentDay !== Math.floor(event.createdAt / SIGNAL_DAY_MS);
  });
  const pulses = mediaPulses(window, events, fresh, window.through, baseline);
  const fragment = { windowId, partition, pulses };
  validateFragment(window, fragment);
  return fragment;
}

export interface MediaCheckpoint {
  stream: string;
  digest: string;
  state: ReturnType<typeof mediaSignalSnapshot>;
}

export function advanceMediaWindow(
  window: MediaWindow, fragments: readonly MediaFragment[], previous?: MediaCheckpoint
): MediaCheckpoint {
  const stream = mediaStreamId(window);
  if (previous && previous.stream !== stream) throw new Error('Wrong media stream');
  const { digest, pulses } = mergeMediaFragments(window, fragments);
  if (previous?.digest === digest) return previous;
  if ((previous?.state.measuredAt ?? 0) !== window.after) throw new Error('Noncontiguous media window');
  const state = foldMediaPulses(window, pulses, window.through, previous?.state);
  return { stream, digest, state };
}

// The producer supplies the current authorized evidence for exactly one
// asset and cutoff, retaining original timestamps for edits and restorations.
export interface MediaCorrection {
  readonly target: string;
  readonly assetVersion: number;
  readonly through: number;
  readonly complete: true;
  readonly eligible: boolean;
  readonly events: readonly ActivityEvidence[];
  readonly comments: readonly CommentEvidence[];
}

export function rebuildMediaSnapshot(window: MediaWindow, snapshot: MediaCorrection) {
  mediaWindowId(window);
  if (snapshot.target !== window.target || snapshot.assetVersion !== window.assetVersion ||
      snapshot.through !== window.through || snapshot.complete !== true || typeof snapshot.eligible !== 'boolean') {
    throw new Error('Invalid media correction scope');
  }
  if (!snapshot.eligible) return null;
  function validate(event: CommentEvidence) {
    if (!event.id || event.target !== window.target || !event.actor || typeof event.eligible !== 'boolean' ||
        !Number.isSafeInteger(event.createdAt) || event.createdAt <= 0 || event.createdAt > window.through) {
      throw new Error('Invalid correction evidence');
    }
  }
  for (const event of snapshot.events) {
    validate(event);
    validateActivityKind(event);
  }
  for (const comment of snapshot.comments) validate(comment);
  return mediaSignalSnapshot(window, snapshot.events, snapshot.comments, window.through);
}

export function openMediaWindowShadow(db: Firestore, input: MediaWindow) {
  const window = { ...input };
  const store = mediaWindowStore(db, window, advanceMediaWindow);
  return {
    persist: store.persist,
    close: store.close,
    rebuild: async (expectedDigest: string, snapshot: MediaCorrection) =>
      store.replace(expectedDigest, rebuildMediaSnapshot(window, snapshot)),
  };
}
