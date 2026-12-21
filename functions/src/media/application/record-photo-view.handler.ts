// functions/src/media/application/record-photo-view.handler.ts
// -----------------------------------------------------------------------------
// PHOTO VIEW TRACKING
// -----------------------------------------------------------------------------
// Registra visualizações autorizadas de fotos via backend confiável.
//
// Semântica:
// - viewsCount: visualizações contabilizadas respeitando janela antifraude;
// - uniqueViewersCount da foto: pessoas únicas daquela foto;
// - uniqueViewersCount do perfil: pessoas únicas em qualquer mídia do perfil;
// - profile_viewers/{viewerUid}: índice privado e backend-only da audiência real.
// -----------------------------------------------------------------------------

import { HttpsError, onCall } from 'firebase-functions/v2/https';

import { db, FieldValue } from '../../firebaseApp';
import { FUNCTIONS_REGION } from '../../config/functions-region';
import {
  resolveSocialConnectionAccess,
} from '../../friendship/application/social-connection-access.policy';
import { calculateMediaViewScore } from '../../scoring/media/media-audience-score';
import { logPhotoOperation } from './photo-operation-telemetry';
import {
  assertPublicMediaConsumptionAccess,
  assertPublicMediaConsumptionAccessInTransaction,
} from './public-media-consumption-access.policy';
import { assertCurrentPublicMediaOwnerLifecycle } from './public-media-transaction-owner-access.policy';
import {
  canReadPublishedPhotoAudience,
  resolvePhotoAudienceAccessInTransaction,
} from './photo-audience-access.policy';
import {
  PROFILE_VIEWER_INDEX_VERSION,
  PROFILE_VIEWERS_COLLECTION,
  ensurePublicProfileViewerIndex,
} from './public-profile-media-metrics';
import { calculatePublicProfileEngagementScore } from '../../scoring/profile/profile-engagement-score';

interface RecordPhotoViewRequest {
  ownerUid?: string;
  photoId?: string;
  source?: 'discover' | 'profile' | 'latest' | 'top' | 'sponsored' | 'unknown';
}

interface RecordPhotoViewResponse {
  ok: true;
  ownerUid: string;
  photoId: string;
}

const VIEW_COUNT_INTERVAL_MS = 5 * 60 * 1000;

function cleanId(value: unknown): string {
  return String(value ?? '').trim();
}

function cleanSource(
  value: unknown
): NonNullable<RecordPhotoViewRequest['source']> {
  const source = String(value ?? '').trim();

  if (
    source === 'discover' ||
    source === 'profile' ||
    source === 'latest' ||
    source === 'top' ||
    source === 'sponsored'
  ) {
    return source;
  }

  return 'unknown';
}

function safeNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, value)
    : 0;
}

function assertApprovedPhoto(
  exists: boolean,
  data: FirebaseFirestore.DocumentData | undefined
): void {
  if (!exists) {
    throw new HttpsError('not-found', 'Foto pública não encontrada.');
  }

  if (data?.moderationStatus !== 'APPROVED') {
    throw new HttpsError(
      'failed-precondition',
      'Foto indisponível para visualização.'
    );
  }
}

async function assertPreflightPhotoAudience(input: {
  viewerUid: string;
  ownerUid: string;
  visibility: unknown;
}): Promise<void> {
  const visibility = String(input.visibility ?? '').trim().toUpperCase();

  if (visibility === 'PUBLIC') {
    return;
  }

  if (visibility !== 'FRIENDS') {
    throw new HttpsError('not-found', 'Foto pública não encontrada.');
  }

  const socialAccess = await resolveSocialConnectionAccess(
    input.viewerUid,
    [input.ownerUid]
  );

  if (
    socialAccess.blockedTargetUids.has(input.ownerUid) ||
    !canReadPublishedPhotoAudience({
      visibility,
      viewerIsOwner: false,
      viewerIsFriend: socialAccess.friendTargetUids.has(input.ownerUid),
    })
  ) {
    throw new HttpsError('not-found', 'Foto pública não encontrada.');
  }
}

