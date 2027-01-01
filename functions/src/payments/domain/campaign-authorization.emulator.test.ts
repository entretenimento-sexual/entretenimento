import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { bindCampaignOperation, checkCampaignDeliveryAuthorization, simulateCampaignPayment } from '../application/campaign-delivery-authorization';
import { getFirestore } from 'firebase-admin/firestore';
import {
  type CampaignDelivery,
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
    await order.create({ ...binding, operationId: null, status: 'pending' });
    assert.equal(await deliver('pending'), 'organic');
    const contenders = [0, 1].map(i => 'demo:' + order.id + ':' + i).map(operationId => ({
      ...binding, operationId, receivedCents: binding.budgetCents, kind: 'confirmed' as const,
    }));
    await assert.rejects(simulateCampaignPayment(order, contenders[0]), /campaign_operation_not_bound/);
    assert.equal((await order.get()).get('operationId'), null);
    const reservations = await Promise.allSettled(
      contenders.map(event => bindCampaignOperation(order, event.operationId))
    );
    const reserved = await order.get();
    assert.equal(reserved.get('status'), 'pending');
    const selected = contenders.findIndex(event => event.operationId === reserved.get('operationId'));
    assert.ok(selected >= 0);
    assert.deepEqual(reservations[selected], { status: 'fulfilled', value: true });
    const conflict = reservations[1 - selected];
    assert.equal(conflict.status, 'rejected');
    assert.match(String(conflict.reason), /campaign_payment_binding_mismatch/);
    const reference = db.collection('test_campaign_operations').doc(contenders[selected].operationId);
    // The disposable emulator is cleared after the run.
    assert.equal(await bindCampaignOperation(order, reference.id), false);
    assert.equal(await deliver('reserved'), 'organic');
    const original = (await reference.get()).data()!;
    await reference.update({ advertiserUid: 'other' });
    await assert.rejects(simulateCampaignPayment(order, contenders[selected]), /campaign_payment_binding_mismatch/);
    await reference.delete();
    await assert.rejects(simulateCampaignPayment(order, contenders[selected]), /campaign_payment_binding_mismatch/);
    assert.equal((await reference.get()).exists, false);
    assert.ok(reserved.updateTime!.isEqual((await order.get()).updateTime!));
    await reference.create(original);
    const attempts = await Promise.allSettled(
      contenders.map(event => simulateCampaignPayment(order, event))
    );
    const authorized = await order.get();
    assert.equal(authorized.get('status'), 'authorized');
    const winner = contenders.findIndex(event => event.operationId === authorized.get('operationId'));
    assert.ok(winner >= 0);
    assert.deepEqual(attempts[winner], { status: 'fulfilled', value: true });
    const rejected = attempts[1 - winner];
    assert.equal(rejected.status, 'rejected');
    assert.match(String(rejected.reason), /campaign_payment_binding_mismatch/);
    const payment = contenders[winner];
    const other = contenders[1 - winner];
    await assert.rejects(simulateCampaignPayment(order, { ...other, kind: 'reversed' }),
      /campaign_payment_binding_mismatch/);
    assert.equal(await simulateCampaignPayment(order, payment), false);
    await reference.update({ advertiserUid: 'other' });
    assert.equal(await deliver('altered-link'), 'organic');
    await reference.set(original);
    assert.ok(authorized.updateTime!.isEqual((await order.get()).updateTime!));
    await campaign.update({ advertiserUid: 'other' });
    assert.equal(await deliver('mismatch'), 'organic');
    assert.equal((await ledger.get()).size, 0);
    assert.equal((await campaign.get()).get('spentMilliCents'), 750);
    await campaign.update({ advertiserUid: binding.advertiserUid });
    const result = await Promise.all([deliver('a'), deliver('b')]);
    assert.deepEqual(result.sort(), ['organic', 'sponsored']);
    assert.equal((await campaign.get()).get('spentMilliCents'), 1000);
    assert.equal((await ledger.get()).size, 1);

    // Restore headroom so the final denial cannot be caused by exhaustion.
    await campaign.update({ spentMilliCents: 250 });
    const reverse = () => simulateCampaignPayment(order, { ...payment, kind: 'reversed' });
    const [outcome] = await Promise.all([deliver('race'), reverse()]);
    const reversal = await order.get();
    assert.equal(reversal.get('status'), 'reversed');
    const raced = await ledger.doc('race').get();
    assert.equal(raced.exists, outcome === 'sponsored');
    if (raced.exists) {
      assert.ok(raced.createTime!.toMillis() <= reversal.updateTime!.toMillis());
    }
    await assert.rejects(simulateCampaignPayment(order, other), /campaign_payment_binding_mismatch/);
    assert.equal(await simulateCampaignPayment(order, payment), false);
    assert.ok(reversal.updateTime!.isEqual((await order.get()).updateTime!));
    assert.equal(await deliver('after'), 'organic');
    assert.equal((await ledger.get()).size, raced.exists ? 2 : 1);
    assert.equal((await campaign.get()).get('spentMilliCents'), raced.exists ? 500 : 250);
  });
}

