// R2.19 — OBSERVE_ONLY. No persistence, ranking or commercial inputs.
// Allocate once per eligible interaction set, never again merely because time passed.
import { authorRatingPoints, authorRatingUnits } from './author-rating-credit.policy';
import { HALF_LIFE_DAYS, remainingSignal } from '../signal-relevance.shadow';

export const RATING_DECAY_CURVES = ['linear', 'smoothstep', 'exponential'] as const;
type Curve = typeof RATING_DECAY_CURVES[number];
interface Vote { readonly rating: number; readonly createdAt: number }
interface Share { readonly key: string; readonly createdAt: number; readonly units: number }

export function allocateRatingShares(votes: ReadonlyMap<string, Vote>, at: number, windowMs: number) {
  if (!Number.isSafeInteger(at) || at < 0 || !Number.isSafeInteger(windowMs) || windowMs <= 0) {
    throw new Error('Invalid allocation clock');
  }
  const ratings = new Map<string, number>();
  const weights = new Map<string, { weight: number; createdAt: number }>();
  let photos = 0;
  let videos = 0;
  for (const [key, vote] of votes) {
    if (!Number.isSafeInteger(vote.createdAt) || vote.createdAt < 0 || vote.createdAt > at) {
      throw new Error('Invalid vote clock');
    }
    if (at - vote.createdAt >= windowMs) continue;
    const single = authorRatingUnits(new Map([[key, vote.rating]]));
    photos += single.photos;
    videos += single.videos;
    weights.set(key, { weight: single.photos + single.videos, createdAt: vote.createdAt });
    ratings.set(key, vote.rating);
  }
  const allocation = authorRatingUnits(ratings);
  const shares: Share[] = [];
  for (const [key, { weight, createdAt }] of weights) {
    if (!weight) continue;
    const units = key.startsWith('photo/')
      ? allocation.photos * weight / photos
      : allocation.videos * weight / videos;
    if (units > 0) shares.push({ key, units, createdAt });
  }
  return { at, windowMs, shares };
}

function fraction(age: number, limit: number, curve: Curve): number {
  if (age >= limit) return 0;
  const x = age / limit;
  if (curve === 'linear') return 1 - x;
  if (curve === 'smoothstep') return (1 - x) ** 2 * (1 + 2 * x);
  const end = remainingSignal(0, limit, HALF_LIFE_DAYS.rating);
  return (remainingSignal(0, age, HALF_LIFE_DAYS.rating) - end) / (1 - end);
}

// Caller supplies current eligibility. Never infer access from an old allocation.
export function projectRatingDecay(
  allocations: ReadonlyMap<string, ReturnType<typeof allocateRatingShares>>,
  eligible: ReadonlyMap<string, ReadonlySet<string>>, now: number, curve: Curve
) {
  if (!Number.isSafeInteger(now) || now < 0 || !RATING_DECAY_CURVES.includes(curve)) {
    throw new Error('Invalid rating projection');
  }
  let photos = 0;
  let videos = 0;
  for (const [uid, allocation] of allocations) {
    if (now < allocation.at) throw new Error('Projection predates allocation');
    const allowed = eligible.get(uid);
    for (const share of allocation.shares) {
      if (!allowed?.has(share.key)) continue;
      const units = share.units * fraction(now - share.createdAt, allocation.windowMs, curve);
      if (share.key.startsWith('photo/')) photos += units;
      else videos += units;
    }
  }
  return { photos, videos, credit: authorRatingPoints(photos, videos) };
}
