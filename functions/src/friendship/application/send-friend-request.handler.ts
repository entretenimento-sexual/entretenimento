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
import { createHash, randomUUID } from 'node:crypto';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import {
  assertPlatformAccountAccessData,
} from '../../account_lifecycle/interaction-access.policy';
import { db, FieldValue } from '../../firebaseApp';
import { FUNCTIONS_REGION } from '../../config/functions-region';
import { stagePendingFriendRequestInvalidation } from './pending-friend-request-invalidation';
import { isBilateralBlockActive } from './bilateral-block-access.policy';

interface SendFriendRequestPayload {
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

const COMMAND_WINDOW_MS = 24 * 60 * 60 * 1000;
const COMMAND_CLOCK_SKEW_MS = 60 * 1000;

function validateCommandId(commandId: string): void {
  const match = /^(\d{13}):([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/.exec(commandId);
  const now = Date.now();
  const issuedAt = match ? Number(match[1]) : NaN;
  if (!Number.isSafeInteger(issuedAt) || issuedAt > now + COMMAND_CLOCK_SKEW_MS ||
      issuedAt <= now - COMMAND_WINDOW_MS) {
    throw new HttpsError('invalid-argument', 'Identificador de comando inválido ou expirado.');
  }
}

function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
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
    const targetUid = normalizeUid(request.data?.targetUid);
    const message = normalizeMessage(request.data?.message);

    if (!requesterUid) {
      throw new HttpsError('unauthenticated', 'Usuário não autenticado.');
    }

    if (request.auth?.token?.email_verified !== true) {
      throw new HttpsError(
        'failed-precondition',
        'Verifique seu e-mail antes de enviar conexões.'
      );
    }

    if (!targetUid) {
      throw new HttpsError('invalid-argument', 'Perfil de destino inválido.');
    }

    if (requesterUid === targetUid) {
      throw new HttpsError(
        'invalid-argument',
        'Você não pode enviar solicitação para si mesmo.'
      );
    }

    const outcome = await executeSendFriendRequest(requesterUid, targetUid, message);
    return { requestId: outcome.requestId, status: outcome.status };
  }
);

/**
 * Internal transaction entry point. The optional command contract is not yet
 * exposed by the callable: migration, rate limits, purge and terminal command
 * incarnation checks must be certified before activation.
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
      if (receiptRef) {
        transaction.create(receiptRef, {
          binding, requestId, incarnationId, status: 'pending', createdAt: now,
        });
      }
      return { requestId, status: 'pending', incarnationId };
    });
}
