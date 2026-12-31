import assert from 'node:assert/strict';
import test from 'node:test';
import type { Firestore } from 'firebase-admin/firestore';
import { completePromotionBatch, ownsPhotoPromotionSlot } from './photo-promotion-slot';

for (const owner of ['new', 'old', undefined]) {
  test(`photo promotion sweep respects slot ownership: ${owner ?? 'missing'}`, async () => {
    const key = 'photo:owner:photo1';
    const docs = ['older', 'old'].map(id => ({
      id, ref: id,
      data: () => ({ targetType: 'photo', targetOwnerUid: 'owner', targetId: 'photo1' }),
    }));
    const deleted: string[] = [];
    const completed: string[] = [];
    const audited: string[] = [];
    const tx = {
      get: async () => ({ docs, size: docs.length }),
      getAll: async (...keys: string[]) => {
        assert.deepEqual(keys, [key]);
        assert.equal(completed.length, 0);
        return [{ id: key, ref: key, data: () => owner ? { campaignId: owner } : undefined }];
      },
      delete: (ref: string) => deleted.push(ref),
      update: (ref: string, change: { status: string }) => {
        assert.equal(change.status, 'completed');
        completed.push(ref);
      },
      create: (_ref: string, event: { campaignId: string }) => audited.push(event.campaignId),
    };
    const db = {
      collection: () => ({
        where() { return this; }, orderBy() { return this; }, limit() { return this; },
        doc: (id: string) => id,
      }),
      runTransaction: (run: (transaction: typeof tx) => Promise<number>) => run(tx),
    } as unknown as Firestore;
    assert.equal(await completePromotionBatch(db, 1000, 100), 2);
    assert.deepEqual(deleted, owner === 'old' ? [key] : []);
    assert.deepEqual(completed, ['older', 'old']);
    assert.deepEqual(audited, completed);
    assert.equal(ownsPhotoPromotionSlot({ campaignId: owner }, 'old'), owner === 'old');
  });
}
