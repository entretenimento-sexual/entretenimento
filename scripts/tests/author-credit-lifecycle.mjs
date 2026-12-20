// R1.6.18. Emulator only. One scheduler owns a participant's observation window.
import { createHash } from 'node:crypto';
import { CREDIT_SCAN_MS, creditQueries, observeAuthorCredit, sessions } from './author-credit-observer.mjs';

export async function startCreditLifecycle(db, actor, since, scope, options = {}) {
  sessions(db, scope); // Enforce the same local project and emulator guard before any read.
  const { validUid } = await import('../../functions/lib/scoring/profile/author-evidence.test.js');
  const { AUTHOR_RATING_WINDOW_MS } =
    await import('../../functions/lib/media/application/author-rating-observation.service.js');
  const { PRIVATE_VISIT_HISTORY_MAX_AGE_MS } =
    await import('../../functions/lib/discovery/private-visit-history.policy.js');
  const { clock = Date.now, intervalMs = 60_000, failFirst = false } = options;
  if (!validUid(actor) || !Number.isSafeInteger(since) || since <= 0 ||
      !Number.isSafeInteger(intervalMs) || intervalMs < 100) throw new Error('Invalid lifecycle scope');

  const routes = db.collection('scoring_emulator_routes');
  const partition = createHash('sha256').update(JSON.stringify([scope, actor, since])).digest('hex');
  const routeFor = owner => routes.doc(createHash('sha256').update(partition + '/' + owner).digest('hex'));
  const candidates = new Set();
  const stats = { opened: 0, reconciled: 0, closed: 0, discoveryReads: 0, ticks: 0 };
  let discoverAt = 0;
  let timer;
  let running;
  let failure;
  let stopped = false;

  // These are candidate recipients only. The worker independently validates
  // authorship, eligibility, blocks, visibility and the current media revision.
  async function discover(now) {
    const targets = new Set();
    const owners = new Set();
    const queries = creditQueries(db, actor, since, now, AUTHOR_RATING_WINDOW_MS, PRIVATE_VISIT_HISTORY_MAX_AGE_MS);
    for (const [kind, query] of queries) {
      const snapshot = await query.limit(65).get();
      stats.discoveryReads += snapshot.size;
      if (snapshot.size > 64) throw new Error('Credit discovery budget exceeded');
      for (const doc of snapshot.docs) {
        if (kind === 'ratings') {
          const [root, uid, media, id, ratings, voter, extra] = doc.ref.path.split('/');
          if (!extra && root === 'public_profiles' && ['public_photos', 'public_videos'].includes(media) &&
              validUid(id) && ratings === 'ratings' && voter === actor) owners.add(uid);
          continue;
        }
        const row = doc.data();
        const post = kind === 'posts' ? row.replyToPostId : row.postId;
        if (row.actorUid !== actor || !validUid(row.communityId) || !validUid(post)) continue;
        const path = 'community_feed_posts/' + row.communityId + '/items/' + post;
        const comment = kind === 'replies' ? row.commentId : row.replyToCommentId;
        if (comment == null && kind !== 'replies') targets.add(path);
        else if (validUid(comment)) targets.add(path + '/comments/' + comment);
      }
    }
    if (targets.size) {
      const docs = await db.getAll(...Array.from(targets, path => db.doc(path)));
      stats.discoveryReads += docs.length;
      for (const doc of docs) if (doc.exists) owners.add(doc.get('actorUid'));
    }
    for (const owner of owners) if (validUid(owner) && owner !== actor) candidates.add(owner);
    discoverAt = now + CREDIT_SCAN_MS;
  }

  async function tick() {
    const now = clock();
    if (!Number.isSafeInteger(now) || now < since) throw new Error('Invalid lifecycle time');
    stats.ticks++;
    const due = await routes.where('scope', '==', partition).where('dueAt', '<=', now).orderBy('dueAt').limit(8).get();
    for (const route of due.docs) {
      const id = route.get('id');
      const saved = (await sessions(db, route.id).doc(id).get()).data();
      if (!saved || saved.actor !== actor || saved.since !== since || routeFor(saved.owner).id !== route.id) continue;
      const result = await observeAuthorCredit(db, saved.owner, actor, since, route.id, {
        id, now, automatic: true, maintenance: true,
      });
      if (result.closed) stats.closed++;
      else if (!result.skipped) stats.reconciled++;
    }
    if (now >= discoverAt && !candidates.size) await discover(now);
    for (const owner of [...candidates].slice(0, 8)) {
      const route = routeFor(owner);
      if (!(await route.get()).exists) {
        const result = await observeAuthorCredit(db, owner, actor, since, route.id, {
          now, automatic: true, scope: partition, failFirst,
        });
        if (!result.skipped) stats.opened++;
      }
      candidates.delete(owner);
    }
  }

  function schedule() {
    if (stopped || failure) return;
    timer = setTimeout(() => {
      running = tick().catch(error => { failure = error; }).finally(schedule);
    }, intervalMs);
    timer.unref();
  }
  await tick();
  schedule();
  return {
    routeFor,
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await running;
      if (failure) throw failure;
      return { ...stats };
    },
  };
}
