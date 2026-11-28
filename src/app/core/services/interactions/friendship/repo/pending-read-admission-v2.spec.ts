import { IDBFactory } from 'fake-indexeddb';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { PendingReadAdmissionV2 } from './pending-read-admission-v2';
import type { PendingReadLease } from './pending-read-admission';
import { PendingReadTransactionalLedger } from './pending-read-transactional-ledger';

function fixture(factory: IDBFactory | undefined = new IDBFactory()) {
  let next = 0;
  const storage = { getItem: vi.fn(), setItem: vi.fn() };
  const view = {
    indexedDB: factory,
    navigator: { onLine: true },
    crypto: {
      subtle: { digest: async () => new Uint8Array(32).buffer },
      randomUUID: () => '00000000-0000-4000-8000-' + String(++next).padStart(12, '0'),
    },
    localStorage: storage,
  };
  return { view, storage, doc: { defaultView: view } as unknown as Document };
}

describe('PendingReadAdmissionV2 observable boundary', () => {
  it('emits only after commit and provides a matching lease without touching V1', async () => {
    const f = fixture();
    const decisions: string[] = [];
    const leases: PendingReadLease[] = [];
    const admission = new PendingReadAdmissionV2(f.doc);
    for (let i=0; i<10; i++) {
      await firstValueFrom(admission.wait$('user', () => true, () => {}, d => decisions.push(d), l => leases.push(l)));
    }
    const result = await new PendingReadTransactionalLedger(f.view.indexedDB!)
      .reserve('0'.repeat(64), '00000000-0000-4000-8000-999999999999');
    expect(result.mode).toBe('waiting');
    expect(result.evidence.burst).toBe(10);
    expect(leases).toHaveLength(10);
    expect(decisions).toEqual(Array(10).fill('reserved'));
    expect(f.storage.getItem).not.toHaveBeenCalled();
    expect(f.storage.setItem).not.toHaveBeenCalled();
  });

  it('fails closed when IndexedDB cannot be opened', async () => {
    const f = fixture();
    vi.spyOn(f.view.indexedDB!, 'open').mockImplementation(() => { throw new Error('blocked'); });
    const decisions: string[] = [];
    await expect(firstValueFrom(new PendingReadAdmissionV2(f.doc)
      .wait$('user', () => true, () => {}, d => decisions.push(d))))
      .rejects.toMatchObject({ code: 'functions/unavailable' });
    expect(decisions).toEqual(['storage-failed']);
    expect(f.storage.getItem).not.toHaveBeenCalled();
  });

  it('does not admit a revoked session after asynchronous digest', async () => {
    const f = fixture();
    let current = true;
    let release!: (buffer: ArrayBuffer) => void;
    f.view.crypto.subtle.digest = () => new Promise(resolve => { release = resolve; });
    const emitted = vi.fn();
    const complete = vi.fn();
    const error = vi.fn();
    const open = vi.spyOn(f.view.indexedDB!, 'open');
    const sub = new PendingReadAdmissionV2(f.doc).wait$('user', () => current, () => {})
      .subscribe({ next: emitted, complete, error });
    try {
      expect(sub.closed).toBe(false);
      expect(open).not.toHaveBeenCalled();
      expect(emitted).not.toHaveBeenCalled();
      current = false;
      release(new Uint8Array(32).buffer);
      // The digest mapping, rejection handler and RxJS subscription have
      // distinct microtask boundaries. Wait for the observable terminal event.
      await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce(), { timeout: 1000 });
      expect(error).not.toHaveBeenCalled();
      expect(sub.closed).toBe(true);
      expect(emitted).not.toHaveBeenCalled();
      expect(open).not.toHaveBeenCalled();
    } finally {
      sub.unsubscribe();
    }
  });

  it('cancels an offline wait without touching storage or opening a new transport', async () => {
    vi.useFakeTimers();
    try {
      const f = fixture();
      f.view.navigator.onLine = false;
      const wait = vi.fn(), emitted = vi.fn();
      const open = vi.spyOn(f.view.indexedDB!, 'open');
      const sub = new PendingReadAdmissionV2(f.doc, () => Date.now()).wait$('user', () => true, wait)
        .subscribe(emitted);
      await vi.advanceTimersByTimeAsync(0);
      expect(wait).toHaveBeenCalledOnce();
      sub.unsubscribe();
      f.view.navigator.onLine = true;
      await vi.advanceTimersByTimeAsync(80_000);
      expect(emitted).not.toHaveBeenCalled();
      expect(open).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it('keeps one logical offline wait and terminates at the bounded deadline', async () => {
    vi.useFakeTimers();
    try {
      const f = fixture();
      f.view.navigator.onLine = false;
      const wait = vi.fn(), emitted = vi.fn(), error = vi.fn();
      const sub = new PendingReadAdmissionV2(f.doc, () => Date.now()).wait$('user', () => true, wait)
        .subscribe({ next: emitted, error });
      await vi.advanceTimersByTimeAsync(70_000);
      expect(wait).toHaveBeenCalledOnce();
      expect(emitted).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalledWith(expect.objectContaining({ code: 'functions/resource-exhausted' }));
      expect(sub.closed).toBe(true);
    } finally { vi.useRealTimers(); }
  });
});
