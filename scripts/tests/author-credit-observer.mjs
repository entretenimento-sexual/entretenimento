// R1.6.13 OBSERVE_ONLY. Scoped emulator session, never a deployed trigger.
// Index entries locate candidates. Only the current transaction grants credit.
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';

// R1.6.14. The run isolates concurrent emulator suites. Session IDs survive
// listener shutdown and contain no account identifiers.
export function sessions(db, run) {
  if (db.projectId !== 'demo-entretenimento-media-e2e' ||
      process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:18080' ||
      (!process.env.FIREBASE_EMULATOR_HUB && process.env.FUNCTIONS_EMULATOR !== 'true')) {
    throw new Error('Credit observation requires the local emulator');
  }
  if (!/^[a-z0-9-]{1,64}$/i.test(run)) throw new Error('Invalid observation run');
  return db.collection('scoring_emulator_tests').doc(run).collection('sessions');
}

export async function resumeAuthorCredit(db, run, id) {
  if (!/^[a-z0-9-]{1,64}$/i.test(id)) throw new Error('Invalid session');
  const ref = sessions(db, run).doc(id);
  const saved = (await ref.get()).data();
  if (!saved) throw new Error('Missing credit session');
  return observeAuthorCredit(db, saved.owner, saved.actor, saved.since, run, { id });
}

// One bounded scheduler tick. The next invocation picks up unprocessed rows.
// Rebuild from current sources rather than trusting missed event payloads.
export async function maintainAuthorCredits(db, run, now = Date.now()) {
  if (!Number.isSafeInteger(now) || now <= 0) throw new Error('Invalid maintenance time');
  const due = await sessions(db, run).where('dueAt', '<=', now).orderBy('dueAt').limit(16).get();
  const results = [];
  for (const doc of due.docs) {
    const { owner, actor, since } = doc.data();
    results.push(await observeAuthorCredit(db, owner, actor, since, run, { id: doc.id, now }));
  }
  return results;
}

// R1.6.15. A producer stages its source mutation and invalidation together.
// Event IDs are stable across retries. Only the latest invalidation needs work.
export async function publishCreditEvent(db, run, id, eventId, stage) {
  sessions(db, run);
  const { enqueueCredit } = await import('../../functions/lib/scoring/profile/author-credit-queue.js');
  return enqueueCredit(db, run, id, eventId, stage);
}

export async function drainCreditQueue(db, run, now = Date.now(), beforeCommit) {
  if (!Number.isSafeInteger(now) || now <= 0) throw new Error('Invalid queue time');
  const pending = sessions(db, run).parent.collection('pending');
  const batch = await pending.where('availableAt', '<=', now).orderBy('availableAt').limit(8).get();
  const results = [];
  for (const job of batch.docs) results.push(await processCreditJob(db, run, job, now, beforeCommit));
  return results;
}

export async function consumeAutomaticCredit(db, run, id, eventId, attempts) {
  const job = await sessions(db, run).parent.collection('pending').doc(id).get();
  const current = job.data();
  if (!current?.automatic || current.failed || current.eventId !== eventId || current.attempts !== attempts ||
      current.availableAt > Date.now()) return;
  return processCreditJob(db, run, job, Date.now());
}

async function processCreditJob(db, run, job, now, beforeCommit) {
  const { owner, actor, since, attempts } = job.data();
  try {
    return await observeAuthorCredit(db, owner, actor, since, run, {
      id: job.id, now, job, beforeCommit,
    });
  } catch (error) {
    // A concurrent publication or acknowledgement supersedes this failure.
    const status = await db.runTransaction(async tx => {
      const current = await tx.get(job.ref);
      if (!current.exists || !job.updateTime.isEqual(current.updateTime)) return 'superseded';
      if (attempts >= 2) {
        tx.set(job.ref, { owner, actor, since, eventId: job.get('eventId'), attempts: attempts + 1, failed: true });
        return 'failed';
      }
      tx.update(job.ref, { attempts: attempts + 1, availableAt: now + 1000 * 2 ** attempts });
      return 'retry';
    });
    return { status, error: error.message };
  }
}

export const CREDIT_SCAN_MS = 15 * 60_000;

