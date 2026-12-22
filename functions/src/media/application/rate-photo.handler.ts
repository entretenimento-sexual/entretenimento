import { observeAuthorRatings } from './author-rating-observation.service';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { FUNCTIONS_REGION } from '../../config/functions-region';
import { db } from '../../firebaseApp';
import { evaluateCanonicalOwnerLifecycle } from '../../account_lifecycle/public-owner-exposure.policy';
import { assertNoActiveBilateralBlockInTransaction } from '../../friendship/application/bilateral-block-access.policy';
import { REQUIRE_PUBLIC_MEDIA_APP_CHECK, assertPublicMediaCallableAppCheck } from './public-media-callable-security';
import { assertPublicMediaConsumptionAccessInTransaction } from './public-media-consumption-access.policy';
import { evaluatePublicMediaOwnerExposure, isCurrentPublicPhotoAssetExposure } from './public-media-exposure.policy';
import { consumePublicPhotoSocialInteractionQuota } from './public-photo-social-interaction-rate-limit.service';
import { buildMediaEngagementScore, normalizeMediaCount } from '../../scoring/media/media-engagement-score';
import {
  buildNextVideoRatingAggregate as nextAggregate,
  buildVideoRatingAggregateAfterRemoval as removeRating,
  normalizeVideoRating as normalizeRating,
} from './video-rating-aggregate';

interface Request {
  ownerUid?: string;
  photoId?: string;
  action?: 'read' | 'set' | 'remove';
  rating?: number;
  assetVersion?: number;
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

// Only the caller's vote and the public summary leave the transaction.
// The same arithmetic as rateVideo applies to a single active vote per account.
export const ratePhoto = onCall<Request>(
  { region: FUNCTIONS_REGION, enforceAppCheck: REQUIRE_PUBLIC_MEDIA_APP_CHECK },
  async (request) => {
    assertPublicMediaCallableAppCheck(request.app);
    const uid = request.auth?.uid;
    if (!validId(uid)) throw new HttpsError('unauthenticated', 'Usuário não autenticado.');
    const { ownerUid, photoId, action, assetVersion } = request.data ?? {};
    const rating = normalizeRating(request.data?.rating);
    if (!validId(ownerUid) || !validId(photoId) ||
        (action !== 'read' && action !== 'set' && action !== 'remove') ||
        (action === 'set' && rating === null)) {
      throw new HttpsError('invalid-argument', 'Informe uma foto e uma nota inteira de 1 a 5.');
    }
    if (uid === ownerUid && action !== 'read') {
      throw new HttpsError('failed-precondition', 'Você não pode avaliar a própria foto.');
    }
    await consumePublicPhotoSocialInteractionQuota('rating', uid);
    const owner = db.doc(`users/${ownerUid}`);
    const profile = db.doc(`public_profiles/${ownerUid}`);
    const ref = profile.collection('public_photos').doc(photoId);
    const vote = ref.collection('ratings').doc(uid);
    const result = await db.runTransaction(async (tx) => {
      await assertPublicMediaConsumptionAccessInTransaction(tx, uid);
      if (uid !== ownerUid) {
        await assertNoActiveBilateralBlockInTransaction(tx, uid, ownerUid, 'Foto indisponível.');
      }
      const [account, parent, published, projection, existing] = await Promise.all([
        tx.get(owner), tx.get(profile), tx.get(owner.collection('photo_publications').doc(photoId)),
        tx.get(ref), tx.get(vote),
      ]);
      const nowMs = Date.now();
      const photo = projection.data();
      const publication = published.data();
      const exposure = evaluatePublicMediaOwnerExposure({
        publicProfile: parent.data(),
        canonicalOwnerLifecycleAllowed: evaluateCanonicalOwnerLifecycle(account.data() ?? null, nowMs).allowed,
        viewerBlocked: false,
        nowMs,
      });
      if (!photo || !publication || photo.ownerUid !== ownerUid || photo.id !== photoId ||
          publication.ownerUid !== ownerUid || publication.photoId !== photoId ||
          photo.visibility !== 'PUBLIC' || publication.visibility !== 'PUBLIC' ||
          !isCurrentPublicPhotoAssetExposure({
            publicMedia: photo, publication, ownerExposureAllowed: exposure.allowed,
            nowMs, viewerIsOwner: uid === ownerUid, viewerIsFriend: false,
          })) {
        throw new HttpsError('not-found', 'Foto indisponível.');
      }
      const version = photo.assetVersion ?? photo.publishedAt;
      if (!Number.isSafeInteger(version) || version <= 0 ||
          version !== (publication.assetVersion ?? publication.publishedAt) ||
          ((action !== 'read' || assetVersion !== undefined) && assetVersion !== version)) {
        throw new HttpsError('failed-precondition', 'Reabra a foto para avaliar a versão atual.');
      }
      if (photo.reactionsEnabled !== true || publication.reactionsEnabled !== true) {
        throw new HttpsError('failed-precondition', 'Avaliações desabilitadas.');
      }
      const stored = existing.data();
      const current = stored?.assetVersion === version ? stored : undefined;
      const previous = normalizeRating(current?.rating);
      if (current && (current.uid !== uid || previous === null)) {
        throw new HttpsError('failed-precondition', 'Avaliação inconsistente.');
      }
      const count = normalizeMediaCount(photo.ratingsCount);
      if (action === 'read' || (action === 'set' && previous === rating) ||
          (action === 'remove' && previous === null)) {
        return {
          changed: false, rating: previous, ratingsCount: count,
          ratingAverage: photo.ratingAverage ?? 0, assetVersion: version,
        };
      }
      const aggregate = action === 'set'
        ? nextAggregate(photo, previous, rating!)
        : removeRating(photo, previous);
      const score = buildMediaEngagementScore({
        reactionsCount: normalizeMediaCount(photo.reactionsCount ?? photo.likesCount),
        commentsCount: normalizeMediaCount(photo.commentsCount),
        ratingsCount: aggregate.ratingsCount,
        ratingAverage: aggregate.ratingAverage,
        currentBreakdown: photo.scoreBreakdown,
      });
      if (action === 'remove') {
        tx.delete(vote);
      } else {
        tx.set(vote, {
          uid, rating, assetVersion: version, createdAt: current?.createdAt ?? nowMs, updatedAt: nowMs,
        });
      }
      tx.update(ref, {
        ...aggregate,
        engagementScore: score.engagementScore,
        score: score.score,
        scoreBreakdown: score.scoreBreakdown,
        updatedAt: nowMs,
      });
      return {
        changed: true, rating: action === 'remove' ? null : rating,
        ratingsCount: aggregate.ratingsCount,
        ratingAverage: aggregate.ratingAverage,
        assetVersion: version,
      };
    });
    const { changed, ...summary } = result;
    if (changed) await observeAuthorRatings(db, ownerUid, {
      actorUid: uid, kind: 'photo', itemId: photoId,
    });
    return summary;
  }
);
