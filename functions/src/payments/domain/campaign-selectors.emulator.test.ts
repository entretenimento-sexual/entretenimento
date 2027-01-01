import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { deleteApp } from 'firebase-admin/app';
import {
  TERMS_ACCEPTANCE_VERSION, TERMS_DOCUMENT_VERSION, PRIVACY_NOTICE_VERSION,
} from '../../compliance/platform-legal.constants';
import { adminApp, db } from '../../firebaseApp';
import { buildPromotionBoostCampaign } from '../../promotion-boost/promotion-boost.policy';
import { selectPhotoPromotionPlacement } from '../../promotion-boost/photo-promotion-selection.service';
import { buildCommunityBoostCampaign } from '../../community-boost/community-boost.policy';
import { selectCommunityBoostSponsoredPlacement } from '../../community-boost/community-boost-selection.service';
import { deliveryPlacementId } from '../../promotion-boost/promotion-delivery-key';

test('campaign selectors on disposable Firestore', async t => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^(127\.0\.0\.1|localhost):\d+$/);
  assert.equal(process.env.GCLOUD_PROJECT, 'demo-entretenimento-purge-queue');
  t.after(() => deleteApp(adminApp));

  for (const modality of ['photo', 'community'] as const) {
    await t.test(modality + ': eligibility, authorization, replay and reversal', async () => {
      const now = Date.now();
      const owner = randomUUID();
      const viewerUid = randomUUID();
      const target = randomUUID();
      const campaignId = randomUUID();
      const orderId = randomUUID();
      const photo = modality === 'photo';
      const prefix = photo ? 'promotion_boost' : 'community_boost';
      const campaign = db.doc(prefix + '_campaigns/' + campaignId);
      const order = db.doc('test_campaign_orders/' + orderId);
      const billingConfig = {
        active: true, currency: 'BRL', version: 1, rateCpmCents: 850,
        minBudgetCents: 1000, maxBudgetCents: 50000, updatedBy: 'admin', updatedAt: now - 60000,
      } as const;
      const common = {
        campaignId, advertiserUid: owner, budgetCents: 10000, dailyBudgetCents: 2000,
        startsAt: now - 3600000, endsAt: now + 4 * 86400000, now: now - 3600000,
        frequencyCapPerViewerPerDay: 3, billingConfig,
      };
      const model = photo ? buildPromotionBoostCampaign({
        ...common, targetType: 'photo', targetId: target, targetOwnerUid: owner,
      }) : buildCommunityBoostCampaign({
        ...common, communityId: target, ownerUid: owner, communityOwnerUidSnapshot: owner,
        authorityRoleSnapshot: 'owner', targetSourceType: 'community',
        communityOwnerTransferredAtSnapshot: null, targetTagId: null,
      });
      assert.ok(model);
      const seed = db.batch();
      seed.create(campaign, { ...model, complianceSnapshotId: 'a'.repeat(64), orderId });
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
        seed.create(db.doc('promotion_boost_active_slots/photo:' + owner + ':' + target), { campaignId });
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
      await order.create({
        orderId, operationId: 'demo:' + orderId, campaignId, advertiserUid: owner,
        modality, currency: 'BRL', budgetCents: common.budgetCents,
        billingConfigVersion: billingConfig.version, status: 'authorized',
      });
      await denied(true);
      assert.equal((await campaign.get()).get('spentMilliCents'), 0);
      assert.equal((await campaign.collection('billing_ledger').get()).size, 0);

      const key = randomUUID();
      const result = await select(key);
      assert.equal(result?.campaignId, campaignId);
      const [placement, event] = await records(key);
      assert.equal(placement.id, result?.placementId);
      assert.equal(placement.get('billedMilliCents'), billingConfig.rateCpmCents);
      assert.equal(event.get('amountMilliCents'), billingConfig.rateCpmCents);
      assert.equal(await select(key), null);
      await order.update({ status: 'reversed' });
      await denied();
      const final = await campaign.get();
      assert.equal(final.get('deliveredCount'), 1);
      assert.equal(final.get('spentMilliCents'), billingConfig.rateCpmCents);
      const ledger = await campaign.collection('billing_ledger').get();
      assert.equal(ledger.size, 1);
      assert.equal(ledger.docs[0].get('amountMilliCents'), billingConfig.rateCpmCents);
    });
  }
});
