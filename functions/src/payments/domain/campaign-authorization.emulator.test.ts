import assert from 'node:assert/strict';
import test from 'node:test';
import {
  captureIdentity,
  planPaymentRoute,
  type PaymentRoute,
  type PaymentRoutingTable,
  type RoutingOrder,
  type SimulatedCapture,
} from './payment-routing.policy';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import {
  manageSimulatedRouting,
  reviewSimulatedCampaignOrder, bindCampaignOperation, checkCampaignDeliveryAuthorization, simulateCampaignNotification,
  simulateCampaignPayment, pruneSimulatedCampaignEvents, routeSimulatedReceipt,
  CAMPAIGN_INBOX_WINDOW_MS, CAMPAIGN_INBOX_RETENTION_MS, receiveSimulatedReceipt, retrySimulatedReceipt,
} from '../application/campaign-delivery-authorization';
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
    const events = bindings.map(binding => ({
      ...binding, operationId, receivedCents: binding.budgetCents, kind: 'confirmed',
    } as const));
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

for (const modality of ['photo', 'community'] as const) {
  test(modality + ': reconcile early notifications only with the server reservation', async t => {
    assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^(127\.0\.0\.1|localhost):\d+$/);
    const app = initializeApp({ projectId: 'demo-entretenimento-purge-queue' }, 'early-' + modality);
    const db = getFirestore(app);
    const orders = db.collection('test_campaign_orders');
    const links = db.collection('test_campaign_operations');
    t.after(() => deleteApp(app));

    for (const scenario of ['replay', 'refund', 'reversal', 'race', 'different', 'changed']) {
      const order = orders.doc();
      const operationId = 'demo:' + order.id;
      const binding = {
        orderId: order.id, campaignId: order.id, modality, advertiserUid: 'owner',
        currency: 'BRL', budgetCents: 100, billingConfigVersion: 1,
      } as const;
      const pending = { ...binding, operationId: null, status: 'pending' };
      const payment = { ...binding, operationId, kind: 'confirmed', receivedCents: 100 } as const;
      const inbox = order.collection('pending_events').doc(operationId);
      const notify = () => simulateCampaignNotification(order, payment);
      const reserve = () => bindCampaignOperation(order, operationId);
      await order.create(pending);
      try {
        if (scenario === 'race') {
          await Promise.all([notify(), reserve()]);
          assert.equal((await order.get()).get('status'), 'authorized');
          assert.equal((await inbox.get()).exists, false);
          continue;
        }
        await assert.rejects(simulateCampaignNotification(order, { ...payment, receivedCents: 99 }),
          /campaign_payment_amount_mismatch/);
        await assert.rejects(simulateCampaignNotification(order, { ...payment, advertiserUid: 'another' }),
          /campaign_payment_binding_mismatch/);
        assert.equal((await inbox.get()).exists, false);
        assert.equal(await notify(), 'deferred');
        const queued = await inbox.get();
        assert.ok(queued.exists);
        assert.equal(await notify(), 'deferred');
        assert.ok(queued.updateTime!.isEqual((await inbox.get()).updateTime!));
        assert.deepEqual((await order.get()).data(), pending);
        assert.equal((await links.doc(operationId).get()).exists, false);
        if (scenario === 'changed') {
          await order.update({ advertiserUid: 'another' });
          await assert.rejects(reserve(), /campaign_payment_binding_mismatch/);
          assert.equal((await links.doc(operationId).get()).exists, false);
          assert.equal((await order.get()).get('status'), 'pending');
          continue;
        }
        if (scenario === 'different') {
          await bindCampaignOperation(order, operationId + ':other');
          assert.equal((await order.get()).get('status'), 'pending');
          await assert.rejects(notify(), /campaign_payment_binding_mismatch/);
          assert.equal((await links.doc(operationId).get()).exists, false);
          continue;
        }
        if (scenario !== 'replay') {
          await simulateCampaignNotification(order, {
            ...binding, operationId, kind: scenario === 'refund' ? 'partial_refund' : 'reversed',
          });
          await notify();
        }
        assert.equal(await reserve(), true);
        const saved = await order.get();
        const expected = scenario === 'refund' ? 'review' : scenario === 'reversal' ? 'reversed' : 'authorized';
        assert.deepEqual(saved.data(), { ...binding, operationId, status: expected });
        assert.equal((await inbox.get()).exists, false);
        assert.equal(await reserve(), false);
        assert.equal(await notify(), 'unchanged');
        assert.ok(saved.updateTime!.isEqual((await order.get()).updateTime!));
      } finally {
        await Promise.all([inbox.delete(), order.delete(), links.doc(operationId).delete(),
          links.doc(operationId + ':other').delete()]);
      }
    }
  });
}

