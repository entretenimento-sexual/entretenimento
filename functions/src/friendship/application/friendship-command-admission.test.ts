import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  FRIENDSHIP_COMMAND_DRAIN_MS, parseFriendshipCommand, resolveFriendshipCommandMode,
} from './friendship-command-admission';

test('default legacy admission rejects every versioned field without downgrade', () => {
  assert.equal(resolveFriendshipCommandMode(undefined, undefined), 'legacy');
  assert.deepEqual(parseFriendshipCommand({}, 'send', 'legacy'), { version: 1 });
  for (const data of [{ commandVersion: 2 }, { commandId: 'old' }, { incarnationId: null }]) {
    assert.throws(() => parseFriendshipCommand(data, 'send', 'legacy'), { code: 'failed-precondition' });
  }
});

test('cutover is closed until explicit valid drain attestation', () => {
  const stamp = 1_000_000;
  assert.throws(() => resolveFriendshipCommandMode('closed', undefined), { code: 'unavailable' });
  assert.throws(() => resolveFriendshipCommandMode('unknown', undefined), { code: 'internal' });
  for (const invalid of [undefined, '', '0', '1e6', String(stamp + 1)]) {
    assert.throws(() => resolveFriendshipCommandMode('v2', invalid, stamp), { code: 'unavailable' });
  }
  assert.throws(() => resolveFriendshipCommandMode('v2', String(stamp), stamp + FRIENDSHIP_COMMAND_DRAIN_MS - 1),
    { code: 'unavailable' });
  assert.equal(resolveFriendshipCommandMode('v2', String(stamp), stamp + FRIENDSHIP_COMMAND_DRAIN_MS), 'v2');
});

test('versioned commands reject legacy, malformed and missing incarnation', () => {
  const commandId = `${Date.now()}:${randomUUID()}`;
  const incarnationId = randomUUID();
  for (const operation of ['send', 'accept', 'decline', 'cancel'] as const) {
    assert.throws(() => parseFriendshipCommand({}, operation, 'v2'), { code: 'failed-precondition' });
    assert.throws(() => parseFriendshipCommand({ commandVersion: 2, commandId: {} }, operation, 'v2'),
      { code: 'invalid-argument' });
    const data = { commandVersion: 2, commandId, ...(operation === 'send' ? {} : { incarnationId }) };
    assert.deepEqual(parseFriendshipCommand(data, operation, 'v2'), {
      version: 2, commandId, incarnationId: operation === 'send' ? null : incarnationId,
    });
    if (operation !== 'send') {
      assert.throws(() => parseFriendshipCommand({ commandVersion: 2, commandId }, operation, 'v2'),
        { code: 'invalid-argument' });
    }
  }
  assert.throws(() => parseFriendshipCommand({ commandVersion: 2, commandId, incarnationId }, 'send', 'v2'),
    { code: 'invalid-argument' });
});
