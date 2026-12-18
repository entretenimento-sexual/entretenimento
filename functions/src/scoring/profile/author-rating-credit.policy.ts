// OBSERVE_ONLY. Snapshot and incremental reconciliation share the same
// per-voter allocation and nonlinear curve. Never add rounded scores.
export function authorRatingUnits(items: ReadonlyMap<string, number>) {
  if (!items.size) return { photos: 0, videos: 0 };
  const support = (rating: number) => Math.max(0, (rating - 3) / 2);
  let photoSum = 0;
  let videoSum = 0;
  let photoCount = 0;
  let videoCount = 0;
  for (const [key, rating] of items) {
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new Error('Invalid rating');
    if (key.startsWith('photo/')) {
      photoSum += rating;
      photoCount++;
    } else if (key.startsWith('video/')) {
      videoSum += rating;
      videoCount++;
    } else throw new Error('Unknown media');
  }
  const photoMean = photoCount ? photoSum / photoCount : 0;
  const videoMean = videoCount ? videoSum / videoCount : 0;
  const domains = Number(photoCount > 0) + Number(videoCount > 0);
  const units = support((photoMean + videoMean) / domains);
  if (!units) return { photos: 0, videos: 0 };
  const share = support(photoMean) / (support(photoMean) + support(videoMean));
  return { photos: units * share, videos: units * (1 - share) };
}

export function authorRatingPoints(photos: number, videos: number): number {
  const curve = (units: number) => units / (units + 5);
  return Math.round(840 * (curve(photos) + curve(videos))) / 1000;
}

export function calculateAuthorRatingCredit(
  rows: ReadonlyMap<string, ReadonlyMap<string, number>>
): number {
  let photos = 0;
  let videos = 0;
  for (const items of rows.values()) {
    const units = authorRatingUnits(items);
    photos += units.photos;
    videos += units.videos;
  }
  return authorRatingPoints(photos, videos);
}
