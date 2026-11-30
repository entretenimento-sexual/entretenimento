// functions/src/friendship/application/get-pending-friend-requests.handler.ts
// -----------------------------------------------------------------------------
// PENDING FRIEND REQUESTS READ BOUNDARY
// -----------------------------------------------------------------------------
// Solicitações pendentes são privadas, mas continuam sendo conteúdo social.
// A listagem revalida viewer e contraparte no backend pela autoridade canônica
// de lifecycle da conta.
// -----------------------------------------------------------------------------

import { HttpsError, onCall } from 'firebase-functions/v2/https';

import {
  assertInteractionAccess,
  assertPlatformAccountAccessData,
} from '../../account_lifecycle/interaction-access.policy';
import { FUNCTIONS_REGION } from '../../config/functions-region';
import { db } from '../../firebaseApp';
import { normalizeFriendRequestIncarnation } from './friendship-command-receipt';
import {
  REQUIRE_CALLABLE_APP_CHECK,
  assertCallableAppCheck,
} from '../../shared/security/callable-app-check';
import {
  consumeBackendRateLimitQuota,
} from '../../shared/security/backend-rate-limit.service';

type FriendRequestDirection = 'inbound' | 'outbound';

interface PendingFriendRequestsRequest {
  direction?: unknown;
  limit?: unknown;
  admissionVersion?: unknown;
}

interface PendingFriendRequestItem {
  id: string;
  incarnationId?: string;
  requesterUid: string;
  targetUid: string;
  message: string | null;
  status: 'pending';
  createdAt: number | null;
  updatedAt: number | null;
}

interface PendingFriendRequestsResponse {
  items: PendingFriendRequestItem[];
  fetchedAt: number;
  scanned: number;
}

const DEFAULT_LIMIT = 30;
const MAX_LIMIT = 60;
// Conservative client sustained horizon (605s) plus uncertainty (130s).
export const PENDING_READ_CUTOVER_DRAIN_MS = 735_000;

const FRIEND_REQUEST_READ_RATE_LIMIT = Object.freeze({
  burstWindowMs: 60_000,
  burstMax: 20,
  sustainedWindowMs: 10 * 60_000,
  sustainedMax: 100,
});

// Release compatibility only: the client declaration is not proof of
// admission, authentication or authorization. The existing per-account
// backend quota remains mandatory and uses the same key across versions.
export function assertPendingReadAdmissionVersion(
  declared: unknown,
  configuredMinimum: string | undefined,
  legacyDrainedAt?: string,
  now: number = Date.now()
): void {
  const minimum = configuredMinimum ?? '1';
  if (minimum !== '1' && minimum !== '2') {
    throw new HttpsError('internal', 'Configuração de compatibilidade indisponível.');
  }
  const version = declared === undefined ? 1 : declared;
  if (version !== 1 && version !== 2) {
    throw new HttpsError('invalid-argument', 'Versão de admissão inválida.');
  }
  if (minimum === '2' && version !== 2) {
    throw new HttpsError('failed-precondition',
      'Atualize a página para continuar consultando solicitações.',
      { reason: 'pending-read-admission-upgrade-required', minimumAdmissionVersion: 2 });
  }
  if (minimum === '2') {
    // This timestamp is an operator attestation, not proof that old revisions
    // drained. Without it the cutover is intentionally closed even to V2.
    if (legacyDrainedAt === undefined) {
      throw new HttpsError('unavailable', 'Atualização das consultas em andamento.',
        { reason: 'pending-read-admission-draining' });
    }
    const drainedAt = Number(legacyDrainedAt);
    if (!/^\d+$/.test(legacyDrainedAt) || !Number.isSafeInteger(drainedAt) ||
        drainedAt <= 0 || !Number.isSafeInteger(now) || drainedAt > now ||
        !Number.isSafeInteger(drainedAt + PENDING_READ_CUTOVER_DRAIN_MS)) {
      throw new HttpsError('internal', 'Configuração de transição indisponível.');
    }
    const remaining = drainedAt + PENDING_READ_CUTOVER_DRAIN_MS - now;
    if (remaining > 0) {
      throw new HttpsError('unavailable', 'Atualização das consultas em andamento.',
        { reason: 'pending-read-admission-draining', retryAfterMs: remaining });
    }
  }
}

function cleanUid(value: unknown): string {
  const uid = String(value ?? '').trim();
  return /^[A-Za-z0-9_-]{1,128}$/.test(uid) ? uid : '';
}

function normalizeDirection(value: unknown): FriendRequestDirection {
  if (value === 'inbound' || value === 'outbound') {
    return value;
  }

  throw new HttpsError(
    'invalid-argument',
    'Direção da solicitação de amizade inválida.'
  );
}

