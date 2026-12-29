// OBSERVE_ONLY. The caller provides a frozen, authorized snapshot in actor
// order. Server-side sorting of temporary totals bounds the chronological pass.
import type { DocumentReference, Timestamp, Transaction } from 'firebase-admin/firestore';
import { MEDIA_REBUILD_PAGE_SIZE, type MediaPulse, type MediaWindow } from './media-signal-window.shadow';

export interface RebuildSource {
  snapshotId: string;
  // Persisted sources update the manifest atomically with every input change.
  // Existing immutable in-memory fixtures have no manifest.
  manifestVersion?: Timestamp;
  target: string;
  assetVersion: number;
  through: number;
  count: number;
  eligible: true;
}

interface Progress {
  count: number;
  offset: number;
  emitted: number;
  consumed: number;
  actor: string;
  aggregate: string;
  key: string;
  ready: boolean;
}

export function pagedMediaStore<E, A, S, C extends { state: S }, R>(
  job: DocumentReference, window: MediaWindow, source: RebuildSource,
  prepare: (window: MediaWindow, page: readonly E[], prior: A | null, last: boolean) =>
    { cursor: A | null; pulses: MediaPulse[] },
  fold: (window: MediaWindow, page: MediaPulse[], prior: C | null, last: boolean) => C,
  publish: (state: S) => Promise<R>
) {
  const { count } = source;
  if (!source.snapshotId || source.eligible !== true || source.target !== window.target ||
      source.assetVersion !== window.assetVersion || source.through !== window.through ||
      !Number.isSafeInteger(count) || count < 0) throw new Error('Invalid rebuild source');
  const rows = job.collection('totals');
  const db = job.firestore;
  const { manifestVersion, snapshotId } = source;
  async function loadProgress(tx?: Transaction): Promise<Progress> {
    if (!manifestVersion) {
      const snapshot = tx ? await tx.get(job) : await job.get();
      return read(snapshot.data() as Progress | undefined);
    }
    const manifest = job.parent.doc(snapshotId);
    const [snapshot, marker] = tx
      ? await tx.getAll(job, manifest)
      : await db.getAll(job, manifest);
    if (!marker.updateTime?.isEqual(manifestVersion)) throw new Error('Stale media history');
    return read(snapshot.data() as Progress | undefined);
  }

  function read(data: Progress | undefined): Progress {
    if (data && data.count !== count) throw new Error('Changed rebuild source');
    return data ?? {
      count, offset: 0, emitted: 0, consumed: 0, actor: 'null', aggregate: 'null', key: '', ready: false,
    };
  }

  async function progress() {
    const { offset, consumed, ready } = await loadProgress();
    return { offset, consumed, ready };
  }

  async function append(offset: number, page: readonly E[]) {
    return db.runTransaction(async tx => {
      const state = await loadProgress(tx);
      const next = offset + page.length;
      if (offset !== state.offset || next > count || !page.length || page.length > MEDIA_REBUILD_PAGE_SIZE) {
        throw new Error('Invalid rebuild offset');
      }
      const result = prepare(window, page, JSON.parse(state.actor) as A | null, next === count);
      for (const pulse of result.pulses) {
        const key = String(pulse.at).padStart(16, '0') + '-' + String(state.emitted++).padStart(16, '0');
        tx.create(rows.doc(), { key, pulse });
      }
      tx.set(job, { ...state, offset: next, actor: JSON.stringify(result.cursor) });
      return next;
    });
  }

  async function reduce(limit = MEDIA_REBUILD_PAGE_SIZE) {
    if (!Number.isInteger(limit) || limit < 1 || limit > MEDIA_REBUILD_PAGE_SIZE) throw new Error('Invalid page size');
    return db.runTransaction(async tx => {
      const state = await loadProgress(tx);
      if (state.offset !== count) throw new Error('Incomplete rebuild source');
      if (state.ready) return true;
      const batch = await tx.get(rows.orderBy('key').startAfter(state.key).limit(limit));
      const consumed = state.consumed + batch.size;
      if (consumed > state.emitted || (batch.size < limit && consumed !== state.emitted)) {
        throw new Error('Missing rebuild totals');
      }
      const ready = consumed === state.emitted;
      const pulses = batch.docs.map(doc => doc.get('pulse') as MediaPulse);
      const next = fold(window, pulses, JSON.parse(state.aggregate) as C | null, ready);
      const key = batch.docs[batch.size - 1]?.get('key') ?? state.key;
      tx.set(job, { ...state, key, consumed, aggregate: JSON.stringify(next), ready });
      return ready;
    });
  }

  async function finish() {
    const state = await loadProgress();
    if (!state.ready || state.offset !== count || state.consumed !== state.emitted) {
      throw new Error('Incomplete media rebuild');
    }
    // Publication retains the original window/version/expected-digest transaction.
    return publish((JSON.parse(state.aggregate) as C).state);
  }

  return { progress, append, reduce, finish };
}
