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
  const viewScore = Math.min(1, Math.log10(input.viewsCount + 1) / 4) * 32;
  const uniqueScore =
    Math.min(1, Math.log10(input.uniqueViewersCount + 1) / 4) * 24;
  const reactionScore =
    Math.min(1, Math.log10(input.reactionsCount + 1) / 3) * 16;

  return Math.round(
    mediaScore + videoScore + viewScore + uniqueScore + reactionScore
  );
}