// R1.6.21. A cursor is a tuple, never an offset or a lookup of the last
// document: that document may disappear while a scheduler is offline.
export async function readCreditBatch(query, read, cursor = null) {
  const ordered = query.orderBy('createdAt').orderBy('__name__');
  let page = cursor ? ordered.startAfter(cursor.createdAt, query.firestore.doc(cursor.path)) : ordered;
  const rows = [];
  for (let i = 0; i < 4; i++) {
    const snapshot = await read(page.limit(64));
    rows.push(...snapshot.docs);
    if (snapshot.size < 64) return { rows, next: null };
    page = ordered.startAfter(snapshot.docs.at(-1));
  }
  const last = rows.at(-1);
  return { rows, next: { createdAt: last.get('createdAt'), path: last.ref.path } };
}

// One consistent transaction for a pair. Never publish the score of a prefix.
export async function readCreditSource(query, read) {
  const docs = [];
  let cursor = null;
  do {
    const { rows, next } = await readCreditBatch(query, read, cursor);
    docs.push(...rows);
    cursor = next;
  } while (cursor);
  return docs;
}

export function creditQueries(db, actor, since, now, AUTHOR_RATING_WINDOW_MS, PRIVATE_VISIT_HISTORY_MAX_AGE_MS) {
  const queries = new Map([
    ['ratings', db.collectionGroup('ratings').where('uid', '==', actor)],
    ...['posts', 'comments', 'replies'].map(type => [
      type, db.collection('community_feed_user_' + type).doc(actor).collection('items'),
    ]),
  ]);
  for (const [type, query] of queries) {
    const windowMs = type === 'ratings' ? AUTHOR_RATING_WINDOW_MS : PRIVATE_VISIT_HISTORY_MAX_AGE_MS;
    queries.set(type, query.where('createdAt', '>=', Math.max(since, now - windowMs)));
  }
  return queries;
}

