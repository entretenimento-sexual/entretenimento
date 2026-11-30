import { HttpsError } from 'firebase-functions/v2/https';
import { assertCallableAppCheck } from '../../shared/security/callable-app-check';
import { consumeBackendRateLimitQuota } from '../../shared/security/backend-rate-limit.service';
import { normalizeFriendRequestIncarnation, validateCommandId } from './friendship-command-receipt';

export interface FriendshipCommandMetadata {
  commandVersion?: unknown;
  commandId?: unknown;
  incarnationId?: unknown;
}

type Admission =
  | { version: 1 }
  | { version: 2; commandId: string; incarnationId: string | null };

type Operation = 'send' | 'accept' | 'decline' | 'cancel';

const ATTEMPT_LIMIT = Object.freeze({
  burstWindowMs: 60_000,
  burstMax: 30,
  sustainedWindowMs: 10 * 60_000,
  sustainedMax: 180,
});

// Operator attestation must cover old backend revisions and pending legacy
// documents. The additional interval is a conservative minimum, not proof.
export const FRIENDSHIP_COMMAND_DRAIN_MS = 120_000;

export function resolveFriendshipCommandMode(
  configured: string | undefined,
  drainedAt: string | undefined,
  now = Date.now()
): 'legacy' | 'v2' {
  const mode = configured ?? 'legacy';
  if (mode === 'legacy') return mode;
  if (mode === 'closed') {
    throw new HttpsError('unavailable', 'Atualização das solicitações em andamento.');
  }
  if (mode !== 'v2') {
    throw new HttpsError('internal', 'Configuração de comandos indisponível.');
  }
  const stamp = Number(drainedAt);
  if (!/^\d+$/.test(drainedAt ?? '') || !Number.isSafeInteger(stamp) ||
      stamp <= 0 || stamp > now || now - stamp < FRIENDSHIP_COMMAND_DRAIN_MS) {
    throw new HttpsError('unavailable', 'Atualização das solicitações em andamento.');
  }
  return mode;
}

export function parseFriendshipCommand(
  data: FriendshipCommandMetadata | null | undefined,
  operation: Operation,
  mode: 'legacy' | 'v2'
): Admission {
  if (mode === 'legacy') {
    if (data?.commandVersion !== undefined || data?.commandId !== undefined ||
        data?.incarnationId !== undefined) {
      throw new HttpsError('failed-precondition', 'Versão de comando ainda indisponível.');
    }
    return { version: 1 };
  }
  if (data?.commandVersion !== 2) {
    throw new HttpsError('failed-precondition', 'Atualize a página para alterar solicitações.',
      { reason: 'friendship-command-upgrade-required' });
  }
  if (typeof data.commandId !== 'string' || data.commandId.length !== 50) {
    throw new HttpsError('invalid-argument', 'Identificador de comando inválido.');
  }
  validateCommandId(data.commandId);
  const incarnationId = normalizeFriendRequestIncarnation(data.incarnationId);
  if ((operation === 'send' && data.incarnationId !== undefined) ||
      (operation !== 'send' && incarnationId === null)) {
    throw new HttpsError('invalid-argument', 'Identidade da solicitação inválida.');
  }
  return { version: 2, commandId: data.commandId, incarnationId };
}

export async function admitFriendshipCommand(
  actorUid: string,
  data: (FriendshipCommandMetadata & { requestId?: unknown; targetUid?: unknown; message?: unknown }) | undefined,
  operation: Operation,
  appContext: unknown,
  configured = process.env.FRIENDSHIP_COMMAND_MODE,
  drainedAt = process.env.FRIENDSHIP_COMMAND_LEGACY_DRAINED_AT_MS
): Promise<Admission> {
  const mode = resolveFriendshipCommandMode(configured, drainedAt);
  if (mode === 'legacy') return parseFriendshipCommand(data, operation, mode);
  assertCallableAppCheck(appContext);
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(actorUid)) {
    throw new HttpsError('unauthenticated', 'Usuário não autenticado.');
  }
  // Charge attempts (including replays and invalid payloads) independently
  // of the atomic quota for committed fresh mutations.
  await consumeBackendRateLimitQuota({
    action: 'friendship-command-attempt',
    subject: actorUid,
    config: ATTEMPT_LIMIT,
    message: 'Muitas tentativas de alteração de solicitações.',
  });
  const admission = parseFriendshipCommand(data, operation, mode);
  if (operation === 'send') {
    if (typeof data?.targetUid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(data.targetUid) ||
        (data.message !== undefined && (typeof data.message !== 'string' || data.message.length > 400))) {
      throw new HttpsError('invalid-argument', 'Dados da solicitação inválidos.');
    }
  } else if (typeof data?.requestId !== 'string' || !/^[A-Za-z0-9_-]{1,257}$/.test(data.requestId)) {
    throw new HttpsError('invalid-argument', 'Solicitação inválida.');
  }
  return admission;
}