for (const modality of ['photo', 'community'] as const) {
  test(modality + ': deferred events expire, retain precedence and prune in bounded pages', async t => {
    assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^(127\.0\.0\.1|localhost):\d+$/);
    const app = initializeApp({ projectId: 'demo-entretenimento-purge-queue' }, 'expiry-' + modality);
    const db = getFirestore(app);
    t.after(() => deleteApp(app));
    for (const scenario of ['expired', 'reversed', 'different', 'abandoned', 'race']) {
      const order = db.collection('test_campaign_orders').doc();
      const binding = {
        orderId: order.id, campaignId: order.id, modality, advertiserUid: 'owner',
        currency: 'BRL', budgetCents: 100, billingConfigVersion: 1,
      } as const;
      const operationId = 'demo:' + order.id;
      const payment = { ...binding, operationId, kind: 'confirmed', receivedCents: 100 } as const;
      const inbox = order.collection('pending_events');
      const queued = inbox.doc(operationId);
      const other = operationId + ':other';
      const links = db.collection('test_campaign_operations');
      await order.create({ ...binding, status: 'pending', operationId: null });
      try {
        assert.equal(await simulateCampaignNotification(order, payment), 'deferred');
        const initial = (await queued.get()).get('firstSeenMs');
        assert.ok(Number.isSafeInteger(initial));
        assert.equal(await pruneSimulatedCampaignEvents(order), 0);
        const keep = scenario === 'expired' || scenario === 'reversed';
        const start = initial - (keep ? CAMPAIGN_INBOX_WINDOW_MS : CAMPAIGN_INBOX_RETENTION_MS);
        await queued.update({ firstSeenMs: start });
        if (scenario === 'reversed') {
          await simulateCampaignNotification(order, { ...binding, operationId, kind: 'reversed' });
        }
        await simulateCampaignNotification(order, payment);
        assert.equal((await queued.get()).get('firstSeenMs'), start);
        if (keep) {
          assert.equal(await pruneSimulatedCampaignEvents(order), 0);
          await bindCampaignOperation(order, operationId);
          assert.equal(await simulateCampaignNotification(order, payment), 'unchanged');
          const saved = await order.get();
          assert.equal(saved.get('status'), scenario === 'expired' ? 'review' : 'reversed');
          assert.equal(saved.get('expiredBeforeReservation'), true);
        } else if (scenario === 'different') {
          await bindCampaignOperation(order, other);
          await simulateCampaignPayment(order, { ...payment, operationId: other });
          assert.equal(await pruneSimulatedCampaignEvents(order), 1);
          const saved = await order.get();
          assert.equal(saved.get('status'), 'authorized');
          assert.equal(saved.get('operationId'), other);
        } else if (scenario === 'race') {
          const [pruned, bound] = await Promise.allSettled([
            pruneSimulatedCampaignEvents(order), bindCampaignOperation(order, operationId),
          ]);
          assert.equal(pruned.status, 'fulfilled');
          if (pruned.value === 1) {
            assert.equal(bound.status, 'rejected');
            assert.match(String(bound.reason), /invalid_campaign_order/);
          } else {
            assert.equal(pruned.value, 0);
            assert.deepEqual(bound, { status: 'fulfilled', value: true });
          }
          assert.equal((await order.get()).get('status'), 'review');
        } else {
          const batch = db.batch();
          for (let i = 0; i < 25; i++) {
            const id = operationId + ':' + i;
            batch.create(inbox.doc(id), { ...payment, operationId: id, firstSeenMs: start });
          }
          await batch.commit();
          assert.equal(await pruneSimulatedCampaignEvents(order), 25);
          assert.equal(await pruneSimulatedCampaignEvents(order), 1);
          const saved = await order.get();
          assert.equal(saved.get('expiredEvents.counts.confirmed'), 26);
          assert.equal(saved.get('status'), 'review');
          await assert.rejects(simulateCampaignNotification(order, payment), /campaign_operation_not_bound/);
          await assert.rejects(bindCampaignOperation(order, operationId), /invalid_campaign_order/);
          assert.equal((await links.doc(operationId).get()).exists, false);
        }
        assert.equal((await queued.get()).exists, false);
        assert.equal(await pruneSimulatedCampaignEvents(order), 0);
      } finally {
        await Promise.all([db.recursiveDelete(order), links.doc(operationId).delete(), links.doc(other).delete()]);
      }
    }
  });
}


