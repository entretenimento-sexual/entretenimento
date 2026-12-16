import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { assertInteractionAccess } from '../account_lifecycle/interaction-access.policy';
import { FUNCTIONS_REGION } from '../config/functions-region';
import { REQUIRE_CALLABLE_APP_CHECK, assertCallableAppCheck } from '../shared/security/callable-app-check';
import { consumeBackendRateLimitQuota } from '../shared/security/backend-rate-limit.service';
import {
  parsePrivateVisitHistoryRequest,
  PRIVATE_VISIT_HISTORY_RATE_LIMIT,
  type PrivateVisitHistoryOperation,
} from './private-visit-history-callable.policy';
import {
  erasePrivateVisitHistory,
  loadPrivateVisitHistory,
  storeAuthorizedPrivateVisit,
} from './private-visit-history.repository';

const OPTIONS = {
  region: FUNCTIONS_REGION,
  invoker: 'public' as const,
  enforceAppCheck: REQUIRE_CALLABLE_APP_CHECK,
};

export async function runPrivateVisitHistoryOperation(
  operation: PrivateVisitHistoryOperation, request: CallableRequest<unknown>
) {
  assertCallableAppCheck(request.app);
  const ownerUid = request.auth?.uid;
  if (typeof ownerUid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(ownerUid)) {
    throw new HttpsError('unauthenticated', 'Usuário não autenticado.');
  }
  const input = parsePrivateVisitHistoryRequest(operation, ownerUid, request.data);
  if (!input) throw new HttpsError('invalid-argument', 'Solicitação de histórico inválida.');

  await assertInteractionAccess(ownerUid);
  await consumeBackendRateLimitQuota({
    action: 'discovery-private-visit-history',
    subject: ownerUid,
    config: PRIVATE_VISIT_HISTORY_RATE_LIMIT,
    message: 'Muitas solicitações de histórico em pouco tempo.',
  });

  // The repository rechecks the account inside each transaction. A history
  // reference never authorizes any profile data; hydration is a separate read.
  switch (input.operation) {
    case 'get':
      return { history: await loadPrivateVisitHistory(input.ownerUid) };
    case 'record':
      return storeAuthorizedPrivateVisit(input.ownerUid, input.targetUid, input.expectedGeneration);
    case 'clear':
      return erasePrivateVisitHistory(input.ownerUid, input.expectedGeneration);
  }
}

// Deliberately NOT exported by functions/src/index.ts. Keep these endpoints
// inactive until physical expiry, account deletion and privacy review pass.
export const getPrivateVisitHistory = onCall<unknown>(OPTIONS,
  request => runPrivateVisitHistoryOperation('get', request));
export const recordPrivateProfileVisit = onCall<unknown>(OPTIONS,
  request => runPrivateVisitHistoryOperation('record', request));
export const clearPrivateVisitHistory = onCall<unknown>(OPTIONS,
  request => runPrivateVisitHistoryOperation('clear', request));
