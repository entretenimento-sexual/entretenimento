import type { DocumentReference, DocumentData, Transaction } from 'firebase-admin/firestore';
import { resolveCommunityBoostDay } from '../../community-boost/community-boost.policy';
import { resolvePromotionBoostDay } from '../../promotion-boost/promotion-boost.policy';
import {
  matchesCampaignOperation, type CampaignAuthorization, type CampaignBinding, type VerifiedCampaignEvent,
} from '../domain/campaign-authorization.policy';

export function validDemoOperation(id: string): boolean {
  return typeof id === 'string' && /^demo:[A-Za-z0-9:_-]{1,180}$/.test(id);
}

// Retain only the verified facts needed to reconcile an authorization.
export function recordAuthorization(
  tx: Transaction, order: DocumentReference, payment: VerifiedCampaignEvent, source: 'automatic' | 'admin'
): void {
  if (payment.kind !== 'confirmed' && payment.kind !== 'received') throw new Error('invalid_campaign_receipt');
  const { orderId, campaignId, modality, advertiserUid, currency, budgetCents,
    billingConfigVersion, operationId, kind, receivedCents } = payment;
  tx.create(order.collection('payment_evidence').doc('authorization'), {
    orderId, campaignId, modality, advertiserUid, currency, budgetCents,
    billingConfigVersion, operationId, kind, receivedCents, source,
  });
}

export function recordBlock(tx: Transaction, order: DocumentReference, operationId: string, kind: string): void {
  if (kind === 'reversed' || kind === 'partial_refund') {
    tx.create(order.collection('payment_evidence').doc(kind), { operationId, kind });
  }
}

const LIMIT = 250;

// Internal snapshot only. Never infer delivery rights from a clean report.
export async function auditSimulatedCampaign(
  campaign: DocumentReference, modality: CampaignBinding['modality']
): Promise<string[]> {
  const photo = modality === 'photo';
  const prefix = photo ? 'promotion_boost' : 'community_boost';
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? '') ||
      (!photo && modality !== 'community') || campaign.path !== prefix + '_campaigns/' + campaign.id) {
    throw new Error('invalid_campaign_simulation');
  }
  const db = campaign.firestore;
  const orderId = modality + '_' + campaign.id;
  const order = db.collection('test_campaign_orders').doc(orderId);
  return db.runTransaction(async tx => {
    const [snapshot, purchase, proof, approval, rejection, refund, reversal] = await tx.getAll(
      campaign, order, order.collection('payment_evidence').doc('authorization'),
      order.collection('admin_reviews').doc('approve'), order.collection('admin_reviews').doc('reject'),
      order.collection('payment_evidence').doc('partial_refund'), order.collection('payment_evidence').doc('reversed')
    );
    const data = snapshot.data();
    const current = purchase.data() as CampaignAuthorization | undefined;
    if (!data || !current) return ['missing_campaign_or_order'];
    const issues = new Set<string>();
    const binding = { ...data, orderId, campaignId: campaign.id, modality } as CampaignBinding;
    const unbound = current.operationId === null;
    if (data.orderId !== orderId || data.campaignId !== campaign.id ||
        !matchesCampaignOperation(unbound ? { ...current, operationId: 'unbound' } : current, binding)) {
      issues.add('order_binding');
    }
    if (validDemoOperation(current.operationId)) {
      const operation = await tx.get(db.collection('test_campaign_operations').doc(current.operationId));
      if (!matchesCampaignOperation(current, operation.data() as CampaignBinding | undefined)) issues.add('operation');
    } else if (!unbound || !['pending', 'review', 'rejected'].includes(current.status)) {
      issues.add('operation');
    }
    const authorized = current.status === 'authorized';
    const receipt = proof.data();
    if (receipt || authorized || data.spentMilliCents > 0) {
      if (!receipt || !matchesCampaignOperation(current, receipt as CampaignBinding) ||
          receipt.operationId !== current.operationId || receipt.receivedCents !== current.budgetCents ||
          !['confirmed', 'received'].includes(receipt.kind) ||
          !['admin', 'automatic'].includes(receipt.source)) issues.add('receipt');
    }
    if (!['pending', 'review', 'authorized', 'rejected', 'reversed'].includes(current.status) ||
        (current.status === 'reversed') !== reversal.exists ||
        (reversal.exists && reversal.get('operationId') !== current.operationId) ||
        (refund.exists && (refund.get('operationId') !== current.operationId ||
          !['review', 'rejected', 'reversed'].includes(current.status))) ||
        (current.status === 'pending' && (receipt || data.deliveredCount)) ||
        (current.status === 'rejected' && !rejection.exists) ||
        (rejection.exists && !['rejected', 'reversed'].includes(current.status)) ||
        (receipt?.source === 'admin') !== approval.exists ||
        (authorized && purchase.get('expiredBeforeReservation') === true && !approval.exists) ||
        (approval.exists && (approval.get('operationId') !== current.operationId ||
          approval.get('to') !== 'authorized' || approval.get('receipt.receivedCents') !== current.budgetCents))) {
      issues.add('authorization');
    }

    const events = await tx.get(db.collection('promotion_boost_billing_events')
      .where('campaignId', '==', campaign.id).where('targetType', '==', modality).limit(LIMIT + 1));
    const ledger = await tx.get(campaign.collection('billing_ledger').limit(LIMIT + 1));
    if (events.size > LIMIT || ledger.size > LIMIT) return [...issues, 'incomplete'];
    const rate = data.rateCpmCentsSnapshot;
    const total = events.size * rate;
    if (!Number.isSafeInteger(rate) || rate <= 0 || !Number.isSafeInteger(total) ||
        total !== data.spentMilliCents || events.size !== data.deliveredCount ||
        total > current.budgetCents * 1000 || data.spentMilliCents > current.budgetCents * 1000) {
      issues.add('consumption');
    }
    const consistent = (row: DocumentData) => row.currency === current.currency &&
      row.billingConfigVersion === current.billingConfigVersion && row.advertiserUid === current.advertiserUid &&
      row.rateCpmCentsSnapshot === rate;
    const days = new Map<string, number>();
    for (const doc of events.docs) {
      const row = doc.data();
      if (!consistent(row) || row.amountMilliCents !== rate || row.billingEventId !== doc.id ||
          !row.placementId || doc.id !== modality + ':' + row.placementId ||
          row.reason !== 'served_placement' || !receipt) issues.add('billing_event');
      if (!Number.isSafeInteger(row.createdAt) || row.createdAt <= 0 || row.createdAt > 8640000000000000) {
        issues.add('billing_event');
        continue;
      }
      const day = photo ? resolvePromotionBoostDay(row.createdAt) : resolveCommunityBoostDay(row.createdAt);
      days.set(day, (days.get(day) ?? 0) + 1);
    }
    for (const doc of ledger.docs) {
      const row = doc.data();
      const count = days.get(doc.id);
      if (!count || !consistent(row) || row.day !== doc.id || row.billablePlacements !== count ||
          row.amountMilliCents !== count * rate) issues.add('daily_ledger');
      days.delete(doc.id);
    }
    if (days.size) issues.add('daily_ledger');
    return [...issues];
  }, { readOnly: true });
}
