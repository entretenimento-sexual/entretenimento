import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword } from 'firebase/auth';
import { getFunctions, connectFunctionsEmulator, httpsCallable } from 'firebase/functions';
import { initializeApp as initAdmin, deleteApp as closeAdmin, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const projectId = 'demo-entretenimento-purge-queue';
const host = '127.0.0.1';
assert.equal(process.env.GCLOUD_PROJECT ?? process.env.GCP_PROJECT, projectId);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, host + ':18080');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, host + ':19099');
const app = initializeApp({ projectId, apiKey: 'demo-api-key', authDomain: projectId + '.firebaseapp.com' });
const admin = initAdmin({ projectId, credential: applicationDefault() });
const db = getFirestore(admin);
const root = db.collection('test_routing_races').doc('admin_sandbox');
const auth = getAuth(app);
connectAuthEmulator(auth, 'http://' + host + ':19099', { disableWarnings: true });
const functions = getFunctions(app, 'us-central1');
connectFunctionsEmulator(functions, host, 15001);
const call = httpsCallable(functions, 'managePaymentRouting');
const publish = (expectedVersion, primary) => ({
  action: 'publish', expectedVersion, reason: 'test rotation',
  routes: ['pixA', 'pixB', 'boletoB', 'cardA'].map(id => ({
    id, enabled: true, priority: id.startsWith('pix') && id !== primary ? 2 : 1,
  })),
});
const deny = (data, code) => assert.rejects(call(data), { code: 'functions/' + code });
try {
  assert.equal((await root.get()).exists, false, 'Use a fresh emulator');
  const first = publish(0, 'pixA');
  await deny(first, 'unauthenticated');
  const { user } = await createUserWithEmailAndPassword(auth, randomUUID() + '@example.test', randomUUID());
  const staff = db.collection('users').doc(user.uid);
  await staff.set({ role: 'user' });
  await deny(first, 'permission-denied');
  await staff.set({ role: 'admin' });
  await deny({ ...first, actorUid: 'forged' }, 'invalid-argument');
  assert.equal((await root.get()).exists, false);
  assert.deepEqual((await call(first)).data, { version: 1 });
  await deny(first, 'failed-precondition');
  assert.deepEqual((await call(publish(1, 'pixB'))).data, { version: 2 });
  const restore = { action: 'restore', expectedVersion: 2, sourceVersion: 1, reason: 'test rollback' };
  await staff.set({ role: 'user' });
  await deny(restore, 'permission-denied');
  assert.equal((await root.get()).get('version'), 2);
  await staff.set({ role: 'admin' });
  assert.deepEqual((await call(restore)).data, { version: 3 });
  await deny(publish(3, 'pixB'), 'resource-exhausted');
  const history = await root.collection('history').orderBy('version').get();
  assert.equal(history.size, 3);
  for (const entry of history.docs) assert.equal(entry.get('actorUid'), user.uid);
  const [before, switched, after] = history.docs;
  assert.equal(after.get('sourceVersion'), 1);
  assert.equal(after.get('action'), 'restore');
  assert.notDeepEqual(switched.get('routes'), before.get('routes'));
  assert.deepEqual(after.get('routes'), before.get('routes'));
  assert.deepEqual((await root.get()).data(), { version: 3, routes: before.get('routes') });
  console.log('PASS payment routing admin: Auth, permissions, quota, publish, rollback and audit');
} finally {
  await Promise.all([deleteApp(app), closeAdmin(admin)]);
}
