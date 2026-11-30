// functions/src/friendship/application/send-friend-request.handler.ts
// -----------------------------------------------------------------------------
// SEND FRIEND REQUEST HANDLER
// -----------------------------------------------------------------------------
// Cria uma solicitação de conexão/amizade de forma segura.
//
// Segurança:
// - actorUid vem exclusivamente de request.auth.uid;
// - o cliente informa somente targetUid e mensagem opcional;
// - valida e-mail verificado;
// - valida lifecycle básico dos dois perfis;
// - impede auto-solicitação;
// - impede duplicidade pendente;
// - impede solicitação quando já existe amizade;
// - respeita bloqueios bilaterais;
// - notificação social respeita preferências do destinatário.
// -----------------------------------------------------------------------------
import { randomUUID } from 'node:crypto';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import {
  assertPlatformAccountAccessData,
} from '../../account_lifecycle/interaction-access.policy';
import { db, FieldValue } from '../../firebaseApp';
import { FUNCTIONS_REGION } from '../../config/functions-region';
import { admitFriendshipCommand, type FriendshipCommandMetadata } from './friendship-command-admission';
import { stagePendingFriendRequestInvalidation } from './pending-friend-request-invalidation';
import { isBilateralBlockActive } from './bilateral-block-access.policy';
import {
  digest, validateCommandId, friendshipReceiptRetentionFields, consumeFriendshipCommandMutationQuota,
} from './friendship-command-receipt';

interface SendFriendRequestPayload extends FriendshipCommandMetadata {
  targetUid?: unknown;
  message?: unknown;
}

interface SendFriendRequestResponse {
  requestId: string;
  status: 'pending';
}

interface SendFriendRequestCommandResponse extends SendFriendRequestResponse {
  incarnationId: string;
}

interface FriendshipUserDoc {
  uid?: unknown;
  nickname?: unknown;
  profileCompleted?: unknown;
  accountStatus?: unknown;
  interactionBlocked?: unknown;
  accountLocked?: unknown;
  loginAllowed?: unknown;
}

interface FriendRequestDoc {
  requesterUid?: unknown;
  targetUid?: unknown;
  status?: unknown;
}

interface PreferencesDoc {
  notificationPreferences?: {
    connections?: unknown;
  };
}

function normalizeUid(value: unknown): string {
  return String(value ?? '').trim();
}

function buildRequestId(requesterUid: string, targetUid: string): string {
  return `${requesterUid}_${targetUid}`;
}

function buildFriendRequestNotificationId(requestId: string): string {
  return `friend_request_received_${requestId}`;
}

function displayNickname(user: FriendshipUserDoc | undefined): string {
  const nickname = String(user?.nickname ?? '').replace(/\s+/g, ' ').trim();
  return nickname ? nickname.slice(0, 40) : 'Alguém';
}

function allowsConnectionNotifications(preferences: PreferencesDoc | undefined): boolean {
  return preferences?.notificationPreferences?.connections !== false;
}

function normalizeMessage(value: unknown): string | null {
  const message = String(value ?? '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!message) {
    return null;
  }

  if (message.length > 200) {
    throw new HttpsError(
      'invalid-argument',
      'A mensagem da solicitação deve ter no máximo 200 caracteres.'
    );
  }

  return message;
}

function assertUserCanUseFriendship(
  user: FriendshipUserDoc | undefined,
  perspective: 'actor' | 'target'
): void {
  if (!user?.uid) {
    throw new HttpsError(
      perspective === 'actor' ? 'not-found' : 'failed-precondition',
      perspective === 'actor'
        ? 'Seu perfil não foi localizado.'
        : 'Este perfil não está disponível para conexão.'
    );
  }

  if (user.profileCompleted !== true) {
    throw new HttpsError(
      'failed-precondition',
      perspective === 'actor'
        ? 'Complete seu perfil antes de enviar conexões.'
        : 'Este perfil não está disponível para conexão.'
    );
  }

  const accountStatus = String(user.accountStatus ?? 'active')
    .trim()
    .toLowerCase();

  const unavailable =
    accountStatus !== 'active' ||
    user.interactionBlocked === true ||
    user.accountLocked === true ||
    user.loginAllowed === false;

  if (unavailable) {
    throw new HttpsError(
      'permission-denied',
      perspective === 'actor'
        ? 'Sua conta não está disponível para enviar conexões.'
        : 'Este perfil não está disponível para conexão.'
    );
  }
}

