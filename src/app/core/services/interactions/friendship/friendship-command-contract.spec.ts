import {
  createFriendshipCommand,
  createTerminalFriendshipCommand,
  friendshipCommandMetadata,
  validateFriendshipCommandReceipt,
} from './friendship-command-contract';

describe('Friendship command contract', () => {
  const incarnationId = '01234567-0000-4000-8000-000000000001';
  const other = '01234567-0000-4000-8000-000000000002';
  const receipt = { requestId: 'sender_receiver', status: 'accepted' as const, incarnationId };
  const expected = { requestId: receipt.requestId, status: receipt.status, incarnationId };

  it('creates distinct immutable intentions and preserves metadata on serialization', () => {
    const first = createFriendshipCommand();
    const next = createFriendshipCommand();
    expect(first.commandVersion).toBe(2);
    expect(first.commandId).toMatch(/^\d{13}:[0-9a-f-]{36}$/);
    expect(first.commandId).not.toBe(next.commandId);
    expect(Object.isFrozen(first)).toBe(true);
    expect(friendshipCommandMetadata(first)).toEqual(first);
    expect(friendshipCommandMetadata(first)).toEqual(friendshipCommandMetadata(first));
  });

  it('binds terminal commands to their observed incarnation and rejects downgrade', () => {
    const command = createTerminalFriendshipCommand(incarnationId);
    expect(Object.isFrozen(command)).toBe(true);
    expect(friendshipCommandMetadata(command, true)).toEqual(command);
    expect(() => friendshipCommandMetadata(command)).toThrow();
    expect(() => createTerminalFriendshipCommand('legacy')).toThrow();
    expect(() => friendshipCommandMetadata({ ...command, commandId: 'bad' }, true)).toThrow();
    expect(() => friendshipCommandMetadata({ ...command, incarnationId: other.toUpperCase() + 'x' }, true)).toThrow();
  });

  it('accepts only acknowledgements that identify the intended status and instance', () => {
    expect(validateFriendshipCommandReceipt(receipt, expected)).toEqual(receipt);
    for (const invalid of [
      undefined, {}, { ...receipt, incarnationId: other },
      { ...receipt, incarnationId: undefined }, { ...receipt, requestId: 'other' },
      { ...receipt, status: 'pending' },
    ]) {
      expect(() => validateFriendshipCommandReceipt(invalid, expected)).toThrow();
    }
  });

  it('requires a server-generated incarnation in send acknowledgement', () => {
    const sent = { requestId: receipt.requestId, status: 'pending' as const, incarnationId };
    expect(validateFriendshipCommandReceipt(sent, {
      requestId: sent.requestId, status: 'pending',
    })).toEqual(sent);
    expect(() => validateFriendshipCommandReceipt({ ...sent, incarnationId: undefined }, {
      requestId: sent.requestId, status: 'pending',
    })).toThrow();
  });
});