for (const modalities of [
  ['photo', 'community'], ['photo', 'photo'], ['community', 'community'],
] as const) {
  const pair = modalities.join('-');
  test(pair + ': a simulated payment cannot fund two orders, even after reversal', async t => {
    assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^(127\.0\.0\.1|localhost):\d+$/);
    const app = initializeApp({ projectId: 'demo-entretenimento-purge-queue' }, 'shared-payment-' + pair);
    const db = getFirestore(app);
    const orders = modalities.map(() => db.collection('test_campaign_orders').doc());
    const operationId = 'demo:' + orders[0].id;
    const link = db.collection('test_campaign_operations').doc(operationId);
    const alternative = db.collection('test_campaign_operations').doc('demo:other:' + orders[1].id);
    t.after(async () => {
      try { await Promise.all([...orders, link, alternative].map(ref => ref.delete())); }
      finally { await deleteApp(app); }
    });
    const bindings = orders.map((ref, i) => ({
      orderId: ref.id, campaignId: ref.id, modality: modalities[i],
      advertiserUid: 'owner', currency: 'BRL', budgetCents: 100, billingConfigVersion: 1,
    } as const));
    const pending = bindings.map(binding => ({ ...binding, operationId: null, status: 'pending' }));
    await Promise.all(orders.map((ref, i) => ref.create(pending[i])));
    const events = bindings.map(binding => ({ ...binding, operationId, receivedCents: binding.budgetCents, kind: 'confirmed' } as const));
    const results = await Promise.allSettled(orders.map(ref => bindCampaignOperation(ref, operationId)));
    const owner = (await link.get()).get('orderId');
    const winner = orders.findIndex(ref => ref.id === owner);
    assert.ok(winner >= 0);
    const loser = 1 - winner;
    assert.deepEqual(results[winner], { status: 'fulfilled', value: true });
    const rejected = results[loser];
    assert.equal(rejected.status, 'rejected');
    assert.match(String(rejected.reason), /campaign_operation_already_bound/);
    assert.equal((await orders[winner].get()).get('status'), 'pending');
    assert.equal(await simulateCampaignPayment(orders[winner], events[winner]), true);
    assert.equal((await orders[winner].get()).get('status'), 'authorized');
    assert.deepEqual((await orders[loser].get()).data(), pending[loser]);
    const originalLink = await link.get();
    assert.equal(await simulateCampaignPayment(orders[winner], events[winner]), false);
    assert.equal(await simulateCampaignPayment(orders[winner], { ...events[winner], kind: 'reversed' }), true);
    assert.equal((await orders[winner].get()).get('status'), 'reversed');
    await assert.rejects(simulateCampaignPayment(orders[loser], events[loser]), /campaign_operation_already_bound/);
    assert.deepEqual((await orders[loser].get()).data(), pending[loser]);
    assert.equal((await link.get()).get('orderId'), owner);
    assert.ok(originalLink.updateTime!.isEqual((await link.get()).updateTime!));

    // A rejected operation must not lock the pending order itself.
    await assert.rejects(bindCampaignOperation(orders[loser], operationId), /campaign_operation_already_bound/);
    assert.equal(await bindCampaignOperation(orders[loser], alternative.id), true);
    assert.equal(await simulateCampaignPayment(orders[loser], {
      ...events[loser], operationId: alternative.id,
    }), true);
    assert.equal((await alternative.get()).get('orderId'), orders[loser].id);
    assert.deepEqual((await orders[loser].get()).data(), {
      ...bindings[loser], operationId: alternative.id, status: 'authorized',
    });
    assert.equal((await link.get()).get('orderId'), owner);
  });
}
