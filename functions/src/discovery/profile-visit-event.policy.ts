import { createHash } from 'node:crypto';
import { PRIVATE_VISIT_HISTORY_MAX_AGE_MS } from './private-visit-history.policy';

export const PROFILE_VISIT_EVENTS_COLLECTION = 'profile_visit_events';
export const PROFILE_VISIT_DAY_MS = 86_400_000;
// Qualification limits, not score weights. Keep these explicit for calibration.
export const PROFILE_VISIT_MIN_INTERVAL_MS = 30 * 60_000;
export const PROFILE_VISIT_MAX_DAILY_COUNT = 6;

/** One daily bucket per directional pair. Qualified returns update the same
 * bucket, not a new event document. This is an audience signal, not proof of
 * human attention, compatibility or commercial attribution. */
export interface ProfileVisitEvent {
  readonly version: 1;
  readonly visitorUid: string;
  readonly targetUid: string;
  readonly day: number;
  readonly visitedAtMs: number;
  readonly expiresAtMs: number;
  readonly lastVisitedAtMs: number;
  readonly qualifiedVisitCount: number;
}

export function buildProfileVisitEvent(visitorUid: string, targetUid: string, nowMs: number): {
  id: string; event: ProfileVisitEvent;
} {
  const validUid = (uid: unknown): uid is string => typeof uid === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(uid);
  if (!validUid(visitorUid) || !validUid(targetUid) || visitorUid === targetUid ||
      !Number.isSafeInteger(nowMs) || nowMs <= 0 ||
      !Number.isSafeInteger(nowMs + PRIVATE_VISIT_HISTORY_MAX_AGE_MS)) {
    throw new Error('Invalid profile visit event context.');
  }
  const day = Math.floor(nowMs / PROFILE_VISIT_DAY_MS);
  const id = createHash('sha256').update(JSON.stringify([visitorUid, targetUid, day])).digest('hex');
  return { id, event: { version: 1, visitorUid, targetUid, day, visitedAtMs: nowMs,
    expiresAtMs: nowMs + PRIVATE_VISIT_HISTORY_MAX_AGE_MS,
    lastVisitedAtMs: nowMs, qualifiedVisitCount: 1 } };
}

export function assertSameProfileVisitEvent(stored: unknown, expected: ProfileVisitEvent): void {
  if (!stored || typeof stored !== 'object') throw new Error('Invalid profile visit event.');
  const event = stored as Partial<ProfileVisitEvent>;
  if (event.version !== 1 || event.visitorUid !== expected.visitorUid ||
      event.targetUid !== expected.targetUid || event.day !== expected.day ||
      typeof event.visitedAtMs !== 'number' || !Number.isSafeInteger(event.visitedAtMs) ||
      event.visitedAtMs <= 0 || Math.floor(event.visitedAtMs / PROFILE_VISIT_DAY_MS) !== event.day ||
      event.expiresAtMs !== event.visitedAtMs + PRIVATE_VISIT_HISTORY_MAX_AGE_MS) {
    throw new Error('Invalid profile visit event identity.');
  }
}

/** Read old 4A buckets as exactly one visit; never manufacture old returns. */
export function readProfileVisitEvent(stored: unknown, expected: ProfileVisitEvent): ProfileVisitEvent {
  assertSameProfileVisitEvent(stored, expected);
  const value = stored as ProfileVisitEvent;
  const legacy = value.lastVisitedAtMs === undefined && value.qualifiedVisitCount === undefined;
  const last = legacy ? value.visitedAtMs : value.lastVisitedAtMs;
  const count = legacy ? 1 : value.qualifiedVisitCount;
  if (!Number.isSafeInteger(last) || last < value.visitedAtMs ||
      Math.floor(last / PROFILE_VISIT_DAY_MS) !== value.day ||
      !Number.isSafeInteger(count) || count < 1 || count > PROFILE_VISIT_MAX_DAILY_COUNT ||
      (count === 1 && last !== value.visitedAtMs) ||
      last - value.visitedAtMs < (count - 1) * PROFILE_VISIT_MIN_INTERVAL_MS) {
    throw new Error('Invalid profile visit recurrence.');
  }
  return { version: 1, visitorUid: value.visitorUid, targetUid: value.targetUid,
    day: value.day, visitedAtMs: value.visitedAtMs, expiresAtMs: value.expiresAtMs,
    lastVisitedAtMs: last, qualifiedVisitCount: count };
}

