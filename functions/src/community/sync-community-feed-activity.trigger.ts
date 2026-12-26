// functions/src/community/sync-community-feed-activity.trigger.ts
// -----------------------------------------------------------------------------
// SYNC COMMUNITY FEED ACTIVITY
// -----------------------------------------------------------------------------
// A projeção community_public_feed é backend-only. Novas publicações válidas e
// crescimento real de comentários atualizam o relógio de lifecycle.
// O contador agregado de interação alimenta o ranking temporal sem persistir
// identidade individual dos participantes.
// -----------------------------------------------------------------------------

import { createHash } from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';
import type { DocumentReference, DocumentSnapshot } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';

import { FUNCTIONS_REGION } from '../config/functions-region';
import { db, FieldValue } from '../firebaseApp';
import { canSyncCommunityActivity } from './community-activity-sync.policy';
import {
  isCommunityFeedTransitionMeaningful,
  resolveCommunityFeedInteractionDelta,
} from './community-feed-activity.policy';

function activityPatch(interactionDelta: number) {
  const now = FieldValue.serverTimestamp();
  const patch: Record<string, unknown> = {
    'lifecycle.lastMeaningfulActivityAt': now,
    updatedAt: now,
  };

  if (interactionDelta > 0) {
    patch['metrics.interactionCount'] = FieldValue.increment(interactionDelta);
  }
  return patch;
}

export function communityActivityVersionKey(after: DocumentSnapshot): string {
  if (!after.updateTime) throw new Error('Missing activity version');
  const { seconds, nanoseconds } = after.updateTime;
  return createHash('sha256').update(JSON.stringify(
    [after.ref.path, seconds, nanoseconds]
  )).digest('hex');
}

// R2.5. Restrição adicional para o caminho registrado no projeto descartável.
function demoActivityEnabled(): boolean {
  return process.env.FIRESTORE_EMULATOR_HOST === '127.0.0.1:18080' &&
    process.env.GCLOUD_PROJECT === 'demo-entretenimento-media-e2e';
}

export async function applyCommunityFeedActivityOnce(
  target: DocumentReference,
  before: DocumentSnapshot,
  after: DocumentSnapshot
): Promise<boolean> {
  const isolated = target.parent.path === 'scoring_emulator_tests';
  if (!process.env.FIRESTORE_EMULATOR_HOST ||
      (!isolated && !(demoActivityEnabled() && target.parent.path === 'communities'))) {
    throw new Error('Community activity replay requires an isolated emulator target');
  }
  if (before.ref.path !== after.ref.path || !after.updateTime) return false;
  const [root, communityId, collection, itemId, extra] = after.ref.path.split('/');
  if (root !== 'community_public_feed' || !communityId ||
      collection !== 'items' || !itemId || extra !== undefined) return false;
  if (!isolated && target.id !== communityId) return false;
  const previous = before.data() ?? null;
  const current = after.data() ?? null;
  if (!isCommunityFeedTransitionMeaningful(previous, current)) return false;

  const delta = resolveCommunityFeedInteractionDelta(previous, current);
  const { seconds, nanoseconds } = after.updateTime;
  const receipt = target.collection('versions').doc(communityActivityVersionKey(after));
  return target.firestore.runTransaction(async tx => {
    if ((await tx.get(receipt)).exists) return false;
    const community = await tx.get(target);
    // O alvo isolado tem ID aleatório. Validar o vínculo na mesma transação.
    if (!community.exists || (isolated && community.get('communityId') !== communityId) ||
        !canSyncCommunityActivity(community.data())) return false;
    // Fronteira inclusiva de versões encerradas, independente do relógio social.
    const closed = community.get('activityClosedThrough');
    if (closed !== undefined && !(closed instanceof Timestamp)) {
      throw new Error('Invalid activity retention boundary');
    }
    if (closed && (closed.seconds > seconds ||
        (closed.seconds === seconds && closed.nanoseconds >= nanoseconds))) return false;
    const versionAt = new Timestamp(seconds, nanoseconds);
    tx.create(receipt, { applied: true, versionAt });
    // O agregado muda agora, mas a relevância segue a versão mais recente.
    const patch = activityPatch(delta);
    const field = 'lifecycle.lastMeaningfulActivityAt';
    const prior = community.get(field);
    if (prior instanceof Timestamp && (prior.seconds > seconds ||
        (prior.seconds === seconds && prior.nanoseconds >= nanoseconds))) {
      delete patch[field];
    } else {
      patch[field] = versionAt;
    }
    tx.update(target, patch);
    return true;
  });
}

export const syncCommunityFeedActivity = onDocumentWritten(
  {
    document: 'community_public_feed/{communityId}/items/{itemId}',
    region: FUNCTIONS_REGION,
  },
  async (event) => {
    const before = event.data?.before.exists
      ? event.data.before.data()
      : null;
    const after = event.data?.after.exists
      ? event.data.after.data()
      : null;

    if (!isCommunityFeedTransitionMeaningful(before, after)) return;

    const communityId = String(event.params['communityId'] ?? '').trim();
    if (!communityId) return;

    const communityRef = db.collection('communities').doc(communityId);
    if (demoActivityEnabled()) {
      if (!event.data || event.data.after.ref.id !== event.params['itemId']) return;
      await applyCommunityFeedActivityOnce(communityRef, event.data.before, event.data.after);
      return;
    }
    const communitySnapshot = await communityRef.get();
    if (!communitySnapshot.exists) return;

    const community = communitySnapshot.data() ?? {};
    if (!canSyncCommunityActivity(community)) return;

    const interactionDelta = resolveCommunityFeedInteractionDelta(
      before,
      after
    );
    await communityRef.update(activityPatch(interactionDelta));

    logger.debug('community_feed_activity_synced', {
      communityId,
      interactionDelta,
    });
  }
);
