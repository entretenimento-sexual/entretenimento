import { createHash } from 'node:crypto';
import type { Transaction } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { db, FieldValue, Timestamp } from '../../firebaseApp';
import { consumeBackendRateLimitQuotaInTransaction } from '../../shared/security/backend-rate-limit.service';

const COMMAND_WINDOW_MS = 24 * 60 * 60 * 1000;
const COMMAND_CLOCK_SKEW_MS = 60 * 1000;
const RECEIPT_CLEANUP_GRACE_MS = 60 * 60 * 1000;

// Shared across all new command mutations; replays never consume mutation quota.
const FRIENDSHIP_COMMAND_MUTATION_LIMIT = Object.freeze({
  burstWindowMs: 60_000,
  burstMax: 10,
  sustainedWindowMs: 10 * 60_000,
  sustainedMax: 60,
});

export function consumeFriendshipCommandMutationQuota(transaction: Transaction, actorUid: string): Promise<void> {
  return consumeBackendRateLimitQuotaInTransaction(transaction, {
    action: 'friendship-command-mutation',
    subject: actorUid,
    config: FRIENDSHIP_COMMAND_MUTATION_LIMIT,
    message: 'Muitas alterações de solicitações em pouco tempo.',
  });
}

// Server-clock retirement is deliberately later than mutation admission.
// The existing one-hour grace also exceeds Firestore's bounded transaction
// lifetime. Never retire on the client clock or on receipt absence alone.
export function isFriendshipCommandRetired(commandId: string): boolean {
  const match = /^(\d{13}):([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/.exec(commandId);
  const issuedAt = match ? Number(match[1]) : NaN;
  const now = Date.now();
  if (!Number.isSafeInteger(issuedAt) || issuedAt > now + COMMAND_CLOCK_SKEW_MS) {
    throw new HttpsError('invalid-argument', 'Identificador de comando inválido.');
  }
  return issuedAt <= now - COMMAND_WINDOW_MS - RECEIPT_CLEANUP_GRACE_MS;
}

function validateCommandIdWithinWindow(commandId: string, windowMs: number): void {
  const match = /^(\d{13}):([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/.exec(commandId);
  const now = Date.now();
  const issuedAt = match ? Number(match[1]) : NaN;
  if (!Number.isSafeInteger(issuedAt) || issuedAt > now + COMMAND_CLOCK_SKEW_MS ||
      issuedAt <= now - windowMs) {
    throw new HttpsError('invalid-argument', 'Identificador de comando inválido ou expirado.');
  }
}

export function validateCommandId(commandId: string): void {
  validateCommandIdWithinWindow(commandId, COMMAND_WINDOW_MS);
}

// Read-only verification can outlive mutation admission, but never retention.
export function validateReceiptQueryCommandId(commandId: string): void {
  validateCommandIdWithinWindow(commandId, COMMAND_WINDOW_MS + RECEIPT_CLEANUP_GRACE_MS);
}

export function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

// Pseudonymous indexed keys for the existing account purge domain.
export function friendshipReceiptParticipantKey(uid: string): string {
  return digest(['friendship-receipt-participant', uid]);
}

export function friendshipReceiptRetentionFields(commandId: string, requesterUid: string, targetUid: string) {
  validateCommandId(commandId);
  const issuedAt = Number(commandId.slice(0, 13));
  return {
    requesterKey: friendshipReceiptParticipantKey(requesterUid),
    targetKey: friendshipReceiptParticipantKey(targetUid),
    expiresAt: Timestamp.fromMillis(issuedAt + COMMAND_WINDOW_MS + RECEIPT_CLEANUP_GRACE_MS),
  };
}

const INCARNATION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function normalizeFriendRequestIncarnation(value: unknown): string | null {
  return typeof value === 'string' && INCARNATION_ID_PATTERN.test(value)
    ? value : null;
}

export interface TerminalFriendRequestCommand {
  commandId: string;
  incarnationId: string;
}

type TerminalStatus = 'accepted' | 'declined' | 'canceled';

export async function prepareTerminalFriendRequestCommand(
  transaction: Transaction,
  actorUid: string,
  requestId: string,
  command: TerminalFriendRequestCommand,
  operation: string,
  outcome: TerminalStatus,
  currentIncarnation: unknown,
  currentStatus: string,
  requesterUid: string,
  targetUid: string
) {
  validateCommandId(command.commandId);
  if (normalizeFriendRequestIncarnation(command.incarnationId) === null) {
    throw new HttpsError('invalid-argument', 'Identidade da solicitação inválida.');
  }
  const receiptRef = db.collection('friendship_command_receipts').doc(digest([actorUid, command.commandId]));
  const binding = digest([operation, requestId, command.incarnationId]);
  const receipt = await transaction.get(receiptRef);
  if (receipt.exists) {
    if (receipt.get('binding') !== binding || receipt.get('requestId') !== requestId ||
        receipt.get('incarnationId') !== command.incarnationId || receipt.get('status') !== outcome) {
      throw new HttpsError('failed-precondition', 'Comando incompatível.');
    }
    return { replay: true, record: () => undefined };
  }
  if (currentIncarnation !== command.incarnationId || currentStatus !== 'pending') {
    throw new HttpsError('failed-precondition', 'Esta instância da solicitação não está pendente.');
  }
  await consumeFriendshipCommandMutationQuota(transaction, actorUid);
  return {
    replay: false,
    record: () => {
      transaction.create(receiptRef, {
        binding,
        requestId,
        incarnationId: command.incarnationId,
        status: outcome,
        createdAt: FieldValue.serverTimestamp(),
        ...friendshipReceiptRetentionFields(command.commandId, requesterUid, targetUid),
      });
    },
  };
}
