import { authorRatingPoints, authorRatingUnits } from './author-rating-credit.policy';
import { PRIVATE_VISIT_HISTORY_MAX_AGE_MS } from '../../discovery/private-visit-history.policy';

// Server-side experiment only. Supply a current, authorized snapshot, never client payloads.
export interface AuthorEvidence {
  readonly eventId: string;
  readonly authorUid: string;
  readonly actorUid: string;
  readonly kind: 'photo-rating' | 'video-completion' | 'community-reply';
  readonly occurredAtMs: number;
  readonly publicAndEligible: boolean;
}

const DOMAINS = {
  'photo-rating': 'photo',
  'video-completion': 'video',
  'community-reply': 'community',
} as const;

// R1.4.21 sensitivity parameter, not a production threshold.
export const PARTICIPANTS_PER_DOMAIN = 5;

export function validUid(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

// Identify the original action, never a projection, aggregate or delivery ID.
// Video completion remains a logical test key, not a Firestore collection.
function matchesSource(event: AuthorEvidence): boolean {
  const parts = event.eventId.split('/');
  if (!parts.every(validUid)) return false;
  const [root, id, collection, , child, actor, nested] = parts;
  switch (event.kind) {
  case 'photo-rating':
    return parts.length === 6 && root === 'public_profiles' && id === event.authorUid &&
      collection === 'public_photos' && child === 'ratings' && actor === event.actorUid;
  case 'video-completion':
    return parts.length === 4 && root === 'video-completion' && id === event.authorUid &&
      parts[3] === event.actorUid;
  case 'community-reply':
    return root === 'community_feed_posts' && collection === 'items' &&
      (parts.length === 4 || (child === 'comments' &&
        (parts.length === 6 || (parts.length === 8 && nested === 'replies'))));
  }
}

export function collectParticipants(
  ownerUid: string,
  events: readonly AuthorEvidence[],
  nowMs: number,
  creditedSources: ReadonlySet<string> = new Set()
) {
  const participants = {
    photo: new Set<string>(),
    video: new Set<string>(),
    community: new Set<string>(),
  };
  const credited = { photo: new Set<string>(), video: new Set<string>(), community: new Set<string>() };
  const seen = new Map<string, AuthorEvidence>();
  for (const event of events) {
    if (!event || typeof event.eventId !== 'string' || !event.eventId.trim() ||
        event.authorUid !== ownerUid || !validUid(event.actorUid) ||
        typeof event.kind !== 'string' || !Object.hasOwn(DOMAINS, event.kind) || !matchesSource(event) ||
        !Number.isSafeInteger(event.occurredAtMs) || event.occurredAtMs <= 0) {
      throw new Error('Invalid author evidence.');
    }
    const previous = seen.get(event.eventId);
    if (previous) {
      if (previous.actorUid !== event.actorUid || previous.kind !== event.kind ||
          previous.occurredAtMs !== event.occurredAtMs || previous.publicAndEligible !== event.publicAndEligible) {
        throw new Error('Conflicting author evidence.');
      }
      continue;
    }
    seen.set(event.eventId, event);
    if (event.publicAndEligible !== true || event.actorUid === ownerUid ||
        event.occurredAtMs > nowMs || nowMs - event.occurredAtMs >= PRIVATE_VISIT_HISTORY_MAX_AGE_MS) continue;
    const domain = DOMAINS[event.kind];
    participants[domain].add(event.actorUid);
    if (creditedSources.has(event.eventId)) credited[domain].add(event.actorUid);
  }

  return { participants, credited };
}

export function summarizeAuthorship(
  ownerUid: string,
  events: readonly AuthorEvidence[],
  nowMs: number,
  creditedSources: ReadonlySet<string> = new Set()
) {
  const { participants, credited } = collectParticipants(ownerUid, events, nowMs, creditedSources);
  // Only current eligible sources occupy slots. Apply the cap before subtracting.
  function remaining(domain: keyof typeof participants) {
    const total = Math.min(PARTICIPANTS_PER_DOMAIN, participants[domain].size);
    const used = Math.min(PARTICIPANTS_PER_DOMAIN, credited[domain].size);
    return (total - used) / PARTICIPANTS_PER_DOMAIN;
  }
  const photo = remaining('photo');
  const video = remaining('video');
  const community = remaining('community');
  return { photo, video, community, contribution: (photo + video + community) / 3 };
}

// R1.6.6 OBSERVE_ONLY. The joint mean still includes every rating.
// Each isolated domain limits how much of that support can go there.
export function mediaAllocation(items: ReadonlyMap<string, number>, flexible: boolean) {
  const units = authorRatingUnits(items);
  const total = units.photos + units.videos;
  if (!flexible || !units.photos || !units.videos) return { ...units, movable: 0 };

  const photoItems = new Map<string, number>();
  const videoItems = new Map<string, number>();
  for (const [key, value] of items) {
    if (key.startsWith('photo/')) photoItems.set(key, value);
    else videoItems.set(key, value);
  }
  const photoLimit = authorRatingUnits(photoItems).photos;
  const videoLimit = authorRatingUnits(videoItems).videos;
  const photos = Math.max(0, total - videoLimit);
  const videos = Math.max(0, total - photoLimit);
  return { photos, videos, movable: Math.max(0, total - photos - videos) };
}

// Equal concave curves maximize the sum at the feasible point closest to a tie.
// The sum of individual intervals is an interval, so no search over media splits.
export function balancedPoints(photos: number, videos: number, movable: number) {
  if (!movable) return authorRatingPoints(photos, videos);
  const total = photos + videos + movable;
  const assigned = Math.max(photos, Math.min(photos + movable, total / 2));
  return authorRatingPoints(assigned, total - assigned);
}

// Keep the persisted scale. Larger sets can have non-integral ticks.
// Snap only floating-point noise, leaving rounding to the canonical curve.
const UNIT_SCALE = 3360;
function ticks(value: number) {
  const scaled = value * UNIT_SCALE;
  const nearest = Math.round(scaled);
  return Math.abs(scaled - nearest) < 1e-9 ? nearest : scaled;
}

type MediaTicks = { photo: number; video: number; movable: number };
export type Contributor = MediaTicks & { community: number; shared: boolean };
type Group = MediaTicks & { count: number };
export type CreditSummary = MediaTicks & { community: number; shared: Group[] };

const groupKey = (row: MediaTicks) => [row.photo, row.video, row.movable].join('/');
const support = (row: MediaTicks) => row.photo + row.video + row.movable;

// R1.6.9. A group of n identical voters offers every integer from 0 to
// 2n half-shares of media. The remaining halves go to community.
type SearchProbe = (transitions: number, states: number) => void;
function groupedCredit(base: CreditSummary, probe?: SearchProbe) {
  const groups = base.shared;
  const halves = groups.reduce((sum, group) => sum + 2 * group.count, 0);
  const scale = 2 * UNIT_SCALE;
  function points(used: number, p: number, v: number, m: number) {
    const media = balancedPoints(p / scale, v / scale, m / scale);
    const replies = authorRatingPoints(base.community + (halves - used) / 2, 0);
    return Math.round(1000 * (media + replies));
  }
  const start = { photo: 2 * base.photo, video: 2 * base.video, movable: 2 * base.movable, used: 0 };
  let best = points(0, start.photo, start.video, start.movable);
  if (!halves) return best / 1000;

  // R1.6.11. For k media halves, the k largest supports bound their sum.
  // Even assigning every movable unit to one domain cannot exceed its cap.
  // Use all groups for each cap, so this relaxation includes every feasible split.
  let photoCap = start.photo + start.movable;
  let videoCap = start.video + start.movable;
  for (const group of groups) {
    photoCap += 2 * group.count * (group.photo + group.movable);
    videoCap += 2 * group.count * (group.video + group.movable);
  }
  const ordered = [...groups].sort((a, b) => support(b) - support(a) ||
    (a.photo - a.video) - (b.photo - b.video));
  const bounds = [best];
  let { photo, video, movable, used } = start;
  const left = ordered.map(group => 2 * group.count);
  for (let lo = 0; lo < ordered.length;) {
    let hi = lo;
    while (hi + 1 < ordered.length && support(ordered[hi + 1]) === support(ordered[lo])) hi++;
    // Among equal supports, try to fill the weaker domain first.
    while (lo <= hi) {
      const index = photo > video ? lo : hi;
      const group = ordered[index];
      used++;
      photo += group.photo;
      video += group.video;
      movable += group.movable;
      best = Math.max(best, points(used, photo, video, movable));
      const total = photo + video + movable;
      const minPhoto = Math.max(start.photo, total - videoCap);
      const minVideo = Math.max(start.video, total - photoCap);
      bounds.push(points(used, minPhoto, minVideo, total - minPhoto - minVideo));
      left[index]--;
      if (!left[index]) {
        if (index === lo) lo++;
        else hi--;
      }
    }
    while (lo < ordered.length && !left[lo]) lo++;
  }
  if (groups.length === 1 || bounds.every(bound => bound <= best)) return best / 1000;

  // Try a feasible prefix favouring the scarcer domain. This ordering
  // supplies a lower bound only. Unresolved cases still use exact search.
  const scarce = photoCap < videoCap ? 'photo' : 'video';
  const capacity = (row: MediaTicks) => row[scarce] + row.movable;
  ordered.sort((a, b) => capacity(b) - capacity(a) || support(b) - support(a));
  let pSum = start.photo;
  let vSum = start.video;
  let free = start.movable;
  let kSum = 0;
  for (const group of ordered) {
    for (let i = 0; i < 2 * group.count; i++) {
      pSum += group.photo;
      vSum += group.video;
      free += group.movable;
      kSum++;
      if (bounds[kSum] > best) best = Math.max(best, points(kSum, pSum, vSum, free));
    }
  }
  const first = bounds.findIndex(bound => bound > best);
  if (first < 0) return best / 1000;
  let last = halves;
  while (bounds[last] <= best) last--;

  // Sparse dynamic programming. Equal half count and fixed portions give
  // identical continuations. Only the largest flexible remainder can win.
  const byCount = [...groups].sort((a, b) => a.count - b.count);
  let states = [start];
  let remaining = halves;
  let transitions = 0;
  for (const group of byCount) {
    const limit = 2 * group.count;
    remaining -= limit;
    const next = new Map<string, typeof start>();
    for (const row of states) {
      const min = Math.max(0, first - remaining - row.used);
      const max = Math.min(limit, last - row.used);
      for (let i = min; i <= max; i++) {
        if (probe && ++transitions % 4096 === 0) probe(transitions, states.length + next.size);
        const k = row.used + i;
        const p = row.photo + i * group.photo;
        const v = row.video + i * group.video;
        const m = row.movable + i * group.movable;
        if (!remaining) {
          if (bounds[k] > best) best = Math.max(best, points(k, p, v, m));
          continue;
        }
        const key = [k, p, v].join('/');
        const prev = next.get(key);
        if (!prev || prev.movable < m) next.set(key, { used: k, photo: p, video: v, movable: m });
      }
    }
    probe?.(transitions, states.length + next.size);
    states = [...next.values()];
  }
  return best / 1000;
}

// Persist counts, not a growing list of participant IDs in the summary.
export function incrementalCredit(
  seed: { summary: CreditSummary; uid: string; previous?: Contributor } | undefined,
  context: { owner: string; now: number }
) {
  const current = new Map<string, Contributor>();
  if (seed?.previous) current.set(seed.uid, seed.previous);
  const groups = new Map<string, Group>();
  for (const row of seed?.summary.shared ?? []) groups.set(groupKey(row), { ...row });
  let photo = seed?.summary.photo ?? 0;
  let video = seed?.summary.video ?? 0;
  let movable = seed?.summary.movable ?? 0;
  let community = seed?.summary.community ?? 0;

  function summary() {
    const shared = [...groups].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([, row]) => ({ ...row }));
    return { photo, video, movable, community, shared };
  }

  function snapshot(uid: string) {
    return { summary: summary(), fixed: current.get(uid) };
  }

  function score(probe?: SearchProbe) {
    return groupedCredit(summary(), probe);
  }

  function apply(row: Contributor, delta: 1 | -1) {
    if (!row.shared) {
      photo += delta * row.photo;
      video += delta * row.video;
      movable += delta * row.movable;
      community += delta * row.community;
      return;
    }
    const key = groupKey(row);
    const count = (groups.get(key)?.count ?? 0) + delta;
    if (count < 0) throw new Error('Missing shared contribution');
    if (count === 0) groups.delete(key);
    else groups.set(key, { photo: row.photo, video: row.video, movable: row.movable, count });
  }

  // Notifications identify a voter. Replace only that voter's current
  // authorized snapshot, regardless of delivery order or previous values.
  function replace(uid: string, items: ReadonlyMap<string, number>, events: AuthorEvidence[], blocked = false) {
    if (seed && uid !== seed.uid) throw new Error('Wrong contributor');
    if (!validUid(uid) || events.some(event => event.actorUid !== uid)) throw new Error('Invalid snapshot');
    const eligible = !blocked && uid !== context.owner;
    const units = mediaAllocation(eligible ? items : new Map<string, number>(), true);
    const reply = eligible && collectParticipants(context.owner, events, context.now).participants.community.has(uid);
    const shared = reply && units.photos + units.videos + units.movable > 0;
    const previous = current.get(uid);
    const next = {
      photo: ticks(units.photos), video: ticks(units.videos), movable: ticks(units.movable),
      community: Number(reply && !shared), shared,
    };
    if (previous) apply(previous, -1);
    if (support(next) || next.community) {
      apply(next, 1);
      current.set(uid, next);
    } else current.delete(uid);
  }

  function refresh(uid: string, items: ReadonlyMap<string, number>, events: AuthorEvidence[], blocked = false) {
    replace(uid, items, events, blocked);
    return score();
  }

  return { refresh, replace, score, snapshot, size: () => current.size };
}
