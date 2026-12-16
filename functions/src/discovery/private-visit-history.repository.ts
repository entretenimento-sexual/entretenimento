import { HttpsError } from 'firebase-functions/v2/https';
import { evaluateCanonicalOwnerLifecycle } from '../account_lifecycle/public-owner-exposure.policy';
import { isDiscoveryOwnerPurposeAllowed } from './discovery-owner-exposure.policy';
import { serializePublicProfileForDiscovery } from './get-public-profiles-page.handler';
import { canRecordPrivateVisitTarget } from './private-visit-history-callable.policy';
import { assertInteractionAccessInTransaction } from '../account_lifecycle/interaction-access.policy';
import { db } from '../firebaseApp';
import {
  buildProfileVisitEvent, qualifyProfileVisitEvent, PROFILE_VISIT_EVENTS_COLLECTION,
  PROFILE_VISIT_DAY_MS, PROFILE_VISIT_MIN_INTERVAL_MS
} from './profile-visit-event.policy';
import {
  clearPrivateVisitHistory,
  readPrivateVisitHistory,
  recordPrivateVisit,
  type PrivateVisitHistory,
} from './private-visit-history.policy';

import {
  PRIVATE_VISIT_HISTORY_COLLECTION,
  buildPrivateVisitHistoryDocument,
  isPrivateVisitHistoryDocumentNormalized,
} from './private-visit-history-retention.policy';

// Internal storage only. Do not export these as callables or enable collection
// access before the authorized visit boundary, rate limit, legal notice,
// account deletion and expiration cleanup are connected and tested.
// ownerUid must come from the verified caller, never from request.data.
function historyRef(ownerUid: string) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(ownerUid)) {
    throw new Error('Invalid private visit history owner.');
  }
  return db.collection(PRIVATE_VISIT_HISTORY_COLLECTION).doc(ownerUid);
}

export async function loadPrivateVisitHistory(ownerUid: string): Promise<PrivateVisitHistory> {
  const ref = historyRef(ownerUid);
  return db.runTransaction(async transaction => {
    await assertInteractionAccessInTransaction(transaction, ownerUid);
    const snapshot = await transaction.get(ref);
    const stored: unknown = snapshot.exists ? snapshot.data() : null;
    const history = readPrivateVisitHistory(stored, ownerUid, Date.now());
    // Prune expired entries on access without materializing an empty history.
    if (snapshot.exists && !isPrivateVisitHistoryDocumentNormalized(stored, history)) {
      transaction.set(ref, buildPrivateVisitHistoryDocument(history));
    }
    return history;
  });
}

// Revalidate target exposure inside the same transaction as the write. A private
// visit reference does not grant access to the target or any of its content.
export async function storeAuthorizedPrivateVisit(
  ownerUid: string, targetUid: string, expectedGeneration: number
): Promise<{ history: PrivateVisitHistory; applied: boolean }> {
  const ref = historyRef(ownerUid);
  return db.runTransaction(async transaction => {
    await assertInteractionAccessInTransaction(transaction, ownerUid);
    const snapshot = await transaction.get(ref);
    const nowMs = Date.now();
    const result = recordPrivateVisit(
      snapshot.exists ? snapshot.data() : null, ownerUid, targetUid, expectedGeneration, nowMs
    );
    if (!result.applied) return result;
    const [owner, projection, outgoing, incoming] = await transaction.getAll(
      db.doc(`users/${targetUid}`),
      db.doc(`public_profiles/${targetUid}`),
      db.doc(`users/${ownerUid}/blocks/${targetUid}`),
      db.doc(`users/${targetUid}/blocks/${ownerUid}`)
    );
    const ownerData = owner.exists ? owner.data() ?? null : null;
    const projectionData = projection.exists ? projection.data() ?? null : null;
    const card = projectionData
      ? serializePublicProfileForDiscovery(targetUid, projectionData, nowMs) : null;
    if (!canRecordPrivateVisitTarget({
      canonicalOwnerAllowed: evaluateCanonicalOwnerLifecycle(ownerData).allowed,
      discoveryPurposeAllowed: isDiscoveryOwnerPurposeAllowed(ownerData),
      publicCard: card,
      targetUid,
      blockedByViewer: outgoing.data()?.['isBlocked'] === true,
      blockedByTarget: incoming.data()?.['isBlocked'] === true,
    })) {
      throw new HttpsError('not-found', 'Perfil indisponível.');
    }
    // A single daily bucket per pair, independent of the personal history.
    // All qualification reads precede writes; concurrent returns serialize.
    const { id, event } = buildProfileVisitEvent(ownerUid, targetUid, nowMs);
    const eventRef = db.collection(PROFILE_VISIT_EVENTS_COLLECTION).doc(id);
    const existingEvent = await transaction.get(eventRef);
    let previousDay: unknown = null;
    if (!existingEvent.exists && nowMs % PROFILE_VISIT_DAY_MS < PROFILE_VISIT_MIN_INTERVAL_MS) {
      const previous = buildProfileVisitEvent(ownerUid, targetUid, nowMs - PROFILE_VISIT_DAY_MS);
      const previousSnapshot = await transaction.get(db.collection(PROFILE_VISIT_EVENTS_COLLECTION).doc(previous.id));
      previousDay = previousSnapshot.exists ? previousSnapshot.data() : null;
    }
    const qualified = qualifyProfileVisitEvent(existingEvent.exists ? existingEvent.data() : null, event, previousDay);
    if (qualified) {
      if (existingEvent.exists) transaction.set(eventRef, qualified);
      else transaction.create(eventRef, qualified);
    }
    transaction.set(ref, buildPrivateVisitHistoryDocument(result.history));
    return result;
  });
}

export async function erasePrivateVisitHistory(
  ownerUid: string, expectedGeneration: number
): Promise<{ history: PrivateVisitHistory; applied: boolean }> {
  const ref = historyRef(ownerUid);
  return db.runTransaction(async transaction => {
    await assertInteractionAccessInTransaction(transaction, ownerUid);
    const snapshot = await transaction.get(ref);
    const stored = snapshot.exists ? snapshot.data() : null;
    const nowMs = Date.now();
    const current = readPrivateVisitHistory(stored, ownerUid, nowMs);
    if (current.generation !== expectedGeneration) return { history: current, applied: false };
    const history = clearPrivateVisitHistory(stored, ownerUid, nowMs);
    // Keep only the fence, not old targets. Do not delete the fence while
    // a delayed request from the same account could still be admitted.
    transaction.set(ref, buildPrivateVisitHistoryDocument(history));
    return { history, applied: true };
  });
}
