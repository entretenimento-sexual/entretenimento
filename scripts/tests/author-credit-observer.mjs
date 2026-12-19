// R1.6.13 OBSERVE_ONLY. Scoped emulator session, never a deployed trigger.
// Index entries locate candidates. Only the current transaction grants credit.
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';

export async function observeAuthorCredit(db, owner, actor, since) {
  if (db.projectId !== 'demo-entretenimento-media-e2e' ||
      process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:18080' || !process.env.FIREBASE_EMULATOR_HUB) {
    throw new Error('Credit observation requires the local emulator');
  }
  const { validUid, responseEvidence, incrementalCredit } =
    await import('../../functions/lib/scoring/profile/author-evidence.test.js');
  const { buildAuthorRatingPlan, resolveAuthorRatingItems, authorRatingOwnerEligible } =
    await import('../../functions/lib/media/application/author-rating-observation.service.js');
  const { assertCommunityMembershipActorEligible } =
    await import('../../functions/lib/community/community-membership-eligibility.service.js');
  const { isBilateralBlockActive } =
    await import('../../functions/lib/friendship/application/bilateral-block-access.policy.js');
  if (!validUid(owner) || !validUid(actor) || owner === actor || !Number.isSafeInteger(since) || since <= 0) {
    throw new Error('Invalid observation scope');
  }

  const summary = db.collection('scoring_emulator_tests').doc(randomUUID());
  const contributor = summary.collection('fixed').doc(actor);
  const sources = new Map();
  const dependencies = new Map();
  const stops = [];
  const cost = { transactions: 0, reads: 0, writes: 0 };
  let dirty = false;
  let running;
  let stopped = false;
  let failure;
  let latest;

  function eligible(user, uid) {
    try {
      assertCommunityMembershipActorEligible(user, uid);
      return true;
    } catch (error) {
      if (['failed-precondition', 'permission-denied', 'not-found'].includes(error.code)) return false;
      throw error;
    }
  }

  function planCommunity(type, index, register) {
    const { communityId, postId, commentId, replyId, replyToPostId, replyToCommentId } = index.data();
    if (index.get('actorUid') !== actor || !validUid(communityId) || !validUid(postId)) return;
    const postReply = type === 'posts';
    const nested = type === 'replies';
    const citation = type === 'comments' && replyToCommentId != null;
    if (postReply && !validUid(replyToPostId)) return;
    if (!postReply && !validUid(commentId)) return;
    if (nested && !validUid(replyId)) return;
    if (citation && !validUid(replyToCommentId)) return;
    const rootId = postReply ? replyToPostId : postId;
    const posts = 'community_feed_posts/' + communityId + '/items/';
    const feed = 'community_public_feed/' + communityId + '/items/';
    const path = 'communities/' + communityId;
    const comments = posts + rootId + '/comments/';
    const parentId = citation ? replyToCommentId : commentId;
    const source = postReply ? posts + postId : nested
      ? comments + commentId + '/replies/' + replyId : comments + commentId;
    const paths = {
      community: path, authorMember: path + '/members/' + owner, actorMember: path + '/members/' + actor,
      post: posts + rootId, projection: feed + rootId,
      ...(postReply ? { answer: source, answerProjection: feed + postId }
        : { parent: comments + parentId, reply: source }),
    };
    for (const ref of Object.values(paths)) register(ref);
    register(index.ref.path);
    return (data, now, accountsEligible, blocked) => {
      if (!isDeepStrictEqual(data.get(index.ref.path), index.data())) return [];
      const row = Object.fromEntries(Object.entries(paths).map(([key, ref]) => [key, data.get(ref)]));
      if (Object.values(row).some(value => !value)) return [];
      if (row.community.source?.id !== communityId || row.authorMember.uid !== owner ||
          row.actorMember.uid !== actor || row.post.postId !== rootId || data.get(source).actorUid !== actor) return [];
      if (postReply && row.answer.postId !== postId) return [];
      if (!postReply && (row.parent.commentId !== parentId || row.reply.commentId !== commentId)) return [];
      if (nested && row.reply.replyId !== replyId) return [];
      if (type === 'comments' && (row.reply.replyToCommentId ?? null) !== (replyToCommentId ?? null)) return [];
      const kind = postReply ? 'post' : nested ? 'nested' : citation ? 'citation' : 'comment';
      return responseEvidence({ ...row, kind, communityId, accountsEligible, blocked }, owner, now);
    };
  }

  async function recompute() {
    const refs = new Map();
    const register = path => refs.set(path, db.doc(path));
    const keys = new Set();
    const candidates = [];
    for (const { type, doc } of sources.values()) {
      if (type === 'ratings') {
        const [root, uid, collection, id, ratings, voter, extra] = doc.ref.path.split('/');
        if (extra || root !== 'public_profiles' || uid !== owner || ratings !== 'ratings' ||
            voter !== actor || !validUid(id)) continue;
        if (collection === 'public_photos') keys.add('photo/' + id);
        if (collection === 'public_videos') keys.add('video/' + id);
      } else {
        const reader = planCommunity(type, doc, register);
        if (reader) candidates.push(reader);
      }
    }
    const user = 'users/' + owner;
    const profile = 'public_profiles/' + owner;
    register(user);
    register(profile);
    const plan = buildAuthorRatingPlan(db, owner, actor, keys, refs);
    // Revoke on changed dependencies even without a new vote or response.
    // Do not subscribe to our own writes. First snapshots close the setup race.
    for (const [path, stop] of dependencies) {
      if (!refs.has(path)) {
        stop();
        dependencies.delete(path);
      }
    }
    for (const [path, ref] of refs) {
      if (!dependencies.has(path) && !sources.has(path)) {
        dependencies.set(path, ref.onSnapshot(invalidate, fail));
      }
    }

    const result = await db.runTransaction(async tx => {
      const docs = await tx.getAll(...refs.values(), summary, contributor);
      cost.transactions++;
      cost.reads += docs.length;
      const data = new Map(docs.map(doc => [doc.ref.path, doc.data()]));
      const now = Date.now();
      const allowed = eligible(data.get(user), owner) && eligible(data.get(plan.account), actor);
      const blocked = isBilateralBlockActive({
        actorBlock: data.get(plan.outgoing), targetBlock: data.get(plan.incoming),
      });
      const events = candidates.flatMap(read => read(data, now, allowed, blocked));
      const items = authorRatingOwnerEligible(data.get(user), data.get(profile), now)
        ? resolveAuthorRatingItems(owner, actor, plan, data, now).items : new Map();
      const previous = data.get(contributor.path);
      const aggregate = data.get(summary.path);
      const state = incrementalCredit(aggregate ? { uid: actor, summary: aggregate, previous } : undefined, { owner, now });
      const score = state.refresh(actor, items, events, blocked);
      const next = state.snapshot(actor);
      let writes = 0;
      if (!isDeepStrictEqual(aggregate, next.summary)) {
        tx.set(summary, next.summary);
        writes++;
      }
      if (!isDeepStrictEqual(previous, next.fixed)) {
        if (next.fixed) tx.set(contributor, next.fixed);
        else tx.delete(contributor);
        writes++;
      }
      return { writes, score, items, events };
    });
    cost.writes += result.writes;
    latest = result;
  }

  function fail(error) {
    failure ??= error;
  }

  // Coalesce overlapping notifications. A change during a transaction
  // forces another pass over current state, never an additive replay.
  function invalidate() {
    if (stopped || failure) return;
    dirty = true;
    if (running) return;
    running = (async () => {
      while (dirty && !stopped && !failure) {
        dirty = false;
        await recompute();
      }
    })().catch(fail).finally(() => {
      running = undefined;
      if (dirty) invalidate();
    });
  }

  const queries = new Map([
    ['ratings', db.collectionGroup('ratings').where('uid', '==', actor)],
    ...['posts', 'comments', 'replies'].map(type => [
      type, db.collection('community_feed_user_' + type).doc(actor).collection('items'),
    ]),
  ]);
  const ready = new Set();
  for (const [type, query] of queries) {
    stops.push(query.where('createdAt', '>=', since).onSnapshot(snapshot => {
      for (const change of snapshot.docChanges()) {
        const path = change.doc.ref.path;
        if (change.type === 'removed') sources.delete(path);
        else sources.set(path, { type, doc: change.doc });
      }
      ready.add(type);
      if (ready.size === queries.size) invalidate();
    }, fail));
  }

  return {
    // Passive assertion only. Never refresh as a side effect of a test read.
    async expect(ratings, replies, score) {
      const until = Date.now() + 20000;
      while (Date.now() < until) {
        if (failure) throw failure;
        if (latest && !running && !dirty && latest.score === score &&
            latest.events.length === replies && isDeepStrictEqual(latest.items, ratings)) return;
        await delay(40);
      }
      throw new Error('Automatic credit did not converge: ' + JSON.stringify({
        ready: ready.size, sources: sources.size, score: latest?.score,
        votes: latest?.items.size, replies: latest?.events.length, expected: { score, votes: ratings.size, replies },
      }));
    },
    async close() {
      stopped = true;
      for (const stop of [...stops, ...dependencies.values()]) stop();
      await running;
      await db.batch().delete(contributor).delete(summary).commit();
      if (failure) throw failure;
      return cost;
    },
  };
}