export const sendFriendRequest = onCall<SendFriendRequestPayload>(
  {
    region: FUNCTIONS_REGION,
    invoker: 'public',
  },
  async (request): Promise<SendFriendRequestResponse> => {
    const requesterUid = normalizeUid(request.auth?.uid);

    if (!requesterUid) {
      throw new HttpsError('unauthenticated', 'Usuário não autenticado.');
    }

    if (request.auth?.token?.email_verified !== true) {
      throw new HttpsError(
        'failed-precondition',
        'Verifique seu e-mail antes de enviar conexões.'
      );
    }

    const admission = await admitFriendshipCommand(requesterUid, request.data, 'send', request.app);
    const targetUid = normalizeUid(request.data?.targetUid);
    const message = normalizeMessage(request.data?.message);

    if (!targetUid) {
      throw new HttpsError('invalid-argument', 'Perfil de destino inválido.');
    }

    if (requesterUid === targetUid) {
      throw new HttpsError(
        'invalid-argument',
        'Você não pode enviar solicitação para si mesmo.'
      );
    }

    const outcome = await executeSendFriendRequest(
      requesterUid, targetUid, message, admission.version === 2 ? admission.commandId : undefined
    );
    if (admission.version === 2) return outcome;
    return { requestId: outcome.requestId, status: outcome.status };
  }
);

/**
 * Internal transaction entry point. The optional command contract is not yet
 * enabled by default: explicit admission cutover and migration certification
 * are required before activation.
 */