for (const modality of ['photo', 'community'] as const) {
  test(modality + ': administrative review requires independent staff and exact evidence', async t => {
    assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^(127\.0\.0\.1|localhost):\d+$/);
    const app = initializeApp({ projectId: 'demo-entretenimento-purge-queue' }, modality + '-review');
    const db = getFirestore(app);
    const actor = db.collection('users').doc();
    const owner = db.collection('users').doc();
    t.after(async () => {
      try { await Promise.all([actor.delete(), owner.delete()]); } finally { await deleteApp(app); }
    });
    await actor.create({ role: 'admin' });
    await owner.create({ role: 'admin' });
    for (const scenario of ['approve', 'partial', 'reversed', 'unbound']) {
      const order = db.collection('test_campaign_orders').doc();
      const operationId = 'demo:' + order.id;
      const link = db.collection('test_campaign_operations').doc(operationId);
      const binding = {
        modality, orderId: order.id, campaignId: order.id, advertiserUid: owner.id,
        currency: 'BRL', budgetCents: 100, billingConfigVersion: 1,
      } as const;
      const event = { ...binding, operationId, kind: 'received', receivedCents: 100 } as const;
      const approve = (uid = actor.id, reason = 'receipt checked') =>
        reviewSimulatedCampaignOrder(order, uid, 'approve', reason);
      const reject = () => reviewSimulatedCampaignOrder(order, actor.id, 'reject', 'insufficient funds');
      try {
        await order.create({ ...binding, operationId: null, status: 'pending' });
        await simulateCampaignNotification(order, event);
        const queued = order.collection('pending_events').doc(operationId);
        await queued.update({ firstSeenMs: (await queued.get()).get('firstSeenMs') - CAMPAIGN_INBOX_RETENTION_MS });
        if (scenario === 'unbound') {
          await pruneSimulatedCampaignEvents(order);
          await assert.rejects(approve(), /missing_receipt/);
          assert.equal(await reject(), true);
          continue;
        }
        await bindCampaignOperation(order, operationId);
        if (scenario === 'approve') {
          await assert.rejects(approve(owner.id), /forbidden/);
          await assert.rejects(approve('unknown'), /forbidden/);
          await assert.rejects(approve(actor.id, '  '), /invalid_campaign_review/);
          await actor.update({ suspended: true });
          await assert.rejects(approve(), /forbidden/);
          await actor.update({ suspended: false });
          await order.update({ 'reviewPayment.receivedCents': 99 });
          await assert.rejects(approve(), /amount_mismatch/);
          await order.update({ 'reviewPayment.receivedCents': 100 });
          await link.update({ budgetCents: 101 });
          await assert.rejects(approve(), /binding_mismatch/);
          await link.update({ budgetCents: 100 });
          assert.deepEqual((await Promise.all([approve(), approve()])).sort(), [false, true]);
          assert.equal((await order.get()).get('status'), 'authorized');
          const audit = await order.collection('admin_reviews').doc('approve').get();
          assert.equal(audit.get('actorUid'), actor.id);
          assert.equal(audit.get('reason'), 'receipt checked');
          assert.equal(audit.get('receipt.receivedCents'), 100);
          await assert.rejects(approve(actor.id, 'different'), /conflict/);
          await assert.rejects(reject(), /unavailable/);
        }
        if (scenario !== 'reversed') {
          await simulateCampaignNotification(order, { ...binding, operationId, kind: 'partial_refund' });
          if (scenario === 'partial') await assert.rejects(approve(), /missing_receipt/);
          else assert.equal(await approve(), false);
          assert.equal((await order.get()).get('status'), 'review');
          assert.equal(await reject(), true);
          assert.equal(await reject(), false);
          await simulateCampaignNotification(order, event);
          assert.equal((await order.get()).get('status'), 'rejected');
        }
        await simulateCampaignNotification(order, { ...binding, operationId, kind: 'reversed' });
        if (scenario === 'reversed') await assert.rejects(approve(), /unavailable/);
        assert.equal((await order.get()).get('status'), 'reversed');
      } finally {
        await Promise.all([db.recursiveDelete(order), link.delete()]);
      }
    }
  });
}

