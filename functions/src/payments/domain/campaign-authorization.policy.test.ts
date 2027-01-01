import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyVerifiedCampaignEvent as apply,
  canFundCampaignDelivery as canFund,
  type CampaignAuthorization,
  type CampaignDelivery,
  type VerifiedCampaignEvent,
} from './campaign-authorization.policy';

for (const modality of ['photo', 'community'] as const) {
  const binding = {
    modality, orderId: 'order-1', campaignId: 'campaign-1', advertiserUid: 'owner',
    currency: 'BRL', budgetCents: 100, billingConfigVersion: 1,
  } as const;
  const pending: CampaignAuthorization = { ...binding, operationId: 'test:1', status: 'pending' };
  const event = (kind: VerifiedCampaignEvent['kind']): VerifiedCampaignEvent =>
    kind === 'confirmed' || kind === 'received'
      ? { ...binding, operationId: pending.operationId, kind, receivedCents: 100 }
      : { ...binding, operationId: pending.operationId, kind };
  const active: CampaignDelivery = {
    ...binding, status: 'active', spentMilliCents: 99_500,
    rateCpmCentsSnapshot: 500, dailyRemainingMilliCents: null,
  };
  const authorized = apply(pending, event('confirmed'));

  test(modality + ': confirmation and receipt grant a single limit', () => {
    assert.equal(canFund(null, active), false);
    assert.equal(canFund(pending, active), false);
    assert.equal(canFund(authorized, active), true);
    assert.equal(apply(authorized, event('received')), authorized);
    assert.equal(apply(authorized, event('confirmed')), authorized);
    assert.deepEqual(apply(pending, event('received')), authorized);
    assert.equal(pending.status, 'pending');
  });

  for (const kind of ['confirmed', 'received'] as const) {
    test(modality + ': ' + kind + ' requires exact integer cents', () => {
      for (const receivedCents of [
        undefined, null, '100', 0, -1, 99, 101, 99.9, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1,
      ]) {
        const invalid = { ...event(kind), receivedCents } as VerifiedCampaignEvent;
        assert.throws(() => apply(pending, invalid), /campaign_payment_amount_mismatch/);
        assert.throws(() => apply(authorized, invalid), /campaign_payment_amount_mismatch/);
      }
      assert.deepEqual(apply(pending, event(kind)), authorized);
    });
  }

  test(modality + ': reject mismatched financial and campaign identities', () => {
    for (const fields of [
      { modality: modality === 'photo' ? 'community' : 'photo' },
      { advertiserUid: 'other' }, { orderId: 'other' }, { campaignId: 'other' },
      { budgetCents: 101 }, { currency: 'USD' }, { billingConfigVersion: 2 },
    ]) {
      assert.throws(() => apply(pending, { ...event('received'), ...fields } as VerifiedCampaignEvent),
        /campaign_payment_binding_mismatch/);
      assert.equal(canFund(authorized, { ...active, ...fields } as CampaignDelivery), false);
    }
    assert.throws(() => apply(pending, { ...event('received'), operationId: 'test:2' }),
      /campaign_payment_binding_mismatch/);
  });

  test(modality + ': both serialization orders give reversal precedence', () => {
    const reversed = apply(authorized, event('reversed'));
    const first = apply(pending, event('reversed'));
    assert.deepEqual(first, reversed);
    assert.equal(apply(first, event('confirmed')), first);
    assert.equal(apply(reversed, event('received')), reversed);
    assert.equal(apply(reversed, event('reversed')), reversed);
    assert.equal(canFund(reversed, active), false);
    const review = apply(authorized, event('partial_refund'));
    assert.equal(canFund(review, active), false);
    assert.equal(apply(review, event('received')), review);
    assert.deepEqual(apply(review, event('reversed')), reversed);
  });

  test(modality + ': enforce remaining limits and active status in integer units', () => {
    assert.equal(canFund(authorized, { ...active, dailyRemainingMilliCents: 500 }), true);
    for (const patch of [
      { status: 'paused' }, { status: 'canceled' }, { spentMilliCents: 99_501 },
      { spentMilliCents: -1 }, { spentMilliCents: NaN }, { dailyRemainingMilliCents: 499 },
      { rateCpmCentsSnapshot: 0 }, { rateCpmCentsSnapshot: 0.5 },
    ]) assert.equal(canFund(authorized, { ...active, ...patch }), false);
    for (const budgetCents of [0, -1, Infinity, 1.5, Number.MAX_SAFE_INTEGER]) {
      assert.equal(canFund({ ...authorized, budgetCents }, { ...active, budgetCents }), false);
    }
  });
}
