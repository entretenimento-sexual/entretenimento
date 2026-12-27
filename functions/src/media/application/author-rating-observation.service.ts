import type { DocumentData, DocumentReference, Firestore, Transaction } from 'firebase-admin/firestore';
import * as logger from 'firebase-functions/logger';
import { HttpsError } from 'firebase-functions/v2/https';
import { evaluateCanonicalOwnerLifecycle } from '../../account_lifecycle/public-owner-exposure.policy';
import {
  buildBilateralBlockPaths,
  isBilateralBlockActive,
} from '../../friendship/application/bilateral-block-access.policy';
import {
  authorRatingPoints, authorRatingUnits, calculateAuthorRatingCredit,
} from '../../scoring/profile/author-rating-credit.policy';
import { validUid as validId } from '../../scoring/profile/author-credit.policy';
import { assertPublicMediaConsumptionAccessData } from './public-media-consumption-access.policy';
import { evaluatePublicMediaOwnerExposure, isCurrentPublicMediaAssetExposure } from './public-media-exposure.policy';
import { normalizeVideoPublicationSettings } from './video-publication-settings';
import { normalizeVideoRating } from './video-rating-aggregate';

const MAX_ITEMS_PER_KIND = 5;
const MAX_VOTES = 20;
export const AUTHOR_RATING_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

type Data = DocumentData;
type Kind = 'photo' | 'video';
interface RatingChange { actorUid: string; kind: Kind; itemId: string }

function currentVersion(ownerUid: string, kind: Kind, id: string, item: Data | undefined,
  publication: Data | undefined, now: number): number | null | undefined {
  if (!item || item.ownerUid !== ownerUid || item.id !== id || item.visibility !== 'PUBLIC' ||
      !publication || publication.ownerUid !== ownerUid || publication[kind + 'Id'] !== id ||
      !isCurrentPublicMediaAssetExposure({
        allowedVisibilities: ['PUBLIC'], publicMedia: item, publication, ownerExposureAllowed: true, nowMs: now,
      })) return undefined;
  const enabled = kind === 'photo'
    ? item.reactionsEnabled === true && publication.reactionsEnabled === true
    : item.ratingsEnabled === true && normalizeVideoPublicationSettings(publication).ratingsEnabled;
  if (!enabled) return undefined;
  const version = item.assetVersion ?? item.publishedAt;
  return Number.isSafeInteger(version) && version > 0 &&
    version === (publication.assetVersion ?? publication.publishedAt) ? version : null;
}

function currentVote(data: Data | undefined, uid: string, version: number, now: number) {
  if (!data || data.uid !== uid || data.assetVersion !== version || !Number.isSafeInteger(data.createdAt) ||
      data.createdAt < version || data.createdAt > now || now - data.createdAt >= AUTHOR_RATING_WINDOW_MS) return null;
  return normalizeVideoRating(data.rating);
}

function canContribute(user: Data | undefined, actorBlock: Data | undefined, targetBlock: Data | undefined) {
  if (isBilateralBlockActive({ actorBlock, targetBlock })) return false;
  try {
    assertPublicMediaConsumptionAccessData(user);
    return true;
  } catch (error) {
    if (!(error instanceof HttpsError)) throw error;
    return false;
  }
}

// Never persist, expose to callers, or use a truncated prefix as a score.
// Each run rechecks the complete bounded snapshot, including both block paths.
export async function readAuthorRatingObservation(db: Firestore, ownerUid: string) {
  if (!validId(ownerUid)) return { status: 'ineligible' };
  return db.runTransaction(tx => readSnapshot(db, tx, ownerUid, new Map()), { readOnly: true });
}

// The full read and the repair must use the very same transaction snapshot.
async function readSnapshot(
  db: Firestore, tx: Transaction, ownerUid: string, rows: Map<string, Map<string, number>>
) {
  const user = db.collection('users').doc(ownerUid);
  const profile = db.collection('public_profiles').doc(ownerUid);
  const [owner, parent] = await tx.getAll(user, profile);
  const now = Date.now();
  if (!authorRatingOwnerEligible(owner.data(), parent.data(), now)) return { status: 'ineligible' };
  let scanned = 0;
  let unversioned = 0;
  for (const kind of ['photo', 'video'] as const) {
    const media = await tx.get(profile.collection('public_' + kind + 's').limit(MAX_ITEMS_PER_KIND + 1));
    if (media.size > MAX_ITEMS_PER_KIND) return { status: 'item_limit' };
    for (const doc of media.docs) {
      const item = doc.data();
      if (item.ownerUid !== ownerUid || item.id !== doc.id || item.visibility !== 'PUBLIC') continue;
      const publication = (await tx.get(user.collection(kind + '_publications').doc(doc.id))).data();
      const version = currentVersion(ownerUid, kind, doc.id, item, publication, now);
      if (version === undefined) continue;
      if (version === null) return { status: 'unverified_asset' };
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
        if (currentVote(data, uid, version, now) === null) continue;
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
      if (!canContribute(docs[offset].data(), docs[offset + 1].data(), docs[offset + 2].data())) {
        rows.delete(uid);
      }
    });
  }
  return {
    status: 'observed', scanned, unversioned, eligibleActors: rows.size,
    credit: calculateAuthorRatingCredit(rows),
  };
}

