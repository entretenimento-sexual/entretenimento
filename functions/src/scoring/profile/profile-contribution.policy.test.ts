import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCommunityDiscoveryRanking } from '../community/community-ranking.policy';
import { sanitizeCommunityFeedProjection } from '../../community/community-feed.model';
import {
  sanitizeCommunityFeedComment, sanitizeCommunityFeedCommentReply,
} from '../../community/community-feed-comment.model';
import { resolveCommunityMembershipVisibility } from '../../community/community-membership-visibility.policy';
import { buildMediaEngagementScore } from '../media/media-engagement-score';
import { calculatePublicProfileEngagementScore } from './profile-engagement-score';
import {
  buildProfileVisitEvent,
  PROFILE_VISIT_DAY_MS,
  PROFILE_VISIT_MIN_INTERVAL_MS,
  qualifyProfileVisitEvent,
  summarizeProfileVisitReciprocity,
} from '../../discovery/profile-visit-event.policy';
import { PRIVATE_VISIT_HISTORY_MAX_AGE_MS } from '../../discovery/private-visit-history.policy';

// Server-side experiment only. Supply a current, authorized snapshot, never client payloads.
interface AuthorEvidence {
  readonly eventId: string;
  readonly authorUid: string;
  readonly actorUid: string;
  readonly kind: 'photo-rating' | 'video-completion' | 'community-reply';
  readonly occurredAtMs: number;
  readonly publicAndEligible: boolean;
  readonly alreadyCredited: boolean;
}

const DOMAINS = {
  'photo-rating': 'photo',
  'video-completion': 'video',
  'community-reply': 'community',
} as const;

// R1.4.21 sensitivity parameter, not a production threshold.
const PARTICIPANTS_PER_DOMAIN = 5;

