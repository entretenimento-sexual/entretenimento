import assert from 'node:assert/strict';
import { after, test } from 'node:test';

import {
  requireAccountDeletionPurgeLease,
  reserveAccountDeletionPurgeBatch,
} from './account-deletion-purge-queue.firestore';
import { db } from '../firebaseApp';

assert.equal(process.env.GCLOUD_PROJECT, 'demo-entretenimento-purge-queue');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8180');

after(async () => { await db.terminate(); });

test('a fila avança após páginas de retenções, retries e leases e retoma o cursor após o limite', async () => {
  const now = 1_800_000_000_000;
  const startsAt = now - 1;
  const users = db.collection('users');
  const blocked = [
    { legalHold: true },
    { billingHold: true },
    { purgeNextAttemptAt: now + 10_000 },
    { purgeLeaseOwner: 'run-in-progress', purgeLeaseUntil: now + 10_000 },
    { accountStatus: 'active' },
  ];

  for (let start = 0; start < 1_000; start += 200) {
    const writes = db.batch();
    for (let offset = 0; offset < 200; offset++) {
      const index = start + offset;
      writes.set(users.doc(`blocked-${String(index).padStart(4, '0')}`), {
        accountStatus: 'pending_deletion',
        purgeAfter: startsAt,
        ...blocked[index % blocked.length],
      });
    }
    await writes.commit();
  }
  await users.doc('eligible').set({ accountStatus: 'pending_deletion', purgeAfter: startsAt });
  await users.doc('later').set({ accountStatus: 'pending_deletion', purgeAfter: now + 1 });

  const first = await reserveAccountDeletionPurgeBatch(now);
  assert.ok(first);
  assert.equal(first.scanned, 1_000);
  assert.deepEqual(first.candidates, []);
  assert.equal(first.exhausted, false);

  const resumed = await reserveAccountDeletionPurgeBatch(now + 2);
  assert.ok(resumed);
  assert.deepEqual(resumed.candidates.map(doc => doc.id), ['eligible']);
  assert.equal(resumed.resumed, true);
  assert.equal(resumed.exhausted, true);

  await users.doc('blocked-0000').update({ legalHold: false });

  const nextSweep = await reserveAccountDeletionPurgeBatch(now + 2);
  assert.ok(nextSweep);
  assert.equal(nextSweep.resumed, false);
  assert.deepEqual(nextSweep.candidates.map(doc => doc.id), ['blocked-0000']);

  const laterBatch = await reserveAccountDeletionPurgeBatch(now + 2);
  assert.ok(laterBatch);
  assert.deepEqual(laterBatch.candidates.map(doc => doc.id), ['eligible', 'later']);
});

test('purge writes require the same current lease on user and audit and respect retention', async () => {
  const uid = 'purge-lease-fence-test';
  const userRef = db.collection('users').doc(uid);
  const auditRef = db.collection('deleted_accounts_audit').doc(uid);
  const lease = { purgeLeaseOwner: 'run-a', purgeLeaseUntil: Date.now() + 60_000 };
  const write = (allowHeldAccount = false) => db.runTransaction(async (tx) => {
    const refs = await requireAccountDeletionPurgeLease(tx, uid, 'run-a', allowHeldAccount);
    tx.update(refs.userRef, { purgePhase: 'data_cleanup' });
    tx.update(refs.tombstoneRef, { purgePhase: 'data_cleanup' });
  });
  try {
    await userRef.set({ accountStatus: 'deleted', ...lease });
    await auditRef.set({ status: 'deleted', ...lease });
    await write();
    assert.equal((await auditRef.get()).get('purgePhase'), 'data_cleanup');

    await auditRef.update({ purgeLeaseOwner: 'run-b' });
    await assert.rejects(write(), { code: 'purge/lease-lost' });
    await auditRef.update(lease);
    await userRef.update({ purgeLeaseUntil: Date.now() - 1 });
    await assert.rejects(write(), { code: 'purge/lease-lost' });
    await userRef.update({ ...lease, legalHold: true });
    await assert.rejects(write(), { code: 'purge/retention-hold' });
    await write(true);
    await userRef.update({ legalHold: false });
    await auditRef.update({ billingHold: true });
    await assert.rejects(write(), { code: 'purge/retention-hold' });
    await auditRef.update({ billingHold: false });
    await userRef.delete();
    await assert.rejects(write(), { code: 'purge/lease-lost' });
    await assert.rejects(write(true), { code: 'purge/lease-lost' });
    assert.equal((await userRef.get()).exists, false);
    await userRef.set({ accountStatus: 'active', ...lease });
    await assert.rejects(write(), { code: 'purge/lease-lost' });
    await userRef.update({ accountStatus: 'deleted' });
    await auditRef.delete();
    await assert.rejects(write(), { code: 'purge/lease-lost' });
    assert.equal((await auditRef.get()).exists, false);
  } finally {
    await Promise.all([userRef.delete(), auditRef.delete()]);
  }
});
