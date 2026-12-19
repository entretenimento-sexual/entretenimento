import { authorRatingPoints, authorRatingUnits } from './author-rating-credit.policy';
import { sanitizeCommunityFeedProjection } from '../../community/community-feed.model';
import {
  sanitizeCommunityFeedComment, sanitizeCommunityFeedCommentReply,
} from '../../community/community-feed-comment.model';
import { resolveCommunityMembershipVisibility } from '../../community/community-membership-visibility.policy';
import { PRIVATE_VISIT_HISTORY_MAX_AGE_MS } from '../../discovery/private-visit-history.policy';
import { PROFILE_VISIT_DAY_MS } from '../../discovery/profile-visit-event.policy';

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

export const now = 20_000 * PROFILE_VISIT_DAY_MS + 12 * 3_600_000;
export const owner = 'owner';

// R1.6 OBSERVE_ONLY. Snapshots of operational documents and their
// current projections. Account, block and prior-credit decisions are inputs
// from trusted fixtures, never inferred from a public label or a counter.
type ResponseKind = 'post' | 'comment' | 'citation' | 'nested';

export function thread(kind: ResponseKind, actorUid = 'peer', communityId = 'group') {
  const community = {
    source: { type: 'community' }, visibility: 'public_preview', status: 'active',
    moderation: { state: 'active' }, ownerUid: 'founder',
    membershipDisclosure: { profileMembership: 'opt_in', policyVersion: 1 },
    metrics: { memberCount: 2, postCount: 1, mediaCount: 0 },
  };
  const membership = { status: 'active', profileVisibility: 'visible', profileVisibilityPolicyVersion: 1 };
  const base = {
    communityId, status: 'active', moderationState: 'active', author: { label: 'Pessoa' }, text: 'Mensagem',
  };
  const post = {
    ...base, postId: 'original', actorUid: owner, kind: 'text', audience: 'public_preview',
    publishedAt: now - 100, replyToPostId: null as string | null,
  };
  const parent = { ...base, postId: post.postId, commentId: 'parent', actorUid: owner, createdAt: now - 50 };
  const reply = {
    ...base, actorUid, postId: post.postId, createdAt: now,
    commentId: kind === 'nested' ? parent.commentId : 'answer', replyId: 'answer',
    replyToCommentId: kind === 'citation' ? parent.commentId : null,
  };
  const answer = {
    ...post, postId: 'answer', actorUid, publishedAt: now, replyToPostId: post.postId,
  };
  return {
    kind, communityId, community, post, projection: { ...post }, parent, reply, answer,
    answerProjection: { ...answer }, authorMember: { ...membership }, actorMember: { ...membership },
    accountsEligible: true, blocked: false,
  };
}