function validUid(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

function summarizeAuthorship(ownerUid: string, events: readonly AuthorEvidence[], nowMs: number) {
  const participants = {
    photo: new Set<string>(),
    video: new Set<string>(),
    community: new Set<string>(),
  };
  const seen = new Map<string, AuthorEvidence>();
  for (const event of events) {
    if (!event || typeof event.eventId !== 'string' || !event.eventId.trim() ||
        event.authorUid !== ownerUid || !validUid(event.actorUid) ||
        typeof event.kind !== 'string' || !Object.hasOwn(DOMAINS, event.kind) ||
        !Number.isSafeInteger(event.occurredAtMs) || event.occurredAtMs <= 0) {
      throw new Error('Invalid author evidence.');
    }
    const previous = seen.get(event.eventId);
    if (previous) {
      if (previous.actorUid !== event.actorUid || previous.kind !== event.kind ||
          previous.occurredAtMs !== event.occurredAtMs || previous.publicAndEligible !== event.publicAndEligible ||
          previous.alreadyCredited !== event.alreadyCredited) {
        throw new Error('Conflicting author evidence.');
      }
      continue;
    }
    seen.set(event.eventId, event);
    if (event.publicAndEligible !== true || event.alreadyCredited !== false || event.actorUid === ownerUid ||
        event.occurredAtMs > nowMs || nowMs - event.occurredAtMs >= PRIVATE_VISIT_HISTORY_MAX_AGE_MS) continue;
    participants[DOMAINS[event.kind]].add(event.actorUid);
  }

  const normalized = (actors: Set<string>) => Math.min(1, actors.size / PARTICIPANTS_PER_DOMAIN);
  const photo = normalized(participants.photo);
  const video = normalized(participants.video);
  const community = normalized(participants.community);
  return { photo, video, community, contribution: (photo + video + community) / 3 };
}

function summarizeIncomingVisits(ownerUid: string, buckets: readonly unknown[], nowMs: number) {
  const byVisitor = new Map<string, unknown[]>();
  for (const bucket of buckets) {
    const entry = bucket as { visitorUid?: unknown; targetUid?: unknown } | null;
    if (!entry || entry.targetUid !== ownerUid || !validUid(entry.visitorUid) || entry.visitorUid === ownerUid) {
      throw new Error('Invalid incoming profile visit.');
    }
    const group = byVisitor.get(entry.visitorUid) ?? [];
    group.push(bucket);
    byVisitor.set(entry.visitorUid, group);
  }

  let uniqueVisitors = 0;
  let qualifiedVisits = 0;
  let returningVisitors = 0;
  for (const [visitorUid, group] of byVisitor) {
    const { incoming } = summarizeProfileVisitReciprocity(ownerUid, visitorUid, group, nowMs);
    if (!incoming.qualifiedVisitCount) continue;
    uniqueVisitors++;
    qualifiedVisits += incoming.qualifiedVisitCount;
    if (incoming.qualifiedVisitCount > 1) returningVisitors++;
  }
  return { uniqueVisitors, qualifiedVisits, returningVisitors };
}

/** Recompute from scratch. No identifiers, ranking writes or visit bonus in the result. */
function summarizeProfileContribution(
  ownerUid: string,
  events: readonly AuthorEvidence[],
  visitBuckets: readonly unknown[],
  nowMs: number
) {
  if (!validUid(ownerUid) || !Number.isSafeInteger(nowMs) || nowMs <= 0 ||
      !Number.isSafeInteger(nowMs + PRIVATE_VISIT_HISTORY_MAX_AGE_MS)) {
    throw new Error('Invalid profile contribution context.');
  }
  return {
    version: 1 as const,
    mode: 'OBSERVE_ONLY' as const,
    authorship: summarizeAuthorship(ownerUid, events, nowMs),
    visits: summarizeIncomingVisits(ownerUid, visitBuckets, nowMs),
  };
}

const now = 20_000 * PROFILE_VISIT_DAY_MS + 12 * 3_600_000;
const owner = 'owner';
const sample: AuthorEvidence = {
  authorUid: owner, actorUid: 'other', eventId: 'rating', kind: 'photo-rating',
  occurredAtMs: now, publicAndEligible: true, alreadyCredited: false,
};
const summarize = (events: AuthorEvidence[] = [], visits: unknown[] = []) =>
  summarizeProfileContribution(owner, events, visits, now);
const visit = (uid: string, at = now) => buildProfileVisitEvent(uid, owner, at).event;

test('profile contribution keeps incoming visits separate and omits identities', () => {
  const first = visit('alice', now - PROFILE_VISIT_MIN_INTERVAL_MS);
  const updated = qualifyProfileVisitEvent(first, visit('alice'));
  assert.ok(updated);
  const result = summarize([], [updated, visit('alice', now - PROFILE_VISIT_DAY_MS), visit('bob')]);
  assert.deepEqual(result, {
    version: 1,
    mode: 'OBSERVE_ONLY',
    authorship: { photo: 0, video: 0, community: 0, contribution: 0 },
    visits: { uniqueVisitors: 2, qualifiedVisits: 4, returningVisitors: 1 },
  });
});

test('profile contribution ignores expired and future visits and honors legacy buckets', () => {
  const legacy = { ...visit('first'), lastVisitedAtMs: undefined, qualifiedVisitCount: undefined };
  const result = summarize([], [
    legacy, visit('old', now - PRIVATE_VISIT_HISTORY_MAX_AGE_MS), visit('future', now + 1),
  ]);
  assert.deepEqual(result.visits, { uniqueVisitors: 1, qualifiedVisits: 1, returningVisitors: 0 });
});

test('profile contribution rejects duplicate, self, outgoing and malformed visit buckets', () => {
  const bucket = visit('other');
  assert.throws(() => summarize([], [bucket, bucket]));
  assert.throws(() => summarize([], [{ ...bucket, visitorUid: owner }]));
  assert.throws(() => summarize([], [buildProfileVisitEvent(owner, 'other', now).event]));
  assert.throws(() => summarize([], [{ ...bucket, qualifiedVisitCount: 6 }]));
  assert.throws(() => summarize([], [{ viewsCount: 10 }]));
});

test('profile contribution caps distinct participants independently for each domain', () => {
  const events: AuthorEvidence[] = Array.from({ length: 8 }, (_, index) => ({
    ...sample, eventId: 'photo' + index, actorUid: 'visitor' + index,
  }));
  events.push({ ...sample, eventId: 'retention', kind: 'video-completion' });
  events.push({ ...sample, eventId: 'reply', kind: 'community-reply' });
  events.push({ ...sample, eventId: 'reply2', kind: 'community-reply', actorUid: 'another' });
  const result = summarize(events);
  assert.deepEqual(result.authorship, { photo: 1, video: 0.2, community: 0.4, contribution: (1 + 0.2 + 0.4) / 3 });
  assert.deepEqual(result.visits, summarize().visits);
  assert.deepEqual(summarize(events.reverse()), result);
});

test('profile contribution deduplicates repeats and rejects conflicting evidence across domains', () => {
  assert.deepEqual(summarize([sample, { ...sample }, { ...sample, eventId: 'other' }]), summarize([sample]));
  assert.throws(() => summarize([sample, { ...sample, kind: 'community-reply' }]));
  assert.throws(() => summarize([sample, { ...sample, publicAndEligible: false }]));
  assert.throws(() => summarize([{ ...sample, authorUid: 'another' }]));
  assert.throws(() => summarize([{ ...sample, kind: 'membership' } as unknown as AuthorEvidence]));
});

test('profile contribution excludes revoked, self, previously credited and out-of-window events', () => {
  for (const patch of [
    { actorUid: owner }, { publicAndEligible: false }, { alreadyCredited: true },
    { occurredAtMs: now + 1 }, { occurredAtMs: now - PRIVATE_VISIT_HISTORY_MAX_AGE_MS },
  ]) {
    assert.deepEqual(summarize([{ ...sample, ...patch }]), summarize());
  }
  assert.throws(() => summarizeProfileContribution('', [], [], now));
  assert.throws(() => summarizeProfileContribution(owner, [], [], NaN));
});

test('photo reactions already affect profile engagement and are not independent author ratings', () => {
  const photo = { reactionsCount: 0, commentsCount: 0 };
  const profile = {
    mediaCount: 1, photosCount: 1, videosCount: 0, viewsCount: 0,
    uniqueViewersCount: 0, reactionsCount: 0,
  };
  const liked = { ...photo, reactionsCount: 1 };
  assert.ok(buildMediaEngagementScore(liked).engagementScore > buildMediaEngagementScore(photo).engagementScore);
  assert.equal(calculatePublicProfileEngagementScore(profile), 2);
  assert.equal(calculatePublicProfileEngagementScore({ ...profile, reactionsCount: liked.reactionsCount }), 4);
  assert.throws(() => summarize([{ ...sample, kind: 'photo-like' } as unknown as AuthorEvidence]));
});

test('photo totals and legacy rating aggregates cannot identify an independent participant', () => {
  const aggregates = { ratingsCount: 5, ratingAverage: 5, commentsCount: 2, reactionsCount: 3 };
  assert.throws(() => summarize([aggregates as unknown as AuthorEvidence]));
  assert.throws(() => summarize([{ uid: 'other', createdAt: now } as unknown as AuthorEvidence]));
  assert.deepEqual(summarize([{ ...sample, alreadyCredited: true }]), summarize());
});

// R1.6 OBSERVE_ONLY. Synthetic snapshots of operational documents and their
// current projections. Account, block and prior-credit decisions are inputs
// from trusted fixtures, never inferred from a public label or a counter.
type ResponseKind = 'post' | 'comment' | 'citation' | 'nested';

function thread(kind: ResponseKind, actorUid = 'peer', communityId = 'group') {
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
    accountsEligible: true, blocked: false, alreadyCredited: false,
  };
}

