import {
  friendshipCommandMetadata,
  type FriendshipCommandReceipt,
  type FriendshipSendCommand,
  type FriendshipTerminalCommand,
} from './friendship-command-contract';

export type VerificationStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export const FRIENDSHIP_VERIFICATION_KEY = 'friendship-command-verification-v2';
const MAX_ENTRIES = 64;

export interface VerificationEntry {
  readonly requestId: string;
  readonly status: FriendshipCommandReceipt['status'];
  readonly command: FriendshipSendCommand | FriendshipTerminalCommand;
}

function normalize(value: unknown): VerificationEntry {
  const entry = value as VerificationEntry | null;
  if (!entry || typeof entry.requestId !== 'string' || !entry.requestId ||
      entry.requestId.length > 1500 || entry.requestId.includes('/') || !entry.command) {
    throw new Error('Invalid verification journal');
  }
  if (!['pending', 'accepted', 'declined', 'canceled'].includes(entry.status)) {
    throw new Error('Invalid verification status');
  }
  const command = entry.status === 'pending'
    ? friendshipCommandMetadata(entry.command)
    : friendshipCommandMetadata(entry.command as FriendshipTerminalCommand, true);
  return { requestId: entry.requestId, status: entry.status, command };
}

// Only identity required for a receipt read. Never persist message, action,
// auth token, origin, or backend response. Storage is not authorization.
export class FriendshipCommandVerificationJournal {
  private entries: VerificationEntry[] = [];

  constructor(private readonly storage: VerificationStorage, private readonly uid: string, reset: boolean) {
    if (reset || !uid) {
      storage.removeItem(FRIENDSHIP_VERIFICATION_KEY);
      return;
    }
    const raw = storage.getItem(FRIENDSHIP_VERIFICATION_KEY);
    if (raw === null) return;
    const saved = JSON.parse(raw) as { uid?: unknown; entries?: unknown } | null;
    if (saved?.uid !== uid) {
      storage.removeItem(FRIENDSHIP_VERIFICATION_KEY);
      return;
    }
    if (!Array.isArray(saved.entries) || saved.entries.length > MAX_ENTRIES) {
      throw new Error('Invalid verification journal');
    }
    const entries = saved.entries.map(normalize);
    if (new Set(entries.map(e => e.requestId)).size !== entries.length ||
        new Set(entries.map(e => e.command.commandId)).size !== entries.length ||
        entries.filter(e => e.status === 'pending').length > 1) {
      throw new Error('Conflicting verification journal');
    }
    this.entries = entries;
  }

  read(): readonly VerificationEntry[] {
    return this.entries.slice();
  }

  add(entry: VerificationEntry): void {
    const next = normalize(entry);
    if (this.entries.length >= MAX_ENTRIES || this.entries.some(e =>
      e.requestId === next.requestId || e.command.commandId === next.command.commandId ||
      (e.status === 'pending' && next.status === 'pending'))) {
      throw new Error('Verification journal capacity or conflict');
    }
    this.write([...this.entries, next]);
  }

  remove(commandId: string): void {
    this.write(this.entries.filter(e => e.command.commandId !== commandId));
  }

  private write(entries: VerificationEntry[]): void {
    // Update memory only after durable storage succeeds. On failure, keep
    // reservations and never dispatch an unjournaled mutation.
    if (entries.length) {
      this.storage.setItem(FRIENDSHIP_VERIFICATION_KEY, JSON.stringify({ uid: this.uid, entries }));
    } else {
      this.storage.removeItem(FRIENDSHIP_VERIFICATION_KEY);
    }
    this.entries = entries;
  }
}
