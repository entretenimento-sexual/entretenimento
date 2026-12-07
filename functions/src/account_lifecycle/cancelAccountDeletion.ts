// functions/src/account_lifecycle/cancelAccountDeletion.ts
import {
  deleteOwnedNicknameIndex, readNicknameIndex, writeNicknameIndex,
} from '../public_index/nickname-index.service';
import { resolveNicknameNormalized } from '../public_index/nickname-key.policy';
import { canPublishNicknameIndex } from '../registration/registration-nickname-availability.policy';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  assertAccountLifecycleMutationSecurity,
  assertSelfAccountLifecycleUid,
  type SelfAccountLifecycleRequest,
} from './account-lifecycle-mutation-security';
import { FieldValue, db } from '../firebaseApp';
import {
  getAccountLifecycleSubscriptionRenewalStatus,
} from './account-lifecycle-billing.service';
import {
  ACCOUNT_LIFECYCLE_REGION,
  RestorableAccountStatus,
  resolveDeletionRestoreStatus,
  resolveDeletionRestoreSuspensionSource,
  UserDoc,
  assertRecentAuthentication,
  buildPublicProfileSeed,
  createLifecycleAudit,
  canRestorePublicProfileProjection,
} from './_shared';

interface AccountLifecycleCommandResult {
  ok: boolean;
  accountStatus: RestorableAccountStatus;
  publicVisibility: 'visible' | 'hidden';
  interactionBlocked: boolean;
  suspended: boolean;
  suspensionReason: string | null;
  suspensionSource: 'self' | 'moderator' | 'automation' | null;
  suspensionEndsAt: number | null;
  statusUpdatedAt: number;
  subscriptionRenewalStatus: 'active' | 'canceled' | 'pending' | 'none';
  message: string;
}