for (const modality of ['photo', 'community'] as const) {
  test(modality + ': route by server reservation without crossing subscription boundaries', async t => {
    assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^(127\.0\.0\.1|localhost):\d+$/);
    const app = initializeApp({ projectId: 'demo-entretenimento-purge-queue' }, 'route-' + modality);
    const db = getFirestore(app);
    const order = db.collection('test_campaign_orders').doc();
    const operationId = 'demo:' + order.id;
    const link = db.collection('test_campaign_operations').doc(operationId);
    const route = db.collection('test_payment_routes').doc(operationId);
    t.after(async () => {
      try { await Promise.all([db.recursiveDelete(order), route.delete(), link.delete(),
        db.doc('test_payment_inbox/demo_' + order.id).delete(),
        db.doc('test_payment_inbox/demo_' + order.id + '_old').delete(),
        db.doc('test_payment_inbox/demo_' + order.id + '_refund').delete()]); }
      finally { await deleteApp(app); }
    });
    const pending = {
      orderId: order.id, modality, campaignId: order.id, advertiserUid: 'owner',
      currency: 'BRL', budgetCents: 500, billingConfigVersion: 1, status: 'pending', operationId: null,
    };
    await order.create(pending);
    const source = { provider: 'demo', environment: 'emulator', customerId: 'customer', currency: 'BRL' };
    const event = {
      ...source, operationId, externalReference: order.id, receivedCents: 500, kind: 'confirmed' as const,
    };
    const send = (changes: Partial<Parameters<typeof routeSimulatedReceipt>[1]> = {}) =>
      routeSimulatedReceipt(db, { ...event, ...changes });
    assert.equal(await send(), 'reconcile');
    const eventId = order.id;
    const inbox = db.collection('test_payment_inbox').doc('demo_' + eventId);
    assert.equal(await receiveSimulatedReceipt(db, eventId, event), 'reconcile');
    const initial = await inbox.get();
    const oldId = eventId + '_old';
    assert.equal(await receiveSimulatedReceipt(db, oldId, event), 'reconcile');
    await db.doc('test_payment_inbox/demo_' + oldId).update({
      firstSeenMs: initial.readTime.toMillis() - CAMPAIGN_INBOX_WINDOW_MS - 1000,
    });
    assert.equal(initial.get('decision'), 'reconcile');
    assert.equal(await receiveSimulatedReceipt(db, eventId, event), 'duplicate');
    await assert.rejects(receiveSimulatedReceipt(db, eventId, { ...event, receivedCents: 1 }),
      /simulated_event_conflict/);
    assert.equal(await retrySimulatedReceipt(db, eventId), 'reconcile');
    assert.ok(initial.updateTime!.isEqual((await inbox.get()).updateTime!));
    await route.create({
      ...source, scope: 'platform_subscription', reference: 'plan', amountCents: 500,
    });
    assert.equal(await send({ externalReference: 'plan' }), 'subscription');
    assert.equal(await send(), 'reconcile');
    await route.set({
      ...source, scope: 'promotion_campaign', reference: order.id, amountCents: 500, advertiserUid: 'owner',
    });
    for (const mismatch of [
      { provider: 'other' }, { environment: 'production' }, { customerId: 'other' },
      { currency: 'USD' }, { externalReference: 'plan' }, { receivedCents: 501 }, { receivedCents: undefined },
    ]) assert.equal(await send(mismatch), 'reconcile');
    assert.deepEqual((await order.get()).data(), pending);
    assert.equal((await order.collection('pending_events').get()).size, 0);
    assert.equal(await retrySimulatedReceipt(db, oldId), 'reconcile');
    assert.equal((await order.collection('pending_events').get()).size, 0);
    const attempts = await Promise.all([
      retrySimulatedReceipt(db, eventId), retrySimulatedReceipt(db, eventId),
    ]);
    assert.deepEqual(attempts.sort(), ['deferred', 'duplicate']);
    assert.equal((await inbox.get()).get('decision'), 'deferred');
    const queued = await order.collection('pending_events').doc(operationId).get();
    assert.equal(queued.get('firstSeenMs'), initial.get('firstSeenMs'));
    assert.equal(await send(), 'deferred');
    assert.deepEqual((await order.get()).data(), pending);
    await bindCampaignOperation(order, operationId);
    const authorized = await order.get();
    assert.equal(authorized.get('status'), 'authorized');
    assert.equal(await send({ kind: 'received' }), 'unchanged');
    await route.update({ scope: 'platform_subscription' });
    assert.equal(await send(), 'reconcile');
    assert.ok(authorized.updateTime!.isEqual((await order.get()).updateTime!));
    await route.update({ scope: 'promotion_campaign' });
    const refund = { ...event, kind: 'reversed' as const, receivedCents: undefined };
    assert.equal(await receiveSimulatedReceipt(db, eventId + '_refund', refund), 'applied');
    assert.equal(await retrySimulatedReceipt(db, eventId + '_refund'), 'duplicate');
    assert.equal(await retrySimulatedReceipt(db, eventId), 'duplicate');
    assert.equal(await send(), 'unchanged');
    assert.equal((await order.get()).get('status'), 'reversed');
  });
}