function responseEvidence(row: ReturnType<typeof thread>): AuthorEvidence[] {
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
      publicAndEligible: true, alreadyCredited: row.alreadyCredited,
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
  const target = sanitizeCommunityFeedComment(parent.commentId, parent, now);
  if (kind === 'nested' || reply.replyToCommentId !== null) {
    if (!target || parent.communityId !== communityId || parent.postId !== post.postId ||
        target.item.createdAt < root.item.publishedAt) return [];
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
    comments + reply.commentId, response.item.createdAt,
    reply.replyToCommentId ? parent.createdAt : root.item.publishedAt);
}

function communitySignal(...rows: ReturnType<typeof thread>[]) {
  return summarize(rows.flatMap(responseEvidence)).authorship.community;
}

test('community recognition follows the direct recipient across four reply paths', () => {
  for (const kind of ['post', 'comment', 'citation', 'nested'] as const) {
    const row = thread(kind);
    if (kind === 'citation' || kind === 'nested') row.post.actorUid = 'someoneElse';
    assert.equal(communitySignal(row), 0.2);
    row.post.actorUid = kind === 'post' || kind === 'comment' ? 'someoneElse' : owner;
    row.parent.actorUid = 'anotherMember';
    assert.equal(communitySignal(row), 0);
  }
});

