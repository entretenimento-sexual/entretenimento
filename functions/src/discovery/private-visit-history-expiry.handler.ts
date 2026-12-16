import { onSchedule } from 'firebase-functions/v2/scheduler';
import { FUNCTIONS_REGION } from '../config/functions-region';
import { db } from '../firebaseApp';
import { PROFILE_VISIT_EVENTS_COLLECTION } from './profile-visit-event.policy';
import { readPrivateVisitHistory } from './private-visit-history.policy';
import {
  PRIVATE_VISIT_HISTORY_COLLECTION,
  buildPrivateVisitHistoryDocument,
  isPrivateVisitHistoryDocumentNormalized,
} from './private-visit-history-retention.policy';

const PAGE_SIZE = 100;
const MAX_PAGES = 4;
const CONCURRENCY = 8;

async function prunePrivateVisitHistory(ownerUid: string): Promise<boolean> {
  const ref = db.collection(PRIVATE_VISIT_HISTORY_COLLECTION).doc(ownerUid);
  return db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    // The deletion transaction may already have removed the entire document.
    if (!snapshot.exists) return false;
    const stored = snapshot.data();
    const history = readPrivateVisitHistory(stored, ownerUid, Date.now());
    if (isPrivateVisitHistoryDocumentNormalized(stored, history)) return false;
    // Keep the generation even when every visit expired. Never resurrect a
    // deleted document or overwrite a newer visit using the scan snapshot.
    transaction.set(ref, buildPrivateVisitHistoryDocument(history));
    return true;
  });
}

// Both retention paths are bounded and use the existing cleanup scheduler.
async function expireProfileVisitEvents(now: number): Promise<number> {
  let deleted = 0;
  for (let i = 0; i < MAX_PAGES; i++) {
    const count = await db.runTransaction(async tx => {
      const due = await tx.get(db.collection(PROFILE_VISIT_EVENTS_COLLECTION)
        .where('expiresAtMs', '<=', now).orderBy('expiresAtMs').limit(PAGE_SIZE));
      for (const doc of due.docs) tx.delete(doc.ref);
      return due.size;
    });
    deleted += count;
    if (count < PAGE_SIZE) break;
  }
  return deleted;
}

export const expirePrivateVisitHistories = onSchedule({
  region: FUNCTIONS_REGION,
  schedule: 'every 15 minutes',
  timeZone: 'America/Sao_Paulo',
  timeoutSeconds: 540,
  memory: '256MiB',
}, async () => {
  const now = Date.now();
  const query = db.collection(PRIVATE_VISIT_HISTORY_COLLECTION)
    .where('nextExpiryAtMs', '>', 0)
    .where('nextExpiryAtMs', '<=', now)
    .orderBy('nextExpiryAtMs')
    .limit(PAGE_SIZE);
  let page = await query.get();
  let scanned = 0;
  let updated = 0;
  let failed = 0;
  let saturated = false;
  for (let i = 0; i < MAX_PAGES; i++) {
    if (page.empty) break;
    scanned += page.size;
    for (let offset = 0; offset < page.size; offset += CONCURRENCY) {
      const outcomes = await Promise.allSettled(page.docs.slice(offset, offset + CONCURRENCY)
        .map(snapshot => prunePrivateVisitHistory(snapshot.id)));
      for (const outcome of outcomes) {
        if (outcome.status === 'rejected') failed++;
        else if (outcome.value) updated++;
      }
    }
    if (page.size < PAGE_SIZE) break;
    if (i === MAX_PAGES - 1) { saturated = true; break; }
    page = await query.startAfter(page.docs[page.size - 1]).get();
  }
  const eventsDeleted = await expireProfileVisitEvents(now);
  console.log('[privateVisitHistoryExpiry] summary', { scanned, updated, failed, saturated, eventsDeleted });
  if (failed > 0) throw new Error('Private visit history expiry incomplete.');
});