test('payment routing: concurrent reservations survive provider switch and lost reply', async t => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^(127\.0\.0\.1|localhost):\d+$/);
  const app = initializeApp({ projectId: 'demo-entretenimento-purge-queue' }, 'routing-race');
  const db = getFirestore(app);
  const root = db.collection('test_routing_races').doc();
  const routingActor = db.collection('users').doc();
  t.after(async () => {
    try { await Promise.all([db.recursiveDelete(root), routingActor.delete()]); } finally { await deleteApp(app); }
  });

  const orders = root.collection('orders');
  const reservations = root.collection('reservations');
  const original = orders.doc();
  const next = orders.doc();
  const channel = { method: 'pix', mode: 'one_off', environment: 'sandbox' } as const;
  const a = { ...channel, provider: 'asaas', accountId: 'test_a', enabled: true, priority: 1 } as const;
  const b = { ...a, provider: 'pagarme', accountId: 'test_b' } as const;
  const terms = { ...channel, currency: 'BRL', amountCents: 1500 } as const;
  const history = root.collection('history');
  const actor = routingActor;
  const publish = (expectedVersion: number, routes: PaymentRoutingTable['routes']) =>
    manageSimulatedRouting(root, actor.id, [a, b], {
      action: 'publish', reason: 'test change', expectedVersion, routes,
    });
  await assert.rejects(publish(0, [a]), /routing_admin_forbidden/);
  await actor.create({ role: 'admin' });
  await assert.rejects(manageSimulatedRouting(root, actor.id, [a, b], {
    action: 'publish', reason: ' ', expectedVersion: 0, routes: [a],
  }), /invalid_routing_command/);
  assert.equal(await publish(0, [{ ...a, environment: 'production' }]), false);
  assert.equal((await root.get()).exists, false);
  assert.equal(await publish(0, [a]), true);
  await original.create({ ...terms, orderId: original.id });
  await next.create({ ...terms, orderId: next.id });

  // Synthetic orders only. Firestore may replay the callback. Never send a payment here.
  const reserve = (id: string) => db.runTransaction(async tx => {
    const ref = reservations.doc(id);
    const [order, previous] = await tx.getAll(orders.doc(id), ref);
    if (!order.exists || order.get('orderId') !== id) throw new Error('Invalid test order');
    const table = previous.exists ? null : (await tx.get(root)).data();
    const decision = planPaymentRoute(
      order.data() as RoutingOrder,
      previous.exists ? previous.data() as PaymentRoute : null,
      (table as PaymentRoutingTable | undefined) ?? { version: 0, routes: [] },
      [a, b]
    );
    if (decision.action === 'reserve') tx.create(ref, decision.route);
    return decision;
  });

  const race = await Promise.all([reserve(original.id), reserve(original.id)]);
  assert.deepEqual(race.map(result => result.action).sort(), ['lookup', 'reserve']);
  assert.equal((await reservations.get()).size, 1);
  const pinned = (await reservations.doc(original.id).get()).data();
  assert.equal(pinned?.provider, a.provider);
  assert.equal(pinned?.version, 1);
  const changes = await Promise.all([publish(1, [b]), publish(1, [b])]);
  assert.deepEqual(changes.sort(), [false, true]);
  assert.deepEqual(await reserve(original.id), { action: 'lookup', route: pinned });
  const fresh = await reserve(next.id);
  assert.equal(fresh.action, 'reserve');
  assert.equal(fresh.route.provider, b.provider);
  assert.equal(fresh.route.version, 2);
  const restore = () => manageSimulatedRouting(root, actor.id, [a, b], {
    action: 'restore', reason: 'rollback', expectedVersion: 2, sourceVersion: 1,
  });
  await actor.delete();
  await assert.rejects(restore(), /routing_admin_forbidden/);
  assert.equal((await root.get()).get('version'), 2);
  await actor.create({ role: 'admin' });
  assert.equal(await restore(), true);
  assert.equal(await restore(), false);
  const audit = await history.doc('3').get();
  assert.equal(audit.get('actorUid'), actor.id);
  assert.equal(audit.get('sourceVersion'), 1);
  assert.equal(audit.get('reason'), 'rollback');
  assert.ok(audit.get('recordedAt'));
  assert.deepEqual((await root.get()).data(), { version: 3, routes: [a] });
  assert.equal((await history.get()).size, 3);
  assert.deepEqual(await reserve(next.id), { action: 'lookup', route: fresh.route });
  await original.update({ amountCents: 1501 });
  assert.equal((await reserve(original.id)).action, 'reconcile');
  assert.deepEqual((await reservations.doc(original.id).get()).data(), pinned);
  assert.equal((await reservations.get()).size, 2);
});

