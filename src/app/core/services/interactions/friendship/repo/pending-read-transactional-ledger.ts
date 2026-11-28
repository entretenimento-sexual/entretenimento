import {
  BURST_WINDOW_MS, SUSTAINED_WINDOW_MS, UNCERTAINTY_MS, MAX_WAIT_MS, MAX_ACCOUNTS,
  pendingReadDelay, type PendingReadLedgerEvidence,
} from './pending-read-admission';

const DB_NAME = 'friendship.pending-read-admission.v2';
const STORE = 'admission';
const RECORD = 'ledger';
const IO_TIMEOUT_MS = 5_000;
const KEY = /^[a-f0-9]{64}$/;
const ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
interface Entry { id: string; reservedAt: number; anchor: number; settled: boolean; }
type Accounts = Record<string, Entry[]>;
interface Ledger { version: 2; accounts: Accounts; legacyImported?: true; }
export type LegacyImportResult =
  | { mode: 'imported'; accounts: number; reservations: number }
  | { mode: 'already-imported' };
export type TransactionalReservation =
  | { mode: 'reserved'; id: string; evidence: PendingReadLedgerEvidence }
  | { mode: 'waiting'; delay: number; evidence: PendingReadLedgerEvidence };

function abortError(): Error { return Object.assign(new Error('Admission cancelled'), { name: 'AbortError' }); }

function decode(value: unknown, now: number): Ledger {
  const accounts: Accounts = Object.create(null);
  if (value === undefined) return { version: 2, accounts };
  if (!value || typeof value !== 'object') throw new Error('Invalid transactional ledger');
  const raw = value as Partial<Ledger>;
  if (raw.version !== 2 || !raw.accounts || typeof raw.accounts !== 'object' || Array.isArray(raw.accounts)) {
    throw new Error('Invalid transactional ledger schema');
  }
  if (raw.legacyImported !== undefined && raw.legacyImported !== true) {
    throw new Error('Invalid legacy migration marker');
  }
  if (Object.keys(raw.accounts).length > MAX_ACCOUNTS) throw new Error('Invalid ledger account count');
  for (const [key, entries] of Object.entries(raw.accounts)) {
    if (!KEY.test(key) || !Array.isArray(entries) || entries.length > 50) throw new Error('Invalid ledger entries');
    const ids = new Set<string>();
    for (const entry of entries) {
      if (!entry || !ID.test(entry.id) || ids.has(entry.id) ||
          !Number.isSafeInteger(entry.reservedAt) || !Number.isSafeInteger(entry.anchor) ||
          entry.anchor < entry.reservedAt || typeof entry.settled !== 'boolean') {
        throw new Error('Invalid transactional lease');
      }
      ids.add(entry.id);
    }
    const live = entries.filter(entry => entry.anchor > now - SUSTAINED_WINDOW_MS);
    if (live.length) accounts[key] = live;
  }
  return raw.legacyImported ? { version: 2, accounts, legacyImported: true } : { version: 2, accounts };
}

// Legacy numeric anchors already include the uncertainty horizon when a
// response is not settled. Preserve their full value, never shorten it.
function decodeLegacy(snapshot: string | null, now: number): Record<string, number[]> {
  const result: Record<string, number[]> = Object.create(null);
  if (snapshot === null) return result;
  const raw: unknown = JSON.parse(snapshot);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid legacy admission ledger');
  if (Object.keys(raw).length > MAX_ACCOUNTS) throw new Error('Invalid legacy account count');
  for (const [key, entries] of Object.entries(raw)) {
    if (!KEY.test(key) || !Array.isArray(entries) || entries.length > 50 ||
        entries.some(value => !Number.isSafeInteger(value) || value > now + SUSTAINED_WINDOW_MS)) {
      throw new Error('Invalid legacy admission entries');
    }
    const live = (entries as number[]).filter(value => value > now - SUSTAINED_WINDOW_MS);
    if (live.length) result[key] = live;
  }
  return result;
}

function mergeLegacySnapshot(ledger: Ledger, snapshot: string | null, now: number): LegacyImportResult {
  if (ledger.legacyImported) return { mode: 'already-imported' };
  const legacy = decodeLegacy(snapshot, now);
  const keys = new Set([...Object.keys(ledger.accounts), ...Object.keys(legacy)]);
  if (keys.size > MAX_ACCOUNTS) throw new Error('Legacy import exceeds account capacity');
  let reservations = 0;
  for (const [key, anchors] of Object.entries(legacy)) {
    const entries = ledger.accounts[key] ?? [];
    if (entries.length + anchors.length > 50) throw new Error('Legacy import exceeds reservation capacity');
    // Synthetic IDs use a namespace disjoint from crypto.randomUUID
    // (version 4). Keep duplicate numerical anchors as separate charges.
    const imported = anchors.map((anchor, index): Entry => {
      const id = '00000000-0000-0000-0000-' + String(index + 1).padStart(12, '0');
      if (entries.some(entry => entry.id === id)) throw new Error('Legacy import lease collision');
      return { id, reservedAt: anchor, anchor, settled: true };
    });
    ledger.accounts[key] = [...entries, ...imported];
    reservations += imported.length;
  }
  ledger.legacyImported = true;
  return { mode: 'imported', accounts: Object.keys(legacy).length, reservations };
}

/**
 * v2 candidate storage. One native readwrite transaction owns the complete
 * read/modify/write of bounded, hashed-account metadata. Never emits a permit
 * before transaction completion. Does not coordinate with unmodified v1 tabs:
 * activation is deliberately separate from this implementation.
 */
