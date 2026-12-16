export const PRIVATE_VISIT_HISTORY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const PRIVATE_VISIT_HISTORY_CAPACITY = 50;

export interface PrivateVisitHistoryEntry {
  readonly targetUid: string;
  readonly visitedAtMs: number;
}
export interface PrivateVisitHistory {
  readonly version: 1;
  readonly generation: number;
  readonly entries: readonly PrivateVisitHistoryEntry[];
}
export interface PrivateVisitHistoryMutation {
  readonly history: PrivateVisitHistory;
  readonly applied: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function isUid(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}
export function isPrivateVisitHistoryGeneration(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

// A malformed response must not be treated as an empty or cleared history.
export function parsePrivateVisitHistory(value: unknown, viewerUid: string): PrivateVisitHistory | null {
  if (!isUid(viewerUid) || !isRecord(value) || value['version'] !== 1 ||
      !isPrivateVisitHistoryGeneration(value['generation']) || !Array.isArray(value['entries']) ||
      value['entries'].length > PRIVATE_VISIT_HISTORY_CAPACITY) return null;
  const entries: PrivateVisitHistoryEntry[] = [];
  const seen = new Set<string>();
  let previousTime = Number.MAX_SAFE_INTEGER;
  for (const entry of value['entries'] as unknown[]) {
    if (!isRecord(entry)) return null;
    const uid = entry['targetUid'];
    const time = entry['visitedAtMs'];
    if (!isUid(uid) || uid === viewerUid || seen.has(uid) ||
        !isPrivateVisitHistoryGeneration(time) || time === 0 || time > previousTime) return null;
    seen.add(uid);
    previousTime = time;
    entries.push({ targetUid: uid, visitedAtMs: time });
  }
  return { version: 1, generation: value['generation'], entries };
}
export function parsePrivateVisitHistoryEnvelope(value: unknown, viewerUid: string): PrivateVisitHistory | null {
  return isRecord(value) ? parsePrivateVisitHistory(value['history'], viewerUid) : null;
}
export function parsePrivateVisitHistoryMutation(value: unknown, viewerUid: string): PrivateVisitHistoryMutation | null {
  if (!isRecord(value) || typeof value['applied'] !== 'boolean') return null;
  const history = parsePrivateVisitHistory(value['history'], viewerUid);
  return history ? { history, applied: value['applied'] } : null;
}
