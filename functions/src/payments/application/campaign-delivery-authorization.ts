import type { DocumentReference, Transaction } from 'firebase-admin/firestore';
import {
  canFundCampaignDelivery,
  type CampaignAuthorization,
  type CampaignDelivery,
} from '../domain/campaign-authorization.policy';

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

  const snapshot = await tx.get(ref.firestore.collection('test_campaign_orders').doc(orderId));
  if (!snapshot.exists) return false;
  return canFundCampaignDelivery(snapshot.data() as CampaignAuthorization, {
    ...campaign, modality, orderId, dailyRemainingMilliCents,
  });
}
