import { authorRatingPoints } from './author-rating-credit.policy';
import {
  type AuthorEvidence, balancedPoints, collectParticipants, mediaAllocation, validUid,
  incrementalCredit as createCredit,
} from './author-credit.policy';
export {
  type AuthorEvidence, collectParticipants, mediaAllocation, validUid,
  PARTICIPANTS_PER_DOMAIN, summarizeAuthorship,
} from './author-credit.policy';
import { sanitizeCommunityFeedProjection } from '../../community/community-feed.model';
import {
  sanitizeCommunityFeedComment, sanitizeCommunityFeedCommentReply,
} from '../../community/community-feed-comment.model';
import { resolveCommunityMembershipVisibility } from '../../community/community-membership-visibility.policy';
import { PROFILE_VISIT_DAY_MS } from '../../discovery/profile-visit-event.policy';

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

// R1.6.5 OBSERVE_ONLY. Exhaustive reference for small snapshots, not a
// serving algorithm. Use the current eligible set, never a historical peak.
export function bestCurrentCredit(
  input: { ratings: Map<string, Map<string, number>>; events: AuthorEvidence[] },
  blocked: ReadonlySet<string> = new Set(),
  flexibleMedia = false,
  context = { owner, now }
) {
  const { participants } = collectParticipants(context.owner, input.events, context.now);
  const replies = participants.community;
  const uids = new Set([...input.ratings.keys(), ...replies]);
  let photo = 0;
  let video = 0;
  let community = 0;
  let movable = 0;
  const overlaps: ReturnType<typeof mediaAllocation>[] = [];
  for (const uid of [...uids].sort()) {
    if (uid === context.owner || blocked.has(uid)) continue;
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

// Existing test callers may omit the synthetic owner and clock.
export function incrementalCredit(
  seed?: Parameters<typeof createCredit>[0],
  context = { owner, now }
) {
  return createCredit(seed, context);
}
