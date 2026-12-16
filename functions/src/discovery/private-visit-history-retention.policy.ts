import {
  PRIVATE_VISIT_HISTORY_MAX_AGE_MS,
  type PrivateVisitHistory,
} from './private-visit-history.policy';

export const PRIVATE_VISIT_HISTORY_COLLECTION = 'private_discovery_visit_histories';

export interface PrivateVisitHistoryDocument extends PrivateVisitHistory {
  readonly nextExpiryAtMs: number | null;
}

// This is an internal scheduling field, never returned by a callable.
export function buildPrivateVisitHistoryDocument(
  history: PrivateVisitHistory
): PrivateVisitHistoryDocument {
  const oldest = history.entries.reduce<number | null>((earliest, entry) =>
    earliest === null ? entry.visitedAtMs : Math.min(earliest, entry.visitedAtMs), null);
  return {
    version: history.version,
    generation: history.generation,
    entries: history.entries.map(({ targetUid, visitedAtMs }) => ({ targetUid, visitedAtMs })),
    nextExpiryAtMs: oldest === null ? null : oldest + PRIVATE_VISIT_HISTORY_MAX_AGE_MS,
  };
}

export function isPrivateVisitHistoryDocumentNormalized(
  stored: unknown, history: PrivateVisitHistory
): boolean {
  if (!stored || typeof stored !== 'object') return false;
  const data = stored as Partial<PrivateVisitHistoryDocument>;
  const expected = buildPrivateVisitHistoryDocument(history);
  return Object.keys(data).length === 4 && data.version === expected.version &&
    data.generation === expected.generation && data.nextExpiryAtMs === expected.nextExpiryAtMs &&
    Array.isArray(data.entries) && data.entries.length === expected.entries.length &&
    data.entries.every((entry, index) => {
      const normalized = expected.entries[index];
      return entry && typeof entry === 'object' && Object.keys(entry).length === 2 &&
        entry.targetUid === normalized.targetUid && entry.visitedAtMs === normalized.visitedAtMs;
    });
}