function normalizeLimit(value: unknown): number {
  const parsed = Math.trunc(Number(value));
  return Number.isFinite(parsed)
    ? Math.min(Math.max(parsed, 1), MAX_LIMIT)
    : DEFAULT_LIMIT;
}

function toMillis(value: unknown): number | null {
  if (
    value &&
    typeof value === 'object' &&
    typeof (value as { toMillis?: unknown }).toMillis === 'function'
  ) {
    try {
      const millis = (value as { toMillis: () => number }).toMillis();
      return Number.isFinite(millis) ? Math.trunc(millis) : null;
    } catch {
      return null;
    }
  }

  if (value instanceof Date) {
    const millis = value.getTime();
    return Number.isFinite(millis) ? Math.trunc(millis) : null;
  }

  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0
    ? Math.trunc(numeric)
    : null;
}

function normalizeMessage(value: unknown): string | null {
  const message = String(value ?? '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return message ? message.slice(0, 200) : null;
}

export function friendRequestCounterpartUid(
  data: Record<string, unknown>,
  direction: FriendRequestDirection
): string {
  return cleanUid(
    direction === 'inbound'
      ? data['requesterUid']
      : data['targetUid']
  );
}

export const getPendingFriendRequests =
  onCall<PendingFriendRequestsRequest>(
    {
      region: FUNCTIONS_REGION,
      invoker: 'public',
      enforceAppCheck: REQUIRE_CALLABLE_APP_CHECK,
    },
    async (request): Promise<PendingFriendRequestsResponse> => {
      assertCallableAppCheck(request.app);

      const viewerUid = cleanUid(request.auth?.uid);
      if (!viewerUid) {
        throw new HttpsError('unauthenticated', 'Usuário não autenticado.');
      }

      await assertInteractionAccess(viewerUid);

      // Dormant by default. Set minimum=2 only after an explicit deployment
      // decision, client migration certification and old revision drain.
      assertPendingReadAdmissionVersion(
        request.data?.admissionVersion,
        process.env.PENDING_FRIEND_READ_MIN_ADMISSION_VERSION,
        process.env.PENDING_FRIEND_READ_LEGACY_DRAINED_AT_MS
      );

      const direction = normalizeDirection(request.data?.direction);
      const limit = normalizeLimit(request.data?.limit);
      const nowMs = Date.now();

      await consumeBackendRateLimitQuota({
        action: 'pending-friend-requests-read',
        subject: viewerUid,
        cost: Math.max(1, Math.ceil(limit / 30)),
        config: FRIEND_REQUEST_READ_RATE_LIMIT,
        message: 'Muitas consultas de solicitações foram feitas em pouco tempo.',
        now: nowMs,
      });

      const ownerField =
        direction === 'inbound' ? 'targetUid' : 'requesterUid';
      const snapshot = await db
        .collection('friendRequests')
        .where(ownerField, '==', viewerUid)
        .where('status', '==', 'pending')
        .limit(MAX_LIMIT)
        .get();

      const candidates = snapshot.docs.flatMap((document) => {
        const data = document.data() as Record<string, unknown>;
        const requesterUid = cleanUid(data['requesterUid']);
        const targetUid = cleanUid(data['targetUid']);
        const counterpartUid = friendRequestCounterpartUid(data, direction);

        if (!requesterUid || !targetUid || !counterpartUid) {
          return [];
        }

        return [{
          document,
          data,
          requesterUid,
          targetUid,
          counterpartUid,
        }];
      });

      const counterpartUids = [
        ...new Set(candidates.map((candidate) => candidate.counterpartUid)),
      ];
      const userRefs = counterpartUids.map((uid) =>
        db.collection('users').doc(uid)
      );
      const userSnapshots =
        userRefs.length ? await db.getAll(...userRefs) : [];
      const userByUid = new Map(
        userSnapshots.map((item) => [
          item.id,
          item.exists ? item.data() ?? null : null,
        ])
      );

      const items: PendingFriendRequestItem[] = [];

      for (const candidate of candidates) {
        try {
          assertPlatformAccountAccessData(userByUid.get(candidate.counterpartUid));
        } catch {
          continue;
        }

        const incarnationId = normalizeFriendRequestIncarnation(candidate.data['incarnationId']);
        items.push({
          id: candidate.document.id,
          ...(incarnationId === null ? {} : { incarnationId }),
          requesterUid: candidate.requesterUid,
          targetUid: candidate.targetUid,
          message: normalizeMessage(candidate.data['message']),
          status: 'pending',
          createdAt: toMillis(candidate.data['createdAt']),
          updatedAt: toMillis(candidate.data['updatedAt']),
        });
      }

      items.sort((left, right) =>
        (right.createdAt ?? 0) - (left.createdAt ?? 0)
        || left.id.localeCompare(right.id)
      );

      return {
        items: items.slice(0, limit),
        fetchedAt: nowMs,
        scanned: snapshot.size,
      };
    }
  );