// An observation cohort starts empty. Store only bounded item references and
// derived units in a server-private projection. Never trust event values.
// Recheck the least recently checked actor too, so quiet actors rotate out.
export const RATING_CACHE_ITEMS = 8;

// The cache size controls storage only. Larger pairs and legacy exclusions
// are rebuilt from the same scoped canonical votes used by the simulator.
export function authorRatingPairQuery(db: Firestore, owner: string, actor: string, from: number) {
  const prefix = 'public_profiles/' + owner;
  return db.collectionGroup('ratings').where('uid', '==', actor).where('createdAt', '>=', from)
    .where('__name__', '>=', db.doc(prefix)).where('__name__', '<', db.doc(prefix + '!'));
}

function cacheKeys(keys: string[]) {
  return keys.length > RATING_CACHE_ITEMS ? { rescan: true } : { keys };
}

export const RATING_REPLAY_BATCH = 8;
export type RatingReplay = RatingChange | { actorUid: string };

// Shared by reconciliation and the emulator's unified transaction.
// Build references without reading outside the caller's transaction.
export function buildAuthorRatingPlan(
  db: Firestore, ownerUid: string, uid: string, keys: ReadonlySet<string>, refs: Map<string, DocumentReference>
) {
  const user = db.collection('users').doc(ownerUid);
  const profile = db.collection('public_profiles').doc(ownerUid);
  function register(ref: DocumentReference) {
    refs.set(ref.path, ref);
    return ref.path;
  }
  const entries = [...keys].map(key => {
    const [kind, id] = key.split('/');
    if ((kind !== 'photo' && kind !== 'video') || !id || !validId(id)) throw new Error('Invalid item');
    const media = profile.collection('public_' + kind + 's').doc(id);
    return {
      key, kind: kind as Kind, id,
      media: register(media),
      publication: register(user.collection(kind + '_publications').doc(id)),
      vote: register(media.collection('ratings').doc(uid)),
    };
  });
  const [outgoing, incoming] = buildBilateralBlockPaths(uid, ownerUid);
  return {
    entries, account: register(db.collection('users').doc(uid)),
    outgoing: register(db.doc(outgoing)), incoming: register(db.doc(incoming)),
  };
}

export function resolveAuthorRatingItems(
  ownerUid: string, uid: string, plan: ReturnType<typeof buildAuthorRatingPlan>,
  data: ReadonlyMap<string, Data | undefined>, now: number
) {
  const account = data.get(plan.account);
  const allowed = canContribute(account, data.get(plan.outgoing), data.get(plan.incoming));
  const retained: string[] = [];
  const items = new Map<string, number>();
  plan.entries.forEach(entry => {
    const { kind, id, key } = entry;
    const item = data.get(entry.media);
    const publication = data.get(entry.publication);
    const vote = data.get(entry.vote);
    const revision = item?.assetVersion ?? item?.publishedAt;
    if (!Number.isSafeInteger(revision) || revision <= 0) return;
    const rating = currentVote(vote, uid, revision, now);
    if (rating === null) return;
    retained.push(key);
    if (allowed && currentVersion(ownerUid, kind, id, item, publication, now) === revision) {
      items.set(key, rating);
    }
  });
  return { retained, items };
}

export function authorRatingOwnerEligible(user: Data | undefined, profile: Data | undefined, now: number) {
  return evaluatePublicMediaOwnerExposure({
    publicProfile: profile,
    canonicalOwnerLifecycleAllowed: evaluateCanonicalOwnerLifecycle(user ?? null, now).allowed,
    viewerBlocked: false, nowMs: now,
  }).allowed;
}

