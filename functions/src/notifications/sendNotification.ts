// functions/src/notifications/sendNotification.ts
import {logger} from 'firebase-functions';
import {createHash} from 'node:crypto';
import {onDocumentCreated} from 'firebase-functions/v2/firestore';
import {getMessaging} from 'firebase-admin/messaging';
import {getFirestore, Timestamp} from 'firebase-admin/firestore';
import {isFunctionsEmulatorRuntime} from '../shared/runtime/functions-runtime.guard';

import {isCommunityNotificationMembershipCycleCurrent} from '../community/community-notification-membership.policy';
import {isCommunityMuralActivityNotificationType} from '../community/community-notification.policy';
import {
  buildBilateralBlockPaths,
  isBilateralBlockActive,
} from '../friendship/application/bilateral-block-access.policy';
import {evaluateOperationalCostBudget} from '../shared/observability/operational-cost-budget.policy';
import {
  canReceiveMediaDistributionNotification,
  canSendCurrentMediaDistributionPush,
  isMediaDistributionNotificationType,
  resolveMediaNotificationPushBinding,
} from '../media/application/media-notification-distribution.policy';
import {
  evaluateCanonicalOwnerLifecycle,
} from '../media/application/owner-lifecycle-exposure.policy';
import {
  buildProductCalibrationRuntimeObservation,
} from '../shared/observability/product-calibration-observation.policy';
import {
  isCommunityPushMuted,
  isPushNotificationEnabledByPreference,
  normalizeCommunityPushPreferenceId,
  resolvePushNotificationPreferenceKey,
} from './notification-preference.policy';
import {
  buildPushTokenDocumentId,
  isPushTokenOwnedByUid,
  normalizePushInstallationId,
  resolvePushDevicePlatform,
  MAX_PUSH_DEVICES_PER_USER,
  PUSH_TOKEN_OWNERS_COLLECTION,
  resolveInvalidPushDeliveryTargets,
  resolvePushDeliveryTargets,
  resolvePushDeviceFreshnessCutoffMs,
  shouldDeliverPushTokenToRecipient,
  shouldPruneCurrentPushToken,
} from './push-device.policy';
import {buildPrivatePushContent} from './push-notification-content.policy';
import {
  buildPushNotificationDeliveryOptions,
  shouldAttemptExternalPush,
} from './push-notification-delivery.policy';
import {buildPushNotificationNavigationData} from './push-notification-navigation.policy';

