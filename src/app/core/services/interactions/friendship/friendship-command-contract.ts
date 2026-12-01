// A command identifies one user intention, not a subscription or transport attempt.
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const COMMAND_ID = /^\d{13}:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export interface FriendshipSendCommand {
  readonly commandVersion: 2;
  readonly commandId: string;
}

export interface FriendshipTerminalCommand extends FriendshipSendCommand {
  readonly incarnationId: string;
}

export interface FriendshipCommandReceipt {
  readonly requestId: string;
  readonly incarnationId: string;
  readonly status: 'pending' | 'accepted' | 'declined' | 'canceled';
}

function invalidCommand(): Error {
  return Object.assign(new Error('Invalid friendship command'), { code: 'invalid-argument' });
}

// No insecure random fallback or regeneration during Observable subscription.
export function createFriendshipCommand(): FriendshipSendCommand {
  const commandId = `${Date.now()}:${globalThis.crypto.randomUUID()}`;
  if (!COMMAND_ID.test(commandId)) throw invalidCommand();
  return Object.freeze({ commandVersion: 2, commandId });
}

export function createTerminalFriendshipCommand(incarnationId: string): FriendshipTerminalCommand {
  if (!UUID_V4.test(incarnationId)) throw invalidCommand();
  return Object.freeze({ ...createFriendshipCommand(), incarnationId });
}

export function friendshipCommandMetadata(command: FriendshipSendCommand): FriendshipSendCommand;
export function friendshipCommandMetadata(
  command: FriendshipTerminalCommand,
  terminal: true
): FriendshipTerminalCommand;
export function friendshipCommandMetadata(
  command: FriendshipSendCommand | FriendshipTerminalCommand,
  terminal = false
): FriendshipSendCommand | FriendshipTerminalCommand {
  if (command.commandVersion !== 2 || typeof command.commandId !== 'string' ||
      !COMMAND_ID.test(command.commandId)) throw invalidCommand();
  if (terminal) {
    const incarnationId = (command as FriendshipTerminalCommand).incarnationId;
    if (typeof incarnationId !== 'string' || !UUID_V4.test(incarnationId)) throw invalidCommand();
    return { commandVersion: 2, commandId: command.commandId, incarnationId };
  }
  if ('incarnationId' in command) throw invalidCommand();
  return { commandVersion: 2, commandId: command.commandId };
}

// An acknowledgement is historical evidence only, not a current-state read.
// A malformed acknowledgement is ambiguous: the mutation may have committed.
export function validateFriendshipCommandReceipt(
  value: unknown,
  expected: { requestId: string; status: FriendshipCommandReceipt['status']; incarnationId?: string }
): FriendshipCommandReceipt {
  const receipt = value as Partial<FriendshipCommandReceipt> | null | undefined;
  if (!receipt || receipt.requestId !== expected.requestId || receipt.status !== expected.status ||
      typeof receipt.incarnationId !== 'string' || !UUID_V4.test(receipt.incarnationId) ||
      (expected.incarnationId !== undefined && receipt.incarnationId !== expected.incarnationId)) {
    throw Object.assign(new Error('Unconfirmed friendship command receipt'), { code: 'data-loss' });
  }
  return { requestId: receipt.requestId, status: receipt.status, incarnationId: receipt.incarnationId };
}