export function responseEvidence(row: ReturnType<typeof thread>, owner: string, now: number): AuthorEvidence[] {
  const { community, communityId, post, parent, reply, answer, kind } = row;
  if (community.source.type !== 'community' || !validUid(communityId) ||
      !resolveCommunityMembershipVisibility(community, row.authorMember).visible ||
      !resolveCommunityMembershipVisibility(community, row.actorMember).visible ||
      row.accountsEligible !== true || row.blocked !== false) return [];

  function publicPost(doc: typeof post, projection: typeof post) {
    const raw = sanitizeCommunityFeedProjection(doc.postId, doc, now);
    const visible = sanitizeCommunityFeedProjection(doc.postId, projection, now);
    return doc.communityId === communityId && raw?.audience === 'public_preview' &&
      visible?.audience === 'public_preview' && raw.item.postId === doc.postId &&
      visible.item.kind === raw.item.kind && raw.replyToPostId === visible.replyToPostId &&
      raw.item.publishedAt === visible.item.publishedAt ? raw : null;
  }

  const root = publicPost(post, row.projection);
  if (!root || !validUid(post.actorUid)) return [];
  const path = 'community_feed_posts/' + communityId + '/items/';
  function direct(recipient: string, actorUid: string, eventId: string, occurredAtMs: number, since: number) {
    if (recipient !== owner || !validUid(actorUid) || occurredAtMs < since) return [];
    return [{
      kind: 'community-reply' as const, authorUid: recipient, actorUid, occurredAtMs, eventId,
      publicAndEligible: true,
    }];
  }

  if (kind === 'post') {
    const response = publicPost(answer, row.answerProjection);
    if (!response || response.replyToPostId !== post.postId) return [];
    return direct(post.actorUid, answer.actorUid, path + answer.postId,
      response.item.publishedAt, root.item.publishedAt);
  }
  if (reply.communityId !== communityId || reply.postId !== post.postId) return [];
  const comments = path + post.postId + '/comments/';
  let since = root.item.publishedAt;
  const target = sanitizeCommunityFeedComment(parent.commentId, parent, now);
  if (kind === 'nested' || reply.replyToCommentId !== null) {
    if (!target || parent.communityId !== communityId || parent.postId !== post.postId ||
        target.item.createdAt < root.item.publishedAt) return [];
    since = target.item.createdAt;
    if (kind === 'nested') {
      const response = sanitizeCommunityFeedCommentReply(reply.replyId, reply, parent.commentId, now);
      return response ? direct(target.actorUid, response.actorUid,
        comments + parent.commentId + '/replies/' + reply.replyId, response.item.createdAt,
        target.item.createdAt) : [];
    }
    if (reply.replyToCommentId !== parent.commentId || reply.commentId === parent.commentId) return [];
  }
  const response = sanitizeCommunityFeedComment(reply.commentId, reply, now);
  if (!response) return [];
  return direct(reply.replyToCommentId ? parent.actorUid : post.actorUid, response.actorUid,
    comments + reply.commentId, response.item.createdAt, since);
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
function balancedPoints(photos: number, videos: number, movable: number) {
  if (!movable) return authorRatingPoints(photos, videos);
  const total = photos + videos + movable;
  const assigned = Math.max(photos, Math.min(photos + movable, total / 2));
  return authorRatingPoints(assigned, total - assigned);
}

// R1.6.5 OBSERVE_ONLY. Exhaustive reference for small snapshots, not a
// serving algorithm. Use the current eligible set, never a historical peak.
export function bestCurrentCredit(
  input: { ratings: Map<string, Map<string, number>>; events: AuthorEvidence[] },
  blocked: ReadonlySet<string> = new Set(),
  flexibleMedia = false
) {
  const { participants } = collectParticipants(owner, input.events, now);
  const replies = participants.community;
  const uids = new Set([...input.ratings.keys(), ...replies]);
  let photo = 0;
  let video = 0;
  let community = 0;
  let movable = 0;
  const overlaps: ReturnType<typeof mediaAllocation>[] = [];
  for (const uid of [...uids].sort()) {
    if (uid === owner || blocked.has(uid)) continue;
    if (!validUid(uid)) throw new Error('Invalid voter');
    const units = mediaAllocation(input.ratings.get(uid) ?? new Map<string, number>(), flexibleMedia);
    if (replies.has(uid)) {
      if (units.photos + units.videos + units.movable > 0) overlaps.push(units);
      else community++;
    } else {
      photo += units.photos;
      video += units.videos;
      movable += units.movable;
    }
  }
  return scoreAllocations(photo, video, community, movable, overlaps);
}

function scoreAllocations(
  photo: number, video: number, community: number, movable: number,
  overlaps: readonly ReturnType<typeof mediaAllocation>[]
) {
  if (overlaps.length > 8) throw new Error('Too many overlaps for exhaustive test');

  // Compare integer thousandths, retaining the existing precision of each curve.
  function best(index: number, photos: number, videos: number, responses: number, free: number): number {
    if (index === overlaps.length) {
      return Math.round(1000 * (balancedPoints(photos, videos, free) + authorRatingPoints(responses, 0)));
    }
    const units = overlaps[index];
    return Math.max(...[0, 0.5, 1].map(share => best(index + 1,
      photos + share * units.photos, videos + share * units.videos, responses + (1 - share),
      free + share * units.movable)));
  }
  return best(0, photo, video, community, movable) / 1000;
}

// R1.6.7 OBSERVE_ONLY. With at most eight items, the two domain means
// and support conversion have denominators dividing 4 * lcm(1..8).
const UNIT_SCALE = 3360;
const ticks = (value: number) => Math.round(value * UNIT_SCALE);

type FixedCredit = { photo: number; video: number; movable: number; community: number };
type SharedCredit = { uid: string; units: ReturnType<typeof mediaAllocation> };
type CreditSummary = FixedCredit & { shared: SharedCredit[] };

// R1.6.8. Hydrate only the aggregate, bounded overlaps and affected fixed row.
export function incrementalCredit(seed?: { summary: CreditSummary; uid: string; previous?: FixedCredit }) {
  const current = new Map<string, FixedCredit>();
  if (seed?.previous) current.set(seed.uid, seed.previous);
  const overlaps = new Map<string, ReturnType<typeof mediaAllocation>>();
  for (const { uid, units } of seed?.summary.shared ?? []) overlaps.set(uid, units);
  let photo = seed?.summary.photo ?? 0;
  let video = seed?.summary.video ?? 0;
  let movable = seed?.summary.movable ?? 0;
  let community = seed?.summary.community ?? 0;

  function snapshot(uid: string) {
    const shared = [...overlaps].map(([key, units]) => ({ uid: key, units }));
    shared.sort((a, b) => a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0);
    return { summary: { photo, video, movable, community, shared }, fixed: current.get(uid) };
  }

  function score() {
    const choices = [...overlaps].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([, units]) => units);
    return scoreAllocations(photo / UNIT_SCALE, video / UNIT_SCALE, community, movable / UNIT_SCALE, choices);
  }

  // Notifications identify a voter. Replace only that voter's current
  // authorized snapshot, regardless of delivery order or previous values.
  function refresh(uid: string, items: ReadonlyMap<string, number>, events: AuthorEvidence[], blocked = false) {
    if (seed && uid !== seed.uid) throw new Error('Wrong contributor');
    if (!validUid(uid) || events.some(event => event.actorUid !== uid)) throw new Error('Invalid snapshot');
    const eligible = !blocked && uid !== owner && items.size <= 8;
    const units = mediaAllocation(eligible ? items : new Map<string, number>(), true);
    const reply = eligible && collectParticipants(owner, events, now).participants.community.has(uid);
    const shared = reply && units.photos + units.videos + units.movable > 0;
    if (shared && !overlaps.has(uid) && overlaps.size >= 8) throw new Error('Too many overlaps for exhaustive test');

    // Validate before touching the old contribution. A shared voter is
    // counted exclusively by the bounded search, never in the fixed sums.
    const previous = current.get(uid);
    const next = {
      photo: shared ? 0 : ticks(units.photos),
      video: shared ? 0 : ticks(units.videos),
      movable: shared ? 0 : ticks(units.movable),
      community: Number(reply && !shared),
    };
    photo += next.photo - (previous?.photo ?? 0);
    video += next.video - (previous?.video ?? 0);
    movable += next.movable - (previous?.movable ?? 0);
    community += next.community - (previous?.community ?? 0);
    if (shared) overlaps.set(uid, units);
    else overlaps.delete(uid);
    if (next.photo || next.video || next.movable || next.community) current.set(uid, next);
    else current.delete(uid);
    return score();
  }

  return { refresh, score, snapshot, size: () => current.size + overlaps.size };
}
