import type { DocumentReference, Transaction } from 'firebase-admin/firestore';
import {
  canFundCampaignDelivery,
  type CampaignAuthorization,
  type CampaignBinding,
  type CampaignDelivery,
} from '../domain/campaign-authorization.policy';

const ORDERS = 'test_campaign_orders';

// Called only on the new-campaign branch, after validation and request replay checks.
// The campaign ID is allocated before the transaction and survives retries.
export function stageCampaignOrder(
  tx: Transaction,
  ref: DocumentReference,
  modality: CampaignBinding['modality'],
  campaign: Omit<CampaignBinding, 'modality' | 'orderId'>
): { orderId?: string } {
  if (!process.env.FIRESTORE_EMULATOR_HOST) return {};
  if (ref.id !== campaign.campaignId) throw new Error('campaign_order_id_mismatch');
  const orderId = modality + '_' + ref.id;
  const binding: CampaignBinding = {
    orderId, modality, campaignId: ref.id, advertiserUid: campaign.advertiserUid,
    currency: campaign.currency, budgetCents: campaign.budgetCents,
    billingConfigVersion: campaign.billingConfigVersion,
  };
  tx.create(ref.firestore.collection(ORDERS).doc(orderId), {
    ...binding, status: 'pending', operationId: null,
  });
  return { orderId };
}

// This rollout is confined to the emulator. Never accept an activation flag
// or an order reference from a placement request.
export async function checkCampaignDeliveryAuthorization(
  tx: Transaction,
  ref: DocumentReference,
  modality: CampaignDelivery['modality'],
  orderId: unknown,
  campaign: Omit<CampaignDelivery, 'modality' | 'orderId' | 'dailyRemainingMilliCents'>,
  dailyRemainingMilliCents: number | null
): Promise<boolean> {
  if (!process.env.FIRESTORE_EMULATOR_HOST) return true;
  if (typeof orderId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(orderId)
      || campaign.campaignId !== ref.id) return false;

  const snapshot = await tx.get(ref.firestore.collection(ORDERS).doc(orderId));
  if (!snapshot.exists) return false;
  return canFundCampaignDelivery(snapshot.data() as CampaignAuthorization, {
    ...campaign, modality, orderId, dailyRemainingMilliCents,
  });
}
