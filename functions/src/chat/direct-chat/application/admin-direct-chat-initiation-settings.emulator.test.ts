import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { db } from '../../../firebaseApp';
import { TERMS_ACCEPTANCE_VERSION, ADULT_CONSENT_VERSION } from '../../../compliance/platform-legal.constants';
import { buildDirectChatPairIdentity } from '../domain/direct-chat.policy';

const run = process.env.FIRESTORE_EMULATOR_HOST ? describe : describe.skip;
type Invoke = (request: unknown, options: unknown) => Promise<any>;

run('direct chat administrative governance — isolated Firestore Emulator', () => {
  const prefix = 'chat-policy-' + randomUUID();
  const admin = prefix + '-admin';
  const secondAdmin = prefix + '-operator';
  const viewer = prefix + '-viewer';
  const peer = prefix + '-peer';
  const newPeer = prefix + '-new-peer';
  const accounts = [admin, secondAdmin, viewer, peer, newPeer];
  const policy = db.doc('platform_chat_settings/direct_chat_initiation');
  const projection = db.doc('platform_chat_policy_projection/direct_chat_initiation');
  const audit = db.collection('platform_chat_initiation_audit');
  let owned = false;
  let get: Invoke, update: Invoke, ensure: Invoke, send: Invoke;
  let cleanup: (() => void) | undefined;

  function account(uid: string, role: string) {
    return {
      uid, role, profileCompleted: true, nickname: uid, accountStatus: 'active',
      acceptedTerms: {
        accepted: true, version: TERMS_ACCEPTANCE_VERSION,
        termsDocumentVersion: '2026-09-29.1', privacyNoticeVersion: '2026-09-29.1',
        acknowledgedPrivacyNotice: true,
      },
      adultConsent: { accepted: true, version: ADULT_CONSENT_VERSION },
    };
  }

  function call(fn: Invoke, uid: string | undefined, data: object, age = 0, app = true) {
    return fn({
      data, ...(app ? { app: { appId: 'test-chat-app' } } : {}),
      auth: uid ? {
        uid, token: { email_verified: true, admin: true, auth_time: Math.floor(Date.now() / 1000) - age },
      } : undefined,
    }, {});
  }

  function change(uid: string, expectedRevision: number, mode: string, age = 0) {
    return call(update, uid, { expectedRevision, mode, reason: 'Teste de governança isolado' }, age);
  }

  function chatRef(target: string) {
    return db.doc('chats/direct_' + buildDirectChatPairIdentity(viewer, target).canonicalHash);
  }

  function code(expected: string) {
    return (error: any) => error?.code === expected;
  }

  before(async () => {
    assert.equal(process.env.GCLOUD_PROJECT, 'demo-entretenimento');
    assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^127\.0\.0\.1:\d+$/);
    assert.equal(process.env.FIRESTORE_EMULATOR_HOST, process.env.CHAT_RECONCILIATION_EXPECTED_EMULATOR_HOST);
    assert.equal((await policy.get()).exists, false);
    assert.equal((await projection.get()).exists, false);
    assert.equal((await audit.limit(1).get()).empty, true);
    owned = true;
    const firebaseFunctionsTest = require('firebase-functions-test');
    const env = firebaseFunctionsTest({ projectId: 'demo-entretenimento' });
    cleanup = () => env.cleanup();
    const handlers = require('./admin-direct-chat-initiation-settings.handler');
    get = env.wrap(handlers.getAdminDirectChatInitiationSettings);
    update = env.wrap(handlers.updateAdminDirectChatInitiationSettings);
    ensure = env.wrap(require('./ensure-direct-chat.handler').ensureDirectChat);
    send = env.wrap(require('./send-direct-message.handler').sendDirectMessage);
    await Promise.all(accounts.map(uid => db.doc('users/' + uid)
      .set(account(uid, uid === admin || uid === secondAdmin ? 'admin' : 'free'))));
    await Promise.all([peer, newPeer].flatMap(target => [
      db.doc(`users/${viewer}/friends/${target}`).set({ accepted: true }),
      db.doc(`users/${target}/friends/${viewer}`).set({ accepted: true }),
    ]));
  });

  after(async () => {
    if (owned) {
      await Promise.all([
        policy.delete(), projection.delete(),
        ...[1, 2, 3].map(revision => audit.doc(String(revision)).delete()),
        ...accounts.map(uid => db.recursiveDelete(db.doc('users/' + uid))),
        ...accounts.map(uid => db.recursiveDelete(db.doc('direct_chat_discovery/' + uid))),
        ...[peer, newPeer].flatMap(target => [
          db.recursiveDelete(chatRef(target)),
          db.doc('direct_chat_pairs/' + buildDirectChatPairIdentity(viewer, target).canonicalHash).delete(),
        ]),
      ]);
    }
    cleanup?.();
  });

  it('requires App Check, authentication, current privilege and recent authentication', async () => {
    await assert.rejects(call(get, undefined, {}), code('unauthenticated'));
    await assert.rejects(call(get, admin, {}, 0, false), code('unauthenticated'));
    await assert.rejects(call(get, viewer, {}), code('permission-denied'));
    await assert.rejects(change(viewer, 0, 'paused'), code('permission-denied'));
    await assert.rejects(change(admin, 0, 'paused', 86400), code('failed-precondition'));
    await assert.rejects(change(admin, 0, 'all-users'), code('invalid-argument'));
    assert.equal((await policy.get()).exists, false);
    assert.equal((await audit.get()).empty, true);
    const initial = await call(get, admin, {});
    assert.equal(initial.status, 'uninitialized');
    assert.equal(initial.revision, 0);
  });

  it('serializes competing administrators and atomically publishes a sanitized revision', async () => {
    const results = await Promise.allSettled([
      change(admin, 0, 'accepted-friendship'),
      change(secondAdmin, 0, 'accepted-friendship'),
    ]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    const rejected = results.find(result => result.status === 'rejected');
    assert.equal(rejected?.status === 'rejected' && rejected.reason?.code, 'aborted');
    const [state, publicState, history] = await Promise.all([policy.get(), projection.get(), audit.get()]);
    assert.equal(state.data()?.revision, 1);
    assert.equal(publicState.data()?.revision, 1);
    assert.deepEqual(Object.keys(publicState.data() ?? {}).sort(), ['mode', 'revision', 'schemaVersion', 'updatedAt']);
    assert.equal(history.size, 1);
    assert.ok([admin, secondAdmin].includes(history.docs[0].data().actorUid));
  });

  it('pauses new pairs, preserves history and sends, and rolls back as a new audited revision', async () => {
    const opened = await call(ensure, viewer, { otherUserUid: peer });
    assert.equal(opened.created, true);
    await change(admin, 1, 'paused');
    const paused = await call(get, secondAdmin, {});
    assert.equal(paused.effectiveMode, 'paused');
    await assert.rejects(call(ensure, viewer, { otherUserUid: newPeer }), (error: any) =>
      error?.details?.reason === 'direct_chat_initiation_paused');
    assert.equal((await chatRef(newPeer).get()).exists, false);
    const existing = await call(ensure, viewer, { otherUserUid: peer, existingOnly: true });
    assert.equal(existing.chatId, opened.chatId);
    assert.equal(existing.created, false);
    const message = await call(send, viewer, {
      chatId: opened.chatId, content: 'Histórico preservado', clientRequestId: randomUUID(),
    });
    assert.equal((await chatRef(peer).collection('messages').doc(message.messageId).get()).exists, true);
    await change(secondAdmin, 2, 'accepted-friendship');
    await assert.rejects(call(ensure, viewer, { otherUserUid: newPeer, existingOnly: true }), (error: any) =>
      error?.details?.reason === 'direct_chat_existing_only');
    assert.equal((await chatRef(newPeer).get()).exists, false);
    const resumed = await call(ensure, viewer, { otherUserUid: newPeer });
    assert.equal(resumed.created, true);
    const history = await audit.orderBy('revision').get();
    assert.deepEqual(history.docs.map(doc => doc.data().mode),
      ['accepted-friendship', 'paused', 'accepted-friendship']);
    assert.deepEqual(history.docs.map(doc => doc.data().previousRevision), [0, 1, 2]);
    assert.equal((await projection.get()).data()?.revision, 3);
  });

  it('rejects stale admin claims after canonical privilege revocation without changing history', async () => {
    await db.doc('users/' + admin).update({ role: 'free' });
    await assert.rejects(call(get, admin, {}), code('permission-denied'));
    await assert.rejects(change(admin, 3, 'paused'), code('permission-denied'));
    await assert.rejects(change(secondAdmin, 2, 'paused'), code('aborted'));
    assert.equal((await policy.get()).data()?.revision, 3);
    assert.equal((await audit.get()).size, 3);
  });
});