export async function executeSendFriendRequest(
  requesterUid: string,
  targetUid: string,
  rawMessage: string | null,
  commandId?: string
): Promise<SendFriendRequestCommandResponse> {
  const message = normalizeMessage(rawMessage);
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(requesterUid) ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(targetUid) || requesterUid === targetUid) {
    throw new HttpsError('invalid-argument', 'Identidade da solicitação inválida.');
  }
  if (commandId !== undefined) validateCommandId(commandId);
  const requestId = buildRequestId(requesterUid, targetUid);
  const incarnationId = randomUUID();
  const receiptRef = commandId === undefined ? null :
    db.collection('friendship_command_receipts').doc(digest([requesterUid, commandId]));
  const binding = digest(['send-friend-request', targetUid, message]);

  return db.runTransaction(async (transaction): Promise<SendFriendRequestCommandResponse> => {
    if (commandId !== undefined) validateCommandId(commandId);
    const receipt = receiptRef ? await transaction.get(receiptRef) : null;
    const requesterRef = db.collection('users').doc(requesterUid);
    const targetRef = db.collection('users').doc(targetUid);

    const requesterFriendRef = requesterRef.collection('friends').doc(targetUid);
    const targetFriendRef = targetRef.collection('friends').doc(requesterUid);

    const requesterBlockRef = requesterRef.collection('blocks').doc(targetUid);
    const targetBlockRef = targetRef.collection('blocks').doc(requesterUid);

    const requestRef = db.collection('friendRequests').doc(requestId);
    const reverseRequestRef = db
      .collection('friendRequests')
      .doc(buildRequestId(targetUid, requesterUid));
    const targetPreferencesRef = db.collection('preferences').doc(targetUid);
    const notificationRef = db
      .collection('notifications')
      .doc(buildFriendRequestNotificationId(requestId));

    const [
      requesterSnapshot,
      targetSnapshot,
      requesterFriendSnapshot,
      targetFriendSnapshot,
      requesterBlockSnapshot,
      targetBlockSnapshot,
      requestSnapshot,
      reverseRequestSnapshot,
      targetPreferencesSnapshot,
    ] = await Promise.all([
      transaction.get(requesterRef),
      transaction.get(targetRef),
      transaction.get(requesterFriendRef),
      transaction.get(targetFriendRef),
      transaction.get(requesterBlockRef),
      transaction.get(targetBlockRef),
      transaction.get(requestRef),
      transaction.get(reverseRequestRef),
      transaction.get(targetPreferencesRef),
    ]);

    const requester = requesterSnapshot.data() as FriendshipUserDoc | undefined;
    const target = targetSnapshot.data() as FriendshipUserDoc | undefined;
    const targetPreferences = targetPreferencesSnapshot.data() as PreferencesDoc | undefined;

    assertUserCanUseFriendship(requester, 'actor');
    assertUserCanUseFriendship(target, 'target');
    assertPlatformAccountAccessData(requester);
    assertPlatformAccountAccessData(target);

    if (
      isBilateralBlockActive({
        actorBlock: requesterBlockSnapshot.data(),
        targetBlock: targetBlockSnapshot.data(),
      })
    ) {
      throw new HttpsError(
        'permission-denied',
        'Não foi possível enviar esta conexão.'
      );
    }

    // Authorization is checked even on replay. A receipt is historical,
    // never proof of current friendship or permission.
    if (receipt?.exists) {
      if (receipt.get('binding') !== binding ||
            receipt.get('requestId') !== requestId ||
            receipt.get('status') !== 'pending' ||
            typeof receipt.get('incarnationId') !== 'string') {
        throw new HttpsError('failed-precondition', 'Comando incompatível.');
      }
      return { requestId, status: 'pending', incarnationId: receipt.get('incarnationId') as string };
    }

    if (requesterFriendSnapshot.exists || targetFriendSnapshot.exists) {
      throw new HttpsError('already-exists', 'Vocês já estão conectados.');
    }

    const existingRequest = requestSnapshot.data() as
        | FriendRequestDoc
        | undefined;

    if (requestSnapshot.exists && existingRequest?.status === 'pending') {
      throw new HttpsError(
        'already-exists',
        'Já existe uma solicitação pendente para este perfil.'
      );
    }

    const reverseRequest = reverseRequestSnapshot.data() as
        | FriendRequestDoc
        | undefined;

    if (
      reverseRequestSnapshot.exists &&
        reverseRequest?.status === 'pending'
    ) {
      throw new HttpsError(
        'failed-precondition',
        'Este perfil já enviou uma solicitação para você. Revise suas solicitações recebidas.'
      );
    }

    if (commandId !== undefined) {
      await consumeFriendshipCommandMutationQuota(transaction, requesterUid);
    }

    const now = FieldValue.serverTimestamp();
    stagePendingFriendRequestInvalidation(transaction, requesterSnapshot, targetSnapshot);
    const requesterNickname = displayNickname(requester);

    transaction.set(requestRef, {
      requesterUid,
      targetUid,
      message,
      incarnationId,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
      policyVersion: 1,
      source: 'callable',
    });

    if (allowsConnectionNotifications(targetPreferences)) {
      transaction.set(notificationRef, {
        userId: targetUid,
        type: 'social',
        title: 'Nova solicitação de conexão',
        body: `${requesterNickname} quer se conectar com você.`,
        route: '/friends/requests',
        requestId,
        actorUid: requesterUid,
        readAt: null,
        createdAt: now,
        updatedAt: now,
      }, { merge: true });
    }

    transaction.set(db.collection('friendship_audit').doc(), {
      action: 'send-friend-request',
      requesterUid,
      targetUid,
      requestId,
      incarnationId,
      notificationSuppressed: !allowsConnectionNotifications(targetPreferences),
      createdAt: now,
      source: 'callable',
    });
    if (receiptRef && commandId !== undefined) {
      transaction.create(receiptRef, {
        binding, requestId, incarnationId, status: 'pending', createdAt: now,
        ...friendshipReceiptRetentionFields(commandId, requesterUid, targetUid),
      });
    }
    return { requestId, status: 'pending', incarnationId };
  });
}
