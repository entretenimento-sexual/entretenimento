import { type Firestore } from 'firebase-admin/firestore';
import * as logger from 'firebase-functions/logger';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { FUNCTIONS_REGION } from '../../config/functions-region';
import { db } from '../../firebaseApp';
import { reconcileAuthorRatings, repairAuthorRatings } from './author-rating-observation.service';

const PAGE_SIZE = 4;
const groups = ['author_rating_observations', 'contributors', 'ratings'] as const;
type Group = typeof groups[number];
type Change = { actorUid: string; kind: 'photo' | 'video'; itemId: string };

// Traverse document names only. A missing parent does not hide a subcollection.
// Never pass paths from another domain to the repair transaction.
async function readPage(store: Firestore, group: Group, position?: string) {
  const prefix = group === 'ratings' ? 'public_profiles' : 'users';
  const start = position?.startsWith(prefix + '/') ? position : prefix + '/!';
  const page = await store.collectionGroup(group).orderBy('__name__')
    .startAfter(start).endBefore(prefix + '/~').limit(PAGE_SIZE).select().get();
  return {
    paths: page.docs.map(doc => doc.ref.path),
    next: page.size === PAGE_SIZE ? page.docs[PAGE_SIZE - 1].ref.path : null,
  };
}

export async function runAuthorRatingMaintenance(store: Firestore) {
  const cursor = store.doc('author_rating_maintenance/v1');
  const snapshot = await cursor.get();
  const next: Record<string, string | null> = {};
  const targets = new Map<string, Change[]>();
  for (const group of groups) {
    const page = await readPage(store, group, snapshot.get(group));
    next[group] = page.next;
    for (const path of page.paths) {
      const match = /^public_profiles\/([\w-]{1,128})\/public_(photo|video)s\/([\w-]{1,128})\/ratings\/([\w-]{1,128})$/
        .exec(path);
      if (match) {
        const [, uid, kind, itemId, actorUid] = match;
        const changes = targets.get(uid) ?? [];
        if (uid !== actorUid) changes.push({ actorUid, itemId, kind: kind === 'photo' ? 'photo' : 'video' });
        targets.set(uid, changes);
        continue;
      }
      const owner = /^users\/([\w-]{1,128})\/author_rating_observations\/v1(?:\/contributors\/[\w-]{1,128})?$/
        .exec(path)?.[1];
      if (owner && !targets.has(owner)) targets.set(owner, []);
    }
  }
  const counts: Record<string, number> = {};
  for (const [uid, changes] of targets) {
    try {
      const status = await repairAuthorRatings(store, uid);
      counts[status] = (counts[status] ?? 0) + 1;
      if (['vote_limit', 'item_limit', 'actor_limit', 'actor_item_limit', 'unverified_asset'].includes(status)) {
        // Only the incremental sample is valid beyond the full-read budget.
        if (!changes.length) await reconcileAuthorRatings(store, uid);
        for (const change of changes) await reconcileAuthorRatings(store, uid, change, true);
      }
    } catch {
      // Isolate one failing owner. The next complete pass will revisit it.
      counts.failed = (counts.failed ?? 0) + 1;
    }
  }
  // A concurrent run must never move a cursor backwards.
  await store.runTransaction(async tx => {
    const current = await tx.get(cursor);
    if (current.exists !== snapshot.exists ||
        (current.exists && !current.updateTime?.isEqual(snapshot.updateTime!))) return;
    if (Object.values(next).some(Boolean)) tx.set(cursor, next);
    else if (current.exists) tx.delete(cursor);
  });
  return counts;
}

export const maintainAuthorRatingObservations = onSchedule({
  region: FUNCTIONS_REGION,
  schedule: 'every 60 minutes',
  timeZone: 'America/Sao_Paulo',
  timeoutSeconds: 300,
  maxInstances: 1,
  retryCount: 1,
}, async () => {
  if (process.env['AUTHOR_RATING_OBSERVATION'] !== 'true' ||
      process.env['AUTHOR_RATING_INCREMENTAL'] !== 'true') return;
  const counts = await runAuthorRatingMaintenance(db);
  logger.info('author_rating_maintenance', { mode: 'OBSERVE_ONLY', counts });
});
