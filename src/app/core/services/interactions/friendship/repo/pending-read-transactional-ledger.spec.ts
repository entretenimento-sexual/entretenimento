import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { PendingReadTransactionalLedger } from './pending-read-transactional-ledger';

const account = 'a'.repeat(64);
const other = 'b'.repeat(64);
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');

describe('PendingReadTransactionalLedger', () => {
  it('serializes competing instances and retains all committed permits', async () => {
    const factory = new IDBFactory();
    const a = new PendingReadTransactionalLedger(factory, () => 1_000_000);
    const b = new PendingReadTransactionalLedger(factory, () => 1_000_000);
    const results = await Promise.all(Array.from({length: 20}, (_, i) => (i % 2 ? a : b).reserve(account, id(i))));
    const accepted = results.filter(row => row.mode === 'reserved');
    expect(accepted).toHaveLength(10);
    expect(accepted.map(row => row.evidence.burst).sort((x,y)=>x-y)).toEqual([0,1,2,3,4,5,6,7,8,9]);
    expect((await b.reserve(account, id(21))).mode).toBe('waiting');
    expect((await b.reserve(other, id(22))).mode).toBe('reserved');
  });
  it('settles only its own lease, once, and respects response anchored renewal', async () => {
    let now = 1_000_000;
    const ledger = new PendingReadTransactionalLedger(new IDBFactory(), () => now);
    await Promise.all(Array.from({length:10}, (_,i)=>ledger.reserve(account,id(i))));
    now += 10_000;
    await ledger.settleSuccess(account,id(0));
    now += 20_000;
    await ledger.settleSuccess(account,id(0));
    await ledger.settleSuccess(other,id(1));
    now = 1_074_999;
    expect((await ledger.reserve(account,id(20))).mode).toBe('waiting');
    now++;
    expect((await ledger.reserve(account,id(20))).mode).toBe('reserved');
    expect((await ledger.reserve(account,id(21))).mode).toBe('waiting');
  });
  it('does not grant a permit after cancellation and does not charge a pre-aborted operation', async () => {
    const ledger = new PendingReadTransactionalLedger(new IDBFactory(), () => 1_000_000);
    const controller = new AbortController();
    controller.abort();
    await expect(ledger.reserve(account,id(1),controller.signal)).rejects.toMatchObject({name:'AbortError'});
    expect((await ledger.reserve(account,id(2))).evidence.live).toBe(0);
  });
  it('retains uncertain charges until expiry without a success settlement', async () => {
    let now = 1_000_000;
    const ledger = new PendingReadTransactionalLedger(new IDBFactory(), () => now);
    await Promise.all(Array.from({length:10},(_,i)=>ledger.reserve(account,id(i))));
    now += 194_999;
    expect((await ledger.reserve(account,id(20))).mode).toBe('waiting');
    now++;
    expect((await ledger.reserve(account,id(20))).mode).toBe('reserved');
  });
  it('imports live legacy anchors once across concurrent instances and keeps current V2 reservations', async () => {
    let now = 1_000_000;
    const factory = new IDBFactory();
    const a = new PendingReadTransactionalLedger(factory, () => now);
    const b = new PendingReadTransactionalLedger(factory, () => now);
    await a.reserve(account, id(1));
    const snapshot = JSON.stringify({[account]: [...Array(9).fill(now + 130_000), now - 605_000]});
    const results = await Promise.all([a.importLegacySnapshot(snapshot), b.importLegacySnapshot(snapshot)]);
    expect(results).toContainEqual({mode:'imported', accounts:1, reservations:9});
    expect(results).toContainEqual({mode:'already-imported'});
    const blocked = await b.reserve(account, id(2));
    expect(blocked.mode).toBe('waiting');
    expect(blocked.evidence).toMatchObject({live:10, burst:10, future:10});
    expect((await b.reserve(other,id(3))).mode).toBe('reserved');
    now += 194_999;
    expect((await a.reserve(account,id(2))).mode).toBe('waiting');
    now++;
    expect((await a.reserve(account,id(2))).mode).toBe('reserved');
    expect(await b.importLegacySnapshot(snapshot)).toEqual({mode:'already-imported'});
  });
  it('rejects invalid or overflowing snapshots atomically and permits a corrected import', async () => {
    const ledger = new PendingReadTransactionalLedger(new IDBFactory(), () => 1_000_000);
    await ledger.reserve(account,id(1));
    await expect(ledger.importLegacySnapshot(JSON.stringify({[other]:[1_000_000],[account]:Array(50).fill(1_000_000)}))).rejects.toThrow();
    await expect(ledger.importLegacySnapshot('{"raw-uid":[1000000]}')).rejects.toThrow();
    const next = await ledger.reserve(other,id(2));
    expect(next.evidence.live).toBe(0);
    expect(await ledger.importLegacySnapshot(JSON.stringify({[account]:[1_000_000]}))).toEqual({mode:'imported',accounts:1,reservations:1});
    expect((await ledger.reserve(account,id(3))).evidence.live).toBe(2);
  });
  it('does not mark an aborted legacy import complete', async () => {
    const ledger = new PendingReadTransactionalLedger(new IDBFactory(), () => 1_000_000);
    const controller = new AbortController();
    controller.abort();
    await expect(ledger.importLegacySnapshot(null,controller.signal)).rejects.toMatchObject({name:'AbortError'});
    expect(await ledger.importLegacySnapshot(null)).toEqual({mode:'imported',accounts:0,reservations:0});
    expect(await ledger.importLegacySnapshot(null)).toEqual({mode:'already-imported'});
  });
  it('does not accept malformed account or lease identifiers', async () => {
    const ledger = new PendingReadTransactionalLedger(new IDBFactory());
    await expect(ledger.reserve('raw-uid',id(1))).rejects.toThrow();
    await expect(ledger.reserve(account,'raw-id')).rejects.toThrow();
  });
});
