import { type Firestore } from 'firebase-admin/firestore';
import * as logger from 'firebase-functions/logger';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { FUNCTIONS_REGION } from '../../config/functions-region';
import { db } from '../../firebaseApp';
import {
  RATING_REPLAY_BATCH, reconcileAuthorRatings, repairAuthorRatings, type RatingReplay,
} from './author-rating-observation.service';

const PAGE = { author_rating_observations: 4, contributors: 16, ratings: 64 } as const;
const OWNERS_PER_GROUP = 4;
const STOP_AFTER_MS = 180_000;
const groups = ['author_rating_observations', 'contributors', 'ratings'] as const;
type Group = typeof groups[number];
type Row = { path: string; owner?: string };

// Traverse document names only. A missing parent does not hide a subcollection.
// Never pass paths from another domain to the repair transaction.
async function readPage(store: Firestore, group: Group, position?: string) {
  const prefix = group === 'ratings' ? 'public_profiles' : 'users';
  const start = position?.startsWith(prefix + '/') ? position : prefix + '/!';
  const page = await store.collectionGroup(group).orderBy('__name__')
    .startAfter(start).endBefore(prefix + '/~').limit(PAGE[group]).select().get();
  return page.docs.map(doc => doc.ref.path);
}

export async function runAuthorRatingMaintenance(store: Firestore) {
  const started = Date.now();
  const cursor = store.doc('author_rating_maintenance/v1');
  const snapshot = await cursor.get();
  const next: Record<string, string | null> = {};
  const targets = new Map<string, RatingReplay[]>();
  const pages = new Map<Group, { rows: Row[]; complete: boolean }>();
  const counts: Record<string, number> = { replayReads: 0, replayWrites: 0, batches: 0, scanned: 0 };
  for (const group of groups) {
    const paths = await readPage(store, group, snapshot.get(group));
    counts.scanned += paths.length;
    const rows: Row[] = [];
    const owners = new Set<string>();
    for (const path of paths) {
      const match = /^public_profiles\/([\w-]{1,128})\/public_(photo|video)s\/([\w-]{1,128})\/ratings\/([\w-]{1,128})$/
        .exec(path);
      const state = /^users\/([\w-]{1,128})\/author_rating_observations\/v1(?:\/contributors\/([\w-]{1,128}))?$/
        .exec(path);
      const uid = match?.[1] ?? state?.[1];
      if (!uid) {
        rows.push({ path });
        continue;
      }
      if (!owners.has(uid) && owners.size >= OWNERS_PER_GROUP) break;
      owners.add(uid);
      rows.push({ path, owner: uid });
      const changes = targets.get(uid) ?? [];
      if (match && uid !== match[4]) {
        changes.push({ actorUid: match[4], itemId: match[3], kind: match[2] === 'photo' ? 'photo' : 'video' });
      } else if (state?.[2] && state[2] !== uid) {
        changes.push({ actorUid: state[2] });
      }
      targets.set(uid, changes);
    }
    pages.set(group, { rows, complete: rows.length === paths.length && paths.length < PAGE[group] });
  }
  const finished = new Set<string>();
  for (const [uid, changes] of targets) {
    if (Date.now() - started >= STOP_AFTER_MS) break;
    try {
      const status = await repairAuthorRatings(store, uid);
      counts[status] = (counts[status] ?? 0) + 1;
      if (['vote_limit', 'item_limit', 'actor_limit', 'actor_item_limit', 'unverified_asset'].includes(status)) {
        // One rollup lock per batch. Group the same voter before slicing.
        changes.sort((a, b) => a.actorUid.localeCompare(b.actorUid));
        for (let i = 0; i < Math.max(1, changes.length); i += RATING_REPLAY_BATCH) {
          const batch = changes.slice(i, i + RATING_REPLAY_BATCH);
          const result = await reconcileAuthorRatings(store, uid, batch);
          counts.replayReads += result.reads ?? 0;
          counts.replayWrites += result.writes ?? 0;
          counts.batches++;
        }
      }
    } catch {
      // One failing owner must not indefinitely starve the rest of the page.
      counts.failed = (counts.failed ?? 0) + 1;
    }
    finished.add(uid);
  }
  // Only advance past the contiguous processed prefix of each group.
  for (const [group, { rows, complete }] of pages) {
    let last = snapshot.get(group) ?? null;
    let consumed = 0;
    for (const row of rows) {
      if (row.owner && !finished.has(row.owner)) break;
      last = row.path;
      consumed++;
    }
    next[group] = complete && consumed === rows.length ? null : last;
    counts[group + 'Processed'] = consumed;
  }
  counts.deferredOwners = targets.size - finished.size;
  // A concurrent run must never move a cursor backwards.
  await store.runTransaction(async tx => {
    const current = await tx.get(cursor);
    if (current.exists !== snapshot.exists ||
        (current.exists && !current.updateTime?.isEqual(snapshot.updateTime!))) return;
    // Keep a versioned, path-free end marker. Deletion would let a stale
    // first page mistake a completed cycle for the initial missing cursor.
    // Do not rewrite an idle marker or create one for single-page scans.
    if (Object.values(next).some(Boolean) ||
        (current.exists && groups.some(group => current.get(group) != null))) {
      tx.set(cursor, next);
    }
  });
  return counts;
}

export const maintainAuthorRatingObservations = onSchedule({
  region: FUNCTIONS_REGION,
  schedule: 'every 10 minutes',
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