export async function reconcileAuthorRatings(
  db: Firestore, ownerUid: string, change?: RatingChange | RatingReplay[]
) {
  const replay = Array.isArray(change);
  const events = Array.isArray(change) ? change : change ? [change] : [];
  if (!validId(ownerUid) || events.length > RATING_REPLAY_BATCH) {
    return { status: 'ineligible', reads: 0, writes: 0 };
  }
  const requested = new Map<string, Set<string>>();
  for (const event of events) {
    if (!validId(event.actorUid) || event.actorUid === ownerUid) {
      return { status: 'ineligible', reads: 0, writes: 0 };
    }
    const keys = requested.get(event.actorUid) ?? new Set<string>();
    if ('itemId' in event) {
      if (!validId(event.itemId) || !['photo', 'video'].includes(event.kind)) {
        return { status: 'ineligible', reads: 0, writes: 0 };
      }
      keys.add(event.kind + '/' + event.itemId);
    }
    requested.set(event.actorUid, keys);
  }
  const user = db.collection('users').doc(ownerUid);
  const profile = db.collection('public_profiles').doc(ownerUid);
  const rollup = user.collection('author_rating_observations').doc('v1');
  const actors = rollup.collection('contributors');
  return db.runTransaction(async tx => {
    const [owner, parent, totals] = await tx.getAll(user, profile, rollup);
    const now = Date.now();
    if (!authorRatingOwnerEligible(owner.data(), parent.data(), now)) {
      return { status: 'ineligible', reads: 3, writes: 0 };
    }
    if (totals.get('draining')) return { status: 'draining', reads: 3, writes: 0 };
    const oldest = await tx.get(actors.orderBy('checkedAt').limit(1));
    const pending = new Map<string, Data>();
    for (const doc of oldest.docs) pending.set(doc.id, doc.data());
    let reads = 3 + oldest.size;
    const missing = [...requested.keys()].filter(uid => !pending.has(uid)).map(uid => actors.doc(uid));
    if (missing.length) {
      for (const doc of await tx.getAll(...missing)) pending.set(doc.id, doc.data() ?? {});
      reads += missing.length;
    }
    let photos = totals.get('photos') ?? 0;
    let videos = totals.get('videos') ?? 0;
    let overflow = false;
    // A strictly increasing cursor prevents starvation on equal millisecond timestamps.
    const checkedAt = Math.max(now, (totals.get('checkedAt') ?? 0) + 1);
    const updates = new Map<string, Data | null>();
    const refs = new Map<string, DocumentReference>();
    const plans = new Map<string, ReturnType<typeof buildAuthorRatingPlan>>();
    for (const [uid, previous] of pending) {
      if (!validId(uid) || uid === ownerUid) throw new Error('Invalid observer key');
      photos -= previous.photos ?? 0;
      videos -= previous.videos ?? 0;
      const keys = new Set<string>(previous.keys ?? []);
      for (const key of requested.get(uid) ?? []) keys.add(key);
      if (previous.rescan || previous.excludedUntil || keys.size > RATING_CACHE_ITEMS) {
        keys.clear();
        const query = authorRatingPairQuery(db, ownerUid, uid, now - AUTHOR_RATING_WINDOW_MS)
          .orderBy('createdAt').orderBy('__name__');
        let page = query;
        for (;;) {
          const votes = await tx.get(page.limit(64));
          reads += votes.size;
          for (const vote of votes.docs) {
            const [root, owner, collection, id, child, voter, extra] = vote.ref.path.split('/');
            if (extra || root !== 'public_profiles' || owner !== ownerUid || child !== 'ratings' ||
                voter !== uid || !validId(id)) continue;
            if (collection === 'public_photos') keys.add('photo/' + id);
            if (collection === 'public_videos') keys.add('video/' + id);
          }
          if (votes.size < 64) break;
          page = query.startAfter(votes.docs[votes.size - 1]);
        }
      }
      if (!keys.size) {
        updates.set(uid, null);
        continue;
      }
      plans.set(uid, buildAuthorRatingPlan(db, ownerUid, uid, keys, refs));
    }
    // Shared publication and media documents are read once per transaction.
    const data = new Map<string, Data | undefined>();
    if (refs.size) {
      const documents = [...refs.values()];
      for (let i = 0; i < documents.length; i += 256) {
        const batch = await tx.getAll(...documents.slice(i, i + 256));
        for (const doc of batch) data.set(doc.ref.path, doc.data());
      }
      reads += refs.size;
    }
    for (const [uid, plan] of plans) {
      const account = data.get(plan.account);
      if (!account) {
        updates.set(uid, null);
        continue;
      }
      const { retained, items } = resolveAuthorRatingItems(ownerUid, uid, plan, data, now);
      if (retained.length > RATING_CACHE_ITEMS) overflow = true;
      const units = authorRatingUnits(items);
      photos += units.photos;
      videos += units.videos;
      const previous = pending.get(uid);
      if (replay && retained.length && uid !== oldest.docs[0]?.id &&
          previous?.photos === units.photos && previous?.videos === units.videos &&
          JSON.stringify(previous?.keys) === JSON.stringify(retained)) continue;
      updates.set(uid, retained.length ? { ...cacheKeys(retained), checkedAt, ...units } : null);
    }
    for (const [uid, state] of updates) {
      if (state) tx.set(actors.doc(uid), state);
      else tx.delete(actors.doc(uid));
    }
    photos = Math.max(0, photos);
    videos = Math.max(0, videos);
    if (updates.size) tx.set(rollup, { photos, videos, checkedAt });
    return {
      status: 'incremental_sample', reads, rechecked: pending.size,
      writes: updates.size ? updates.size + 1 : 0,
      overflow, sampleCredit: authorRatingPoints(photos, videos),
    };
  });
}

