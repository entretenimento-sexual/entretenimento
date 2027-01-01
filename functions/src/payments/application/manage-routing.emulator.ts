import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { assertStaffAuthorization } from '../../account_lifecycle/_shared';
import { FUNCTIONS_REGION } from '../../config/functions-region';
import { db } from '../../firebaseApp';
import { assertCallableAppCheck } from '../../shared/security/callable-app-check';
import { consumeBackendRateLimitQuota } from '../../shared/security/backend-rate-limit.service';
import { assertEmulatorPaymentRuntime } from '../security/payment-runtime.guard';
import { manageSimulatedRouting } from './campaign-delivery-authorization';
import { demoRoutingOptions, parseRoutingCommand } from '../domain/payment-routing.policy';

export const ROUTING_DEMO_PROJECT = 'demo-entretenimento-purge-queue';

export function routingEmulatorCommands() {
  const managePaymentRouting = onCall<unknown>({ region: FUNCTIONS_REGION }, async request => {
    assertEmulatorPaymentRuntime('managePaymentRouting');
    const local = /^(127\.0\.0\.1|localhost):\d+$/;
    if (process.env.GCLOUD_PROJECT !== ROUTING_DEMO_PROJECT
      || !local.test(process.env.FIRESTORE_EMULATOR_HOST ?? '')
      || !local.test(process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '')) {
      throw new HttpsError('failed-precondition', 'Emuladores locais obrigatórios.');
    }
    assertCallableAppCheck(request.app);
    const actorUid = request.auth?.uid;
    if (!actorUid) throw new HttpsError('unauthenticated', 'Autenticação necessária.');
    await assertStaffAuthorization({ actorUid, requiredPermission: 'platform:admin' });
    await consumeBackendRateLimitQuota({
      action: 'billing:demo-routing',
      subject: actorUid,
      config: {
        burstWindowMs: 60_000, burstMax: 5,
        sustainedWindowMs: 3_600_000, sustainedMax: 30,
      },
      message: 'Aguarde antes de alterar as rotas novamente.',
    });
    const command = parseRoutingCommand(request.data);
    if (!command) throw new HttpsError('invalid-argument', 'Comando de roteamento inválido.');
    try {
      const applied = await manageSimulatedRouting(
        db.collection('test_routing_races').doc('admin_sandbox'),
        actorUid, Object.values(demoRoutingOptions), command
      );
      if (!applied) throw new HttpsError('failed-precondition', 'Confira a versão e as rotas.');
      return { version: command.expectedVersion + 1 };
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      if (error instanceof Error && error.message === 'routing_admin_forbidden') {
        throw new HttpsError('permission-denied', 'Permissão administrativa necessária.');
      }
      throw new HttpsError('internal', 'Não foi possível registrar a alteração.');
    }
  });
  return { managePaymentRouting };
}
