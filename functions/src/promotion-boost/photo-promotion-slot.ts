import type { Firestore } from 'firebase-admin/firestore';

// A new campaign can reuse this key as soon as its predecessor expires.
// Compare ownership inside the transaction that changes the slot.
export function ownsPhotoPromotionSlot(
  slot: { campaignId?: unknown } | undefined,
  campaignId: string
): boolean {
  return !!campaignId && slot?.campaignId === campaignId;
}

export async function completePromotionBatch(db: Firestore, now: number, limit: number) {
  const query = db.collection('promotion_boost_campaigns')
    .where('status', 'in', ['active', 'paused'])
    .where('endsAt', '<=', now)
    .orderBy('endsAt', 'asc')
    .limit(limit);

  return db.runTransaction(async transaction => {
    const snapshot = await transaction.get(query);
    const slots = new Map<string, string>();
    for (const document of snapshot.docs) {
      const campaign = document.data();
      if (campaign['targetType'] !== 'photo') continue;
      const owner = String(campaign['targetOwnerUid'] ?? '').trim();
      const photo = String(campaign['targetId'] ?? '').trim();
      if (owner && photo) slots.set(document.id, `photo:${owner}:${photo}`);
    }

    const refs = [...new Set(slots.values())].map(key =>
      db.collection('promotion_boost_active_slots').doc(key)
    );
    const records = refs.length ? await transaction.getAll(...refs) : [];
    const byKey = new Map(records.map(record => [record.id, record]));
    for (const document of snapshot.docs) {
      const slot = byKey.get(slots.get(document.id) ?? '');
      if (slot && ownsPhotoPromotionSlot(slot.data(), document.id)) {
        transaction.delete(slot.ref);
      }
      transaction.update(document.ref, { status: 'completed', updatedAt: now });
      transaction.create(db.collection('promotion_boost_audit').doc(), {
        action: 'promotion_boost_campaign_completed_by_schedule',
        campaignId: document.id,
        targetType: document.data()['targetType'] ?? null,
        createdAt: now,
      });
    }
    return snapshot.size;
  });
}
