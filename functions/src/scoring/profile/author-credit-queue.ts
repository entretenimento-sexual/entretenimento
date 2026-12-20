// OBSERVE_ONLY. No production queue or score writes.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import type { DocumentReference, Firestore, Transaction } from 'firebase-admin/firestore';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';

const project = 'demo-entretenimento-media-e2e';

// A new vote or feed index is not yet in the previous dependency plan.
function routingKey(source: string): string {
  const [root, uid, kind, , ratings, actor] = source.split('/');
  if (root === 'public_profiles' && ratings === 'ratings' && actor) return 'votes/' + uid + '/' + actor;
  if (root.startsWith('community_feed_user_') && kind === 'items') return 'feed/' + uid;
  return source;
}

function localRuntime(db: Firestore): boolean {
  return process.env.FUNCTIONS_EMULATOR === 'true' && 'projectId' in db && db.projectId === project &&
    process.env.FIRESTORE_EMULATOR_HOST === '127.0.0.1:18080';
}

export async function enqueueCredit(
  db: Firestore, run: string, id: string, eventId: string,
  stage?: (tx: Transaction) => unknown,
  delivery?: { route: DocumentReference; source: string; revision: number | null },
): Promise<boolean> {
  if (!('projectId' in db) || db.projectId !== project || process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:18080' ||
      ![run, id, eventId].every(key => typeof key === 'string' && /^[a-z0-9-]{1,64}$/i.test(key))) {
    throw new Error('Invalid local credit event');
  }
  const root = db.collection('scoring_emulator_tests').doc(run);
  const session = root.collection('sessions').doc(id);
  const receipt = session.collection('receipts').doc(eventId);
  return db.runTransaction(async tx => {
    if (delivery) {
      // Cleanup can race a delayed delivery. Never recreate a closed session.
      const route = (await tx.get(delivery.route)).data();
      if (route?.id !== id || !route.paths.includes(routingKey(delivery.source))) return false;
    }
    if ((await tx.get(receipt)).exists) return false;
    const scope = (await tx.get(session)).data();
    if (!scope) throw new Error('Missing credit session');
    const { owner, actor, since } = scope;
    const pending = root.collection('pending').doc(id);
    // Coalescing must preserve all affected paths. A full invalidation
    // supersedes individual paths until the consumer acknowledges the job.
    const old = delivery ? (await tx.get(pending)).data() : undefined;
    const paths = new Set<string>(old?.changedPaths ?? []);
    if (delivery) paths.add(delivery.source);
    const changedPaths = delivery && (!old || Array.isArray(old.changedPaths)) && paths.size <= 16
      ? [...paths] : null;
    await stage?.(tx);
    tx.create(receipt, delivery
      ? { accepted: true, source: delivery.source, revision: delivery.revision }
      : { accepted: true });
    tx.set(pending, {
      owner, actor, since, eventId, changedPaths, attempts: 0, availableAt: 0, automatic: !!delivery,
    });
    return true;
  });
}

export function creditEmulatorTriggers(db: Firestore) {
  const observe = (pattern: string) => onDocumentWritten(pattern, async event => {
    if (!localRuntime(db)) return;
    const source = event.data?.after.ref.path ?? event.data?.before.ref.path;
    if (!source) return;
    const revision = event.data?.after.updateTime?.toMillis() ?? null;
    const routes = await db.collection('scoring_emulator_routes')
      .where('paths', 'array-contains', routingKey(source)).get();
    const key = createHash('sha256').update(JSON.stringify([source, event.id])).digest('hex');
    for (const route of routes.docs) {
      // A route is created atomically with a complete snapshot. Older
      // revisions are already covered, even when their triggers arrive late.
      if (revision !== null && revision < route.createTime.toMillis()) continue;
      await enqueueCredit(db, route.id, route.get('id'), key, undefined, { route: route.ref, source, revision });
    }
  });
  return {
    creditConsumePending: onDocumentWritten('scoring_emulator_tests/{run}/pending/{id}', async event => {
      const job = event.data?.after.data();
      if (!localRuntime(db) || !job?.automatic || job.failed) return;
      // Only the emulator has the test calculator. Use the existing worker
      // and its version check, including after a persisted retry delay.
      const url = pathToFileURL(resolve(__dirname, '../../../../scripts/tests/author-credit-observer.mjs'));
      const { consumeAutomaticCredit } = await import(url.href);
      const wait = job.availableAt - Date.now();
      if (wait > 0 && wait <= 2500) await delay(wait + 5);
      await consumeAutomaticCredit(db, event.params.run, event.params.id, job.eventId, job.attempts);
    }),
    creditAccount: observe('users/{uid}'),
    creditPublicProfile: observe('public_profiles/{uid}'),
    creditPublicPhoto: observe('public_profiles/{uid}/public_photos/{photo}'),
    creditFeedPosts: observe('community_feed_user_posts/{uid}/items/{item}'),
    creditFeedComments: observe('community_feed_user_comments/{uid}/items/{item}'),
    creditFeedReplies: observe('community_feed_user_replies/{uid}/items/{item}'),
    creditProjection: observe('community_public_feed/{community}/items/{post}'),
    creditCommunity: observe('communities/{community}'),
    creditPublicVideo: observe('public_profiles/{uid}/public_videos/{video}'),
    creditPhotoVote: observe('public_profiles/{uid}/public_photos/{photo}/ratings/{actor}'),
    creditVideoVote: observe('public_profiles/{uid}/public_videos/{video}/ratings/{actor}'),
    creditPhotoPublication: observe('users/{uid}/photo_publications/{photo}'),
    creditVideoPublication: observe('users/{uid}/video_publications/{video}'),
    creditBlock: observe('users/{uid}/blocks/{target}'),
    creditMembership: observe('communities/{community}/members/{uid}'),
    creditPost: observe('community_feed_posts/{community}/items/{post}'),
    creditComment: observe('community_feed_posts/{community}/items/{post}/comments/{comment}'),
    creditReply: observe('community_feed_posts/{community}/items/{post}/comments/{comment}/replies/{reply}'),
  };
}
