// R1.6.27 OBSERVE_ONLY. Emulator adapter, no trigger or public score write.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { DocumentData, Firestore } from 'firebase-admin/firestore';
import {
  MEDIA_PARTITIONS, mediaStreamId, mediaWindowId, validateFragment,
  type MediaFragment, type MediaWindow,
} from './media-signal-window.shadow';

interface StoredState {
  stream: string;
  digest: string;
  state: { measuredAt: number; target: string; kind: string };
}

function alreadyExists(error: unknown) {
  return (error as { code?: number } | null)?.code === 6;
}

export function mediaWindowStore<T extends StoredState>(
  db: Firestore, input: MediaWindow,
  advance: (window: MediaWindow, fragments: MediaFragment[], previous?: T) => T
) {
  if (!process.env.GCLOUD_PROJECT?.startsWith('demo-') ||
      !/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? '')) {
    throw new Error('Media window storage requires a local demo emulator');
  }
  const window = { ...input };
  const stream = mediaStreamId(window);
  const windowId = mediaWindowId(window);
  const { owner, target, kind, after, through } = window;
  const parts = target.split('/');
  const collection = kind === 'photo' ? 'public_photos' : 'public_videos';
  if (parts.length !== 4 || parts[0] !== 'public_profiles' || parts[1] !== owner ||
      parts[2] !== collection || !parts[3]) throw new Error('Invalid media path');

  const media = db.doc(target);
  const records = media.collection('testSignalWindows');
  const key = (label: string, time: number) =>
    createHash('sha256').update(JSON.stringify([stream, label, time])).digest('hex');
  const link = records.doc(key('successor', after));
  const end = records.doc(key('checkpoint', through));
  const start = records.doc(key('checkpoint', after));
  const refs = Array.from({ length: MEDIA_PARTITIONS }, (_, i) => records.doc(i + '-' + windowId));

  function checkpoint(data: DocumentData | undefined, time: number): T {
    const value = data?.checkpoint as T | undefined;
    if (!value || value.stream !== stream || value.state?.measuredAt !== time ||
        value.state.target !== target || value.state.kind !== kind || !value.digest) {
      throw new Error('Missing or invalid media predecessor');
    }
    return value;
  }

  async function persist(fragment: MediaFragment) {
    validateFragment(window, fragment);
    const ref = refs[fragment.partition];
    try {
      await ref.create(fragment);
      return 'created';
    } catch (error) {
      if (!alreadyExists(error)) throw error;
      if (!isDeepStrictEqual((await ref.get()).data(), fragment)) throw new Error('Conflicting media fragment');
      return 'replayed';
    }
  }

  async function commitWindow() {
    return db.runTransaction(async tx => {
      const [source, successor, result] = await tx.getAll(media, link, end);
      if (source.get('assetVersion') !== window.assetVersion || source.get('ownerUid') !== owner) {
        throw new Error('Stale media version');
      }
      if (successor.exists || result.exists) {
        if (successor.get('windowId') !== windowId || result.get('windowId') !== windowId) {
          throw new Error('Conflicting media successor');
        }
        const saved = checkpoint(result.data(), through);
        if (successor.get('digest') !== saved.digest) throw new Error('Inconsistent media checkpoint');
        return { status: 'replayed' as const, checkpoint: saved };
      }
      const previous = after === 0 ? undefined : checkpoint((await tx.get(start)).data(), after);
      const snapshots = await tx.getAll(...refs);
      const missing = snapshots.flatMap((doc, i) => doc.exists ? [] : [i]);
      if (missing.length) return { status: 'pending' as const, missing };
      const fragments = snapshots.map((doc, i) => {
        const fragment = doc.data() as MediaFragment;
        if (fragment.partition !== i) throw new Error('Misplaced media fragment');
        return fragment;
      });
      const next = advance(window, fragments, previous);
      // Only one successor per boundary. No mutable head shared by every batch.
      tx.create(link, { windowId, digest: next.digest, through });
      tx.create(end, { windowId, checkpoint: next });
      return { status: 'closed' as const, checkpoint: next };
    });
  }

  async function close() {
    try {
      return await commitWindow();
    } catch (error) {
      // A competing create can win after the transaction read. Resolve the
      // winner once, applying the exact same receipt and version checks.
      if (!alreadyExists(error)) throw error;
      return commitWindow();
    }
  }

  return { persist, close };
}