test('payment routing: one benefit per order across duplicate and conflicting captures', async t => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^(127\.0\.0\.1|localhost):\d+$/);
  const app = initializeApp({ projectId: 'demo-entretenimento-purge-queue' }, 'capture-race');
  const db = getFirestore(app);
  const root = db.collection('test_capture_races').doc();
  t.after(async () => {
    try { await db.recursiveDelete(root); } finally { await deleteApp(app); }
  });
  const routes = root.collection('routes');
  const benefits = root.collection('benefits');
  const base: SimulatedCapture = {
    environment: 'sandbox', method: 'pix', mode: 'one_off', currency: 'BRL',
    orderId: 'one', amountCents: 1500, provider: 'asaas', accountId: 'a',
    eventId: 'e1', operationId: 'p1', kind: 'captured',
  };
  const otherAccount = { ...base, orderId: 'two', accountId: 'b' };
  const otherProvider = { ...base, orderId: 'three', provider: 'pagarme' } as const;
  const conflict = { ...base, orderId: 'four', eventId: 'e4' };
  for (const input of [base, otherAccount, otherProvider, conflict]) {
    const { orderId, accountId, provider, method, mode, environment, amountCents, currency } = input;
    await routes.doc(orderId).create({
      orderId, accountId, provider, method, mode, environment, amountCents, currency,
      version: 1, idempotencyKey: 'billing:sandbox:' + orderId,
    });
  }

  const apply = (input: SimulatedCapture) => db.runTransaction(async tx => {
    const route = await tx.get(routes.doc(input.orderId));
    if (!route.exists) return 'review';
    const keys = captureIdentity(route.data() as PaymentRoute, input);
    if (!keys) return 'review';
    const event = root.collection('events').doc(keys.eventKey);
    const operation = root.collection('operations').doc(keys.operationKey);
    const benefit = benefits.doc(keys.benefitKey);
    const [seen, paid, granted] = await tx.getAll(event, operation, benefit);
    if (seen.exists && (seen.get('operationKey') !== keys.operationKey
      || seen.get('benefitKey') !== keys.benefitKey)) return 'review';
    if (paid.exists || granted.exists || seen.exists) {
      if (!paid.exists || !granted.exists || paid.get('benefitKey') !== keys.benefitKey
        || granted.get('operationKey') !== keys.operationKey) return 'review';
      if (!seen.exists) tx.create(event, keys);
      return 'duplicate';
    }
    tx.create(event, keys);
    tx.create(operation, keys);
    tx.create(benefit, keys);
    return 'granted';
  });

  const results = await Promise.all([apply(base), apply({ ...base, eventId: 'e2' })]);
  assert.deepEqual(results.sort(), ['duplicate', 'granted']);
  assert.equal(await apply(base), 'duplicate');
  assert.equal(await apply(conflict), 'review');
  assert.equal(await apply({ ...base, operationId: 'p2' }), 'review');
  assert.equal(await apply({ ...base, operationId: 'p2', eventId: 'e3' }), 'review');
  assert.equal(await apply(otherAccount), 'granted');
  assert.equal(await apply(otherProvider), 'granted');
  assert.equal((await benefits.get()).size, 3);
  assert.equal((await root.collection('operations').get()).size, 3);
  assert.equal((await root.collection('events').get()).size, 4);
});
