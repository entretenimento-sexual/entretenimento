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
