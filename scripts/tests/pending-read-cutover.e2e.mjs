// Real callable + canonical Firestore quota; disposable CI only.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword } from 'firebase/auth';
import { getFunctions, connectFunctionsEmulator, httpsCallable } from 'firebase/functions';
import { initializeApp as initializeAdminApp, deleteApp as deleteAdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { seedPublicMediaCompliance } from './media-e2e-compliance-fixture.mjs';

const PROJECT = 'demo-entretenimento-media-e2e';
const mode = process.env.PENDING_CUTOVER_TEST_MODE;
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:19099');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18080');
assert.equal(process.env.FIREBASE_STORAGE_EMULATOR_HOST, '127.0.0.1:19199');
assert.equal(process.env.FIREBASE_EMULATOR_HUB, '127.0.0.1:14410');
assert.equal(process.env.GCLOUD_PROJECT ?? process.env.GCP_PROJECT ?? PROJECT, PROJECT);
assert.ok(['compatibility', 'draining', 'cutover'].includes(mode));
const uid = 'pending-cutover-' + randomUUID();
const email = uid + '@example.test';
const password = 'Emulator-Only-123Aa!';
const app = initializeApp({projectId: PROJECT, apiKey: 'fake-api-key'}, uid);
const admin = initializeAdminApp({projectId: PROJECT}, uid);
const auth = getAuth(app);
connectAuthEmulator(auth, 'http://127.0.0.1:19099', {disableWarnings: true});
const functions = getFunctions(app, 'us-central1');
connectFunctionsEmulator(functions, '127.0.0.1', 15001);
const db = getFirestore(admin);
const action = 'pending-friend-requests-read';
const digest = createHash('sha256').update(action + ':' + uid).digest('hex');
const quota = db.doc('backend_rate_limits/backend-rate-limit__' + digest);
const read = (version, direction = 'inbound') => httpsCallable(functions, 'getPendingFriendRequests')({
  direction, limit: 60, ...(version === undefined ? {} : {admissionVersion: version}),
});
async function accepted(version, direction) {
  const response = (await read(version, direction)).data;
  assert.ok(Array.isArray(response.items));
  assert.ok(Number.isFinite(response.fetchedAt));
}
async function denied(version, code, reason) {
  await assert.rejects(() => read(version), error => {
    assert.equal(error.code, 'functions/' + code);
    if (reason) assert.equal(error.details?.reason, reason);
    return true;
  });
}
try {
  await getAdminAuth(admin).createUser({uid, email, password, emailVerified: true});
  await seedPublicMediaCompliance(db, [uid]);
  await db.doc('users/' + uid).set({emailVerified: true, loginAllowed: true, accountLocked: false}, {merge: true});
  await signInWithEmailAndPassword(auth, email, password);
  assert.equal((await quota.get()).exists, false);
  if (mode === 'compatibility') {
    await accepted(undefined, 'inbound');
    await accepted(1, 'outbound');
    await accepted(2, 'inbound');
    const state = (await quota.get()).data();
    assert.equal(state.burstCount, 6);
    assert.equal(state.sustainedCount, 6);
  } else {
    // Synthetic prior canonical state: verifies the actual callable retains the
    // same quota key and windows, not persistence across a real deployment.
    const now = Date.now();
    await quota.set({schemaVersion: 1, action, burstWindowStartedAt: now,
      sustainedWindowStartedAt: now, burstCount: 18, sustainedCount: 98,
      updatedAt: now, expiresAt: new Date(now + 600_000)});
    const before = (await quota.get()).data();
    await denied(undefined, 'failed-precondition', 'pending-read-admission-upgrade-required');
    await denied(1, 'failed-precondition', 'pending-read-admission-upgrade-required');
    assert.deepEqual((await quota.get()).data(), before);
    if (mode === 'draining') {
      await denied(2, 'unavailable', 'pending-read-admission-draining');
      assert.deepEqual((await quota.get()).data(), before);
    } else {
      await accepted(2, 'outbound');
      const after = (await quota.get()).data();
      assert.equal(after.burstWindowStartedAt, before.burstWindowStartedAt);
      assert.equal(after.sustainedWindowStartedAt, before.sustainedWindowStartedAt);
      assert.equal(after.burstCount, 20);
      assert.equal(after.sustainedCount, 100);
      // Intentional negative test isolated from the browser zero-429 budget.
      await denied(2, 'resource-exhausted');
      assert.deepEqual((await quota.get()).data(), after);
    }
  }
  console.log('Pending admission callable certification passed: ' + mode);
} finally {
  await Promise.all([deleteApp(app), deleteAdminApp(admin)]);
}
