import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { test, after } from 'node:test';
import { readFile } from 'node:fs/promises';

// Fail (not skip) before loading Admin SDK outside the dedicated demo emulator.
const projectId = 'demo-entretenimento-visit-history';
const host = process.env.PRIVATE_VISIT_EXPECTED_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:[0-9]{1,5}$/);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, host);
assert.equal(process.env.GCLOUD_PROJECT, projectId);
assert.equal(JSON.parse(process.env.FIREBASE_CONFIG ?? '{}').projectId, projectId);
const require = createRequire(import.meta.url);
const { db, adminApp } = require('../../functions/lib/firebaseApp.js');
const { deleteApp } = createRequire(require.resolve('../../functions/lib/firebaseApp.js'))('firebase-admin/app');
assert.equal(adminApp.options.projectId, projectId);
const { loadPrivateVisitHistory: load, storeAuthorizedPrivateVisit: record,
  erasePrivateVisitHistory: clear } = require('../../functions/lib/discovery/private-visit-history.repository.js');
const { getPrivateVisitHistory, recordPrivateProfileVisit, clearPrivateVisitHistory } =
  require('../../functions/lib/discovery/private-visit-history.handler.js');
const { expirePrivateVisitHistories } = require('../../functions/lib/discovery/private-visit-history-expiry.handler.js');
const { deleteProfileVisitEventsForAccountInTransaction } = require('../../functions/lib/discovery/profile-visit-event.repository.js');
const { PRIVATE_VISIT_HISTORY_MAX_AGE_MS: age } = require('../../functions/lib/discovery/private-visit-history.policy.js');
const { PRIVATE_VISIT_HISTORY_COLLECTION: collection, buildPrivateVisitHistoryDocument: document } =
  require('../../functions/lib/discovery/private-visit-history-retention.policy.js');
const legal = require('../../functions/lib/compliance/platform-legal.constants.js');
const { initializeTestEnvironment } = await import('@firebase/rules-unit-testing');
const { doc, collection: clientCollection, getDoc, getDocs, setDoc, updateDoc, deleteDoc } = await import('firebase/firestore');
let rules;
after(async () => {
  try { await rules?.cleanup(); }
  finally { await db.terminate(); await deleteApp(adminApp); }
});
const userRef = uid => db.doc(`users/${uid}`);
const historyRef = uid => db.collection(collection).doc(uid);
const profileRef = uid => db.doc(`public_profiles/${uid}`);
const blockRef = (a, b) => db.doc(`users/${a}/blocks/${b}`);
async function account(uid) {
  await userRef(uid).set({ uid, accountStatus: 'active', profileCompleted: true,
    publicVisibility: 'visible', loginAllowed: true, acceptedTerms: {
      accepted: true, acknowledgedPrivacyNotice: true,
      version: legal.TERMS_ACCEPTANCE_VERSION,
      termsDocumentVersion: legal.TERMS_DOCUMENT_VERSION,
      privacyNoticeVersion: legal.PRIVACY_NOTICE_VERSION,
    } });
  await profileRef(uid).set({ uid, nickname: `synthetic-${uid}`, gender: 'homem', estado: 'RJ', municipio: 'Rio de Janeiro' });
  return uid;
}
async function fixture() {
  const [owner, first, second] = await Promise.all([account(randomUUID()), account(randomUUID()), account(randomUUID())]);
  return { owner, first, second };
}
const request = (uid, data) => ({ auth: { uid, token: {} }, app: { appId: 'synthetic-test' }, data });

test('empty history is private and does not create a document', async () => {
  const { owner } = await fixture();
  assert.deepEqual(await load(owner), { version: 1, generation: 0, entries: [] });
  assert.equal((await historyRef(owner).get()).exists, false);
});

test('concurrent writes preserve both targets; revisits deduplicate; separate account stays empty', async () => {
  const { owner, first, second } = await fixture();
  const result = await Promise.all([record(owner, first, 0), record(owner, second, 0)]);
  assert.ok(result.every(value => value.applied));
  assert.deepEqual(new Set((await load(owner)).entries.map(e => e.targetUid)), new Set([first, second]));
  assert.equal((await record(owner, first, 0)).history.entries.filter(e => e.targetUid === first).length, 1);
  assert.equal((await load(first)).entries.length, 0);
});

test('clear advances generation; an old write and old clear cannot restore or erase newer visits', async () => {
  const { owner, first, second } = await fixture();
  await record(owner, first, 0);
  assert.equal((await clear(owner, 0)).history.generation, 1);
  assert.equal((await record(owner, first, 0)).applied, false);
  assert.equal((await record(owner, second, 1)).applied, true);
  assert.equal((await clear(owner, 0)).applied, false);
  assert.deepEqual((await load(owner)).entries.map(e => e.targetUid), [second]);
});

