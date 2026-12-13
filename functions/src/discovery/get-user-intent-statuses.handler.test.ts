import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  isCurrentUserIntentStatusExposure,
  filterUserIntentStatusesByOwnerLifecycle,
  serializeUserIntentStatusForDiscovery,
  userIntentStatusReadRateLimitCost,
  selectOwnerFilteredUserIntentStatuses,
} from './get-user-intent-statuses.handler';

const NOW = 1_800_000_000_000;

function status(overrides: Record<string, unknown> = {}) {
  return {
    uid: 'status-owner',
    profile: {
      uid: 'status-owner',
      nickname: 'Pessoa',
      photoURL: 'https://example.com/avatar.webp',
      age: 42,
    },
    availability: 'available_now',
    visibility: 'public_discovery',
    destination: {
      kind: 'region',
      label: 'Centro',
      venueId: null,
      region: { uf: 'RJ', city: 'rio de janeiro' },
    },
    moderation: { state: 'active' },
    startsAt: NOW - 60_000,
    expiresAt: NOW + 60_000,
    createdAt: { toMillis: () => NOW - 120_000 },
    updatedAt: { toMillis: () => NOW - 30_000 },
    ...overrides,
  };
}

describe('get-user-intent-statuses backend-time boundary', () => {
  it('exige status vigente, ativo e publicamente descobrível', () => {
    assert.equal(isCurrentUserIntentStatusExposure(status(), NOW), true);

    assert.equal(
      isCurrentUserIntentStatusExposure(status({ expiresAt: NOW }), NOW),
      false
    );

    assert.equal(
      isCurrentUserIntentStatusExposure(
        status({ visibility: 'friends_only' }),
        NOW
      ),
      false
    );

    assert.equal(
      isCurrentUserIntentStatusExposure(
        status({ moderation: { state: 'hidden' } }),
        NOW
      ),
      false
    );
  });

  it('não usa campos etários legados como autoridade de exposição', () => {
    assert.equal(
      isCurrentUserIntentStatusExposure(
        status({
          ageEligibilityVerifiedAdult: false,
          ageEligibilityValidUntil: null,
        }),
        NOW
      ),
      true
    );
  });

  it('serializa somente o mínimo público e não reprojeta idade exata', () => {
    const serialized = serializeUserIntentStatusForDiscovery(
      'current_status-owner',
      status(),
      NOW
    );

    assert.ok(serialized);
    assert.equal(serialized['uid'], 'status-owner');
    assert.equal(
      (serialized['profile'] as Record<string, unknown>)['age'],
      null
    );
    assert.equal(
      (serialized['moderation'] as Record<string, unknown>)['state'],
      'active'
    );
    assert.equal('ageEligibilityValidUntil' in serialized, false);
  });

  it('não retorna status ativo de proprietário sob revisão ou menor confirmado', () => {
    const items = [
      { uid: 'active', id: 'a' },
      { uid: 'review', id: 'b' },
      { uid: 'underage', id: 'c' },
      { uid: 'missing', id: 'd' },
    ];
    const owners = new Map<string, Record<string, unknown> | null>([
      ['active', { accountStatus: 'active', publicVisibility: 'visible' }],
      ['review', {
        accountStatus: 'active', publicVisibility: 'hidden',
        interactionBlocked: true,
      }],
      ['underage', {
        accountStatus: 'moderation_suspended',
        suspended: true, publicVisibility: 'hidden',
      }],
      ['missing', null],
    ]);
    assert.deepEqual(
      filterUserIntentStatusesByOwnerLifecycle(items, owners),
      [{ uid: 'active', id: 'a' }]
    );
  });

  it('não expõe disponibilidade pública de conta técnica mesmo com status ativo', () => {
    const items = [
      { uid: 'technical', id: 't' },
      { uid: 'staff-social', id: 's' },
    ];
    const owners = new Map<string, Record<string, unknown>>([
      ['technical', { accountStatus: 'active', publicVisibility: 'visible', accountPurpose: 'technical' }],
      ['staff-social', { accountStatus: 'active', roles: ['admin'], accountPurpose: 'social' }],
    ]);
    assert.deepEqual(filterUserIntentStatusesByOwnerLifecycle(items, owners), [items[1]]);
  });

  it('pondera a quota pela quantidade máxima de itens solicitados', () => {
    assert.equal(userIntentStatusReadRateLimitCost(24), 1);
    assert.equal(userIntentStatusReadRateLimitCost(48), 2);
    assert.equal(userIntentStatusReadRateLimitCost(60), 3);
  });
});

describe('canonical owner-filtered intent status selection', () => {
  const region = { uf: 'RJ', city: 'rio de janeiro' };
  const document = (uid: string, overrides: Record<string, unknown> = {}, id = `current_${uid}`) => ({
    id,
    data: () => status({ uid, ...overrides }),
  });

  it('preserves all 30 requested owners without an IN query or input-order bias', () => {
    const uids = Array.from({ length: 30 }, (_, index) => `owner-${String(index).padStart(2, '0')}`);
    const docs = uids.map((uid, index) => document(uid, { expiresAt: NOW + 100 + index })).reverse();
    const selected = selectOwnerFilteredUserIntentStatuses(docs, uids, region, null, NOW, 120);
    assert.deepEqual(selected.map((item) => item.id), uids.map((uid) => `current_${uid}`));
    assert.deepEqual(
      selectOwnerFilteredUserIntentStatuses(docs, uids, region, null, NOW, 4).map((item) => item.id),
      uids.slice(0, 4).map((uid) => `current_${uid}`)
    );
  });

  it('preserves region, venue, expiration, moderation and visibility and rejects mismatched owners', () => {
    const venue = { kind: 'venue', label: 'Centro', venueId: 'venue-a', region };
    const docs = [
      document('valid', { destination: venue }),
      document('expired', { destination: venue, expiresAt: NOW }),
      document('hidden', { destination: venue, moderation: { state: 'hidden' } }),
      document('private', { destination: venue, visibility: 'friends_only' }),
      document('other-city', { destination: { ...venue, region: { ...region, city: 'niteroi' } } }),
      document('other-venue', { destination: { ...venue, venueId: 'venue-b' } }),
      document('wrong-id', { destination: venue }, 'legacy_wrong-id'),
      document('unrequested', { destination: venue }),
      { id: 'current_missing', data: () => undefined },
    ];
    const uids = ['valid', 'expired', 'hidden', 'private', 'other-city', 'other-venue', 'wrong-id', 'missing'];
    assert.deepEqual(
      selectOwnerFilteredUserIntentStatuses(docs, uids, region, 'venue-a', NOW, 120).map((item) => item.id),
      ['current_valid']
    );
  });

  it('uses canonical document ID order when expiration timestamps tie', () => {
    const docs = [document('b'), document('a')];
    assert.deepEqual(
      selectOwnerFilteredUserIntentStatuses(docs, ['a', 'b'], region, null, NOW, 120).map((item) => item.id),
      ['current_a', 'current_b']
    );
  });
});
