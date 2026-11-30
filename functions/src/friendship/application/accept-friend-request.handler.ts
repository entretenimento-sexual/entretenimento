// functions/src/friendship/application/accept-friend-request.handler.ts
// -----------------------------------------------------------------------------
// ACCEPT FRIEND REQUEST HANDLER
// -----------------------------------------------------------------------------
// Aceita uma solicitação de amizade/conexão.
//
// Segurança:
// - actorUid vem exclusivamente de request.auth.uid;
// - somente o target da solicitação pode aceitar;
// - cria as duas arestas bilateralmente no backend;
// - atualiza a solicitação como accepted;
// - registra auditoria;
// - notificação social respeita preferências do solicitante.
// -----------------------------------------------------------------------------

import { HttpsError, onCall } from 'firebase-functions/v2/https';

import {
  assertPlatformAccountAccessData,
} from '../../account_lifecycle/interaction-access.policy';
import { db, FieldValue } from '../../firebaseApp';
import { FUNCTIONS_REGION } from '../../config/functions-region';
import { admitFriendshipCommand, type FriendshipCommandMetadata } from './friendship-command-admission';
import { stagePendingFriendRequestInvalidation } from './pending-friend-request-invalidation';
import {
  prepareTerminalFriendRequestCommand,
  type TerminalFriendRequestCommand,
} from './friendship-command-receipt';
import { stageFriendshipMembershipInvalidation } from './friendship-membership-invalidation';

interface AcceptFriendRequestPayload extends FriendshipCommandMetadata {
  requestId?: unknown;
}

interface AcceptFriendRequestResponse {
  requestId: string;
  requesterUid: string;
  targetUid: string;
  status: 'accepted';
}

interface FriendRequestDoc {
  incarnationId?: unknown;
  requesterUid?: unknown;
  targetUid?: unknown;
  status?: unknown;
}

interface FriendshipUserDoc {
  uid?: unknown;
  nickname?: unknown;
  profileCompleted?: unknown;
  accountStatus?: unknown;
  interactionBlocked?: unknown;
  accountLocked?: unknown;
  loginAllowed?: unknown;
  socialConnectionsEstablishedAt?: unknown;
}

interface PreferencesDoc {
  notificationPreferences?: {
    connections?: unknown;
  };
}

function normalizeText(value: unknown): string {
  return String(value ?? '').trim();
}

function buildAcceptedNotificationId(requestId: string): string {
  return `friend_request_accepted_${requestId}`;
}

function displayNickname(user: FriendshipUserDoc | undefined): string {
  const nickname = String(user?.nickname ?? '').replace(/\s+/g, ' ').trim();
  return nickname ? nickname.slice(0, 40) : 'Seu novo contato';
}

function allowsConnectionNotifications(preferences: PreferencesDoc | undefined): boolean {
  return preferences?.notificationPreferences?.connections !== false;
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
        ? 'Complete seu perfil antes de aceitar conexões.'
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
        ? 'Sua conta não está disponível para aceitar conexões.'
        : 'Este perfil não está disponível para conexão.'
    );
  }
}

function isActiveBlock(data: FirebaseFirestore.DocumentData | undefined): boolean {
  return data?.['isBlocked'] === true;
}

export const acceptFriendRequest = onCall<AcceptFriendRequestPayload>(
  {
    region: FUNCTIONS_REGION,
    invoker: 'public',
  },
  async (request): Promise<AcceptFriendRequestResponse> => {
    const actorUid = normalizeText(request.auth?.uid);

    if (!actorUid) {
      throw new HttpsError('unauthenticated', 'Usuário não autenticado.');
    }

    if (request.auth?.token?.email_verified !== true) {
      throw new HttpsError(
        'failed-precondition',
        'Verifique seu e-mail antes de aceitar conexões.'
      );
    }

    const admission = await admitFriendshipCommand(actorUid, request.data, 'accept', request.app);
    const requestId = normalizeText(request.data?.requestId);

    if (!requestId) {
      throw new HttpsError('invalid-argument', 'Solicitação inválida.');
    }

    if (admission.version === 2) {
      if (admission.incarnationId === null) {
        throw new HttpsError('invalid-argument', 'Identidade da solicitação inválida.');
      }
      return executeAcceptFriendRequest(actorUid, requestId, {
        commandId: admission.commandId, incarnationId: admission.incarnationId,
      });
    }
    return executeAcceptFriendRequest(actorUid, requestId);
  }
);

