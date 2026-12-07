import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import type { DocumentSnapshot } from 'firebase-admin/firestore';

import { db } from '../../firebaseApp';
import {
  MODERATION_LEGAL_REVIEW_COLLECTION,
  queueHighRiskModerationLegalReview,
} from './moderation-legal-review.handler';

assert.equal(process.env.GCLOUD_PROJECT, 'demo-entretenimento-moderation-cleanup');
assert.match(String(process.env.FIRESTORE_EMULATOR_HOST ?? ''), /^127\.0\.0\.1:\d{2,5}$/);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, process.env.MODERATION_CLEANUP_EXPECTED_EMULATOR_HOST);
assert.notEqual(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080');
assert.equal(process.env.GOOGLE_APPLICATION_CREDENTIALS, '');

after(async () => { await db.terminate(); });

async function fixture(targetType: 'photo' | 'video') {
  const reportId = randomUUID();
  const report = db.collection('moderation_reports').doc(reportId);
  const legalCase = db.collection(MODERATION_LEGAL_REVIEW_COLLECTION).doc(reportId);
  await report.create({
    status: 'pending', targetType, reason: 'non_consensual_sexual_content',
    targetId: randomUUID(), targetOwnerUid: randomUUID(),
    evidencePreservationStatus: 'PRESERVED', contentQuarantined: true,
  });
  const before = await report.get();
  await report.update({ status: 'resolved', moderationAction: 'REMOVE' });
  const eligible = await report.get();
  const invoke = (snapshot: DocumentSnapshot = eligible) =>
    queueHighRiskModerationLegalReview.run({
      params: { reportId }, data: { before, after: snapshot },
    } as unknown as Parameters<typeof queueHighRiskModerationLegalReview.run>[0]);
  return { report, legalCase, eligible, invoke };
}

for (const targetType of ['photo', 'video'] as const) {
  test(`${targetType}: concurrent deliveries initialize once and preserve a concluded review`, async () => {
    const x = await fixture(targetType);
    try {
      await Promise.all(Array.from({ length: 4 }, () => x.invoke()));
      const initialCase = await x.legalCase.get();
      const initialReport = await x.report.get();
      assert.equal(initialCase.get('status'), 'PENDING_LEGAL_REVIEW');
      assert.equal(initialReport.get('legalReviewStatus'), 'PENDING_LEGAL_REVIEW');
      assert.equal(initialCase.get('authorityDisclosureStatus'), 'NOT_EVALUATED');
      assert.equal(initialCase.get('automaticDisclosure'), false);
      assert.equal(initialCase.get('accessPolicy'), 'BACKEND_ONLY');
      assert.ok(initialCase.get('createdAt'));
      assert.ok(initialCase.updateTime?.isEqual(initialReport.updateTime!));
      await Promise.all([x.invoke(), x.invoke(initialReport)]);
      assert.ok((await x.legalCase.get()).updateTime?.isEqual(initialCase.updateTime!));
      assert.ok((await x.report.get()).updateTime?.isEqual(initialReport.updateTime!));

      // Synthetic terminal state: only the protection of persisted decisions is tested.
      const batch = db.batch();
      batch.update(x.legalCase, {
        status: 'COMPLETED', authorityDisclosureStatus: 'NOT_REQUIRED',
        decisionAudit: 'synthetic-terminal-decision',
      });
      batch.update(x.report, { legalReviewStatus: 'COMPLETED' });
      await batch.commit();
      const concludedCase = await x.legalCase.get();
      const concludedReport = await x.report.get();
      await Promise.all([x.invoke(), x.invoke(), x.invoke(concludedReport)]);
      const currentCase = await x.legalCase.get();
      const currentReport = await x.report.get();
      assert.deepEqual(currentCase.data(), concludedCase.data());
      assert.deepEqual(currentReport.data(), concludedReport.data());
      assert.ok(currentCase.updateTime?.isEqual(concludedCase.updateTime!));
      assert.ok(currentReport.updateTime?.isEqual(concludedReport.updateTime!));
    } finally {
      await Promise.all([x.report.delete(), x.legalCase.delete()]);
    }
  });
}

test('stale REMOVE event cannot open a case after KEEP or report deletion', async () => {
  const x = await fixture('photo');
  try {
    await x.report.update({ moderationAction: 'KEEP' });
    await x.invoke();
    assert.equal((await x.legalCase.get()).exists, false);
    assert.equal((await x.report.get()).get('legalReviewStatus'), undefined);
    await x.report.delete();
    await x.invoke();
    assert.equal((await x.report.get()).exists, false);
    assert.equal((await x.legalCase.get()).exists, false);
  } finally {
    await Promise.all([x.report.delete(), x.legalCase.delete()]);
  }
});

test('existing legacy case without report marker is not overwritten by a current event', async () => {
  const x = await fixture('video');
  try {
    await x.legalCase.create({
      status: 'COMPLETED', authorityDisclosureStatus: 'NOT_REQUIRED',
      automaticDisclosure: false, decisionAudit: 'legacy-fixture',
    });
    const existing = await x.legalCase.get();
    await Promise.all([x.invoke(), x.invoke()]);
    const current = await x.legalCase.get();
    assert.deepEqual(current.data(), existing.data());
    assert.ok(current.updateTime?.isEqual(existing.updateTime!));
    assert.equal((await x.report.get()).get('legalReviewStatus'), undefined);
  } finally {
    await Promise.all([x.report.delete(), x.legalCase.delete()]);
  }
});
