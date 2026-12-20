// OBSERVE_ONLY. These immutable fragments contain totals, never participant IDs.
import { createHash } from 'node:crypto';
import { SIGNAL_RELEVANCE_VERSION } from '../signal-relevance.shadow';
import { VIDEO_RETENTION_MAX_BASIS_POINTS } from './video-retention-score';

export const MEDIA_PARTITIONS = 16;
const MAX_TIMESTAMPS = 1000;

export interface MediaWindow {
  owner: string;
  target: string;
  kind: 'photo' | 'video';
  assetVersion: number;
  after: number;
  through: number;
  revision?: string;
}

export interface MediaPulse {
  at: number;
  reactions: number;
  ratingTotal: number;
  ratingCount: number;
  comments: number;
  views: number;
  unique: number;
  retentionSum: number;
  retentionCount: number;
}

export interface MediaFragment {
  windowId: string;
  partition: number;
  pulses: MediaPulse[];
}

export function mediaPartition(actor: string) {
  // Stable FNV-1a routing only. Never use as an identity or deduplication key.
  let hash = 2166136261;
  for (let i = 0; i < actor.length; i++) hash = Math.imul(hash ^ actor.charCodeAt(i), 16777619);
  return (hash >>> 0) % MEDIA_PARTITIONS;
}

export function mediaStreamId(window: MediaWindow) {
  const { owner, target, kind, assetVersion, after, through } = window;
  if (!owner || !target || !['photo', 'video'].includes(kind) || !Number.isSafeInteger(assetVersion) ||
      assetVersion <= 0 || !Number.isSafeInteger(after) || after < 0 ||
      !Number.isSafeInteger(through) || through <= after) throw new Error('Invalid media window');
  return JSON.stringify([SIGNAL_RELEVANCE_VERSION, MEDIA_PARTITIONS, owner, target, kind, assetVersion]);
}

export function mediaWindowId(window: MediaWindow) {
  const parts = [mediaStreamId(window), window.after, window.through];
  // Preserve every pre-correction fragment ID. A corrected baseline must
  // never accept fragments prepared against superseded actor histories.
  if (window.revision !== undefined) {
    if (!/^[a-f0-9]{64}$/.test(window.revision)) throw new Error('Invalid media revision');
    parts.push(window.revision);
  }
  const key = JSON.stringify(parts);
  return createHash('sha256').update(key).digest('hex');
}

const fields = [
  'views', 'unique', 'reactions', 'ratingTotal', 'ratingCount', 'comments', 'retentionSum', 'retentionCount',
] as const;

export function validateFragment(window: MediaWindow, fragment: MediaFragment) {
  const { partition, pulses } = fragment;
  if (!Array.isArray(pulses) || Object.keys(fragment).length !== 3 ||
      fragment.windowId !== mediaWindowId(window) || !Number.isInteger(partition) ||
      partition < 0 || partition >= MEDIA_PARTITIONS || pulses.length > MAX_TIMESTAMPS) {
    throw new Error('Invalid media fragment');
  }
  let last = window.after;
  for (const pulse of pulses) {
    if (Object.keys(pulse).length !== fields.length + 1 ||
        !Number.isSafeInteger(pulse.at) || pulse.at <= last || pulse.at > window.through ||
        fields.some(field => !Number.isSafeInteger(pulse[field]) || pulse[field] < 0) ||
        pulse.ratingTotal < pulse.ratingCount || pulse.ratingTotal > 5 * pulse.ratingCount ||
        pulse.unique > pulse.views || pulse.retentionSum < pulse.retentionCount ||
        pulse.retentionSum > pulse.retentionCount * VIDEO_RETENTION_MAX_BASIS_POINTS) {
      throw new Error('Invalid media pulse');
    }
    last = pulse.at;
  }
}

export const MEDIA_REBUILD_PAGE_SIZE = 128;

export function addMediaPulse(row: MediaPulse, pulse: MediaPulse) {
  if (row.at !== pulse.at) throw new Error('Different media timestamps');
  for (const field of fields) {
    row[field] += pulse[field];
    if (!Number.isSafeInteger(row[field])) throw new Error('Media pulse overflow');
  }
}

export function mergeMediaFragments(window: MediaWindow, fragments: readonly MediaFragment[]) {
  const seen = new Map<number, string>();
  const rows = new Map<number, MediaPulse>();
  for (const fragment of fragments) {
    validateFragment(window, fragment);
    const { partition, pulses } = fragment;
    const digest = createHash('sha256').update(JSON.stringify(
      pulses.map(row => [row.at, ...fields.map(field => row[field])])
    )).digest('hex');
    if (seen.has(partition)) {
      if (seen.get(partition) !== digest) throw new Error('Conflicting media fragment');
      continue;
    }
    seen.set(partition, digest);
    for (const pulse of pulses) {
      const row = rows.get(pulse.at);
      if (!row) rows.set(pulse.at, { ...pulse });
      else addMediaPulse(row, pulse);
    }
  }
  if (seen.size !== MEDIA_PARTITIONS) throw new Error('Incomplete media window');
  const ordered = Array.from({ length: MEDIA_PARTITIONS }, (_, i) => seen.get(i));
  const digest = createHash('sha256').update(JSON.stringify([mediaWindowId(window), ordered])).digest('hex');
  return { digest, pulses: [...rows.values()].sort((a, b) => a.at - b.at) };
}