test('community rank, founding, membership and moderation do not confer personal credit', () => {
  const row = thread('comment');
  row.community.ownerUid = owner;
  row.post.actorUid = 'anotherMember';
  const rank = () => buildCommunityDiscoveryRanking({ rawCommunity: row.community, now }).discoveryScore;
  const baseline = rank();
  row.community.metrics = { memberCount: 250, postCount: 500, mediaCount: 100 };
  assert.ok(rank() > baseline);
  assert.equal(communitySignal(row), 0);
  row.post.actorUid = owner;
  assert.equal(communitySignal(row), 0.2);
  row.reply.moderationState = 'removed';
  assert.equal(communitySignal(row), 0);
  row.reply.moderationState = 'active';
  assert.equal(communitySignal(row), 0.2);
});

test('community recognition deduplicates people across items, paths and groups', () => {
  const repeated = Array.from({ length: 100 }, (_, i) => thread('post', 'peer', 'group' + i));
  assert.equal(communitySignal(...repeated, thread('comment'), thread('nested')), 0.2);
  const independent = Array.from({ length: 5 }, (_, i) => thread('comment', 'peer' + i, 'group' + i));
  assert.equal(communitySignal(...independent), 1);
  assert.equal(communitySignal(...independent, ...repeated), 1);
  const response = thread('comment');
  assert.equal(communitySignal(response, response), 0.2);
  assert.throws(() => communitySignal(response, thread('comment', 'different')), /Conflicting/);
  assert.equal(communitySignal(thread('comment', owner)), 0);
});

test('community recognition is revoked on privacy, account, block and publication changes', () => {
  const row = thread('post');
  for (const patch of [
    { community: { ...row.community, visibility: 'members_only' } },
    { community: { ...row.community, moderation: { state: 'removed' } } },
    { community: { ...row.community, status: 'paused' } },
    { community: { ...row.community, source: { type: 'venue' } } },
    { authorMember: { ...row.authorMember, profileVisibility: 'hidden' } },
    { actorMember: { ...row.actorMember, profileVisibilityPolicyVersion: 2 } },
    { actorMember: { ...row.actorMember, status: 'removed' } },
    { post: { ...row.post, status: 'deleted' } },
    { projection: { ...row.projection, audience: 'members_only' } },
    { answer: { ...row.answer, audience: 'members_only' } },
    { answerProjection: { ...row.answerProjection, moderationState: 'removed' } },
    { answer: { ...row.answer, replyToPostId: 'other' } },
    { accountsEligible: false }, { blocked: true }, { alreadyCredited: true },
  ]) assert.equal(communitySignal({ ...row, ...patch }), 0);
  assert.equal(communitySignal(row), 0.2);
});

test('community responses require current, consistent parents and a valid time window', () => {
  const nested = thread('nested');
  nested.reply.commentId = 'wrong';
  assert.equal(communitySignal(nested), 0);
  const citation = thread('citation');
  citation.parent.status = 'deleted';
  assert.equal(communitySignal(citation), 0);
  const row = thread('comment');
  row.reply.postId = 'other';
  assert.equal(communitySignal(row), 0);
  row.reply.postId = row.post.postId;
  row.reply.createdAt = now + 1;
  assert.equal(communitySignal(row), 0);
  row.post.publishedAt = row.projection.publishedAt = now - PRIVATE_VISIT_HISTORY_MAX_AGE_MS - 1;
  row.reply.createdAt = now - PRIVATE_VISIT_HISTORY_MAX_AGE_MS;
  assert.equal(communitySignal(row), 0);
  row.reply.createdAt++;
  assert.equal(communitySignal(row), 0.2);
});
