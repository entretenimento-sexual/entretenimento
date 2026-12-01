import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { db, Timestamp } from '../../firebaseApp';
import { FUNCTIONS_REGION } from '../../config/functions-region';
import { assertInteractionAccessInTransaction } from '../../account_lifecycle/interaction-access.policy';
import { assertCallableAppCheck } from '../../shared/security/callable-app-check';
import { consumeBackendRateLimitQuota } from '../../shared/security/backend-rate-limit.service';
import { assertNoActiveBilateralBlockInTransaction } from './bilateral-block-access.policy';
import { resolveFriendshipCommandMode } from './friendship-command-admission';
import { digest, friendshipReceiptParticipantKey, normalizeFriendRequestIncarnation,
  validateReceiptQueryCommandId, isFriendshipCommandRetired } from './friendship-command-receipt';

type ReceiptStatus = 'pending' | 'accepted' | 'declined' | 'canceled';
interface ReceiptQuery {
  commandId?: unknown;
  requestId?: unknown;
  status?: unknown;
  incarnationId?: unknown;
  review?: unknown;
}
interface Receipt {
  requestId: string;
  incarnationId: string;
  status: ReceiptStatus;
}

function validUid(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

function validateReceiptQuery(actorUid: string, query: ReceiptQuery): {
  commandId: string;
  requestId: string;
  status: ReceiptStatus;
  incarnationId: unknown;
} {
  if (!validUid(actorUid)) throw new HttpsError('unauthenticated', 'Usuário não autenticado.');
  const { commandId, requestId, status, incarnationId } = query ?? {};
  if (typeof commandId !== 'string' || typeof requestId !== 'string' ||
      !/^[A-Za-z0-9_-]{1,257}$/.test(requestId) ||
      (status !== 'pending' && status !== 'accepted' && status !== 'declined' && status !== 'canceled') ||
      (status === 'pending' ? incarnationId !== undefined : !normalizeFriendRequestIncarnation(incarnationId))) {
    throw new HttpsError('invalid-argument', 'Consulta de comando inválida.');
  }
  return { commandId, requestId, status, incarnationId };
}

export async function readFriendshipCommandReceipt(
  actorUid: string, query: ReceiptQuery
): Promise<{ receipt: Receipt | null }> {
  const { commandId, requestId, status, incarnationId } = validateReceiptQuery(actorUid, query);
  validateReceiptQueryCommandId(commandId);
  return db.runTransaction(async transaction => {
    validateReceiptQueryCommandId(commandId);
    await assertInteractionAccessInTransaction(transaction, actorUid);
    const receipt = await transaction.get(
      db.collection('friendship_command_receipts').doc(digest([actorUid, commandId]))
    );
    const recordedIncarnation = normalizeFriendRequestIncarnation(receipt.get('incarnationId'));
    const expiresAt = receipt.get('expiresAt');
    if (!receipt.exists || !(expiresAt instanceof Timestamp) || expiresAt.toMillis() <= Date.now() ||
        receipt.get('requestId') !== requestId ||
        receipt.get('status') !== status || !recordedIncarnation ||
        (incarnationId !== undefined && recordedIncarnation !== incarnationId)) {
      // Absence is never proof that a mutation did not commit.
      return { receipt: null };
    }
    const request = await transaction.get(db.collection('friendRequests').doc(requestId));
    const requester = request.get('requesterUid');
    const target = request.get('targetUid');
    if (!request.exists || !validUid(requester) || !validUid(target) ||
        ((status === 'pending' || status === 'canceled') ? requester !== actorUid : target !== actorUid) ||
        receipt.get('requesterKey') !== friendshipReceiptParticipantKey(requester) ||
        receipt.get('targetKey') !== friendshipReceiptParticipantKey(target)) {
      return { receipt: null };
    }
    const counterpart = requester === actorUid ? target : requester;
    await assertInteractionAccessInTransaction(transaction, counterpart);
    await assertNoActiveBilateralBlockInTransaction(transaction, actorUid, counterpart);
    // Historical receipt only: no assertion of the current request status.
    return { receipt: { requestId, incarnationId: recordedIncarnation, status } };
  });
}

// A retirement is not a receipt, not a rollback assertion and not a mutation.
// Before the hard horizon only a still-authorized canonical terminal fence
// can prove that the original terminal command cannot change this instance.
export async function reviewFriendshipCommandResolution(
  actorUid: string, query: ReceiptQuery
): Promise<{ retired: boolean }> {
  const { commandId, requestId, status, incarnationId } = validateReceiptQuery(actorUid, query);
  return db.runTransaction(async transaction => {
    await assertInteractionAccessInTransaction(transaction, actorUid);
    if (isFriendshipCommandRetired(commandId)) return { retired: true };
    if (status === 'pending') return { retired: false };
    const request = await transaction.get(db.collection('friendRequests').doc(requestId));
    const requester = request.get('requesterUid');
    const target = request.get('targetUid');
    if (!request.exists || !validUid(requester) || !validUid(target) ||
        (status === 'canceled' ? requester !== actorUid : target !== actorUid)) {
      return { retired: false };
    }
    const counterpart = requester === actorUid ? target : requester;
    await assertInteractionAccessInTransaction(transaction, counterpart);
    await assertNoActiveBilateralBlockInTransaction(transaction, actorUid, counterpart);
    const current = normalizeFriendRequestIncarnation(request.get('incarnationId'));
    const currentStatus = request.get('status');
    return { retired: current !== null && (current !== incarnationId ||
      ['accepted', 'declined', 'canceled'].includes(currentStatus)) };
  });
}

export const getFriendshipCommandReceipt = onCall<ReceiptQuery>(
  { region: FUNCTIONS_REGION, invoker: 'public' },
  async request => {
    const actor = request.auth?.uid;
    if (!validUid(actor)) throw new HttpsError('unauthenticated', 'Usuário não autenticado.');
    if (request.auth?.token?.email_verified !== true) {
      throw new HttpsError('failed-precondition', 'Verifique seu e-mail antes de consultar solicitações.');
    }
    if (resolveFriendshipCommandMode(process.env.FRIENDSHIP_COMMAND_MODE,
      process.env.FRIENDSHIP_COMMAND_LEGACY_DRAINED_AT_MS) !== 'v2') {
      throw new HttpsError('failed-precondition', 'Consulta de comando indisponível.');
    }
    assertCallableAppCheck(request.app);
    await consumeBackendRateLimitQuota({
      action: 'friendship-command-receipt-read', subject: actor,
      config: { burstWindowMs: 60_000, burstMax: 10, sustainedWindowMs: 600_000, sustainedMax: 60 },
      message: 'Muitas consultas de comprovante em pouco tempo.',
    });
    if (request.data?.review === true) return reviewFriendshipCommandResolution(actor, request.data);
    if (request.data?.review !== undefined) {
      throw new HttpsError('invalid-argument', 'Consulta de comando inválida.');
    }
    return readFriendshipCommandReceipt(actor, request.data);
  }
);