export class PendingReadTransactionalLedger {
  constructor(private readonly factory: IDBFactory, private readonly clock: () => number = Date.now) {}

  private open(signal?: AbortSignal): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) { reject(abortError()); return; }
      let done = false;
      const finish = (error?: unknown, db?: IDBDatabase) => {
        if (done) { db?.close(); return; }
        done = true;
        clearTimeout(timeout);
        signal?.removeEventListener('abort', abort);
        if (error) { db?.close(); reject(error); }
        else if (db) resolve(db);
        else reject(new Error('Missing admission database'));
      };
      const abort = () => finish(abortError());
      const timeout = setTimeout(() => finish(new Error('Admission database open timeout')), IO_TIMEOUT_MS);
      signal?.addEventListener('abort', abort, { once: true });
      try {
        const request = this.factory.open(DB_NAME, 1);
        request.onupgradeneeded = () => {
          if (done) { request.transaction?.abort(); return; }
          if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
        };
        request.onblocked = () => finish(new Error('Admission database blocked'));
        request.onerror = () => finish(request.error ?? new Error('Admission database open failed'));
        request.onsuccess = () => finish(undefined, request.result);
      } catch (error) { finish(error); }
    });
  }

  private async mutate<T>(operation: (ledger: Ledger, now: number) => T, signal?: AbortSignal): Promise<T> {
    const db = await this.open(signal);
    try {
      if (signal?.aborted) throw abortError();
      return await new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        let result: T;
        let cause: unknown;
        const cancel = (error: unknown) => {
          cause = error;
          try { tx.abort(); } catch { /* terminal event already queued */ }
        };
        const abort = () => cancel(abortError());
        const timeout = setTimeout(() => cancel(new Error('Admission transaction timeout')), IO_TIMEOUT_MS);
        const cleanup = () => {
          clearTimeout(timeout);
          signal?.removeEventListener('abort', abort);
        };
        tx.oncomplete = () => {
          cleanup();
          if (cause || signal?.aborted) reject(cause ?? abortError());
          else resolve(result);
        };
        tx.onabort = () => { cleanup(); reject(cause ?? tx.error ?? new Error('Admission transaction aborted')); };
        tx.onerror = () => { cause ??= tx.error ?? new Error('Admission transaction failed'); };
        signal?.addEventListener('abort', abort, { once: true });
        if (signal?.aborted) { abort(); return; }
        try {
          const store = tx.objectStore(STORE);
          const get = store.get(RECORD);
          get.onsuccess = () => {
            try {
              if (signal?.aborted) throw abortError();
              const now = this.clock();
              if (!Number.isSafeInteger(now)) throw new Error('Invalid admission clock');
              const ledger = decode(get.result, now);
              result = operation(ledger, now);
              store.put(ledger, RECORD);
            } catch (error) { cancel(error); }
          };
        } catch (error) { cancel(error); }
      });
    } finally { db.close(); }
  }

  /**
   * Explicit, one-time import of a stable legacy snapshot. The rollout must
   * first fence old callable clients and drain old backend revisions and
   * in-flight legacy reservations. This method does not establish that fence,
   * read live localStorage, delete legacy data or authorize transport.
   */
  importLegacySnapshot(snapshot: string | null, signal?: AbortSignal): Promise<LegacyImportResult> {
    return this.mutate<LegacyImportResult>((ledger, now) =>
      mergeLegacySnapshot(ledger, snapshot, now), signal);
  }

  reserve(key: string, id: string, signal?: AbortSignal,
    stableLegacySnapshot?: () => string | null): Promise<TransactionalReservation> {
    if (!KEY.test(key) || !ID.test(id)) return Promise.reject(new Error('Invalid admission key or lease'));
    return this.mutate<TransactionalReservation>((ledger, now) => {
      // Explicit migration mode: the first import and first reservation share
      // the same transaction. Read only when not already imported. The caller
      // must arrange the externally verified cutover; this is not its proof.
      if (stableLegacySnapshot && !ledger.legacyImported) {
        mergeLegacySnapshot(ledger, stableLegacySnapshot(), now);
      }
      const entries = ledger.accounts[key] ?? [];
      const starts = entries.map(entry => entry.anchor);
      const delay = pendingReadDelay(starts, now);
      const evidence = { live: starts.length, burst: starts.filter(value => value > now - BURST_WINDOW_MS).length,
        future: starts.filter(value => value > now).length, delay };
      if (delay > 0) return { mode: 'waiting', delay, evidence };
      if (!(key in ledger.accounts) && Object.keys(ledger.accounts).length >= MAX_ACCOUNTS) {
        return { mode: 'waiting', delay: MAX_WAIT_MS + 1, evidence };
      }
      if (entries.some(entry => entry.id === id)) throw new Error('Duplicate admission lease');
      ledger.accounts[key] = [...entries, { id, reservedAt: now, anchor: now + UNCERTAINTY_MS, settled: false }];
      return { mode: 'reserved', id, evidence };
    }, signal);
  }

  settleSuccess(key: string, id: string): Promise<void> {
    if (!KEY.test(key) || !ID.test(id)) return Promise.reject(new Error('Invalid admission key or lease'));
    return this.mutate((ledger, now) => {
      const entry = ledger.accounts[key]?.find(row => row.id === id);
      if (entry && !entry.settled) {
        entry.anchor = Math.max(now, entry.reservedAt);
        entry.settled = true;
      }
    });
  }
}