export const cancelAccountDeletion = onCall<SelfAccountLifecycleRequest>(
  { region: ACCOUNT_LIFECYCLE_REGION },
  async (request): Promise<AccountLifecycleCommandResult> => {
    const uid = request.auth?.uid ?? null;

    if (!uid) {
      throw new HttpsError('unauthenticated', 'Usuário não autenticado.');
    }

    assertSelfAccountLifecycleUid(uid, request.data?.expectedUid);
    assertRecentAuthentication(
      request.auth?.token as Record<string, unknown> | undefined
    );

    await assertAccountLifecycleMutationSecurity({
      action: 'self_cancel_deletion',
      subjectUid: uid,
      appContext: request.app,
    });

    const { publicationDeferred, ...restored } = await db.runTransaction(
      async (
        tx: FirebaseFirestore.Transaction
      ): Promise<Omit<
        AccountLifecycleCommandResult,
        'ok' | 'message' | 'subscriptionRenewalStatus'
      > & { publicationDeferred: boolean }> => {
        const userRef = db.collection('users').doc(uid);
        const publicProfileRef = db.collection('public_profiles').doc(uid);

        const userSnap = await tx.get(userRef);
        if (!userSnap.exists) {
          throw new HttpsError('not-found', 'Usuário não encontrado.');
        }

        const user = (userSnap.data() ?? {}) as UserDoc;
        const currentStatus = String(user.accountStatus ?? 'active');

        if (currentStatus !== 'pending_deletion') {
          throw new HttpsError(
            'failed-precondition',
            'A conta não possui exclusão pendente para cancelar.'
          );
        }

        if (user.deletionRequestedBy !== 'self') {
          throw new HttpsError(
            'permission-denied',
            'A exclusão pendente não pode ser cancelada por este fluxo.'
          );
        }

        const now = Date.now();
        const undoUntil = user.deletionUndoUntil;
        if (typeof undoUntil !== 'number' || !Number.isSafeInteger(undoUntil) || now >= undoUntil) {
          throw new HttpsError(
            'failed-precondition',
            'A janela de arrependimento já expirou.',
            { reason: 'deletion-undo-window-expired' }
          );
        }

        const savedStatus = resolveDeletionRestoreStatus({
          accountStatus: user.deletionRestoreStatus,
          suspended: user.deletionRestoreSuspended,
          suspensionSource: user.deletionRestoreSuspensionSource,
        });
        const liveStatus = resolveDeletionRestoreStatus(user);
        const useLiveSuspension = liveStatus === 'moderation_suspended' ||
          (liveStatus === 'self_suspended' && savedStatus === 'active');
        const accountStatus = useLiveSuspension ? liveStatus : savedStatus;
        const recordedSource = useLiveSuspension
          ? user.suspensionSource
          : user.deletionRestoreSuspensionSource;
        const suspended = accountStatus !== 'active';
        const nicknameIndex = await readNicknameIndex(db, tx, resolveNicknameNormalized(user));
        const hasPublicationEligibility = !suspended &&
          canRestorePublicProfileProjection({ ...user, deletionRequestedAt: null });
        const canPublish = hasPublicationEligibility &&
          await canPublishNicknameIndex(db, tx, nicknameIndex, uid, user);
        const publicationDeferred = hasPublicationEligibility && !canPublish;
        const publicVisibility = canPublish ? 'visible' : 'hidden';
        const interactionBlocked = suspended || !canPublish;
        const suspensionReason = suspended
          ? (useLiveSuspension ? user.suspensionReason : user.deletionRestoreSuspensionReason) ?? null
          : null;
        const suspensionSource = resolveDeletionRestoreSuspensionSource(accountStatus, recordedSource) ?? null;
        const suspensionEndsAt = suspended && suspensionSource === recordedSource
          ? (useLiveSuspension ? user.suspensionEndsAt : user.deletionRestoreSuspensionEndsAt) ?? null
          : null;

        tx.set(
          userRef,
          {
            accountStatus,
            publicVisibility,
            interactionBlocked,
            loginAllowed: user.loginAllowed !== false,
            suspended,
            suspensionReason,
            suspensionSource,
            suspensionEndsAt,
            deletionRequestedAt: null,
            deletionRequestedBy: null,
            deletionUndoUntil: null,
            purgeAfter: null,
            deletionRestoreStatus: FieldValue.delete(),
            deletionRestoreSuspended: FieldValue.delete(),
            deletionRestoreSuspensionReason: FieldValue.delete(),
            deletionRestoreSuspensionSource: FieldValue.delete(),
            deletionRestoreSuspensionEndsAt: FieldValue.delete(),
            statusUpdatedAt: now,
            statusUpdatedBy: 'self',
          },
          { merge: true }
        );

        if (canPublish) {
          tx.set(
            publicProfileRef,
            buildPublicProfileSeed(user, uid, now),
            { merge: true }
          );

          if (nicknameIndex) writeNicknameIndex(tx, nicknameIndex, uid);
        } else {
          tx.delete(publicProfileRef);
          deleteOwnedNicknameIndex(tx, nicknameIndex, uid);
        }

        createLifecycleAudit(tx, {
          uid,
          actorUid: uid,
          action: 'cancel_account_deletion',
          previousAccountStatus: 'pending_deletion',
          accountStatus,
          publicProjectionRestored: canPublish,
          nicknamePublicationDeferred: publicationDeferred,
          source: 'self',
          moderationReason: null,
          createdAt: now,
          updatedAt: now,
        });

        return {
          accountStatus,
          publicVisibility,
          interactionBlocked,
          publicationDeferred,
          suspended,
          suspensionReason,
          suspensionSource,
          suspensionEndsAt,
          statusUpdatedAt: now,
        };
      }
    );

    const activeButRestricted =
      restored.accountStatus === 'active' &&
      restored.publicVisibility === 'hidden';
    const subscriptionRenewalStatus =
      await getAccountLifecycleSubscriptionRenewalStatus(uid);
    const accountMessage = publicationDeferred
      ? 'Exclusão cancelada. Não foi possível confirmar seu apelido. ' +
        'Seu perfil continua oculto. Se isso persistir, fale com o suporte.'
      : activeButRestricted
        ? 'Exclusão cancelada. Conclua as verificações pendentes para voltar a aparecer e interagir.'
        : restored.accountStatus === 'active'
          ? 'Exclusão cancelada. Sua conta voltou ao estado ativo.'
          : 'Exclusão cancelada. O estado anterior da conta foi restaurado.';
    const subscriptionMessage = subscriptionRenewalStatus === 'pending'
      ? 'A interrupção da renovação automática ainda está sendo processada.'
      : subscriptionRenewalStatus === 'canceled' ? 'A renovação automática permanece cancelada.' : '';

    return {
      ok: true,
      ...restored,
      subscriptionRenewalStatus,
      message: [accountMessage, subscriptionMessage].filter(Boolean).join(' '),
    };
  }
);
