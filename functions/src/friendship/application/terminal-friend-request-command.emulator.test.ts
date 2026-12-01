import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { db, Timestamp } from '../../firebaseApp';
import {
  TERMS_ACCEPTANCE_VERSION, TERMS_DOCUMENT_VERSION, PRIVACY_NOTICE_VERSION,
} from '../../compliance/platform-legal.constants';
import { executeSendFriendRequest } from './send-friend-request.handler';
import { admitFriendshipCommand, FRIENDSHIP_COMMAND_DRAIN_MS } from './friendship-command-admission';
import { digest, friendshipReceiptParticipantKey } from './friendship-command-receipt';
import { FirestoreAccountDataDeletionAdapter } from '../../account_lifecycle/account-data-deletion.firestore';
import { executeAcceptFriendRequest } from './accept-friend-request.handler';
import {
  readFriendshipCommandReceipt, reviewFriendshipCommandResolution,
} from './get-friendship-command-receipt.handler';
import { executeDeclineFriendRequest } from './decline-friend-request.handler';
import { executeCancelFriendRequest } from './cancel-friend-request.handler';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.equal(process.env.GCLOUD_PROJECT, 'demo-entretenimento-public-media-access');
assert.match(String(host ?? ''), /^127\.0\.0\.1:\d{2,5}$/);
assert.equal(host, process.env.MEDIA_ACCESS_EXPECTED_EMULATOR_HOST);
assert.notEqual(host, '127.0.0.1:8080');
assert.equal(process.env.GOOGLE_APPLICATION_CREDENTIALS, '');
after(async () => { await db.terminate(); });

const command = (incarnationId: string) => ({ commandId: `${Date.now()}:${randomUUID()}`, incarnationId });
async function fixture() {
  const suffix = randomUUID();
  const a = 'terminal-a-' + suffix;
  const b = 'terminal-b-' + suffix;
  const account = (uid: string) => ({
    uid, accountStatus: 'active', profileCompleted: true, loginAllowed: true,
    acceptedTerms: {
      accepted: true, acknowledgedPrivacyNotice: true,
      version: TERMS_ACCEPTANCE_VERSION, termsDocumentVersion: TERMS_DOCUMENT_VERSION,
      privacyNoticeVersion: PRIVACY_NOTICE_VERSION,
    },
  });
  await Promise.all([db.doc('users/' + a).set(account(a)), db.doc('users/' + b).set(account(b))]);
  const { requestId, incarnationId } = await executeSendFriendRequest(a, b, null);
  const req = db.doc('friendRequests/' + requestId);
  const audit = () => db.collection('friendship_audit').where('requestId', '==', requestId).get();
  const edges = async () => Promise.all([
    db.doc(`users/${a}/friends/${b}`).get(), db.doc(`users/${b}/friends/${a}`).get(),
  ]);
  const revisions = async () => [
    (await db.doc('users/' + a).get()).get('pendingFriendRequestsOutboundRevision'),
    (await db.doc('users/' + b).get()).get('pendingFriendRequestsInboundRevision'),
  ];
  return { a, b, requestId, incarnationId, req, audit, edges, revisions };
}

for (const status of ['accepted', 'declined', 'canceled'] as const) {
  test(status + ' concurrent and repeated command commits exactly once', async () => {
    const f = await fixture();
    const cmd = command(f.incarnationId);
    const execute = status === 'accepted' ? executeAcceptFriendRequest :
      status === 'declined' ? executeDeclineFriendRequest : executeCancelFriendRequest;
    const actor = status === 'canceled' ? f.a : f.b;
    const [first, second] = await Promise.all([
      execute(actor, f.requestId, cmd), execute(actor, f.requestId, cmd),
    ]);
    assert.deepEqual(first, second);
    const before = await f.req.get();
    assert.deepEqual(await execute(actor, f.requestId, cmd), first);
    assert.equal(first.incarnationId, f.incarnationId);
    assert.equal((await f.req.get()).get('status'), status);
    assert.ok((await f.req.get()).updateTime?.isEqual(before.updateTime!));
    assert.equal((await f.audit()).size, 2);
    assert.deepEqual(await f.revisions(), [2, 2]);
    assert.deepEqual((await f.edges()).map(x => x.exists), [status === 'accepted', status === 'accepted']);
  });
}

