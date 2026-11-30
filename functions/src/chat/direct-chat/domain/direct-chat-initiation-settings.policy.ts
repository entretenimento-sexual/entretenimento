import { HttpsError } from 'firebase-functions/v2/https';
import {
  resolveDirectChatInitiationMode,
  type DirectChatInitiationMode,
} from './direct-chat.policy';

export interface DirectChatInitiationSettings {
  schemaVersion: 1;
  revision: number;
  mode: DirectChatInitiationMode;
}

export interface DirectChatInitiationChange {
  expectedRevision: number;
  mode: DirectChatInitiationMode;
  reason: string;
}

function isMode(value: unknown): value is DirectChatInitiationMode {
  return value === 'accepted-friendship' || value === 'paused';
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

/** Undefined is reserved for an absent document; malformed data never grants access. */
export function parseDirectChatInitiationSettings(
  value: unknown
): DirectChatInitiationSettings | null {
  const input = record(value);
  const revision = input.revision;
  if (input.schemaVersion !== 1 || typeof revision !== 'number'
    || !Number.isSafeInteger(revision) || revision < 1 || !isMode(input.mode)) {
    return null;
  }
  return { schemaVersion: 1, revision, mode: input.mode };
}

export function effectiveDirectChatInitiationMode(
  value: unknown,
  environmentMode: DirectChatInitiationMode = resolveDirectChatInitiationMode(),
  requirePersisted = process.env.DIRECT_CHAT_INITIATION_REQUIRE_PERSISTED === 'true'
): DirectChatInitiationMode {
  if (environmentMode !== 'accepted-friendship') return 'paused';
  if (value === undefined) return requirePersisted ? 'paused' : environmentMode;
  return parseDirectChatInitiationSettings(value)?.mode ?? 'paused';
}

export function parseDirectChatInitiationChange(value: unknown): DirectChatInitiationChange {
  const input = record(value);
  const expectedRevision = input.expectedRevision;
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (Object.keys(input).some(key => !['expectedRevision', 'mode', 'reason'].includes(key))
    || typeof expectedRevision !== 'number' || !Number.isSafeInteger(expectedRevision)
    || expectedRevision < 0 || !isMode(input.mode) || reason.length < 8 || reason.length > 300) {
    throw new HttpsError('invalid-argument', 'Alteração de política inválida.', {
      reason: 'direct_chat_policy_invalid_change',
    });
  }
  return { expectedRevision, mode: input.mode, reason };
}

export function nextDirectChatInitiationSettings(
  stored: unknown,
  change: DirectChatInitiationChange
): DirectChatInitiationSettings {
  const previous = parseDirectChatInitiationSettings(stored);
  if (stored !== undefined && !previous) {
    throw new HttpsError('failed-precondition', 'Política armazenada inválida.', {
      reason: 'direct_chat_policy_invalid_state',
    });
  }
  const revision = previous?.revision ?? 0;
  if (revision !== change.expectedRevision || revision === Number.MAX_SAFE_INTEGER) {
    throw new HttpsError('aborted', 'A revisão da política mudou. Atualize antes de continuar.', {
      reason: 'direct_chat_policy_revision_conflict',
    });
  }
  return { schemaVersion: 1, revision: revision + 1, mode: change.mode };
}
