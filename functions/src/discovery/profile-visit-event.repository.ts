import type { Transaction } from 'firebase-admin/firestore';
import { db } from '../firebaseApp';
import { PROFILE_VISIT_EVENTS_COLLECTION } from './profile-visit-event.policy';

const ACCOUNT_PURGE_BATCH_SIZE = 100;

/** Called exclusively after the account purge lease and deleted lifecycle have
 * been checked. Read all candidates before any writes; both directions must
 * converge before the canonical private user document can be removed. */
export async function deleteProfileVisitEventsForAccountInTransaction(
  tx: Transaction, uid: string
): Promise<boolean> {
  if (typeof uid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(uid)) {
    throw new Error('Invalid profile visit purge identity.');
  }
  const events = db.collection(PROFILE_VISIT_EVENTS_COLLECTION);
  const [outgoing, incoming] = await Promise.all([
    tx.get(events.where('visitorUid', '==', uid).limit(ACCOUNT_PURGE_BATCH_SIZE + 1)),
    tx.get(events.where('targetUid', '==', uid).limit(ACCOUNT_PURGE_BATCH_SIZE + 1)),
  ]);
  for (const doc of [...outgoing.docs.slice(0, ACCOUNT_PURGE_BATCH_SIZE),
    ...incoming.docs.slice(0, ACCOUNT_PURGE_BATCH_SIZE)]) tx.delete(doc.ref);
  return outgoing.size <= ACCOUNT_PURGE_BATCH_SIZE && incoming.size <= ACCOUNT_PURGE_BATCH_SIZE;
}