// Explicit server opt-in. Never log identifiers or raw errors. A committed
// product action must not be retried because observation failed.
export async function observeAuthorRatings(db: Firestore, ownerUid: string, change?: RatingChange): Promise<void> {
  if (process.env['AUTHOR_RATING_OBSERVATION'] !== 'true') return;
  try {
    const incremental = process.env['AUTHOR_RATING_INCREMENTAL'] === 'true';
    const result = incremental
      ? await reconcileAuthorRatings(db, ownerUid, change)
      : await readAuthorRatingObservation(db, ownerUid);
    logger.info('author_rating_observation', { mode: 'OBSERVE_ONLY', ...result });
  } catch {
    logger.warn('author_rating_observation_unavailable');
  }
}

// Server only. Restore even if the first post-commit notification was lost.
// Never replace an aggregate using a truncated snapshot or a stale read.
export async function repairAuthorRatings(db: Firestore, ownerUid: string) {
  if (!validId(ownerUid)) return 'invalid';
  const root = db.collection('users').doc(ownerUid).collection('author_rating_observations').doc('v1');
  const actors = root.collection('contributors');
  return db.runTransaction(async tx => {
    const rows = new Map<string, Map<string, number>>();
    const summary = await tx.get(root);
    const source = await readSnapshot(db, tx, ownerUid, rows);
    if (!summary.get('draining') && source.status !== 'observed' && source.status !== 'ineligible') {
      return source.status;
    }
    const previous = await tx.get(actors.limit(MAX_VOTES + 1));
    if (source.status === 'ineligible' || !rows.size || summary.get('draining')) {
      // Firestore does not cascade deletes. Drain orphaned children too.
      for (const doc of previous.docs.slice(0, MAX_VOTES)) tx.delete(doc.ref);
      if (previous.size > MAX_VOTES) {
        tx.set(root, { photos: 0, videos: 0, draining: true });
        return 'draining';
      }
      if (summary.get('draining') && source.status !== 'ineligible' && source.status !== 'observed') {
        tx.delete(root);
        return 'purged';
      }
      if (summary.get('draining') && rows.size) {
        tx.set(root, { photos: 0, videos: 0, checkedAt: Date.now() });
        return 'draining';
      }
      if (summary.exists) tx.delete(root);
      return summary.exists || previous.size ? 'purged' : 'empty';
    }
    if (previous.size > MAX_VOTES) return 'actor_limit';
    const existing = new Map(previous.docs.map(doc => [doc.id, doc]));
    let photos = 0;
    let videos = 0;
    let changed = false;
    const checkedAt = Date.now();
    for (const [uid, items] of rows) {
      const units = authorRatingUnits(items);
      photos += units.photos;
      videos += units.videos;
      const before = existing.get(uid)?.data();
      existing.delete(uid);
      const keys = [...items.keys()].sort();
      if (before && !before.excludedUntil && Number.isSafeInteger(before.checkedAt) &&
          before.photos === units.photos && before.videos === units.videos &&
          (keys.length > RATING_CACHE_ITEMS ? before.rescan === true :
            Array.isArray(before.keys) && JSON.stringify([...before.keys].sort()) === JSON.stringify(keys))) continue;
      tx.set(actors.doc(uid), { ...cacheKeys(keys), checkedAt, ...units });
      changed = true;
    }
    for (const doc of existing.values()) tx.delete(doc.ref);
    if (!changed && !existing.size && !summary.get('draining') &&
        summary.get('photos') === photos && summary.get('videos') === videos &&
        Number.isSafeInteger(summary.get('checkedAt'))) return 'verified';
    tx.set(root, { photos, videos, checkedAt });
    return 'repaired';
  });
}
