import type { Transaction } from 'firebase-admin/firestore';
import { db, FieldValue } from '../../../firebaseApp';
import {
  effectiveDirectChatInitiationMode,
  nextDirectChatInitiationSettings,
  parseDirectChatInitiationSettings,
  type DirectChatInitiationChange,
} from '../domain/direct-chat-initiation-settings.policy';

const POLICY_PATH = 'platform_chat_settings/direct_chat_initiation';
const AUDIT_COLLECTION = 'platform_chat_initiation_audit';

export async function readDirectChatInitiationSettings(transaction: Transaction): Promise<unknown> {
  const snapshot = await transaction.get(db.doc(POLICY_PATH));
  return snapshot.exists ? snapshot.data() ?? null : undefined;
}

export function projectDirectChatInitiationSettings(stored: unknown) {
  const settings = parseDirectChatInitiationSettings(stored);
  return {
    status: stored === undefined ? 'uninitialized' : settings ? 'configured' : 'invalid',
    revision: settings?.revision ?? 0,
    configuredMode: settings?.mode ?? null,
    effectiveMode: effectiveDirectChatInitiationMode(stored),
  };
}

/** Caller must authorize the operator and finish all transaction reads before writing. */
export function stageDirectChatInitiationChange(
  transaction: Transaction,
  stored: unknown,
  change: DirectChatInitiationChange,
  actorUid: string
) {
  const next = nextDirectChatInitiationSettings(stored, change);
  const previous = projectDirectChatInitiationSettings(stored);
  const updatedAt = FieldValue.serverTimestamp();
  transaction.create(db.collection(AUDIT_COLLECTION).doc(String(next.revision)), {
    action: 'change-direct-chat-initiation-policy',
    actorUid,
    reason: change.reason,
    previousRevision: previous.revision,
    previousMode: previous.configuredMode,
    revision: next.revision,
    mode: next.mode,
    createdAt: updatedAt,
  });
  transaction.set(db.doc(POLICY_PATH), { ...next, updatedAt });
  const projection = projectDirectChatInitiationSettings(next);
  // Advisory, sanitized projection. Never consulted for backend authorization.
  transaction.set(db.doc('platform_chat_policy_projection/direct_chat_initiation'), {
    schemaVersion: 1,
    revision: next.revision,
    mode: next.mode,
    updatedAt,
  });
  return projection;
}
