/** Only authenticated caller identity may select the private history. */
export type PrivateVisitHistoryOperation = 'get' | 'record' | 'clear';
export type PrivateVisitHistoryRequest =
  | { operation: 'get'; ownerUid: string }
  | { operation: 'record'; ownerUid: string; targetUid: string; expectedGeneration: number }
  | { operation: 'clear'; ownerUid: string; expectedGeneration: number };

function isUid(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

function isGeneration(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function parsePrivateVisitHistoryRequest(
  operation: PrivateVisitHistoryOperation, ownerUid: string, raw: unknown
): PrivateVisitHistoryRequest | null {
  if (!isUid(ownerUid)) return null;
  const payload = raw === undefined || raw === null ? {} : raw;
  if (typeof payload !== 'object' || Array.isArray(payload)) return null;
  const data = payload as Record<string, unknown>;
  const keys = Object.keys(data);
  switch (operation) {
    case 'get':
      return keys.length === 0 ? { operation, ownerUid } : null;
    case 'record':
      return keys.length === 2 && keys.includes('targetUid') && keys.includes('expectedGeneration') &&
        isUid(data.targetUid) && data.targetUid !== ownerUid && isGeneration(data.expectedGeneration)
        ? { operation, ownerUid, targetUid: data.targetUid, expectedGeneration: data.expectedGeneration }
        : null;
    case 'clear':
      return keys.length === 1 && keys.includes('expectedGeneration') && isGeneration(data.expectedGeneration)
        ? { operation, ownerUid, expectedGeneration: data.expectedGeneration }
        : null;
    default:
      return null;
  }
}

// Shared budget across all three operations; reads and clear cannot bypass it.
export const PRIVATE_VISIT_HISTORY_RATE_LIMIT = Object.freeze({
  burstWindowMs: 60_000,
  burstMax: 20,
  sustainedWindowMs: 10 * 60_000,
  sustainedMax: 100,
});

export function canRecordPrivateVisitTarget(input: {
  canonicalOwnerAllowed: boolean;
  discoveryPurposeAllowed: boolean;
  publicCard: Record<string, unknown> | null;
  targetUid: string;
  blockedByViewer: boolean;
  blockedByTarget: boolean;
}): boolean {
  return input.canonicalOwnerAllowed === true && input.discoveryPurposeAllowed === true &&
    input.publicCard !== null && input.publicCard['uid'] === input.targetUid &&
    input.publicCard['hideFromDiscovery'] !== true && input.publicCard['hideFromOnline'] !== true &&
    input.blockedByViewer === false && input.blockedByTarget === false;
}

/** Bind the transport to the initiating identity, never select another owner.
 * The original core contract still derives ownership from authenticatedUid.
 */
export function bindPrivateVisitHistoryCaller(authenticatedUid: unknown, raw: unknown): Record<string, unknown> | null {
  if (!isUid(authenticatedUid) || !raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { expectedUid, ...payload } = raw as Record<string, unknown>;
  return expectedUid === authenticatedUid ? payload : null;
}
