// Internal policy only. Inputs come from server records and verified provider
// events. The caller must read the latest order inside the delivery transaction.
export interface CampaignBinding {
  readonly orderId: string;
  readonly campaignId: string;
  readonly modality: 'photo' | 'community';
  readonly advertiserUid: string;
  readonly currency: 'BRL';
  readonly budgetCents: number;
  readonly billingConfigVersion: number;
}

export interface CampaignAuthorization extends CampaignBinding {
  // Provider-qualified operation ID, independent of webhook notification IDs.
  readonly operationId: string;
  readonly status: 'pending' | 'authorized' | 'review' | 'rejected' | 'reversed';
}

// The verified provider amount is independent of the original BRL budget.
// Refunds and reversals must still block delivery without a receipt amount.
export type VerifiedCampaignEvent = CampaignBinding & {
  readonly operationId: string;
} & (
  | { readonly kind: 'confirmed' | 'received'; readonly receivedCents: number }
  | { readonly kind: 'partial_refund' | 'reversed' }
);

function validId(value: string): boolean {
  return typeof value === 'string' && value.length > 0 && value.trim() === value;
}

function positive(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

export function matchesCampaignOperation(order: CampaignAuthorization, target: CampaignBinding | undefined): boolean {
  return !!target && validId(order.operationId)
    && validId(order.orderId) && order.orderId === target.orderId
    && validId(order.campaignId) && order.campaignId === target.campaignId
    && validId(order.advertiserUid) && order.advertiserUid === target.advertiserUid
    && (order.modality === 'photo' || order.modality === 'community')
    && order.modality === target.modality
    && order.currency === 'BRL' && order.currency === target.currency
    && positive(order.billingConfigVersion)
    && order.billingConfigVersion === target.billingConfigVersion
    && positive(order.budgetCents) && order.budgetCents === target.budgetCents
    && Number.isSafeInteger(order.budgetCents * 1_000);
}

// budgetCents is the original order amount, never the refunded fraction.
// No additive credit. Only persist a change when the returned object differs.
export function applyVerifiedCampaignEvent(
  order: CampaignAuthorization,
  event: VerifiedCampaignEvent
): CampaignAuthorization {
  if (!matchesCampaignOperation(order, event) || event.operationId !== order.operationId) {
    throw new Error('campaign_payment_binding_mismatch');
  }
  if ((event.kind === 'confirmed' || event.kind === 'received') &&
      (!positive(event.receivedCents) || event.receivedCents !== order.budgetCents)) {
    throw new Error('campaign_payment_amount_mismatch');
  }
  if (order.status === 'reversed') return order;
  if (event.kind === 'reversed') return { ...order, status: 'reversed' };
  if (order.status === 'review' || order.status === 'rejected') return order;
  if (event.kind === 'partial_refund') return { ...order, status: 'review' };
  if (order.status === 'pending' &&
      (event.kind === 'confirmed' || event.kind === 'received')) {
    return { ...order, status: 'authorized' };
  }
  return order;
}

export interface CampaignDelivery extends CampaignBinding {
  readonly status: string;
  readonly spentMilliCents: number;
  readonly rateCpmCentsSnapshot: number;
  readonly dailyRemainingMilliCents: number | null;
}

// Shared by both selectors independently of payment authorization.
export function exceedsCampaignBalance(
  remaining: number, daily: number | null, cost: number
): boolean {
  return remaining < cost || (daily !== null && daily < cost);
}

// One placement costs the CPM in thousandths of a cent. Only an explicit
// null means no daily cap. This check alone does not reserve a placement.
export function canFundCampaignDelivery(
  order: CampaignAuthorization | null,
  campaign: CampaignDelivery
): boolean {
  if (!order || order.status !== 'authorized' || campaign.status !== 'active'
      || !matchesCampaignOperation(order, campaign)) return false;
  const { spentMilliCents, rateCpmCentsSnapshot: cost, dailyRemainingMilliCents: daily } = campaign;
  return positive(cost) && Number.isSafeInteger(spentMilliCents) && spentMilliCents >= 0
    && (daily === null || positive(daily))
    && !exceedsCampaignBalance(order.budgetCents * 1_000 - spentMilliCents, daily, cost);
}