test('both block directions, hidden projection and restricted lifecycle reject new visits', async () => {
  const { owner, first, second } = await fixture();
  await blockRef(owner, first).set({ isBlocked: true });
  await assert.rejects(record(owner, first, 0), { code: 'not-found' });
  await blockRef(owner, first).delete();
  await blockRef(first, owner).set({ isBlocked: true });
  await assert.rejects(record(owner, first, 0), { code: 'not-found' });
  await profileRef(second).update({ hideFromDiscovery: true });
  await assert.rejects(record(owner, second, 0), { code: 'not-found' });
  await profileRef(second).update({ hideFromDiscovery: false, hideFromOnline: true });
  await assert.rejects(record(owner, second, 0), { code: 'not-found' });
  await profileRef(second).update({ hideFromOnline: false });
  await userRef(second).update({ accountStatus: 'deleted', interactionBlocked: true });
  await assert.rejects(record(owner, second, 0), { code: 'not-found' });
  assert.equal((await historyRef(owner).get()).exists, false);
});

test('callable core rejects foreign payload, absent auth and invalid generation; authorized round trip', async () => {
  const { owner, first } = await fixture();
  await assert.rejects(getPrivateVisitHistory.run({ app: { appId: 'synthetic-test' }, data: {} }), { code: 'unauthenticated' });
  await assert.rejects(getPrivateVisitHistory.run(request(owner, { ownerUid: first })), { code: 'invalid-argument' });
  await assert.rejects(recordPrivateProfileVisit.run(request(owner, { targetUid: first, expectedGeneration: -1 })), { code: 'invalid-argument' });
  assert.equal((await recordPrivateProfileVisit.run(request(owner, { targetUid: first, expectedGeneration: 0 }))).applied, true);
  assert.equal((await getPrivateVisitHistory.run(request(owner, {}))).history.entries[0].targetUid, first);
  assert.equal((await clearPrivateVisitHistory.run(request(owner, { expectedGeneration: 0 }))).history.entries.length, 0);
});

test('scheduled retention physically prunes only expired entries and preserves the fence', async () => {
  const { owner, first, second } = await fixture();
  const now = Date.now();
  await historyRef(owner).set(document({ version: 1, generation: 3, entries: [
    { targetUid: first, visitedAtMs: now - 1000 }, { targetUid: second, visitedAtMs: now - age - 1000 },
  ] }));
  await expirePrivateVisitHistories.run({ jobName: 'synthetic', scheduleTime: new Date().toISOString() });
  const stored = (await historyRef(owner).get()).data();
  assert.equal(stored.generation, 3);
  assert.deepEqual(stored.entries.map(e => e.targetUid), [first]);
  assert.equal(stored.nextExpiryAtMs, now - 1000 + age);
});

test('deleted viewer cannot recreate history after atomic removal of user and history', async () => {
  const { owner, first } = await fixture();
  await record(owner, first, 0);
  await record(first, owner, 0);
  // Simulates the final transaction after the canonical purge claim.
  await userRef(owner).update({ accountStatus: 'deleted', interactionBlocked: true });
  await db.runTransaction(async tx => {
    assert.equal(await deleteProfileVisitEventsForAccountInTransaction(tx, owner), true);
    tx.delete(historyRef(owner));
    tx.delete(userRef(owner));
  });
  assert.equal((await received(first)).size, 0);
  assert.equal((await received(owner)).size, 0);
  await assert.rejects(record(owner, first, 0), { code: 'not-found' });
  await assert.rejects(load(owner), { code: 'not-found' });
  assert.equal((await historyRef(owner).get()).exists, false);
  await assert.rejects(record(first, owner, 0), { code: 'not-found' });
});

test('real generated Firestore Rules deny direct read, list, create, update and delete for every client', async () => {
  const { owner, first, second } = await fixture();
  await record(owner, first, 0);
  const [hostname, port] = host.split(':');
  rules = await initializeTestEnvironment({ projectId, firestore: {
    host: hostname, port: Number(port), rules: await readFile('firestore.rules', 'utf8'),
  } });
  await rules.withSecurityRulesDisabled(async context => {
    assert.equal((await getDoc(doc(context.firestore(), collection, owner))).exists(), true);
  });
  const clients = [rules.authenticatedContext(owner), rules.authenticatedContext(first),
    rules.authenticatedContext(second, { admin: true, role: 'admin' }), rules.unauthenticatedContext()];
  for (const context of clients) {
    const client = context.firestore();
    const ref = doc(client, collection, owner);
    const denied = operation => assert.rejects(operation, { code: 'permission-denied' });
    await denied(getDoc(ref));
    await denied(getDocs(clientCollection(client, collection)));
    await denied(setDoc(doc(client, collection, second), { version: 1, generation: 0, entries: [] }));
    await denied(updateDoc(ref, { generation: 99 }));
    await denied(deleteDoc(ref));
  }
  assert.equal((await historyRef(owner).get()).get('generation'), 0);
});

