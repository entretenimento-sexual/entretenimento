import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { db } from '../../firebaseApp';
import {
  TERMS_ACCEPTANCE_VERSION, TERMS_DOCUMENT_VERSION, PRIVACY_NOTICE_VERSION,
} from '../../compliance/platform-legal.constants';
import { executeSendFriendRequest } from './send-friend-request.handler';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.equal(process.env.GCLOUD_PROJECT, 'demo-entretenimento-public-media-access');
assert.match(String(host ?? ''), /^127\.0\.0\.1:\d{2,5}$/);
assert.equal(host, process.env.MEDIA_ACCESS_EXPECTED_EMULATOR_HOST);
assert.notEqual(host, '127.0.0.1:8080');
assert.equal(process.env.GOOGLE_APPLICATION_CREDENTIALS, '');
after(async () => { await db.terminate(); });

const command = (issuedAt = Date.now()) => `${issuedAt}:${randomUUID()}`;
async function fixture() {
  const suffix = randomUUID();
  const a = 'send-a-' + suffix;
  const b = 'send-b-' + suffix;
  const account = (uid: string) => ({
    uid, accountStatus: 'active', profileCompleted: true, loginAllowed: true,
    acceptedTerms: { accepted: true, acknowledgedPrivacyNotice: true,
      version: TERMS_ACCEPTANCE_VERSION, termsDocumentVersion: TERMS_DOCUMENT_VERSION,
      privacyNoticeVersion: PRIVACY_NOTICE_VERSION },
  });
  await Promise.all([db.doc('users/' + a).set(account(a)), db.doc('users/' + b).set(account(b))]);
  const requestId = a + '_' + b;
  const req = db.doc('friendRequests/' + requestId);
  const notify = db.doc('notifications/friend_request_received_' + requestId);
  const audit = () => db.collection('friendship_audit').where('requestId', '==', requestId).get();
  const revisions = async () => [
    (await db.doc('users/' + a).get()).get('pendingFriendRequestsOutboundRevision'),
    (await db.doc('users/' + b).get()).get('pendingFriendRequestsInboundRevision'),
  ];
  return { a, b, req, notify, audit, revisions };
}

test('concurrent and sequential replays commit one request, audit and revision pair', async () => {
  const f = await fixture();
  const id = command();
  const [first, second] = await Promise.all([
    executeSendFriendRequest(f.a, f.b, 'hello', id),
    executeSendFriendRequest(f.a, f.b, 'hello', id),
  ]);
  assert.deepEqual(first, second);
  const notificationBefore = await f.notify.get();
  const requestBefore = await f.req.get();
  assert.deepEqual(await executeSendFriendRequest(f.a, f.b, 'hello', id), first);
  assert.equal((await f.audit()).size, 1);
  assert.deepEqual(await f.revisions(), [1, 1]);
  assert.equal((await f.req.get()).get('incarnationId'), first.incarnationId);
  assert.ok((await f.req.get()).updateTime?.isEqual(requestBefore.updateTime!));
  assert.ok((await f.notify.get()).updateTime?.isEqual(notificationBefore.updateTime!));
});

test('discarded acknowledgement and later cycle do not permit replay to overwrite new request', async () => {
  const f = await fixture();
  const firstId = command();
  // Deliberately ignore the first acknowledgement.
  await executeSendFriendRequest(f.a, f.b, null, firstId);
  const original = (await f.req.get()).get('incarnationId');
  await f.req.update({ status: 'declined' });
  const next = await executeSendFriendRequest(f.a, f.b, null, command());
  assert.notEqual(next.incarnationId, original);
  const historical = await executeSendFriendRequest(f.a, f.b, null, firstId);
  assert.equal(historical.incarnationId, original);
  assert.equal((await f.req.get()).get('incarnationId'), next.incarnationId);
  assert.equal((await f.audit()).size, 2);
  assert.deepEqual(await f.revisions(), [2, 2]);
});

test('same intent identifier with changed normalized payload is rejected without side effects', async () => {
  const f = await fixture();
  const id = command();
  const first = await executeSendFriendRequest(f.a, f.b, 'hello   world', id);
  assert.deepEqual(await executeSendFriendRequest(f.a, f.b, 'hello world', id), first);
  await assert.rejects(executeSendFriendRequest(f.a, f.b, 'different', id), { code: 'failed-precondition' });
  assert.equal((await f.audit()).size, 1);
  assert.deepEqual(await f.revisions(), [1, 1]);
});

test('expired identifiers and revoked access cannot replay or create mutations', async () => {
  const f = await fixture();
  await assert.rejects(
    executeSendFriendRequest(f.a, f.b, null, command(Date.now() - 25 * 60 * 60 * 1000)),
    { code: 'invalid-argument' }
  );
  assert.equal((await f.req.get()).exists, false);
  const id = command();
  await executeSendFriendRequest(f.a, f.b, null, id);
  await db.doc('users/' + f.a).update({ interactionBlocked: true });
  await assert.rejects(executeSendFriendRequest(f.a, f.b, null, id), { code: 'permission-denied' });
  assert.equal((await f.audit()).size, 1);
  assert.deepEqual(await f.revisions(), [1, 1]);
});

test('legacy send retains duplicate rejection and creates distinct incarnation after terminal state', async () => {
  const f = await fixture();
  const first = await executeSendFriendRequest(f.a, f.b, null);
  await assert.rejects(executeSendFriendRequest(f.a, f.b, null), { code: 'already-exists' });
  await f.req.update({ status: 'canceled' });
  const next = await executeSendFriendRequest(f.a, f.b, null);
  assert.notEqual(next.incarnationId, first.incarnationId);
  assert.equal((await f.audit()).size, 2);
});