export const sendNotification = onDocumentCreated(
  'notifications/{notificationId}',
  async (event) => {
    const snap = event.data;
    if (!snap) return;

    const notification = snap.data();
    const recipientId = String(notification?.userId ?? '').trim();
    if (!recipientId) return;

    const notificationId = String(event.params.notificationId ?? '').trim();
    const notificationType = String(notification?.type ?? '').trim();

    if (!shouldAttemptExternalPush(notification?.pushMode)) {
      console.info('[sendNotification] push suprimido por política in-app only', {
        notificationId,
        notificationType,
      });
      return;
    }

    // Push FCM is an external service and has no local emulator.
    // Keep the in-app notification document, but never deliver to real devices.
    if (isFunctionsEmulatorRuntime()) {
      console.info('[sendNotification] FCM externo suprimido no emulator', {
        notificationId,
        notificationType,
      });
      return;
    }

    const preferenceKey = resolvePushNotificationPreferenceKey(notificationType);
    const navigationData = buildPushNotificationNavigationData(
      notification?.route,
      {
        type: notificationType,
        roomId: notification?.roomId,
      }
    );
    const db = getFirestore();
    const isMediaDistributionPush =
      isMediaDistributionNotificationType(notificationType);
    const mediaBinding = isMediaDistributionPush
      ? resolveMediaNotificationPushBinding(notification)
      : null;
    let mediaActorUid = '';
    let mediaActorUser: FirebaseFirestore.DocumentData | null = null;

    if (isCommunityMuralActivityNotificationType(notificationType)) {
      const actorUid = String(notification?.actorUid ?? '').trim();

      if (!actorUid || actorUid === recipientId) {
        console.warn('[sendNotification] push social do Mural sem ator válido', {
          notificationId,
          notificationType,
        });
        return;
      }

      try {
        const [actorBlockPath, recipientBlockPath] = buildBilateralBlockPaths(
          actorUid,
          recipientId
        );
        const [actorBlockSnapshot, recipientBlockSnapshot] = await db.getAll(
          db.doc(actorBlockPath),
          db.doc(recipientBlockPath)
        );

        if (
          isBilateralBlockActive({
            actorBlock: actorBlockSnapshot.exists
              ? actorBlockSnapshot.data()
              : null,
            targetBlock: recipientBlockSnapshot.exists
              ? recipientBlockSnapshot.data()
              : null,
          })
        ) {
          console.info('[sendNotification] push do Mural suprimido por bloqueio bilateral', {
            notificationId,
            notificationType,
          });
          return;
        }
      } catch (error) {
        console.error('[sendNotification] falha ao revalidar bloqueio do Mural', {
          notificationId,
          notificationType,
          errorCode: toSafeErrorCode(error),
        });
        return;
      }
    }

    if (isMediaDistributionPush) {
      mediaActorUid = mediaBinding?.ownerUid ?? '';

      if (!mediaActorUid || mediaActorUid === recipientId) {
        console.warn('[sendNotification] push de Media sem ator válido', {
          notificationId,
          notificationType,
        });
        return;
      }

      try {
        const [actorBlockPath, recipientBlockPath] = buildBilateralBlockPaths(
          mediaActorUid,
          recipientId
        );
        const [
          actorBlockSnapshot,
          recipientBlockSnapshot,
          actorUserSnapshot,
        ] = await db.getAll(
          db.doc(actorBlockPath),
          db.doc(recipientBlockPath),
          db.collection('users').doc(mediaActorUid)
        );

        if (
          isBilateralBlockActive({
            actorBlock: actorBlockSnapshot.exists
              ? actorBlockSnapshot.data()
              : null,
            targetBlock: recipientBlockSnapshot.exists
              ? recipientBlockSnapshot.data()
              : null,
          })
        ) {
          console.info('[sendNotification] push de Media suprimido por bloqueio bilateral', {
            notificationId,
            notificationType,
          });
          return;
        }

        mediaActorUser = actorUserSnapshot.exists
          ? actorUserSnapshot.data() ?? null
          : null;
        const ownerLifecycle =
          evaluateCanonicalOwnerLifecycle(mediaActorUser);

        if (!ownerLifecycle.allowed) {
          console.info('[sendNotification] push de Media suprimido por lifecycle do autor', {
            notificationId,
            notificationType,
            reason: ownerLifecycle.denialReason,
          });
          return;
        }
      } catch (error) {
        console.error('[sendNotification] falha ao revalidar Media antes do push', {
          notificationId,
          notificationType,
          errorCode: toSafeErrorCode(error),
        });
        return;
      }
    }

    let communityIdForPush: string | null = null;

    if (preferenceKey) {
      try {
        const preferenceDoc = await db
          .collection('preferences')
          .doc(recipientId)
          .get();
        const pushEnabled = isPushNotificationEnabledByPreference(
          preferenceKey,
          preferenceDoc.data()?.notificationPreferences
        );

        if (!pushEnabled) {
          console.info('[sendNotification] push suprimido por preferência', {
            notificationId,
            notificationType,
            preferenceKey,
          });
          return;
        }

        if (preferenceKey === 'communities') {
          const communityId = normalizeCommunityPushPreferenceId(
            notification?.communityId
          );

          if (!communityId) {
            console.error('[sendNotification] push de Comunidade sem id válido', {
              notificationId,
              notificationType,
            });
            return;
          }
          communityIdForPush = communityId;

          const communityPreferenceDoc = await db
            .collection('community_notification_preferences')
            .doc(recipientId)
            .collection('items')
            .doc(communityId)
            .get();

          if (isCommunityPushMuted(communityPreferenceDoc.data())) {
            console.info(
              '[sendNotification] push suprimido por mute da Comunidade',
              {notificationId, notificationType, communityId}
            );
            return;
          }
        }
      } catch (error) {
        console.error('[sendNotification] falha ao ler preferência de push', {
          notificationId,
          notificationType,
          preferenceKey,
          errorCode: toSafeErrorCode(error),
        });
        return;
      }
    }

    const userRef = db.collection('users').doc(recipientId);
    const userDoc = await userRef.get();
    if (!userDoc.exists) return;

    if (
      isMediaDistributionPush
      && !canReceiveMediaDistributionNotification(
        userDoc.data(),
        recipientId,
        mediaActorUid
      )
    ) {
      console.info('[sendNotification] push de Media suprimido por lifecycle do destinatário', {
        notificationId,
        notificationType,
      });
      return;
    }

    const devicesRef = userRef.collection('push_devices');
    const freshnessCutoff = Timestamp.fromMillis(resolvePushDeviceFreshnessCutoffMs());
    const devicesSnapshot = await devicesRef
      .where('lastSeenAt', '>=', freshnessCutoff)
      .orderBy('lastSeenAt', 'desc')
      .limit(MAX_PUSH_DEVICES_PER_USER)
      .get();
    const candidateTargets = resolvePushDeliveryTargets(
      devicesSnapshot.docs.map((device) => ({
        documentId: device.id,
        token: device.data()?.token,
      }))
    );
    if (candidateTargets.length === 0) return;

    const devicesById = new Map(devicesSnapshot.docs.map((device) => [device.id, device.data()]));
    let targets: Array<(typeof candidateTargets)[number] & { webPushBinding: string | null }>;
    try {
      const ownerRefs = candidateTargets.map((target) =>
        db.collection(PUSH_TOKEN_OWNERS_COLLECTION)
          .doc(buildPushTokenDocumentId(target.token))
      );
      const ownerSnapshots = await db.getAll(...ownerRefs);
      targets = candidateTargets.flatMap((target, index) => {
        const owner = ownerSnapshots[index]?.data();
        if (!owner || !shouldDeliverPushTokenToRecipient(true, owner, recipientId) ||
            !target.registryDocumentIds.includes(owner.deviceId)) return [];
        const device = devicesById.get(owner.deviceId);
        const platform = resolvePushDevicePlatform(device?.platform);
        if (!platform) return [];
        const webPushBinding = platform === 'web' ? normalizePushInstallationId(device?.deliveryBindingId) : null;
        if (platform === 'web' && !webPushBinding) return [];
        return [{ ...target, webPushBinding }];
      });
    } catch (error) {
      console.error('[sendNotification] falha ao validar ownership de token', {
        notificationId,
        notificationType,
        candidateTargetCount: candidateTargets.length,
        errorCode: toSafeErrorCode(error),
      });
      return;
    }

    const ownershipFilteredCount = candidateTargets.length - targets.length;
    if (ownershipFilteredCount > 0) {
      console.warn('[sendNotification] alvos suprimidos por ownership canônico', {
        notificationId,
        notificationType,
        ownershipFilteredCount,
      });
    }
    if (targets.length === 0) return;

    if (preferenceKey === 'communities') {
      if (!communityIdForPush) return;
      try {
        const membershipDoc = await db
          .collection('communities')
          .doc(communityIdForPush)
          .collection('members')
          .doc(recipientId)
          .get();
        if (
          !membershipDoc.exists ||
          !isCommunityNotificationMembershipCycleCurrent(
            membershipDoc.data(),
            notification?.membershipCycleStartedAtMs
          )
        ) {
          console.info('[sendNotification] push social de Comunidade suprimido por membership', {
            notificationId,
            notificationType,
            communityId: communityIdForPush,
          });
          return;
        }
      } catch (error) {
        console.error('[sendNotification] falha ao revalidar membership antes do push', {
          notificationId,
          notificationType,
          communityId: communityIdForPush,
          errorCode: toSafeErrorCode(error),
        });
        return;
      }
    }

    if (isMediaDistributionPush) {
      if (!mediaBinding) return;
      try {
        const {ownerUid, mediaId, mediaType} = mediaBinding;
        const publicCollection = mediaType === 'photo' ? 'public_photos' : 'public_videos';
        const publicationCollection = mediaType === 'photo' ? 'photo_publications' : 'video_publications';
        const [actorBlockPath, recipientBlockPath] = buildBilateralBlockPaths(
          ownerUid, recipientId
        );
        // One last bounded batch, after device and token ownership validation.
        const [
          owner, profile, media, publication, ownerFriend, recipientFriend,
          actorBlock, recipientBlock, recipient, preferences,
        ] = await db.getAll(
          db.doc(`users/${ownerUid}`),
          db.doc(`public_profiles/${ownerUid}`),
          db.doc(`public_profiles/${ownerUid}/${publicCollection}/${mediaId}`),
          db.doc(`users/${ownerUid}/${publicationCollection}/${mediaId}`),
          db.doc(`users/${ownerUid}/friends/${recipientId}`),
          db.doc(`users/${recipientId}/friends/${ownerUid}`),
          db.doc(actorBlockPath),
          db.doc(recipientBlockPath),
          userRef,
          db.doc(`preferences/${recipientId}`)
        );
        if (!canSendCurrentMediaDistributionPush({
          binding: mediaBinding,
          owner: owner.data(),
          publicProfile: profile.data(),
          publicMedia: media.data(),
          publication: publication.data(),
          recipientUid: recipientId,
          recipient: recipient.data(),
          reciprocalFriendship: ownerFriend.exists && recipientFriend.exists,
          bilateralBlock: isBilateralBlockActive({
            actorBlock: actorBlock.data() ?? null,
            targetBlock: recipientBlock.data() ?? null,
          }),
          preferenceEnabled: isPushNotificationEnabledByPreference(
            'media', preferences.data()?.notificationPreferences
          ),
          nowMs: Date.now(),
        })) {
          console.info('[sendNotification] push de Media suprimido por exposição vigente', {
            notificationId,
            notificationType,
          });
          return;
        }
      } catch (error) {
        console.error('[sendNotification] falha na revalidação final de Media', {
          notificationId,
          notificationType,
          errorCode: toSafeErrorCode(error),
        });
        return;
      }
    }

    // Stable opaque identity for replacement of duplicate visible Web alerts.
    const webPushEventId = createHash('sha256').update(notificationId).digest('hex');
    const pushContent = buildPrivatePushContent();
    const deliveryOptions = buildPushNotificationDeliveryOptions();
    const response = await getMessaging().sendEach(targets.map(({ token, webPushBinding }) =>
      webPushBinding
        ? {
          token,
          webpush: deliveryOptions.webpush,
          data: { ...pushContent, webPushBinding, webPushEventId, route: '/notificacoes' },
        }
        : {
          token,
          notification: pushContent,
          ...deliveryOptions,
          ...(navigationData ? { data: navigationData } : {}),
        }
    ));
    const responseErrorCodes = response.responses.map((result) =>
      result.success ? null : toSafeErrorCode(result.error)
    );
    const invalidTargets = resolveInvalidPushDeliveryTargets(targets, responseErrorCodes);
    let prunedRegistryDeviceCount = 0;
    let prunedTokenOwnerCount = 0;

    if (invalidTargets.length > 0) {
      try {
        const expectedTokenByDocumentId = new Map<string, string>();
        for (const target of invalidTargets) {
          for (const documentId of target.registryDocumentIds) {
            expectedTokenByDocumentId.set(documentId, target.token);
          }
        }
        const cleanupResult = await db.runTransaction(async (tx) => {
          const deviceEntries = Array.from(expectedTokenByDocumentId.entries());
          const currentDevices = [];
          for (const [documentId] of deviceEntries) {
            currentDevices.push(await tx.get(devicesRef.doc(documentId)));
          }
          const invalidTokenList = invalidTargets.map((target) => target.token);
          const invalidOwnerRefs = invalidTokenList.map((token) =>
            db.collection(PUSH_TOKEN_OWNERS_COLLECTION)
              .doc(buildPushTokenDocumentId(token))
          );
          const currentOwners = [];
          for (const ownerRef of invalidOwnerRefs) {
            currentOwners.push(await tx.get(ownerRef));
          }
          let registryDeviceCount = 0;
          for (let index = 0; index < deviceEntries.length; index += 1) {
            const expectedInvalidToken = deviceEntries[index]?.[1];
            const currentDevice = currentDevices[index];
            if (
              !expectedInvalidToken ||
              !currentDevice?.exists ||
              !shouldPruneCurrentPushToken(currentDevice.data()?.token, expectedInvalidToken)
            ) continue;
            tx.delete(currentDevice.ref);
            registryDeviceCount += 1;
          }
          let tokenOwnerCount = 0;
          for (const currentOwner of currentOwners) {
            if (currentOwner.exists && isPushTokenOwnedByUid(currentOwner.data(), recipientId)) {
              tx.delete(currentOwner.ref);
              tokenOwnerCount += 1;
            }
          }
          return {registryDeviceCount, tokenOwnerCount};
        });
        prunedRegistryDeviceCount = cleanupResult.registryDeviceCount;
        prunedTokenOwnerCount = cleanupResult.tokenOwnerCount;
      } catch (error) {
        console.error('[sendNotification] falha ao limpar tokens inválidos', {
          notificationId,
          notificationType,
          invalidTokenCount: invalidTargets.length,
          errorCode: toSafeErrorCode(error),
        });
      }
    }

    const operationalCostBudget = preferenceKey === 'communities'
      ? evaluateOperationalCostBudget(
        'community.notification.push_targets_per_notification',
        targets.length
      )
      : null;
    const calibrationObservation =
      isCommunityMuralActivityNotificationType(notificationType)
        ? buildProductCalibrationRuntimeObservation({
          metric: 'community.notification.grouped_activities_per_push',
          value: Math.max(
            1,
            Math.trunc(Number(notification?.activityCount ?? 1)) || 1
          ),
          source: notificationType,
        })
        : null;

    logger.info('[sendNotification] push processado', {
      notificationId,
      notificationType,
      operationalCostBudget,
      calibrationObservation,
      hasNavigationRoute: Boolean(navigationData),
      usesNeutralExternalContent: true,
      targetsFreshRegistryOnly: true,
      validatesCanonicalTokenOwnership: true,
      validatesMediaExposureImmediatelyBeforeDelivery: isMediaDistributionPush,
      validatesCommunityMembershipImmediatelyBeforeDelivery:
        preferenceKey === 'communities',
      hasExplicitDeliveryTtl: true,
      candidateTargetCount: candidateTargets.length,
      ownershipFilteredCount,
      targetCount: targets.length,
      successCount: response.successCount,
      failureCount: response.failureCount,
      invalidTokenCount: invalidTargets.length,
      prunedRegistryDeviceCount,
      prunedTokenOwnerCount,
    });
  }
);

function toSafeErrorCode(error: unknown): string | null {
  const rawCode = (error as {code?: unknown} | null | undefined)?.code;
  if (typeof rawCode !== 'string') return null;
  const normalized = rawCode.trim();
  return normalized ? normalized.slice(0, 96) : null;
}
