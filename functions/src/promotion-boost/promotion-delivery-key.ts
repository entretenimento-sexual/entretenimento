import { createHash } from 'node:crypto';

export function isDeliveryRequestId(value: unknown): value is string {
  return typeof value === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

// One opportunity per viewer and surface, even if rotation selects a different
// campaign or the retry crosses midnight. Never persist the raw client key.
export function deliveryPlacementId(
  target: 'photo' | 'community', viewerUid: string, requestId: string
): string {
  if (!viewerUid || !isDeliveryRequestId(requestId)) throw new Error('Invalid delivery scope');
  return createHash('sha256')
    .update(JSON.stringify(['delivery-v1', target, viewerUid, requestId.toLowerCase()]))
    .digest('hex');
}
