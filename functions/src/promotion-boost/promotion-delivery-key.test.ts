import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { deliveryPlacementId, isDeliveryRequestId } from './promotion-delivery-key';

test('delivery identity survives transport retries, casing and campaign rotation', () => {
  const key = randomUUID();
  const id = deliveryPlacementId('photo', 'viewer', key);
  assert.match(id, /^[a-f0-9]{64}$/);
  assert.equal(deliveryPlacementId('photo', 'viewer', key.toUpperCase()), id);
  assert.notEqual(deliveryPlacementId('community', 'viewer', key), id);
  assert.notEqual(deliveryPlacementId('photo', 'other', key), id);
  assert.notEqual(deliveryPlacementId('photo', 'viewer', randomUUID()), id);
});

test('unidentified opportunities cannot create a billing identity', () => {
  for (const invalid of [undefined, null, '', 'invalid', {}, 1, '00000000-0000-0000-0000-000000000000']) {
    assert.equal(isDeliveryRequestId(invalid), false);
  }
  assert.throws(() => deliveryPlacementId('photo', '', randomUUID()));
  assert.throws(() => deliveryPlacementId('community', 'viewer', ''));
});