/** Null means no audience mutation. The personal history can still advance.
 * The caller reads the previous UTC bucket only near midnight, before writes. */
export function qualifyProfileVisitEvent(
  stored: unknown, expected: ProfileVisitEvent, previousDayStored: unknown = null
): ProfileVisitEvent | null {
  if (stored == null) {
    if (previousDayStored != null) {
      const previous = readProfileVisitEvent(previousDayStored,
        buildProfileVisitEvent(expected.visitorUid, expected.targetUid,
          expected.day * PROFILE_VISIT_DAY_MS - 1).event);
      if (expected.visitedAtMs - previous.lastVisitedAtMs < PROFILE_VISIT_MIN_INTERVAL_MS) return null;
    }
    return expected;
  }
  const current = readProfileVisitEvent(stored, expected);
  if (current.qualifiedVisitCount >= PROFILE_VISIT_MAX_DAILY_COUNT ||
      expected.visitedAtMs - current.lastVisitedAtMs < PROFILE_VISIT_MIN_INTERVAL_MS) return null;
  return { ...current, lastVisitedAtMs: expected.visitedAtMs,
    qualifiedVisitCount: current.qualifiedVisitCount + 1 };
}

export interface ProfileVisitDirectionSummary {
  readonly qualifiedVisitCount: number;
  readonly distinctVisitDays: number;
  readonly firstVisitedAtMs: number | null;
  readonly lastVisitedAtMs: number | null;
}

/** Derive recurrence only from canonical daily buckets in the retained window.
 * Not a hot-path query or a score writer. Consumers must supply authorized data. */
export function summarizeProfileVisitReciprocity(
  a: string, b: string, buckets: readonly unknown[], nowMs: number
): { outgoing: ProfileVisitDirectionSummary; incoming: ProfileVisitDirectionSummary;
  reciprocal: boolean; recurringBothDirections: boolean } {
  buildProfileVisitEvent(a, b, nowMs); // validates pair and server clock
  const empty = () => ({ qualifiedVisitCount: 0, distinctVisitDays: 0,
    firstVisitedAtMs: null as number | null, lastVisitedAtMs: null as number | null });
  const outgoing = empty();
  const incoming = empty();
  const seen = new Set<string>();
  // At most 31 UTC buckets per direction within a 30-day retention window.
  if (buckets.length > 62) throw new Error('Profile visit summary exceeds window.');
  for (const raw of buckets) {
    const v = raw as Partial<ProfileVisitEvent> | null;
    if (!v || !((v.visitorUid === a && v.targetUid === b) || (v.visitorUid === b && v.targetUid === a)) ||
        typeof v.visitedAtMs !== 'number') throw new Error('Invalid profile visit summary identity.');
    const { id, event } = buildProfileVisitEvent(v.visitorUid!, v.targetUid!, v.visitedAtMs);
    const item = readProfileVisitEvent(raw, event);
    if (seen.has(id)) throw new Error('Duplicate profile visit bucket.');
    seen.add(id);
    if (item.expiresAtMs <= nowMs || item.lastVisitedAtMs > nowMs) continue;
    const direction = item.visitorUid === a ? outgoing : incoming;
    direction.qualifiedVisitCount += item.qualifiedVisitCount;
    direction.distinctVisitDays++;
    direction.firstVisitedAtMs = Math.min(direction.firstVisitedAtMs ?? item.visitedAtMs, item.visitedAtMs);
    direction.lastVisitedAtMs = Math.max(direction.lastVisitedAtMs ?? item.lastVisitedAtMs, item.lastVisitedAtMs);
  }
  return { outgoing, incoming, reciprocal: outgoing.distinctVisitDays > 0 && incoming.distinctVisitDays > 0,
    recurringBothDirections: outgoing.qualifiedVisitCount > 1 && incoming.qualifiedVisitCount > 1 };
}
