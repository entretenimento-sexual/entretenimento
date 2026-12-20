import { PRIVATE_VISIT_HISTORY_MAX_AGE_MS } from '../../discovery/private-visit-history.policy';

export const PROFILE_VIEW_LOG_SCALE = 4;
export const PROFILE_REACTION_LOG_SCALE = 3;

// Pure historical profile engagement formula (R1.4.5; no recalibration).
export function calculatePublicProfileEngagementScore(input: {
  mediaCount: number;
  photosCount: number;
  videosCount: number;
  viewsCount: number;
  uniqueViewersCount: number;
  reactionsCount: number;
}): number {
  if (
    input.mediaCount === 0 &&
    input.viewsCount === 0 &&
    input.uniqueViewersCount === 0 &&
    input.reactionsCount === 0
  ) {
    return 0;
  }

  const mediaScore = Math.min(1, input.mediaCount / 10) * 20;
  const videoScore = Math.min(1, input.videosCount / 4) * 8;
  const viewScore = Math.min(1, Math.log10(input.viewsCount + 1) / PROFILE_VIEW_LOG_SCALE) * 32;
  const uniqueScore =
    Math.min(1, Math.log10(input.uniqueViewersCount + 1) / PROFILE_VIEW_LOG_SCALE) * 24;
  const reactionScore =
    Math.min(1, Math.log10(input.reactionsCount + 1) / PROFILE_REACTION_LOG_SCALE) * 16;

  return Math.round(
    mediaScore + videoScore + viewScore + uniqueScore + reactionScore
  );
}

// OBSERVE_ONLY. A reply ages only its marginal contribution for that
// participant. Smooth the existing eligibility window down to zero.
export function profileReplyCreditShadow(
  mediaOnly: number, combined: number, lastReplyAt: number | null, now: number
): number {
  if (!Number.isSafeInteger(now) || now <= 0 || !Number.isFinite(mediaOnly) || !Number.isFinite(combined) ||
      mediaOnly < 0 || combined < 0) throw new Error('Invalid profile projection');
  if (lastReplyAt === null || !Number.isSafeInteger(lastReplyAt) || lastReplyAt <= 0 || lastReplyAt > now) {
    return mediaOnly;
  }
  const age = Math.min(1, (now - lastReplyAt) / PRIVATE_VISIT_HISTORY_MAX_AGE_MS);
  const remaining = (1 - age) ** 2 * (1 + 2 * age);
  return mediaOnly + Math.max(0, combined - mediaOnly) * remaining;
}
