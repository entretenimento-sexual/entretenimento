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
interface Ledger { version: 2; accounts: Accounts; }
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
  return { version: 2, accounts };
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

  reserve(key: string, id: string, signal?: AbortSignal): Promise<TransactionalReservation> {
    if (!KEY.test(key) || !ID.test(id)) return Promise.reject(new Error('Invalid admission key or lease'));
    return this.mutate<TransactionalReservation>((ledger, now) => {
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
