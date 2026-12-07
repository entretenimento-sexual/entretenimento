import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';

import { db } from '../firebaseApp';
import {
  buildAccountLifecycleBillingCancellationPatch,
  persistAccountLifecycleBillingOutcome,
} from './account-lifecycle-billing.service';

assert.equal(process.env.GCLOUD_PROJECT, 'demo-entretenimento-purge-queue');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8180');

after(async () => { await db.terminate(); });

const obligation = buildAccountLifecycleBillingCancellationPatch({
  reason: 'account-self-suspension',
  now: 123,
});
const success = {
  billingCancellationPending: false,
  billingCancellationLastAttemptAt: 456,
  billingCancellationLastErrorCode: null,
};
const failure = {
  billingCancellationPending: true,
  billingCancellationLastAttemptAt: 789,
  billingCancellationLastErrorCode: 'synthetic-error',
};

async function fixture(data = obligation) {
  const ref = db.collection('users').doc(`billing-outcome-${randomUUID()}`);
  await ref.create({ accountStatus: 'self_suspended', ...data });
  return { ref, original: await ref.get() };
}

test('concurrent completion commits once and late failure cannot reopen obligation', async () => {
  const { ref, original } = await fixture();
  try {
    const results = await Promise.all(Array.from({ length: 4 }, () =>
      persistAccountLifecycleBillingOutcome(original, success)
    ));
    assert.equal(results.filter(Boolean).length, 1);
    const settled = await ref.get();
    assert.equal(settled.get('billingCancellationPending'), false);
    assert.equal(await persistAccountLifecycleBillingOutcome(original, failure), false);
    assert.deepEqual((await ref.get()).data(), settled.data());
  } finally {
    await ref.delete();
  }
});

test('late success and failure cannot alter a newer obligation', async () => {
  const { ref, original } = await fixture();
  try {
    const newer = buildAccountLifecycleBillingCancellationPatch({
      reason: 'account-deletion',
      now: 124,
    });
    await ref.update(newer);
    const expected = await ref.get();
    assert.deepEqual(await Promise.all([
      persistAccountLifecycleBillingOutcome(original, success),
      persistAccountLifecycleBillingOutcome(original, failure),
    ]), [false, false]);
    assert.deepEqual((await ref.get()).data(), expected.data());
    assert.equal(await persistAccountLifecycleBillingOutcome(expected, success), true);
  } finally {
    await ref.delete();
  }
});

test('deleted document and recreated UID with identical marker reject old outcome', async () => {
  const { ref, original } = await fixture();
  try {
    await ref.delete();
    assert.equal(await persistAccountLifecycleBillingOutcome(original, success), false);
    assert.equal(await persistAccountLifecycleBillingOutcome(original, failure), false);
    assert.equal((await ref.get()).exists, false);
    await ref.create({ accountStatus: 'self_suspended', ...obligation });
    const recreated = await ref.get();
    assert.equal(await persistAccountLifecycleBillingOutcome(original, success), false);
    assert.equal(await persistAccountLifecycleBillingOutcome(original, failure), false);
    assert.deepEqual((await ref.get()).data(), recreated.data());
    assert.equal(await persistAccountLifecycleBillingOutcome(recreated, success), true);
  } finally {
    await ref.delete();
  }
});

test('ordinary profile changes do not invalidate a versioned obligation', async () => {
  const { ref, original } = await fixture();
  try {
    await ref.update({ nickname: 'Updated synthetic profile' });
    assert.equal(await persistAccountLifecycleBillingOutcome(original, success), true);
    const current = await ref.get();
    assert.equal(current.get('nickname'), 'Updated synthetic profile');
    assert.equal(current.get('billingCancellationPending'), false);
  } finally {
    await ref.delete();
  }
});

test('legacy obligation requires unchanged document version', async () => {
  const ref = db.collection('users').doc(`billing-outcome-${randomUUID()}`);
  try {
    await ref.create({ accountStatus: 'self_suspended', billingCancellationPending: true });
    const original = await ref.get();
    await ref.update({ nickname: 'Updated synthetic profile' });
    assert.equal(await persistAccountLifecycleBillingOutcome(original, success), false);
    assert.equal(await persistAccountLifecycleBillingOutcome(original, failure), false);
    assert.equal(await persistAccountLifecycleBillingOutcome(await ref.get(), success), true);
  } finally {
    await ref.delete();
  }
});