/** Versioned command path remains disabled until explicit certified cutover. */
export async function executeAcceptFriendRequest(
  actorUid: string,
  requestId: string,
  command?: TerminalFriendRequestCommand
): Promise<AcceptFriendRequestResponse & { incarnationId?: string }> {
  return db.runTransaction(async (transaction) => {
    const requestRef = db.collection('friendRequests').doc(requestId);
    const requestSnapshot = await transaction.get(requestRef);

    if (!requestSnapshot.exists) {
      throw new HttpsError('not-found', 'Solicitação não encontrada.');
    }

    const requestDoc = requestSnapshot.data() as FriendRequestDoc;

    const requesterUid = normalizeText(requestDoc.requesterUid);
    const targetUid = normalizeText(requestDoc.targetUid);
    const status = normalizeText(requestDoc.status);

    if (!requesterUid || !targetUid) {
      throw new HttpsError(
        'data-loss',
        'Solicitação possui dados inconsistentes.'
      );
    }

    if (!command && status !== 'pending') {
      throw new HttpsError(
        'failed-precondition',
        'Esta solicitação não está pendente.'
      );
    }

    if (actorUid !== targetUid) {
      throw new HttpsError(
        'permission-denied',
        'Somente o destinatário pode aceitar esta solicitação.'
      );
    }

    if (requesterUid === targetUid) {
      throw new HttpsError(
        'data-loss',
        'Solicitação inválida entre usuários iguais.'
      );
    }

    const requesterRef = db.collection('users').doc(requesterUid);
    const targetRef = db.collection('users').doc(targetUid);

    const requesterFriendRef = requesterRef.collection('friends').doc(targetUid);
    const targetFriendRef = targetRef.collection('friends').doc(requesterUid);

    const requesterBlockRef = requesterRef.collection('blocks').doc(targetUid);
    const targetBlockRef = targetRef.collection('blocks').doc(requesterUid);
    const requesterPreferencesRef = db.collection('preferences').doc(requesterUid);
    const notificationRef = db
      .collection('notifications')
      .doc(buildAcceptedNotificationId(requestId));

    const [
      requesterSnapshot,
      targetSnapshot,
      requesterFriendSnapshot,
      targetFriendSnapshot,
      requesterBlockSnapshot,
      targetBlockSnapshot,
      requesterPreferencesSnapshot,
    ] = await Promise.all([
      transaction.get(requesterRef),
      transaction.get(targetRef),
      transaction.get(requesterFriendRef),
      transaction.get(targetFriendRef),
      transaction.get(requesterBlockRef),
      transaction.get(targetBlockRef),
      transaction.get(requesterPreferencesRef),
    ]);

    const requester = requesterSnapshot.data() as FriendshipUserDoc | undefined;
    const target = targetSnapshot.data() as FriendshipUserDoc | undefined;
    const requesterPreferences = requesterPreferencesSnapshot.data() as PreferencesDoc | undefined;

    assertUserCanUseFriendship(target, 'actor');
    assertUserCanUseFriendship(requester, 'target');
    assertPlatformAccountAccessData(target);
    assertPlatformAccountAccessData(requester);

    if (
      isActiveBlock(requesterBlockSnapshot.data()) ||
      isActiveBlock(targetBlockSnapshot.data())
    ) {
      throw new HttpsError(
        'permission-denied',
        'Não foi possível aceitar esta conexão.'
      );
    }

    const terminal = command ? await prepareTerminalFriendRequestCommand(
      transaction, actorUid, requestId, command, 'accept-friend-request',
      'accepted', requestDoc.incarnationId, status, requesterUid, targetUid
    ) : null;
    if (terminal?.replay && command) {
      return {
        requestId, requesterUid, targetUid, status: 'accepted' as const,
        incarnationId: command.incarnationId,
      };
    }

    const now = FieldValue.serverTimestamp();
    stagePendingFriendRequestInvalidation(transaction, requesterSnapshot, targetSnapshot);
    stageFriendshipMembershipInvalidation(transaction, requesterSnapshot, targetSnapshot);
    // Preservar o primeiro vínculo como fato privado e não editável pelo cliente.
    if (!requester?.socialConnectionsEstablishedAt) {
      transaction.update(requesterRef, { socialConnectionsEstablishedAt: now });
    }
    if (!target?.socialConnectionsEstablishedAt) {
      transaction.update(targetRef, { socialConnectionsEstablishedAt: now });
    }
    const targetNickname = displayNickname(target);
    const shouldNotifyRequester = allowsConnectionNotifications(requesterPreferences);

    transaction.set(
      requesterFriendRef,
      {
        friendUid: targetUid,
        since: now,
        lastInteractionAt: now,
        source: 'accepted-request',
        requestId,
      },
      { merge: true }
    );

    transaction.set(
      targetFriendRef,
      {
        friendUid: requesterUid,
        since: now,
        lastInteractionAt: now,
        source: 'accepted-request',
        requestId,
      },
      { merge: true }
    );

    transaction.update(requestRef, {
      status: 'accepted',
      acceptedAt: now,
      respondedAt: now,
      updatedAt: now,
    });

    if (shouldNotifyRequester) {
      transaction.set(notificationRef, {
        userId: requesterUid,
        type: 'social',
        title: 'Conexão aceita',
        body: `${targetNickname} aceitou sua solicitação de conexão.`,
        route: `/perfil/${targetUid}`,
        requestId,
        actorUid: targetUid,
        readAt: null,
        createdAt: now,
        updatedAt: now,
      }, { merge: true });
    }

    transaction.set(db.collection('friendship_audit').doc(), {
      action: 'accept-friend-request',
      requesterUid,
      targetUid,
      acceptedBy: actorUid,
      requestId,
      ...(typeof requestDoc.incarnationId === 'string' ? { incarnationId: requestDoc.incarnationId } : {}),
      notificationSuppressed: !shouldNotifyRequester,
      createdAt: now,
      source: 'callable',
      alreadyHadRequesterEdge: requesterFriendSnapshot.exists,
      alreadyHadTargetEdge: targetFriendSnapshot.exists,
    });

    terminal?.record();
    return {
      requestId,
      requesterUid,
      targetUid,
      status: 'accepted' as const,
      ...(command ? { incarnationId: command.incarnationId } : {}),
    };
  });
}