const { PROFILE_VISIT_EVENTS_COLLECTION: events, buildProfileVisitEvent: eventFor } =
  require('../../functions/lib/discovery/profile-visit-event.policy.js');
const received = uid => db.collection(events).where('targetUid', '==', uid).get();

test('canonical directional events are independent of history clearing and dedupe concurrent visits', async () => {
  const { owner, first, second } = await fixture();
  await Promise.all([record(owner, first, 0), record(owner, first, 0), record(second, first, 0)]);
  assert.equal((await received(first)).size, 2);
  assert.ok((await received(first)).docs.every(d => d.get('qualifiedVisitCount') === 1));
  assert.equal((await received(owner)).size, 0);
  await clear(owner, 0);
  assert.equal((await record(owner, first, 0)).applied, false);
  assert.equal((await received(first)).size, 2);
  assert.ok((await received(first)).docs.every(d => d.get('qualifiedVisitCount') === 1));
  await record(owner, first, 1);
  assert.equal((await received(first)).size, 2);
  assert.ok((await received(first)).docs.every(d => d.get('qualifiedVisitCount') === 1));
  await record(first, owner, 0);
  assert.equal((await received(owner)).size, 1);
});

test('rejected visits never create audience events', async () => {
  const { owner, first } = await fixture();
  await blockRef(first, owner).set({ isBlocked: true });
  await assert.rejects(record(owner, first, 0), { code: 'not-found' });
  assert.equal((await received(first)).size, 0);
});

test('scheduler expires canonical events without deleting current audience', async () => {
  const { owner, first, second } = await fixture();
  await record(owner, first, 0);
  const old = eventFor(second, first, Date.now() - age - 1000);
  await db.collection(events).doc(old.id).set(old.event);
  await expirePrivateVisitHistories.run({ jobName: 'synthetic', scheduleTime: new Date().toISOString() });
  const current = await received(first);
  assert.equal(current.size, 1);
  assert.equal(current.docs[0].get('visitorUid'), owner);
});

test('canonical events remain backend-only for visitor, visited account and other clients', async () => {
  const { owner, first, second } = await fixture();
  await record(owner, first, 0);
  const event = (await received(first)).docs[0];
  for (const context of [rules.authenticatedContext(owner), rules.authenticatedContext(first),
    rules.authenticatedContext(second, { admin: true, role: 'admin' }), rules.unauthenticatedContext()]) {
    const client = context.firestore();
    const ref = doc(client, events, event.id);
    const denied = operation => assert.rejects(operation, { code: 'permission-denied' });
    await denied(getDoc(ref));
    await denied(getDocs(clientCollection(client, events)));
    await denied(setDoc(ref, event.data()));
    await denied(updateDoc(ref, { visitedAtMs: 1 }));
    await denied(deleteDoc(ref));
  }
});


test('account purge is bounded and signals incomplete removal before finalization', async () => {
  const { owner, first, second } = await fixture();
  const batch = db.batch();
  for (let i = 0; i < 101; i++) {
    const event = eventFor(randomUUID(), owner, Date.now());
    batch.set(db.collection(events).doc(event.id), event.event);
  }
  const unrelated = eventFor(first, second, Date.now());
  batch.set(db.collection(events).doc(unrelated.id), unrelated.event);
  await batch.commit();
  await userRef(owner).update({ accountStatus: 'deleted', interactionBlocked: true });
  assert.equal(await db.runTransaction(tx => deleteProfileVisitEventsForAccountInTransaction(tx, owner)), false);
  assert.equal((await received(owner)).size, 1);
  assert.equal(await db.runTransaction(tx => deleteProfileVisitEventsForAccountInTransaction(tx, owner)), true);
  assert.equal((await received(owner)).size, 0);
  assert.equal((await received(second)).size, 1);
});

// Seed an older authorized event; no clock override or real waiting is needed.
test('concurrent qualified returns increment once and history clearing cannot reset qualification', async () => {
  const { owner, first } = await fixture();
  const old = eventFor(owner, first, Date.now() - 31 * 60_000);
  await db.collection(events).doc(old.id).set(old.event);
  await Promise.all([record(owner, first, 0), record(owner, first, 0)]);
  const docs = (await received(first)).docs;
  assert.equal(docs.reduce((sum, d) => sum + d.get('qualifiedVisitCount'), 0), 2);
  assert.equal((await db.collection(events).doc(old.id).get()).get('expiresAtMs'), old.event.expiresAtMs);
  await clear(owner, 0);
  assert.equal((await record(owner, first, 0)).applied, false);
  await record(owner, first, 1);
  assert.equal((await received(first)).docs.reduce((sum, d) => sum + d.get('qualifiedVisitCount'), 0), 2);
  await record(first, owner, 0);
  assert.equal((await received(owner)).docs[0].get('qualifiedVisitCount'), 1);
});
