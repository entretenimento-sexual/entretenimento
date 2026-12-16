import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { FUNCTIONS_REGION } from '../config/functions-region';
import { isFunctionsEmulatorRuntime } from '../shared/runtime/functions-runtime.guard';
import { REQUIRE_CALLABLE_APP_CHECK, assertCallableAppCheck } from '../shared/security/callable-app-check';
import {
  bindPrivateVisitHistoryCaller, type PrivateVisitHistoryOperation
} from './private-visit-history-callable.policy';
import { runPrivateVisitHistoryOperation } from './private-visit-history.handler';

const options = { region: FUNCTIONS_REGION, invoker: 'public' as const, enforceAppCheck: REQUIRE_CALLABLE_APP_CHECK };

// No preview operation may consume quota or touch storage outside Functions Emulator.
async function runPreview(operation: PrivateVisitHistoryOperation, request: CallableRequest<unknown>) {
  if (!isFunctionsEmulatorRuntime()) {
    throw new HttpsError('unimplemented', 'Histórico persistente indisponível neste ambiente.');
  }
  assertCallableAppCheck(request.app);
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'Usuário não autenticado.');
  const payload = bindPrivateVisitHistoryCaller(request.auth.uid, request.data);
  if (!payload) throw new HttpsError('failed-precondition', 'A sessão da solicitação mudou.');
  return runPrivateVisitHistoryOperation(operation, { ...request, data: payload });
}

export const getPrivateVisitHistory = onCall<unknown>(options, request => runPreview('get', request));
export const recordPrivateProfileVisit = onCall<unknown>(options, request => runPreview('record', request));
export const clearPrivateVisitHistory = onCall<unknown>(options, request => runPreview('clear', request));
