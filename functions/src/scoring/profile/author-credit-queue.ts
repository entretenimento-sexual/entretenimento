// OBSERVE_ONLY. No production queue or score writes.
import { createHash } from 'node:crypto';
import type { DocumentReference, Firestore, Transaction } from 'firebase-admin/firestore';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';

const project = 'demo-entretenimento-media-e2e';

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
      if (route?.id !== id || !route.paths.includes(delivery.source)) return false;
    }
    if ((await tx.get(receipt)).exists) return false;
    const scope = (await tx.get(session)).data();
    if (!scope) throw new Error('Missing credit session');
    const { owner, actor, since } = scope;
    await stage?.(tx);
    tx.create(receipt, delivery
      ? { accepted: true, source: delivery.source, revision: delivery.revision }
      : { accepted: true });
    tx.set(root.collection('pending').doc(id), { owner, actor, since, eventId, attempts: 0, availableAt: 0 });
    return true;
  });
}

export function creditEmulatorTriggers(db: Firestore) {
  const observe = (pattern: string) => onDocumentWritten(pattern, async event => {
    if (process.env.FUNCTIONS_EMULATOR !== 'true' || !('projectId' in db) || db.projectId !== project ||
        process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:18080') return;
    const source = event.data?.after.ref.path ?? event.data?.before.ref.path;
    if (!source) return;
    const revision = event.data?.after.updateTime?.toMillis() ?? null;
    const routes = await db.collection('scoring_emulator_routes').where('paths', 'array-contains', source).get();
    const key = createHash('sha256').update(JSON.stringify([source, event.id])).digest('hex');
    for (const route of routes.docs) {
      await enqueueCredit(db, route.id, route.get('id'), key, undefined, { route: route.ref, source, revision });
    }
  });
  return {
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
