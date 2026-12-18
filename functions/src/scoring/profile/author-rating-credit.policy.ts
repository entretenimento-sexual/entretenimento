// R1.5.9 OBSERVE_ONLY. One owner, one eligible snapshot. Map by actor UID
// and current item key (photo/id or video/id). Never accept client maps.
export function calculateAuthorRatingCredit(
  rows: ReadonlyMap<string, ReadonlyMap<string, number>>
): number {
  let photos = 0;
  let videos = 0;
  const support = (rating: number) => Math.max(0, (rating - 3) / 2);
  for (const items of rows.values()) {
    if (!items.size) continue;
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
    if (!units) continue;
    const share = support(photoMean) / (support(photoMean) + support(videoMean));
    photos += units * share;
    videos += units * (1 - share);
  }
  const curve = (units: number) => units / (units + 5);
  return Math.round(840 * (curve(photos) + curve(videos))) / 1000;
}