export const recordPhotoView = onCall<RecordPhotoViewRequest>(
  { region: FUNCTIONS_REGION },
  async (request): Promise<RecordPhotoViewResponse> => {
    const viewerUid = request.auth?.uid ?? null;
    const ownerUid = cleanId(request.data?.ownerUid);
    const photoId = cleanId(request.data?.photoId);
    const source = cleanSource(request.data?.source);
    const startedAt = Date.now();

    if (!viewerUid) {
      throw new HttpsError('unauthenticated', 'Usuário não autenticado.');
    }

    if (!ownerUid || !photoId) {
      throw new HttpsError('invalid-argument', 'Foto inválida.');
    }

    if (viewerUid === ownerUid) {
      return {
        ok: true,
        ownerUid,
        photoId,
      };
    }

    await assertPublicMediaConsumptionAccess(viewerUid);
    const ownerAccountRef = db.doc(`users/${ownerUid}`);
    const publicProfileRef = db.doc(`public_profiles/${ownerUid}`);
    const publicPhotoRef = db.doc(
      `public_profiles/${ownerUid}/public_photos/${photoId}`
    );

    /**
     * Preflight barato: impede que um photoId inexistente ou uma audiência não
     * autorizada acione o backfill histórico do perfil. A transação revalida a
     * audiência novamente imediatamente antes de contabilizar a visualização.
     */
    const [preflightOwnerSnapshot, preflightPhotoSnapshot] = await Promise.all([
      ownerAccountRef.get(),
      publicPhotoRef.get(),
    ]);
    assertCurrentPublicMediaOwnerLifecycle(preflightOwnerSnapshot.data());
    const preflightPhoto = preflightPhotoSnapshot.data();
    assertApprovedPhoto(preflightPhotoSnapshot.exists, preflightPhoto);
    await assertPreflightPhotoAudience({
      viewerUid,
      ownerUid,
      visibility: preflightPhoto?.visibility,
    });

    /**
     * Migração lazy e idempotente. Executa leitura histórica apenas enquanto o
     * perfil ainda não possui o índice canônico versionado.
     */
    await ensurePublicProfileViewerIndex(ownerUid);

    const now = Date.now();
    const photoViewerRef = publicPhotoRef.collection('views').doc(viewerUid);
    const profileViewerRef = publicProfileRef
      .collection(PROFILE_VIEWERS_COLLECTION)
      .doc(viewerUid);

    const outcome = await db.runTransaction(async (transaction) => {
      await assertPublicMediaConsumptionAccessInTransaction(transaction, viewerUid);
      const ownerAccountSnap = await transaction.get(ownerAccountRef);
      assertCurrentPublicMediaOwnerLifecycle(ownerAccountSnap.data());
      const publicProfileSnap = await transaction.get(publicProfileRef);
      const publicPhotoSnap = await transaction.get(publicPhotoRef);
      const photoViewerSnap = await transaction.get(photoViewerRef);
      const profileViewerSnap = await transaction.get(profileViewerRef);

      if (!publicProfileSnap.exists) {
        throw new HttpsError('not-found', 'Perfil público não encontrado.');
      }

      const publicPhotoData = publicPhotoSnap.data();
      assertApprovedPhoto(publicPhotoSnap.exists, publicPhotoData);
      await resolvePhotoAudienceAccessInTransaction(
        transaction,
        viewerUid,
        ownerUid,
        publicPhotoData?.visibility,
        'Foto pública não encontrada.'
      );

      const publicProfile = publicProfileSnap.data() ?? {};
      const publicPhoto = publicPhotoData ?? {};
      const photoViewerData = photoViewerSnap.data() ?? {};
      const profileViewerData = profileViewerSnap.data() ?? {};

      const isUniquePhotoViewer = !photoViewerSnap.exists;
      const isUniqueProfileViewer = !profileViewerSnap.exists;
      const lastCountedAt = safeNumber(
        photoViewerData.lastCountedAt ?? photoViewerData.lastViewedAt
      );
      const canCountView =
        isUniquePhotoViewer || now - lastCountedAt >= VIEW_COUNT_INTERVAL_MS;

      const currentPhotoViewsCount = safeNumber(publicPhoto.viewsCount);
      const currentPhotoUniqueViewersCount = safeNumber(
        publicPhoto.uniqueViewersCount
      );
      const currentPhotoViewScore = safeNumber(publicPhoto.viewScore);

      const nextPhotoViewsCount = canCountView
        ? currentPhotoViewsCount + 1
        : currentPhotoViewsCount;
      const nextPhotoUniqueViewersCount = isUniquePhotoViewer
        ? currentPhotoUniqueViewersCount + 1
        : currentPhotoUniqueViewersCount;
      const nextPhotoViewScore = canCountView
        ? calculateMediaViewScore({
          viewsCount: nextPhotoViewsCount,
          uniqueViewersCount: nextPhotoUniqueViewersCount,
        })
        : currentPhotoViewScore;

      const currentProfileViewsCount = safeNumber(
        publicProfile.profileViewsCount ?? publicProfile.viewsCount
      );
      const currentProfileUniqueViewersCount = safeNumber(
        publicProfile.profileUniqueViewersCount ??
          publicProfile.uniqueViewersCount
      );
      const currentMediaUniqueViewersCount = safeNumber(
        publicProfile.mediaUniqueViewersCount
      );
      const currentProfileViewScore = safeNumber(publicProfile.viewScore);

      const nextProfileViewsCount = canCountView
        ? currentProfileViewsCount + 1
        : currentProfileViewsCount;
      const nextProfileUniqueViewersCount = isUniqueProfileViewer
        ? currentProfileUniqueViewersCount + 1
        : currentProfileUniqueViewersCount;
      const nextMediaUniqueViewersCount = isUniquePhotoViewer
        ? currentMediaUniqueViewersCount + 1
        : currentMediaUniqueViewersCount;
      const nextProfileViewScore = canCountView
        ? Math.max(
          0,
          currentProfileViewScore -
              currentPhotoViewScore +
              nextPhotoViewScore
        )
        : currentProfileViewScore;

      const engagementScore = calculatePublicProfileEngagementScore({
        mediaCount: safeNumber(
          publicProfile.mediaCount ?? publicProfile.publicMediaCount
        ),
        photosCount: safeNumber(
          publicProfile.photosCount ?? publicProfile.publicPhotosCount
        ),
        videosCount: safeNumber(
          publicProfile.videosCount ?? publicProfile.publicVideosCount
        ),
        viewsCount: nextProfileViewsCount,
        uniqueViewersCount: nextProfileUniqueViewersCount,
        reactionsCount: safeNumber(
          publicProfile.reactionsCount ??
            publicProfile.likesCount ??
            publicProfile.publicLikesCount
        ),
      });

      // O documento por viewer é também o marcador de unicidade histórica.
      // Não aplicamos TTL nele: isso faria uma pessoa voltar a ser "única" após
      // a expiração. Em vez disso, cortamos write amplification: dentro da
      // janela antifraude nenhum touch é persistido.
      if (canCountView) {
        transaction.set(
          photoViewerRef,
          {
            ownerUid,
            photoId,
            viewerUid,
            source,
            firstViewedAt: isUniquePhotoViewer
              ? now
              : photoViewerData.firstViewedAt ?? now,
            lastViewedAt: now,
            lastCountedAt: now,
            viewsCount: FieldValue.increment(1),
          },
          { merge: true }
        );
      }

      const shouldTouchProfileViewer =
        canCountView || isUniqueProfileViewer;

      if (shouldTouchProfileViewer) {
        transaction.set(
          profileViewerRef,
          {
            ownerUid,
            viewerUid,
            firstViewedAt: isUniqueProfileViewer
              ? now
              : profileViewerData.firstViewedAt ??
                profileViewerData.historicalFirstViewedAt ??
                now,
            lastViewedAt: now,
            lastSource: source,
            indexVersion: PROFILE_VIEWER_INDEX_VERSION,
            ...(canCountView
              ? {
                lastCountedAt: now,
                viewsCount: FieldValue.increment(1),
              }
              : {}),
          },
          { merge: true }
        );
      }

      if (canCountView) {
        transaction.set(
          publicPhotoRef,
          {
            viewsCount: nextPhotoViewsCount,
            uniqueViewersCount: nextPhotoUniqueViewersCount,
            lastViewedAt: now,
            viewScore: nextPhotoViewScore,
            updatedAt: now,
          },
          { merge: true }
        );
      }

      if (canCountView || isUniqueProfileViewer) {
        transaction.set(
          publicProfileRef,
          {
            viewsCount: nextProfileViewsCount,
            profileViewsCount: nextProfileViewsCount,
            uniqueViewersCount: nextProfileUniqueViewersCount,
            profileUniqueViewersCount: nextProfileUniqueViewersCount,
            mediaUniqueViewersCount: nextMediaUniqueViewersCount,
            viewScore: nextProfileViewScore,
            engagementScore,
            lastViewedAt: now,
            profileViewerIndexVersion: PROFILE_VIEWER_INDEX_VERSION,
            mediaMetricsUpdatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }

      return {
        counted: canCountView,
        uniquePhotoViewer: isUniquePhotoViewer,
        uniqueProfileViewer: isUniqueProfileViewer,
        viewerWrites:
          (canCountView ? 1 : 0) + (shouldTouchProfileViewer ? 1 : 0),
        aggregateWrites:
          (canCountView ? 1 : 0) +
          (canCountView || isUniqueProfileViewer ? 1 : 0),
      };
    });

    logPhotoOperation({
      operation: 'photo.record_view',
      outcome: outcome.counted ? 'success' : 'skipped',
      startedAt,
      counts: {
        viewerWrites: outcome.viewerWrites,
        aggregateWrites: outcome.aggregateWrites,
        uniquePhotoViewer: outcome.uniquePhotoViewer ? 1 : 0,
        uniqueProfileViewer: outcome.uniqueProfileViewer ? 1 : 0,
      },
      details: {
        source,
        counted: outcome.counted,
      },
    });

    return {
      ok: true,
      ownerUid,
      photoId,
    };
  }
);
