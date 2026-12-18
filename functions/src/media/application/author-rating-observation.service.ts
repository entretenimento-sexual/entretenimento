import type { Firestore } from 'firebase-admin/firestore';
import * as logger from 'firebase-functions/logger';
import { HttpsError } from 'firebase-functions/v2/https';
import { evaluateCanonicalOwnerLifecycle } from '../../account_lifecycle/public-owner-exposure.policy';
import {
  buildBilateralBlockPaths,
  isBilateralBlockActive,
} from '../../friendship/application/bilateral-block-access.policy';
import { calculateAuthorRatingCredit } from '../../scoring/profile/author-rating-credit.policy';
import { assertPublicMediaConsumptionAccessData } from './public-media-consumption-access.policy';
import { evaluatePublicMediaOwnerExposure, isCurrentPublicMediaAssetExposure } from './public-media-exposure.policy';
import { normalizeVideoPublicationSettings } from './video-publication-settings';
import { normalizeVideoRating } from './video-rating-aggregate';

const MAX_ITEMS_PER_KIND = 5;
const MAX_VOTES = 20;
const WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const validId = (id: string) => /^[A-Za-z0-9_-]{1,128}$/.test(id);

// Never persist, expose to callers, or use a truncated prefix as a score.
// Each run rechecks the complete bounded snapshot, including both block paths.
export async function readAuthorRatingObservation(db: Firestore, ownerUid: string) {
  if (!validId(ownerUid)) return { status: 'ineligible' };
  const user = db.collection('users').doc(ownerUid);
  const profile = db.collection('public_profiles').doc(ownerUid);
  return db.runTransaction(async tx => {
    const [owner, parent] = await tx.getAll(user, profile);
    const now = Date.now();
    const exposure = evaluatePublicMediaOwnerExposure({
      publicProfile: parent.data(),
      canonicalOwnerLifecycleAllowed: evaluateCanonicalOwnerLifecycle(owner.data() ?? null, now).allowed,
      viewerBlocked: false, nowMs: now,
    });
    if (!exposure.allowed) return { status: 'ineligible' };
    const rows = new Map<string, Map<string, number>>();
    let scanned = 0;
    let unversioned = 0;
    for (const kind of ['photo', 'video'] as const) {
      const media = await tx.get(profile.collection('public_' + kind + 's').limit(MAX_ITEMS_PER_KIND + 1));
      if (media.size > MAX_ITEMS_PER_KIND) return { status: 'item_limit' };
      for (const doc of media.docs) {
        const item = doc.data();
        if (item.ownerUid !== ownerUid || item.id !== doc.id || item.visibility !== 'PUBLIC') continue;
        const publication = (await tx.get(user.collection(kind + '_publications').doc(doc.id))).data();
        if (!publication || publication.ownerUid !== ownerUid || publication[kind + 'Id'] !== doc.id ||
            !isCurrentPublicMediaAssetExposure({
              allowedVisibilities: ['PUBLIC'],
              publicMedia: item, publication, ownerExposureAllowed: exposure.allowed, nowMs: now,
            })) continue;
        const enabled = kind === 'photo'
          ? item.reactionsEnabled === true && publication.reactionsEnabled === true
          : item.ratingsEnabled === true && normalizeVideoPublicationSettings(publication).ratingsEnabled;
        if (!enabled) continue;
        const version = item.assetVersion ?? item.publishedAt;
        if (!Number.isSafeInteger(version) || version <= 0 ||
            version !== (publication.assetVersion ?? publication.publishedAt)) {
          return { status: 'unverified_asset' };
        }
        const votes = await tx.get(doc.ref.collection('ratings').limit(MAX_VOTES - scanned + 1));
        scanned += votes.size;
        if (scanned > MAX_VOTES) return { status: 'vote_limit' };
        for (const vote of votes.docs) {
          const data = vote.data();
          const uid = vote.id;
          const rating = normalizeVideoRating(data.rating);
          if (!validId(uid) || uid === ownerUid || data.uid !== uid || rating === null) continue;
          if (data.assetVersion == null) {
            unversioned++;
            continue;
          }
          if (data.assetVersion !== version || !Number.isSafeInteger(data.createdAt) ||
              data.createdAt < version || data.createdAt > now || now - data.createdAt >= WINDOW_MS) continue;
          const items = rows.get(uid) ?? new Map<string, number>();
          items.set(kind + '/' + doc.id, rating);
          rows.set(uid, items);
        }
      }
    }
    const actors = [...rows.keys()];
    if (actors.length) {
      const refs = actors.flatMap(uid => [
        db.collection('users').doc(uid),
        ...buildBilateralBlockPaths(uid, ownerUid).map(path => db.doc(path)),
      ]);
      const docs = await tx.getAll(...refs);
      actors.forEach((uid, i) => {
        const offset = i * 3;
        if (isBilateralBlockActive({
          actorBlock: docs[offset + 1].data(), targetBlock: docs[offset + 2].data(),
        })) {
          rows.delete(uid);
          return;
        }
        try {
          assertPublicMediaConsumptionAccessData(docs[offset].data());
        } catch (error) {
          if (!(error instanceof HttpsError)) throw error;
          rows.delete(uid);
        }
      });
    }
    return {
      status: 'observed', scanned, unversioned, eligibleActors: rows.size,
      credit: calculateAuthorRatingCredit(rows),
    };
  }, { readOnly: true });
}

// Explicit server opt-in. Never log identifiers or raw errors. A committed
// product action must not be retried because observation failed.
export async function observeAuthorRatings(db: Firestore, ownerUid: string): Promise<void> {
  if (process.env['AUTHOR_RATING_OBSERVATION'] !== 'true') return;
  try {
    const result = await readAuthorRatingObservation(db, ownerUid);
    logger.info('author_rating_observation', { mode: 'OBSERVE_ONLY', ...result });
  } catch {
    logger.warn('author_rating_observation_unavailable');
  }
}
