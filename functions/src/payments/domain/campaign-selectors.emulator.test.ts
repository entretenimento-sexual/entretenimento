import { auditSimulatedCampaign } from '../application/campaign-financial-audit';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { deleteApp } from 'firebase-admin/app';
import {
  TERMS_ACCEPTANCE_VERSION, TERMS_DOCUMENT_VERSION, PRIVACY_NOTICE_VERSION,
} from '../../compliance/platform-legal.constants';
import { adminApp, db } from '../../firebaseApp';
import { managePhotoPromotionCampaign } from '../../promotion-boost/manage-photo-promotion-campaign.handler';
import { selectPhotoPromotionPlacement } from '../../promotion-boost/photo-promotion-selection.service';
import { manageCommunityBoostCampaign } from '../../community-boost/manage-community-boost-campaign.handler';
import { selectCommunityBoostSponsoredPlacement } from '../../community-boost/community-boost-selection.service';
import { deliveryPlacementId } from '../../promotion-boost/promotion-delivery-key';

import type { VerifiedCampaignEvent } from './campaign-authorization.policy';
import { bindCampaignOperation, simulateCampaignPayment } from '../application/campaign-delivery-authorization';

test('campaign selectors on disposable Firestore', async t => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^(127\.0\.0\.1|localhost):\d+$/);
  assert.equal(process.env.GCLOUD_PROJECT, 'demo-entretenimento-purge-queue');
  t.after(() => deleteApp(adminApp));

  for (const modality of ['photo', 'community'] as const) {
    const exercise = async (distinctOperations: boolean) => {
      const now = Date.now();
      const owner = randomUUID();
      const viewerUid = randomUUID();
      const target = randomUUID();
      const photo = modality === 'photo';
      const prefix = photo ? 'promotion_boost' : 'community_boost';
      const billingConfig = {
        active: true, currency: 'BRL', version: 1, rateCpmCents: 850,
        minBudgetCents: 1000, maxBudgetCents: 50000, updatedBy: 'admin', updatedAt: now - 60000,
      } as const;
      const seed = db.batch();
      seed.set(db.doc('community_boost_billing_config/current'), billingConfig);
      seed.create(db.doc('users/' + owner), {
        accountStatus: 'active', profileCompleted: true,
        acceptedTerms: {
          accepted: true, acknowledgedPrivacyNotice: true,
          version: TERMS_ACCEPTANCE_VERSION,
          termsDocumentVersion: TERMS_DOCUMENT_VERSION,
          privacyNoticeVersion: PRIVACY_NOTICE_VERSION,
        },
      });
      seed.create(db.doc('community_boost_advertiser_accounts/' + owner), {
        policyVersion: 1, advertiserUid: owner, active: true, billingMode: 'postpaid',
        currency: 'BRL', maxCampaignBudgetCents: 50000, updatedBy: 'admin',
        createdAt: now - 7200000, updatedAt: now - 3600000,
      });
      if (photo) {
        const media = { ownerUid: owner, visibility: 'PUBLIC', moderationStatus: 'APPROVED' };
        seed.create(db.doc('public_profiles/' + owner), { uid: owner });
        seed.create(db.doc('users/' + owner + '/photo_publications/' + target),
          { ...media, photoId: target, isPublished: true });
        seed.create(db.doc('public_profiles/' + owner + '/public_photos/' + target),
          { ...media, id: target, publishedAt: now - 7200000 });
      } else {
        const community = db.doc('communities/' + target);
        seed.create(community, { ownerUid: owner, status: 'active', moderation: { state: 'active' } });
        seed.create(community.collection('members').doc(owner), { role: 'owner', status: 'active' });
        seed.create(db.doc('community_discovery_index/' + target), {
          status: 'active', moderationState: 'active', visibility: 'public_preview',
          name: 'Demo', slug: 'demo', source: { type: 'community', id: target }, access: { join: 'open' },
        });
      }
      await seed.commit();

      const command = photo ? managePhotoPromotionCampaign : manageCommunityBoostCampaign;
      const request = {
        auth: { uid: owner, token: { email_verified: true, auth_time: Math.floor(now / 1000) } },
        app: { appId: 'demo' },
        data: {
          action: 'create', requestId: randomUUID(), budgetCents: 10000, dailyBudgetCents: 2000,
          startsAt: now - 3600000, endsAt: now + 4 * 86400000, frequencyCapPerViewerPerDay: 3,
          ...(photo ? { ownerUid: owner, photoId: target } : { communityId: target }),
        },
      } as unknown as Parameters<typeof managePhotoPromotionCampaign.run>[0]
        & Parameters<typeof manageCommunityBoostCampaign.run>[0];
      const created = await command.run(request);
      assert.equal(created.created, true);
      const campaignId = created.campaignId;
      const campaign = db.doc(prefix + '_campaigns/' + campaignId);
      const orderId = (await campaign.get()).get('orderId');
      assert.equal(orderId, modality + '_' + campaignId);
      const order = db.doc('test_campaign_orders/' + orderId);
      const binding = {
        orderId, campaignId, modality, advertiserUid: owner, currency: 'BRL',
        budgetCents: 10000, billingConfigVersion: billingConfig.version,
      } as const;
      const pending = { ...binding, operationId: null, status: 'pending' };
      assert.deepEqual((await order.get()).data(), pending);

      const audit = () => auditSimulatedCampaign(campaign, modality);
      assert.deepEqual(await audit(), []);
      // The server reserves the checkout reference before any confirmation.
      const first: VerifiedCampaignEvent = {
        ...binding, operationId: 'demo:' + orderId, kind: 'confirmed', receivedCents: 10000,
      };
      const simulateVerifiedEvent = (payment: VerifiedCampaignEvent) =>
        simulateCampaignPayment(order, payment);
      const replay = await command.run(request);
      assert.equal(replay.campaignId, campaignId);
      assert.equal(replay.created, false);
      assert.equal((await db.collection('test_campaign_orders')
        .where('advertiserUid', '==', owner).get()).size, 1);

      const select = async (requestId: string, excluded = false) => {
        const input = { requestId, viewerUid, now };
        return photo ? selectPhotoPromotionPlacement({
          ...input, excludedPhotoKeys: excluded ? [owner + ':' + target] : [],
        }) : selectCommunityBoostSponsoredPlacement({
          ...input, sourceType: 'community', tagId: null, excludedCommunityIds: excluded ? [target] : [],
        });
      };
      const records = (requestId: string) => {
        const id = deliveryPlacementId(modality, viewerUid, requestId);
        return db.getAll(db.doc(prefix + '_placements/' + id),
          db.doc('promotion_boost_billing_events/' + modality + ':' + id));
      };
      const denied = async (excluded = false) => {
        const key = randomUUID();
        assert.equal(await select(key, excluded), null);
        assert.ok((await records(key)).every(doc => !doc.exists));
      };
      await denied();
      assert.equal((await campaign.get()).get('status'), 'active');
      await assert.rejects(simulateVerifiedEvent(first), /campaign_operation_not_bound/);
      const link = db.collection('test_campaign_operations').doc(first.operationId);
      assert.equal((await link.get()).exists, false);
      assert.equal(await bindCampaignOperation(order, first.operationId), true);
      const reservation = await link.get();
      assert.deepEqual(reservation.data(), binding);
      await denied();
      await assert.rejects(
        simulateVerifiedEvent({ ...first, budgetCents: binding.budgetCents + 1 }),
        /campaign_payment_binding_mismatch/
      );
      const beforePayment = await order.get();
      assert.deepEqual(beforePayment.data(), { ...pending, operationId: first.operationId });
      for (const kind of ['confirmed', 'received'] as const) {
        for (const receivedCents of [binding.budgetCents - 1, binding.budgetCents + 1]) {
          await assert.rejects(
            simulateVerifiedEvent({ ...first, kind, receivedCents }),
            /campaign_payment_amount_mismatch/
          );
        }
      }
      assert.ok(beforePayment.updateTime!.isEqual((await order.get()).updateTime!));
      assert.ok(reservation.updateTime!.isEqual((await link.get()).updateTime!));
      await denied();
      const second = { ...first, operationId: 'demo:other:' + orderId };
      const contenders = [first, distinctOperations ? second : first];
      const attempts = await Promise.allSettled(contenders.map(simulateVerifiedEvent));
      // Firestore can serialize in either order. Identify the winning write,
      // then independently check its operation ID on the stored order.
      const winner = attempts.findIndex(r => r.status === 'fulfilled' && r.value === true);
      assert.ok(winner >= 0);
      const confirmation = contenders[winner];
      const other = attempts[1 - winner];
      if (distinctOperations) {
        assert.equal(other.status, 'rejected');
        assert.match(other.reason.message, /^campaign_payment_binding_mismatch$/);
      } else {
        assert.deepEqual(other, { status: 'fulfilled', value: false });
      }
      const foreign = distinctOperations ? contenders[1 - winner] : second;
      const authorized = await order.get();
      assert.deepEqual(authorized.data(), {
        ...binding, operationId: confirmation.operationId, status: 'authorized',
      });
      await assert.rejects(simulateVerifiedEvent(foreign), /campaign_payment_binding_mismatch/);
      await assert.rejects(
        simulateVerifiedEvent({ ...foreign, kind: 'reversed' }),
        /campaign_payment_binding_mismatch/
      );
      assert.equal(await simulateVerifiedEvent({ ...confirmation, kind: 'received' }), false);
      assert.ok(authorized.updateTime!.isEqual((await order.get()).updateTime!));
      await denied(true);
      assert.equal((await campaign.get()).get('spentMilliCents'), 0);
      assert.equal((await campaign.collection('billing_ledger').get()).size, 0);

      const key = randomUUID();
      const deliveries = distinctOperations
        ? await Promise.all([select(key), select(key)])
        : [await select(key)];
      assert.equal(deliveries.filter(Boolean).length, 1);
      const result = deliveries.find(Boolean);
      assert.equal(result?.campaignId, campaignId);
      const [placement, event] = await records(key);
      assert.equal(placement.id, result?.placementId);
      assert.equal(placement.get('billedMilliCents'), billingConfig.rateCpmCents);
      assert.equal(event.get('amountMilliCents'), billingConfig.rateCpmCents);
      assert.deepEqual(await audit(), []);
      assert.equal(await select(key), null);
      await assert.rejects(simulateVerifiedEvent(foreign), /campaign_payment_binding_mismatch/);
      assert.ok(authorized.updateTime!.isEqual((await order.get()).updateTime!));
      assert.equal(await simulateVerifiedEvent({ ...confirmation, kind: 'partial_refund' }), true);
      assert.equal((await order.get()).get('status'), 'review');
      assert.equal(await simulateVerifiedEvent(confirmation), false);
      await denied();
      const reversal = { ...confirmation, kind: 'reversed' } as const;
      assert.equal(await simulateVerifiedEvent(reversal), true);
      const reversed = await order.get();
      assert.equal(reversed.get('status'), 'reversed');
      assert.equal(await simulateVerifiedEvent(reversal), false);
      assert.equal(await simulateVerifiedEvent(confirmation), false);
      assert.ok(reversed.updateTime!.isEqual((await order.get()).updateTime!));
      await denied();
      const final = await campaign.get();
      assert.equal(final.get('deliveredCount'), 1);
      assert.equal(final.get('spentMilliCents'), billingConfig.rateCpmCents);
      const ledger = await campaign.collection('billing_ledger').get();
      assert.equal(ledger.size, 1);
      assert.equal(ledger.docs[0].get('amountMilliCents'), billingConfig.rateCpmCents);
      // A reversal blocks future delivery without erasing legitimate past charges.
      assert.deepEqual(await audit(), []);
      const evidence = order.collection('payment_evidence').doc('authorization');
      const operation = db.collection('test_campaign_operations').doc(confirmation.operationId);
      await order.update({ status: 'authorized' });
      assert.deepEqual(await audit(), ['authorization']);
      const corrupt = db.batch();
      corrupt.update(evidence, { receivedCents: 1 });
      corrupt.update(operation, { currency: 'USD' });
      corrupt.update(order, { status: 'pending' });
      corrupt.update(campaign, { spentMilliCents: 10000001 });
      corrupt.update(event.ref, { amountMilliCents: 1 });
      corrupt.update(ledger.docs[0].ref, { billablePlacements: 2 });
      await corrupt.commit();
      const findings = ['operation', 'receipt', 'authorization', 'consumption', 'billing_event', 'daily_ledger'];
      assert.deepEqual(await audit(), findings);
      assert.deepEqual(await audit(), findings);
      assert.equal((await evidence.get()).get('receivedCents'), 1);
      if (!distinctOperations) {
        const overflow = db.batch();
        for (let i = 0; i < 250; i++) overflow.create(campaign.collection('billing_ledger').doc(), {});
        await overflow.commit();
        assert.ok((await audit()).includes('incomplete'));
      }
    };
    await t.test(modality + ': eligibility, authorization, replay and reversal', () => exercise(false));
    await t.test(modality + ': distinct operations compete for one pending order', () => exercise(true));
  }
});
