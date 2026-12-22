import { HttpsError, onCall } from 'firebase-functions/v2/https';

import {
  assertInteractionAccessInTransaction,
} from '../../account_lifecycle/interaction-access.policy';
import { FUNCTIONS_REGION } from '../../config/functions-region';
import { db } from '../../firebaseApp';
import {
  assertNoActiveBilateralBlockInTransaction,
} from '../../friendship/application/bilateral-block-access.policy';
import {
  buildMediaEngagementScore,
  normalizeMediaCount,
  type MediaScoreBreakdown,
} from '../../scoring/media/media-engagement-score';
import { observeMediaTrendScoreShadow } from './media-trend-score-shadow-observation.service';
import { assertCurrentPublicVideoTransactionExposure } from './public-video-transaction-exposure.policy';
import {
  REQUIRE_PUBLIC_MEDIA_APP_CHECK,
  assertPublicMediaCallableAppCheck,
} from './public-media-callable-security';
import {
  assertPublicMediaConsumptionAccess,
} from './public-media-consumption-access.policy';
import {
  consumePublicVideoSocialInteractionQuota,
} from './public-video-social-interaction-rate-limit.service';

interface ToggleVideoReactionRequest {
  ownerUid?: string;
  videoId?: string;
}

interface PublicVideoDoc {
  ownerUid?: string;
  visibility?: string;
  moderationStatus?: string;
  reactionsEnabled?: boolean;
  reactionsCount?: number;
  likesCount?: number;
  commentsCount?: number;
  ratingsCount?: number;
  ratingAverage?: number;
  publishedAt?: number;
  createdAt?: number;
  scoreBreakdown?: Partial<MediaScoreBreakdown>;
}

function cleanId(value: unknown): string {
  const normalized = String(value ?? '').trim();
  return /^[A-Za-z0-9_-]{1,128}$/.test(normalized) ? normalized : '';
}

export const toggleVideoReaction = onCall<ToggleVideoReactionRequest>(
  {
    region: FUNCTIONS_REGION,
    enforceAppCheck: REQUIRE_PUBLIC_MEDIA_APP_CHECK,
  },
  async (request) => {
    assertPublicMediaCallableAppCheck(request.app);

    const viewerUid = request.auth?.uid ?? null;
    const ownerUid = cleanId(request.data?.ownerUid);
    const videoId = cleanId(request.data?.videoId);

    if (!viewerUid) {
      throw new HttpsError('unauthenticated', 'Usuário não autenticado.');
    }

    if (!ownerUid || !videoId) {
      throw new HttpsError('invalid-argument', 'Vídeo inválido.');
    }

    if (ownerUid === viewerUid) {
      throw new HttpsError(
        'failed-precondition',
        'Você não pode curtir o próprio vídeo.'
      );
    }

    await consumePublicVideoSocialInteractionQuota('reaction', viewerUid);
    await assertPublicMediaConsumptionAccess(viewerUid);

    const videoRef = db.doc(
      `public_profiles/${ownerUid}/public_videos/${videoId}`
    );
    const likeRef = videoRef.collection('likes').doc(viewerUid);
    const publicationRef = db.doc(`users/${ownerUid}/video_publications/${videoId}`);

    const outcome = await db.runTransaction(async (transaction) => {
      await assertInteractionAccessInTransaction(transaction, viewerUid);
      await assertNoActiveBilateralBlockInTransaction(
        transaction,
        viewerUid,
        ownerUid,
        'Vídeo público não encontrado.'
      );

      const [videoSnap, likeSnap, publicationSnap] = await Promise.all([
        transaction.get(videoRef),
        transaction.get(likeRef),
        transaction.get(publicationRef),
      ]);

      if (!videoSnap.exists) {
        throw new HttpsError('not-found', 'Vídeo público não encontrado.');
      }

      const video = videoSnap.data() as PublicVideoDoc;

      if (video.ownerUid !== ownerUid) {
        throw new HttpsError('failed-precondition', 'Vídeo inconsistente.');
      }

      // Resolve canonical exposure before feature-specific preconditions so
      // revocation is indistinguishable from absence even during projection lag.
      assertCurrentPublicVideoTransactionExposure({
        publicVideo: video as Record<string, unknown>,
        publication: publicationSnap.data(),
        nowMs: Date.now(),
      });

      if (video.visibility !== 'PUBLIC') {
        throw new HttpsError('failed-precondition', 'Este vídeo não está público.');
      }

      if (video.moderationStatus !== 'APPROVED') {
        throw new HttpsError(
          'failed-precondition',
          'Este vídeo ainda não está aprovado para curtidas.'
        );
      }

      if (video.reactionsEnabled !== true) {
        throw new HttpsError(
          'failed-precondition',
          'Curtidas desabilitadas neste vídeo.'
        );
      }

      const currentCount = normalizeMediaCount(
        video.reactionsCount ?? video.likesCount ?? 0
      );
      const nextCount = likeSnap.exists
        ? Math.max(0, currentCount - 1)
        : currentCount + 1;
      const nextScore = buildMediaEngagementScore({
        reactionsCount: nextCount,
        commentsCount: normalizeMediaCount(video.commentsCount),
        ratingsCount: normalizeMediaCount(video.ratingsCount),
        ratingAverage: video.ratingAverage,
        currentBreakdown: video.scoreBreakdown,
      });
      const now = Date.now();

      if (likeSnap.exists) {
        transaction.delete(likeRef);
      } else {
        transaction.set(likeRef, {
          uid: viewerUid,
          createdAt: now,
        });
      }

      transaction.update(videoRef, {
        reactionsCount: nextCount,
        likesCount: nextCount,
        engagementScore: nextScore.engagementScore,
        score: nextScore.score,
        scoreBreakdown: nextScore.scoreBreakdown,
        updatedAt: now,
      });

      return {
        liked: !likeSnap.exists,
        reactionsCount: nextCount,
        score: nextScore.score,
        trendEngagementScore: nextScore.engagementScore,
        trendPublishedAt: video.publishedAt ?? video.createdAt ?? 0,
        trendObservedAt: now,
      };
    });

    observeMediaTrendScoreShadow({
      mediaType: 'video',
      event: 'reaction',
      engagementScore: outcome.trendEngagementScore,
      publishedAt: outcome.trendPublishedAt,
      now: outcome.trendObservedAt,
    });

    return {
      liked: outcome.liked,
      reactionsCount: outcome.reactionsCount,
      score: outcome.score,
    };
  }
);