export async function observeAuthorCredit(db, owner, actor, since, run = randomUUID(), recovery = {}) {
  const collection = sessions(db, run);
  const { PRIVATE_VISIT_HISTORY_MAX_AGE_MS } =
    await import('../../functions/lib/discovery/private-visit-history.policy.js');
  const { profileReplyCreditShadow } =
    await import('../../functions/lib/scoring/profile/profile-engagement-score.js');
  const { validUid } = await import('../../functions/lib/scoring/profile/author-credit.policy.js');
  const { responseEvidence, incrementalCredit } =
    await import('../../functions/lib/scoring/profile/author-evidence.test.js');
  const {
    buildAuthorRatingPlan, resolveAuthorRatingItems, authorRatingOwnerEligible, AUTHOR_RATING_WINDOW_MS,
    RATING_CACHE_ITEMS, authorRatingPairQuery,
  } =
    await import('../../functions/lib/media/application/author-rating-observation.service.js');
  const { assertPublicMediaConsumptionAccessData } =
    await import('../../functions/lib/media/application/public-media-consumption-access.policy.js');
  const { assertCommunityMembershipActorEligible } =
    await import('../../functions/lib/community/community-membership-eligibility.service.js');
  const { isBilateralBlockActive } =
    await import('../../functions/lib/friendship/application/bilateral-block-access.policy.js');
  if (!validUid(owner) || !validUid(actor) || owner === actor || !Number.isSafeInteger(since) || since <= 0) {
    throw new Error('Invalid observation scope');
  }

  if (recovery.id !== undefined && !validUid(recovery.id)) throw new Error('Invalid credit session');
  const summary = recovery.id ? collection.doc(recovery.id) : collection.doc();
  const once = recovery.now !== undefined;
  const clock = () => recovery.now ?? Date.now();
  const contributor = summary.collection('fixed').doc(actor);
  const sources = new Map();
  const dependencies = new Map();
  const stops = [];
  const cost = { transactions: 0, reads: 0, ratingReads: 0, writes: 0 };
  let dirty = false;
  let running;
  let stopped = false;
  let failure;
  let latest;
  let wake;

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

  function mediaKey(path) {
    const [root, uid, collection, id, ratings, voter, extra] = path.split('/');
    if (uid !== owner || !validUid(id) || extra !== undefined) return;
    if (root === 'users' && ratings === undefined) {
      if (collection === 'photo_publications') return 'photo/' + id;
      if (collection === 'video_publications') return 'video/' + id;
    }
    if (root !== 'public_profiles' ||
        (ratings !== undefined && (ratings !== 'ratings' || voter !== actor))) return;
    if (collection === 'public_photos') return 'photo/' + id;
    if (collection === 'public_videos') return 'video/' + id;
  }

  function changedMedia(job, prior) {
    const paths = job?.get('changedPaths');
    if (!Array.isArray(paths) || !paths.length || !Array.isArray(prior?.media) || prior.dueAt <= clock()) return;
    const keys = new Set();
    for (const path of paths) {
      const key = mediaKey(path);
      if (!key) return; // Account, block or community change requires a complete snapshot.
      keys.add(key);
    }
    return keys;
  }

  function buildPlan(changed) {
    const refs = new Map();
    const register = path => refs.set(path, db.doc(path));
    const keys = new Set(changed);
    const candidates = [];
    for (const { type, doc } of sources.values()) {
      if (type === 'ratings') {
        const key = mediaKey(doc.ref.path);
        if (key) keys.add(key);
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
    return { refs, user, profile, plan, candidates };
  }

  async function watch(refs) {
    for (const [path, stop] of dependencies) {
      if (!refs.has(path)) {
        stop();
        dependencies.delete(path);
      }
    }
    // Wait for the initial snapshots before reading the transaction. They
    // establish the watches but do not require a second transaction.
    const pending = [];
    for (const [path, ref] of refs) {
      if (dependencies.has(path) || sources.has(path)) continue;
      pending.push(new Promise((resolve, reject) => {
        let first = true;
        dependencies.set(path, ref.onSnapshot(() => {
          if (!first) invalidate();
          first = false;
          resolve();
        }, error => {
          reject(error);
          fail(error);
        }));
      }));
    }
    await Promise.all(pending);
  }

  async function recompute() {
    const live = once ? null : buildPlan();
    if (live) await watch(live.refs);
    const result = await db.runTransaction(async tx => {
      const { job } = recovery;
      const automatic = recovery.automatic || job?.get('automatic');
      const route = db.collection('scoring_emulator_routes').doc(run);
      if (job) {
        const current = await tx.get(job.ref);
        cost.reads++;
        if (!current.exists || !job.updateTime.isEqual(current.updateTime)) return { writes: 0, skipped: true };
      }
      const prior = automatic ? (await tx.get(route)).data() : undefined;
      const maintenance = recovery.maintenance;
      if (automatic) {
        cost.reads++;
        if (job || maintenance) {
          if (prior?.id !== summary.id || (maintenance && prior.dueAt > clock())) {
            return { writes: 0, skipped: true };
          }
        } else if (prior) return { writes: 0, skipped: true };
      }
      const pending = maintenance ? await tx.get(collection.parent.collection('pending').doc(summary.id)) : null;
      if (pending) cost.reads++;
      if (pending?.exists && pending.get('availableAt') > clock()) return { writes: 0, skipped: true };
      const changed = changedMedia(job, prior);
      const bounded = job || automatic;
      if (once) {
        sources.clear();
        for (const [type, query] of queries) {
          if (type === 'ratings' && changed) continue;
          const rows = bounded ? await readCreditSource(query, page => tx.get(page)) : (await tx.get(query)).docs;
          cost.reads += rows.length;
          if (type === 'ratings') cost.ratingReads += rows.length;
          for (const doc of rows) sources.set(doc.ref.path, { type, doc });
        }
      }
      const { refs, user, profile, plan, candidates } = live ?? buildPlan(changed);
      // One-shot recovery already read the candidate documents in this transaction.
      const required = [...refs.values()].filter(ref => !once || !sources.has(ref.path));
      const refsToRead = [...required, summary, contributor];
      const docs = [];
      for (let i = 0; i < refsToRead.length; i += 256) {
        docs.push(...await tx.getAll(...refsToRead.slice(i, i + 256)));
      }
      if (changed) cost.ratingReads += plan.entries.length;
      cost.transactions++;
      cost.reads += docs.length;
      const data = new Map(docs.map(doc => [doc.ref.path, doc.data()]));
      if (once) {
        for (const [path, { doc }] of sources) data.set(path, doc.data());
      }
      const now = Math.max(clock(), prior?.checkedAt ?? 0);
      const aggregate = data.get(summary.path);
      if (recovery.id && !aggregate) throw new Error('Missing credit session');
      if (aggregate && (aggregate.owner !== owner || aggregate.actor !== actor || aggregate.since !== since)) {
        throw new Error('Invalid credit session');
      }
      if (once && !job && !maintenance && aggregate?.dueAt > now) return { writes: 0, skipped: true };
      const allowed = eligible(data.get(user), owner) && eligible(data.get(plan.account), actor);
      const blocked = isBilateralBlockActive({
        actorBlock: data.get(plan.outgoing), targetBlock: data.get(plan.incoming),
      });
      const events = candidates.flatMap(read => read(data, now, allowed, blocked))
        .filter(event => event.occurredAtMs <= now && now - event.occurredAtMs < PRIVATE_VISIT_HISTORY_MAX_AGE_MS);
      let mediaAllowed = !blocked && authorRatingOwnerEligible(data.get(user), data.get(profile), now);
      if (automatic && mediaAllowed) {
        try {
          assertPublicMediaConsumptionAccessData(data.get(plan.account));
        } catch (error) {
          if (!['failed-precondition', 'permission-denied'].includes(error.code)) throw error;
          mediaAllowed = false;
        }
      }
      const items = mediaAllowed ? resolveAuthorRatingItems(owner, actor, plan, data, now).items : new Map();
      if (changed && mediaAllowed) {
        // Point reads must honor the same session window as discovery.
        for (const entry of plan.entries) {
          if (data.get(entry.vote)?.createdAt < since) items.delete(entry.key);
        }
        for (const { key, rating } of prior.media) {
          if (!changed.has(key)) items.set(key, rating);
        }
      }
      const previous = data.get(contributor.path);
      const state = incrementalCredit(aggregate ? { uid: actor, summary: aggregate, previous } : undefined, { owner, now });
      const score = state.refresh(actor, items, events, blocked);
      const next = state.snapshot(actor);
      const scanAt = aggregate?.scanAt > now ? aggregate.scanAt : now + CREDIT_SCAN_MS;
      // Never extend the lifetime of a contribution reused from the last pass.
      let dueAt = changed ? Math.min(prior.dueAt, scanAt) : scanAt;
      for (const event of events) dueAt = Math.min(dueAt, event.occurredAtMs + PRIVATE_VISIT_HISTORY_MAX_AGE_MS);
      for (const entry of plan.entries) {
        if (items.has(entry.key)) dueAt = Math.min(dueAt, data.get(entry.vote).createdAt + AUTHOR_RATING_WINDOW_MS);
      }
      const empty = !items.size && !events.length;
      if (recovery.scope && !prior && empty) return { writes: 0, skipped: true };
      const idleSince = empty ? (prior?.idleSince ?? now) : null;
      if (idleSince !== null && automatic) dueAt = Math.min(dueAt, idleSince + CREDIT_SCAN_MS);
      if (maintenance && idleSince !== null && now >= idleSince + CREDIT_SCAN_MS) {
        // Revalidate the sources before closing. Large receipt sets are
        // retired in bounded chunks, with the route still due until empty.
        const receipts = await tx.get(summary.collection('receipts').limit(65));
        cost.reads += receipts.size;
        for (const receipt of receipts.docs.slice(0, 64)) tx.delete(receipt.ref);
        if (receipts.size > 64) return { writes: 64, skipped: true };
        if (pending.exists) tx.delete(pending.ref);
        tx.delete(contributor);
        tx.delete(summary);
        tx.delete(route);
        return { writes: receipts.size + 3 + Number(pending.exists), score: 0, closed: true };
      }
      const checkpoint = { ...next.summary, owner, actor, since, scanAt, dueAt };
      let writes = 0;
      if (!isDeepStrictEqual(aggregate, checkpoint)) {
        tx.set(summary, checkpoint);
        writes++;
      }
      if (!isDeepStrictEqual(previous, next.fixed)) {
        if (next.fixed) tx.set(contributor, next.fixed);
        else tx.delete(contributor);
        writes++;
      }
      if (automatic) {
        // Discover new media and community dependencies on every committed pass.
        const dependencies = new Set(refs.keys());
        if (changed) {
          for (const path of prior.paths) {
            const key = mediaKey(path);
            if (key && !changed.has(key)) dependencies.add(path);
          }
        }
        const paths = [...dependencies, 'votes/' + owner + '/' + actor, 'feed/' + actor];
        // Keep the existing scoring policy. Larger snapshots always rebuild.
        const media = mediaAllowed && items.size <= RATING_CACHE_ITEMS
          ? Array.from(items, ([key, rating]) => ({ key, rating })) : null;
        const attempts = job?.get('attempts') ?? 0;
        const lastReplyAt = events.reduce((at, event) => Math.max(at, event.occurredAtMs), 0) || null;
        const mediaOnly = events.length
          ? incrementalCredit(undefined, { owner, now }).refresh(actor, items, [], blocked)
          : score;
        const progress = {
          replyShadow: profileReplyCreditShadow(mediaOnly, score, lastReplyAt, now),
          scope: prior?.scope ?? recovery.scope ?? run, dueAt, idleSince, checkedAt: now,
          media, mediaDelta: !!changed, voteReads: changed ? plan.entries.length : cost.ratingReads,
          mode: !job ? 'scan' : changed ? 'incremental' : !Array.isArray(prior?.media) ? 'no-snapshot'
            : prior.dueAt <= clock() ? 'expired' : !job.get('changedPaths') ? 'untracked' : 'broad',
          id: summary.id, paths, score, completed: (prior?.completed ?? 0) + (job ? 1 : 0),
          retries: (prior?.retries ?? 0) + attempts,
        };
        if (maintenance) {
          tx.set(route, progress);
          if (pending.exists) {
            tx.delete(pending.ref);
            writes++;
          }
        } else if (job) {
          tx.set(route, progress);
          if (prior.failFirst && !attempts) throw new Error('Injected automatic precommit failure');
        } else {
          tx.create(route, { ...progress, failFirst: !!recovery.failFirst });
        }
        writes++;
      }
      if (job) {
        tx.delete(job.ref);
        writes++;
        recovery.beforeCommit?.();
      }
      return { writes, score, items, events, dueAt };
    });
    cost.writes += result.writes;
    latest = result;
    if (!once && !stopped) {
      clearTimeout(wake);
      wake = setTimeout(invalidate, Math.max(1, result.dueAt - clock()));
      wake.unref();
    }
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
        await delay(25);
        if (stopped || failure) break;
        dirty = false;
        await recompute();
      }
    })().catch(fail).finally(() => {
      running = undefined;
      if (dirty) invalidate();
    });
  }

  const queries = creditQueries(db, actor, since, clock(), AUTHOR_RATING_WINDOW_MS, PRIVATE_VISIT_HISTORY_MAX_AGE_MS);
  queries.set('ratings', authorRatingPairQuery(db, owner, actor, Math.max(since, clock() - AUTHOR_RATING_WINDOW_MS)));
  if (once) {
    await recompute();
    return { ...(!recovery.id ? { id: summary.id } : {}), score: latest.score, closed: !!latest.closed, dueAt: latest.dueAt, skipped: !!latest.skipped, ...cost };
  }

  const ready = new Set();
  for (const [type, query] of queries) {
    stops.push(query.onSnapshot(snapshot => {
      for (const change of snapshot.docChanges()) {
        const path = change.doc.ref.path;
        if (change.type === 'removed') sources.delete(path);
        else sources.set(path, { type, doc: change.doc });
      }
      ready.add(type);
      if (ready.size === queries.size) invalidate();
    }, fail));
  }

  async function pause() {
    stopped = true;
    clearTimeout(wake);
    for (const stop of stops.splice(0)) stop();
    // Allow pending initial document snapshots to resolve before detaching.
    await running;
    for (const stop of dependencies.values()) stop();
    dependencies.clear();
    if (failure) throw failure;
    return { ...cost };
  }

  return {
    id: summary.id,
    run,
    pause,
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
      try {
        return await pause();
      } finally {
        await db.batch().delete(contributor).delete(summary).commit();
      }
    },
  };
}
