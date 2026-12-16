// Server-owned contract. No public projection, ranking or client storage.
export const PRIVATE_VISIT_HISTORY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const PRIVATE_VISIT_HISTORY_MAX_ENTRIES = 50;

export interface PrivateVisitEntry {
  readonly targetUid: string;
  readonly visitedAtMs: number;
}

export interface PrivateVisitHistory {
  readonly version: 1;
  // A clear advances the fence; delayed writes using an old fence are rejected.
  readonly generation: number;
  readonly entries: readonly PrivateVisitEntry[];
}

function isUid(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

function isCounter(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function requireContext(ownerUid: string, nowMs: number): void {
  if (!isUid(ownerUid) || !isCounter(nowMs) || nowMs === 0) {
    throw new Error('Invalid private visit history context.');
  }
}

export function readPrivateVisitHistory(
  stored: unknown, ownerUid: string, nowMs: number
): PrivateVisitHistory {
  requireContext(ownerUid, nowMs);
  if (stored === null) return { version: 1, generation: 0, entries: [] };
  if (typeof stored !== 'object' || stored === null) {
    throw new Error('Invalid private visit history document.');
  }
  const data = stored as Partial<PrivateVisitHistory>;
  if (data.version !== 1 || !isCounter(data.generation) || !Array.isArray(data.entries)) {
    throw new Error('Invalid private visit history document.');
  }
  const byUid = new Map<string, PrivateVisitEntry>();
  for (const raw of data.entries as readonly unknown[]) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Partial<PrivateVisitEntry>;
    if (!isUid(entry.targetUid) || entry.targetUid === ownerUid ||
        !isCounter(entry.visitedAtMs) || entry.visitedAtMs === 0 ||
        entry.visitedAtMs > nowMs || nowMs - entry.visitedAtMs >= PRIVATE_VISIT_HISTORY_MAX_AGE_MS) continue;
    const previous = byUid.get(entry.targetUid);
    if (!previous || previous.visitedAtMs < entry.visitedAtMs) {
      byUid.set(entry.targetUid, { targetUid: entry.targetUid, visitedAtMs: entry.visitedAtMs });
    }
  }
  return {
    version: 1,
    generation: data.generation,
    entries: [...byUid.values()].sort((a, b) => b.visitedAtMs - a.visitedAtMs)
      .slice(0, PRIVATE_VISIT_HISTORY_MAX_ENTRIES),
  };
}

export function recordPrivateVisit(
  stored: unknown, ownerUid: string, targetUid: string,
  expectedGeneration: number, nowMs: number
): { history: PrivateVisitHistory; applied: boolean } {
  const history = readPrivateVisitHistory(stored, ownerUid, nowMs);
  if (!isUid(targetUid) || targetUid === ownerUid || !isCounter(expectedGeneration)) {
    throw new Error('Invalid private visit request.');
  }
  if (expectedGeneration !== history.generation) return { history, applied: false };
  return {
    applied: true,
    history: {
      ...history,
      entries: [{ targetUid, visitedAtMs: nowMs },
        ...history.entries.filter(entry => entry.targetUid !== targetUid)]
        .slice(0, PRIVATE_VISIT_HISTORY_MAX_ENTRIES),
    },
  };
}

export function clearPrivateVisitHistory(
  stored: unknown, ownerUid: string, nowMs: number
): PrivateVisitHistory {
  const history = readPrivateVisitHistory(stored, ownerUid, nowMs);
  if (history.generation === Number.MAX_SAFE_INTEGER) {
    throw new Error('Private visit history generation exhausted.');
  }
  return { version: 1, generation: history.generation + 1, entries: [] };
}