test('competing terminal operations commit one outcome and one audit', async () => {
  const f = await fixture();
  const outcomes = await Promise.allSettled([
    executeAcceptFriendRequest(f.b, f.requestId, command(f.incarnationId)),
    executeDeclineFriendRequest(f.b, f.requestId, command(f.incarnationId)),
    executeCancelFriendRequest(f.a, f.requestId, command(f.incarnationId)),
  ]);
  assert.equal(outcomes.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal((await f.audit()).size, 2);
  assert.deepEqual(await f.revisions(), [2, 2]);
  const accepted = (await f.req.get()).get('status') === 'accepted';
  assert.deepEqual((await f.edges()).map(x => x.exists), [accepted, accepted]);
});

test('old acknowledged and unacknowledged commands cannot modify a replacement cycle', async () => {
  const f = await fixture();
  const old = command(f.incarnationId);
  const historic = await executeDeclineFriendRequest(f.b, f.requestId, old);
  const next = await executeSendFriendRequest(f.a, f.b, null);
  assert.deepEqual(await executeDeclineFriendRequest(f.b, f.requestId, old), historic);
  await assert.rejects(
    executeAcceptFriendRequest(f.b, f.requestId, command(f.incarnationId)),
    { code: 'failed-precondition' }
  );
  await assert.rejects(
    executeAcceptFriendRequest(f.b, f.requestId, { ...old, incarnationId: next.incarnationId }),
    { code: 'failed-precondition' }
  );
  assert.equal((await f.req.get()).get('status'), 'pending');
  assert.equal((await f.req.get()).get('incarnationId'), next.incarnationId);
  assert.equal((await f.audit()).size, 3);
});

test('wrong participant and revoked actor cannot replay; no counterpart recreation', async () => {
  const f = await fixture();
  const cmd = command(f.incarnationId);
  await assert.rejects(executeDeclineFriendRequest(f.a, f.requestId, cmd), { code: 'permission-denied' });
  await db.doc('users/' + f.a).delete();
  const first = await executeDeclineFriendRequest(f.b, f.requestId, cmd);
  assert.deepEqual(await executeDeclineFriendRequest(f.b, f.requestId, cmd), first);
  assert.equal((await db.doc('users/' + f.a).get()).exists, false);
  await db.doc('users/' + f.b).update({ interactionBlocked: true });
  await assert.rejects(executeDeclineFriendRequest(f.b, f.requestId, cmd), { code: 'failed-precondition' });
  assert.equal((await f.audit()).size, 2);
});

test('legacy requests remain usable only through existing compatibility path', async () => {
  const f = await fixture();
  await f.req.update({ incarnationId: null });
  await assert.rejects(
    executeCancelFriendRequest(f.a, f.requestId, command(f.incarnationId)),
    { code: 'failed-precondition' }
  );
  const result = await executeCancelFriendRequest(f.a, f.requestId);
  assert.equal(result.status, 'canceled');
  assert.equal(result.incarnationId, undefined);
  assert.equal((await f.audit()).size, 2);
});

test('receipt TTL extends beyond replay deadline and purge drains both participant directions', async () => {
  const f = await fixture();
  const unrelated = await fixture();
  const now = Date.now();
  const cmd = { commandId: `${now}:${randomUUID()}`, incarnationId: f.incarnationId };
  await executeDeclineFriendRequest(f.b, f.requestId, cmd);
  await executeCancelFriendRequest(unrelated.a, unrelated.requestId, command(unrelated.incarnationId));
  const receipts = db.collection('friendship_command_receipts');
  const owned = receipts.where('targetKey', '==', friendshipReceiptParticipantKey(f.b));
  const receipt = (await owned.get()).docs[0]!;
  assert.ok(receipt.get('expiresAt').toMillis() > now + 24 * 60 * 60 * 1000);
  assert.equal(receipt.get('requesterKey'), friendshipReceiptParticipantKey(f.a));
  const adapter = new FirestoreAccountDataDeletionAdapter();
  // A one-document page must drain the request before the receipt.
  assert.equal(await adapter.deleteFriendRequestsPage(f.b, 'target', 1), 1);
  assert.equal((await f.req.get()).exists, false);
  assert.equal((await owned.get()).size, 1);
  assert.equal(await adapter.deleteFriendRequestsPage(f.b, 'target', 1), 1);
  assert.equal(await adapter.deleteFriendRequestsPage(f.b, 'target', 1), 0);
  assert.equal((await owned.get()).size, 0);
  await assert.rejects(executeDeclineFriendRequest(f.b, f.requestId, cmd), { code: 'not-found' });
  const key = friendshipReceiptParticipantKey(unrelated.a);
  assert.equal((await receipts.where('requesterKey', '==', key).get()).size, 1);
  assert.equal(await adapter.deleteFriendRequestsPage(unrelated.a, 'requester', 10), 2);
  assert.equal((await receipts.where('requesterKey', '==', key).get()).size, 0);
  assert.equal(await adapter.deleteFriendRequestsPage(unrelated.a, 'requester', 10), 0);
});

test('fresh send and cancel share atomic quota while historical replay stays read-only', async () => {
  const f = await fixture();
  const hash = createHash('sha256').update('friendship-command-mutation:' + f.a).digest('hex');
  const quota = db.doc('backend_rate_limits/backend-rate-limit__' + hash);
  // Preseed eight admitted mutations to avoid timing-dependent multi-cycle tests.
  const now = Date.now();
  await quota.set({
    burstWindowStartedAt: now, burstCount: 8,
    sustainedWindowStartedAt: now, sustainedCount: 8,
  });
  const cancel = command(f.incarnationId);
  const canceled = await executeCancelFriendRequest(f.a, f.requestId, cancel);
  const sendId = `${Date.now()}:${randomUUID()}`;
  const sent = await executeSendFriendRequest(f.a, f.b, null, sendId);
  assert.equal((await quota.get()).get('burstCount'), 10);
  const before = await f.req.get();
  const revisionBefore = await f.revisions();
  const auditBefore = (await f.audit()).size;
  await assert.rejects(
    executeCancelFriendRequest(f.a, f.requestId, command(sent.incarnationId)),
    { code: 'resource-exhausted' }
  );
  assert.deepEqual(await executeCancelFriendRequest(f.a, f.requestId, cancel), canceled);
  assert.deepEqual(await executeSendFriendRequest(f.a, f.b, null, sendId), sent);
  assert.equal((await quota.get()).get('burstCount'), 10);
  assert.ok((await f.req.get()).updateTime?.isEqual(before.updateTime!));
  assert.deepEqual(await f.revisions(), revisionBefore);
  assert.equal((await f.audit()).size, auditBefore);
  // Counterpart has its own quota and is not blocked by the sender's limit.
  const declined = await executeDeclineFriendRequest(f.b, f.requestId, command(sent.incarnationId));
  assert.equal(declined.status, 'declined');
  await assert.rejects(
    executeSendFriendRequest(f.a, f.b, null, `${Date.now()}:${randomUUID()}`),
    { code: 'resource-exhausted' }
  );
  assert.equal((await f.req.get()).get('status'), 'declined');
});

test('versioned ingress charges invalid attempts and replays independently from mutations', async () => {
  const f = await fixture();
  const hash = createHash('sha256').update('friendship-command-attempt:' + f.a).digest('hex');
  const quota = db.doc('backend_rate_limits/backend-rate-limit__' + hash);
  const now = Date.now();
  const drained = String(now - FRIENDSHIP_COMMAND_DRAIN_MS);
  await quota.set({
    burstWindowStartedAt: now, burstCount: 28,
    sustainedWindowStartedAt: now, sustainedCount: 28,
  });
  const cmd = { commandVersion: 2, requestId: f.requestId, ...command(f.incarnationId) };
  await assert.rejects(admitFriendshipCommand(f.a, {}, 'cancel', {}, 'v2', drained),
    { code: 'failed-precondition' });
  assert.equal((await quota.get()).get('burstCount'), 29);
  assert.equal((await admitFriendshipCommand(f.a, cmd, 'cancel', {}, 'v2', drained)).version, 2);
  assert.equal((await quota.get()).get('burstCount'), 30);
  await assert.rejects(admitFriendshipCommand(f.a, cmd, 'cancel', {}, 'v2', drained),
    { code: 'resource-exhausted' });
  assert.equal((await f.req.get()).get('status'), 'pending');
  assert.equal((await f.audit()).size, 1);
  const hashMutation = createHash('sha256').update('friendship-command-mutation:' + f.a).digest('hex');
  assert.equal((await db.doc('backend_rate_limits/backend-rate-limit__' + hashMutation).get()).exists, false);
});

test('read-only receipt verifies historical settlement without modifying replacement cycle', async () => {
  const f = await fixture();
  const cmd = command(f.incarnationId);
  const query = { ...cmd, requestId: f.requestId, status: 'declined' };
  assert.deepEqual(await readFriendshipCommandReceipt(f.b, query), { receipt: null });
  await executeDeclineFriendRequest(f.b, f.requestId, cmd);
  const next = await executeSendFriendRequest(f.a, f.b, null);
  const before = await f.req.get();
  const audit = (await f.audit()).size;
  const revisions = await f.revisions();
  assert.deepEqual(await readFriendshipCommandReceipt(f.b, query), {
    receipt: { requestId: f.requestId, incarnationId: f.incarnationId, status: 'declined' },
  });
  assert.deepEqual(await readFriendshipCommandReceipt(f.a, query), { receipt: null });
  assert.deepEqual(await readFriendshipCommandReceipt(f.b, {
    ...query, incarnationId: next.incarnationId,
  }), { receipt: null });
  assert.deepEqual(await readFriendshipCommandReceipt(f.b, { ...query, status: 'accepted' }), { receipt: null });
  assert.ok((await f.req.get()).updateTime?.isEqual(before.updateTime!));
  assert.equal((await f.audit()).size, audit);
  assert.deepEqual(await f.revisions(), revisions);
  await db.doc('users/' + f.b).update({ interactionBlocked: true });
  await assert.rejects(readFriendshipCommandReceipt(f.b, query), { code: 'failed-precondition' });
});

test('receipt query returns own historical send identity only, not current pending status', async () => {
  const f = await fixture();
  await executeCancelFriendRequest(f.a, f.requestId);
  const commandId = `${Date.now()}:${randomUUID()}`;
  const sent = await executeSendFriendRequest(f.a, f.b, null, commandId);
  await executeDeclineFriendRequest(f.b, f.requestId);
  const query = { commandId, requestId: f.requestId, status: 'pending' };
  assert.deepEqual(await readFriendshipCommandReceipt(f.a, query), { receipt: sent });
  assert.deepEqual(await readFriendshipCommandReceipt(f.b, query), { receipt: null });
  assert.equal((await f.req.get()).get('status'), 'declined');
});

test('receipt-only grace cannot reopen expired mutation admission or bypass physical retention', async () => {
  const f = await fixture();
  const cmd = command(f.incarnationId);
  await executeDeclineFriendRequest(f.b, f.requestId, cmd);
  const receipts = db.collection('friendship_command_receipts');
  const original = await receipts.doc(digest([f.b, cmd.commandId])).get();
  const hour = 60 * 60 * 1000;
  const issuedAt = Date.now() - 24.5 * hour;
  const agedCommandId = `${issuedAt}:${randomUUID()}`;
  const aged = receipts.doc(digest([f.b, agedCommandId]));
  await aged.set({ ...original.data(), expiresAt: Timestamp.fromMillis(issuedAt + 25 * hour) });
  const query = { commandId: agedCommandId, requestId: f.requestId, status: 'declined',
    incarnationId: f.incarnationId };
  const before = await f.req.get();
  const audit = (await f.audit()).size;
  const revisions = await f.revisions();
  assert.deepEqual(await readFriendshipCommandReceipt(f.b, query), {
    receipt: { requestId: f.requestId, incarnationId: f.incarnationId, status: 'declined' },
  });
  await assert.rejects(executeDeclineFriendRequest(f.b, f.requestId, {
    commandId: agedCommandId, incarnationId: f.incarnationId,
  }), { code: 'invalid-argument' });
  assert.deepEqual(await readFriendshipCommandReceipt(f.a, query), { receipt: null });
  await aged.update({ expiresAt: Timestamp.fromMillis(Date.now() - 1000) });
  assert.deepEqual(await readFriendshipCommandReceipt(f.b, query), { receipt: null });
  await aged.delete();
  assert.deepEqual(await readFriendshipCommandReceipt(f.b, query), { receipt: null });
  await assert.rejects(readFriendshipCommandReceipt(f.b, {
    ...query, commandId: `${Date.now() - 26 * hour}:${randomUUID()}`,
  }), { code: 'invalid-argument' });
  assert.ok((await f.req.get()).updateTime?.isEqual(before.updateTime!));
  assert.equal((await f.audit()).size, audit);
  assert.deepEqual(await f.revisions(), revisions);
});

test('retirement requires a canonical fence or server horizon, never receipt absence', async () => {
  const f = await fixture();
  const cmd = command(f.incarnationId);
  const query = { ...cmd, requestId: f.requestId, status: 'declined' };
  assert.deepEqual(await readFriendshipCommandReceipt(f.b, query), { receipt: null });
  assert.deepEqual(await reviewFriendshipCommandResolution(f.b, query), { retired: false });
  assert.deepEqual(await reviewFriendshipCommandResolution(f.a, query), { retired: false });
  await executeCancelFriendRequest(f.a, f.requestId);
  const before = await f.req.get();
  const revisions = await f.revisions();
  const audits = (await f.audit()).size;
  assert.deepEqual(await reviewFriendshipCommandResolution(f.b, query), { retired: true });
  assert.deepEqual(await readFriendshipCommandReceipt(f.b, query), { receipt: null });
  const sendQuery = { commandId: cmd.commandId, requestId: f.requestId, status: 'pending' };
  assert.deepEqual(await reviewFriendshipCommandResolution(f.a, sendQuery), { retired: false });
  const aged = { ...sendQuery, commandId: `${Date.now() - 26 * 60 * 60 * 1000}:${randomUUID()}` };
  assert.deepEqual(await reviewFriendshipCommandResolution(f.a, aged), { retired: true });
  await assert.rejects(executeSendFriendRequest(f.a, f.b, null, aged.commandId), { code: 'invalid-argument' });
  await assert.rejects(reviewFriendshipCommandResolution(f.b, { ...query, commandId: 'bad' }),
    { code: 'invalid-argument' });
  assert.ok((await f.req.get()).updateTime?.isEqual(before.updateTime!));
  assert.equal((await f.audit()).size, audits);
  assert.deepEqual(await f.revisions(), revisions);
});
