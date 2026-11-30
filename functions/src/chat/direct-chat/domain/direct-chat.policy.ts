// functions/src/chat/direct-chat/domain/direct-chat.policy.ts
// -----------------------------------------------------------------------------
// DIRECT CHAT POLICY
// -----------------------------------------------------------------------------
// Regras específicas de criação/resolução de conversas diretas.
//
// Princípios desta fase:
// - assinatura/plano não substitui consentimento;
// - conversa nova exige amizade aceita materializada nos dois perfis;
// - conversa legada existente pode ser adotada durante a migração;
// - lifecycle da conta é validado pela policy compartilhada de mensageria;
// - bloqueio bilateral é obrigatório antes de resolver/adotar/criar qualquer chat.
// -----------------------------------------------------------------------------

import { createHash } from 'node:crypto';
import { HttpsError } from 'firebase-functions/v2/https';
import type { BackendFixedWindowRateLimitConfig } from '../../../shared/security/backend-fixed-window-rate-limit';

export const DIRECT_CHAT_POLICY_VERSION = 'direct-chat-v2' as const;

// Configuração exclusiva do backend, nunca fornecida pelo cliente.
// Ausência mantém o contrato beta; valor inválido suspende novas criações.
export type DirectChatInitiationMode = 'accepted-friendship' | 'paused';
export const DIRECT_CHAT_BETA_INITIATION_MODE: DirectChatInitiationMode = 'accepted-friendship';

export function resolveDirectChatInitiationMode(
  configured: unknown = process.env.DIRECT_CHAT_INITIATION_MODE
): DirectChatInitiationMode {
  if (configured === undefined) return DIRECT_CHAT_BETA_INITIATION_MODE;
  return configured === 'accepted-friendship' ? configured : 'paused';
}

/** Apenas criação de nova thread; não revoga histórico nem altera autorização de envio. */
export function assertPlatformAllowsNewDirectChat(
  mode: DirectChatInitiationMode = resolveDirectChatInitiationMode()
): void {
  if (mode !== 'accepted-friendship') {
    throw new HttpsError('failed-precondition',
      'A iniciação de novas conversas está temporariamente indisponível.',
      { reason: 'direct_chat_initiation_paused' });
  }
}

export function assertDirectChatEmailVerified(
  emailVerified: unknown,
  message = 'Confirme seu e-mail para conversar.'
): void {
  if (emailVerified !== true) {
    throw new HttpsError('failed-precondition', message, { reason: 'email_verification_required' });
  }
}

export interface DirectChatPairIdentity {
  participants: [string, string];
  /** Apenas para consulta de históricos existentes; pode colidir. */
  legacyKey: string;
  legacyHash: string;
  /** Chave não ambígua e identificador usados em novos registros. */
  canonicalKey: string;
  canonicalHash: string;
}

export function buildDirectChatPairIdentity(
  actorUid: string,
  targetUid: string
): DirectChatPairIdentity {
  const participants = [actorUid, targetUid].sort() as [string, string];
  if (participants.some((uid) => !uid || uid.includes('/') || uid.length > 128)
    || participants[0] === participants[1]) {
    throw new HttpsError('invalid-argument', 'Par de participantes inválido.');
  }

  const legacyKey = participants.join('_');
  const canonicalKey = `v2:${JSON.stringify(participants)}`;
  const legacyHash = createHash('sha256').update(legacyKey).digest('hex');
  const canonicalHash = createHash('sha256')
    .update('direct-chat-pair-v2:')
    .update(JSON.stringify(participants))
    .digest('hex');
  return { participants, legacyKey, legacyHash, canonicalKey, canonicalHash };
}

export const ENSURE_DIRECT_CHAT_RATE_LIMIT_CONFIG: BackendFixedWindowRateLimitConfig = {
  burstWindowMs: 60_000,
  burstMax: 30,
  sustainedWindowMs: 60 * 60_000,
  sustainedMax: 300,
};

export const ENSURE_DIRECT_CHAT_LEGACY_SCAN_LIMIT = 11;

export interface DirectChatConsentContext {
  actorHasAcceptedFriendEdge: boolean;
  targetHasAcceptedFriendEdge: boolean;
}

/** Predicado único de consentimento social vigente para abertura e envio. */
export function hasBilateralDirectChatConsent(consent: DirectChatConsentContext): boolean {
  return consent.actorHasAcceptedFriendEdge === true && consent.targetHasAcceptedFriendEdge === true;
}

/** Autoriza abertura/resolução, inclusive adoção de histórico, no contrato beta.
 * A disponibilidade para leitura de históricos é uma fronteira independente.
 */
export function assertCanCreateNewDirectChat(
  consent: DirectChatConsentContext
): void {
  if (!hasBilateralDirectChatConsent(consent)) {
    throw new HttpsError(
      'failed-precondition',
      'Para iniciar uma conversa direta, a conexão precisa estar aceita.'
    );
  }
}
/**
 * Não adota nem retorna uma conversa que o contrato de envio rejeitaria.
 * A ausência de type/status permanece compatível com históricos antigos,
 * mas valores explícitos inválidos, salas e participantes extras falham.
 */
export function isEligibleExistingDirectChat(
  chat: {
    participants?: unknown;
    isRoom?: unknown;
    conversationType?: unknown;
    conversationStatus?: unknown;
  } | null | undefined,
  participants: readonly string[]
): boolean {
  if (!chat || chat.isRoom === true || participants.length !== 2) return false;
  if (participants[0] === participants[1] ||
      participants.some((uid) => !uid)) return false;

  const kind = String(chat.conversationType ?? '').trim().toLowerCase();
  const status = String(chat.conversationStatus ?? '').trim().toLowerCase();
  if ((kind && kind !== 'direct') || (status && status !== 'active')) {
    return false;
  }

  if (!Array.isArray(chat.participants) || chat.participants.length !== 2) {
    return false;
  }

  const actual = chat.participants.map((value) =>
    typeof value === 'string' ? value.trim() : ''
  ).sort();
  const expected = [...participants].sort();
  return actual[0] !== '' && actual[1] !== ''
    && actual[0] !== actual[1]
    && actual[0] === expected[0] && actual[1] === expected[1];
}
