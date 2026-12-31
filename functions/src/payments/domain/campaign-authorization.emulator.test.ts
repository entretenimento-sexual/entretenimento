import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { checkCampaignDeliveryAuthorization } from '../application/campaign-delivery-authorization';
import { getFirestore } from 'firebase-admin/firestore';
import {
  applyVerifiedCampaignEvent,
  type CampaignAuthorization, type CampaignDelivery,
} from './campaign-authorization.policy';

for (const modality of ['photo', 'community'] as const) {
  test(modality + ': race last balance and reversal on Firestore', async (t) => {
    assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^(127\.0\.0\.1|localhost):\d+$/);
    const app = initializeApp({ projectId: 'demo-entretenimento-purge-queue' }, modality);
    const db = getFirestore(app);
    const order = db.collection('test_campaign_orders').doc();
    const campaign = order.collection('campaigns').doc();
    const ledger = order.collection('ledger');
    t.after(async () => {
      try { await db.recursiveDelete(order); } finally { await deleteApp(app); }
    });
    const binding = {
      modality, orderId: order.id, campaignId: campaign.id, advertiserUid: 'synthetic',
      currency: 'BRL', budgetCents: 1, billingConfigVersion: 1,
    } as const;
    const payment = { ...binding, operationId: 'demo:1' };
    await campaign.create({
      ...binding, status: 'active', spentMilliCents: 750,
      rateCpmCentsSnapshot: 250, dailyRemainingMilliCents: null,
    });

    const deliver = (key: string) => db.runTransaction(async tx => {
      const entry = ledger.doc(key);
      const [state, prior] = await tx.getAll(campaign, entry);
      const current = state.data() as CampaignDelivery;
      if (prior.exists || !await checkCampaignDeliveryAuthorization(
        tx, campaign, modality, current.orderId, current, current.dailyRemainingMilliCents
      )) {
        return 'organic';
      }
      const cost = current.rateCpmCentsSnapshot;
      tx.update(campaign, { spentMilliCents: current.spentMilliCents + cost });
      tx.create(entry, { cost });
      return 'sponsored';
    });
    assert.equal(await deliver('missing'), 'organic');
    await order.create({ ...payment, status: 'pending' });
    assert.equal(await deliver('pending'), 'organic');
    await order.update({ status: 'authorized', advertiserUid: 'other' });
    assert.equal(await deliver('mismatch'), 'organic');
    assert.equal((await ledger.get()).size, 0);
    assert.equal((await campaign.get()).get('spentMilliCents'), 750);
    await order.update({ advertiserUid: binding.advertiserUid });
    const result = await Promise.all([deliver('a'), deliver('b')]);
    assert.deepEqual(result.sort(), ['organic', 'sponsored']);
    assert.equal((await campaign.get()).get('spentMilliCents'), 1000);
    assert.equal((await ledger.get()).size, 1);

    // Restore headroom so the final denial cannot be caused by exhaustion.
    await campaign.update({ spentMilliCents: 250 });
    const reverse = () => db.runTransaction(async tx => {
      const current = (await tx.get(order)).data() as CampaignAuthorization;
      tx.set(order, applyVerifiedCampaignEvent(current, { ...payment, kind: 'reversed' }));
    });
    const [outcome] = await Promise.all([deliver('race'), reverse()]);
    const reversal = await order.get();
    assert.equal(reversal.get('status'), 'reversed');
    const raced = await ledger.doc('race').get();
    assert.equal(raced.exists, outcome === 'sponsored');
    if (raced.exists) {
      assert.ok(raced.createTime!.toMillis() <= reversal.updateTime!.toMillis());
    }
    assert.equal(await deliver('after'), 'organic');
    assert.equal((await ledger.get()).size, raced.exists ? 2 : 1);
    assert.equal((await campaign.get()).get('spentMilliCents'), raced.exists ? 500 : 250);
  });
}
