// functions/src/account_lifecycle/account-lifecycle-billing.service.ts
// -----------------------------------------------------------------------------
// ACCOUNT LIFECYCLE BILLING COORDINATION
// -----------------------------------------------------------------------------
// Lifecycle persiste primeiro uma obrigação de interromper cobranças futuras.
// Este bridge converge a obrigação com billing; falha financeira posterior não
// desfaz uma suspensão/exclusão de conta já confirmada.
// -----------------------------------------------------------------------------

import { db } from '../firebaseApp';
import {
  ASAAS_API_KEY,
  resolveAsaasApiRuntimeConfig,
} from '../payments/config/asaas.config';
import {
  PLATFORM_SUBSCRIPTION_STATE_COLLECTION,
} from '../payments/application/platform-recurring-subscription.service';
import {
  cancelRecurringContractAtProvider,
  requestRecurringContractCancellation,
} from '../payments/application/recurring-provider-cancellation.service';
import {
  AsaasPaymentProvider,
} from '../payments/infrastructure/providers/asaas.provider';
import type { UserDoc } from './_shared';

export type AccountLifecycleSubscriptionRenewalStatus =
  | 'active'
  | 'canceled'
  | 'pending'
  | 'none';

export interface AccountLifecycleBillingCancellationResult {
  recurringConfigured: boolean;
  cancellationRequested: boolean;
  providerCancellationStatus:
    | 'not_configured'
    | 'completed'
    | 'pending';
}

export function resolveAccountLifecycleSubscriptionRenewalStatus(input: {
  billingCancellationPending: boolean;
  currentContractId: unknown;
  stateRenewalEnabled: unknown;
  contractExists: boolean;
  contractData: unknown;
}): AccountLifecycleSubscriptionRenewalStatus {
  if (input.billingCancellationPending) return 'pending';

  const currentContractId = String(input.currentContractId ?? '').trim();
  if (!currentContractId) return 'none';
  if (!input.contractExists) return 'pending';

  const contract = (input.contractData ?? {}) as Record<string, unknown>;

  if (
    contract['needsProviderCancellation'] === true
    || typeof contract['providerCancellationNextAttemptAt'] === 'number'
  ) {
    return 'pending';
  }

  return input.stateRenewalEnabled === true ? 'active' : 'canceled';
}

function safeErrorCode(error: unknown): string {
  const source = error as { code?: unknown; name?: unknown };
  return String(
    source?.code ?? source?.name ?? 'account-lifecycle-billing-failed'
  ).slice(0, 120);
}

export function buildAccountLifecycleBillingCancellationPatch(input: {
  reason: string;
  now: number;
}): Pick<
  UserDoc,
  | 'billingCancellationPending'
  | 'billingCancellationReason'
  | 'billingCancellationRequestedAt'
  | 'billingCancellationLastAttemptAt'
  | 'billingCancellationLastErrorCode'
> {
  return {
    billingCancellationPending: true,
    billingCancellationReason: input.reason.slice(0, 120),
    billingCancellationRequestedAt: input.now,
    billingCancellationLastAttemptAt: null,
    billingCancellationLastErrorCode: null,
  };
}

export async function getAccountLifecycleSubscriptionRenewalStatus(
  uid: string
): Promise<AccountLifecycleSubscriptionRenewalStatus> {
  try {
    const [userSnapshot, stateSnapshot] = await Promise.all([
      db.collection('users').doc(uid).get(),
      db.collection(PLATFORM_SUBSCRIPTION_STATE_COLLECTION).doc(uid).get(),
    ]);
    const user = userSnapshot.exists
      ? userSnapshot.data() as UserDoc
      : null;
    const state = stateSnapshot.exists ? stateSnapshot.data() ?? {} : null;

    const currentContractId = String(
      state?.['currentContractId'] ?? ''
    ).trim();
    const contractSnapshot = currentContractId
      ? await db.collection('subscriptions').doc(currentContractId).get()
      : null;

    return resolveAccountLifecycleSubscriptionRenewalStatus({
      billingCancellationPending:
        user?.billingCancellationPending === true,
      currentContractId,
      stateRenewalEnabled: state?.['renewalEnabled'],
      contractExists: contractSnapshot?.exists === true,
      contractData:
        contractSnapshot?.exists
          ? contractSnapshot.data() ?? {}
          : null,
    });
  } catch {
    // A conta já pode ter sido reativada/restaurada. Uma falha de leitura
    // financeira posterior não transforma essa mutação em falso erro.
    return 'pending';
  }
}

/** Uma resposta só pode concluir a obrigação que iniciou a operação. */
export function isCurrentAccountLifecycleBillingObligation(
  expected: UserDoc,
  current: UserDoc | undefined
): boolean {
  return expected.billingCancellationPending === true &&
    current?.billingCancellationPending === true &&
    current.billingCancellationRequestedAt === expected.billingCancellationRequestedAt &&
    current.billingCancellationReason === expected.billingCancellationReason;
}

type BillingCancellationOutcomePatch = {
  billingCancellationPending: boolean;
  billingCancellationLastAttemptAt: number;
  billingCancellationLastErrorCode: string | null;
};

/** Persiste apenas o resultado pertencente à obrigação e ao documento originais. */
export async function persistAccountLifecycleBillingOutcome(
  userSnapshot: FirebaseFirestore.DocumentSnapshot,
  patch: BillingCancellationOutcomePatch
): Promise<boolean> {
  const user = userSnapshot.data() as UserDoc | undefined;
  if (!user || user.billingCancellationPending !== true) return false;

  return db.runTransaction(async (tx) => {
    const current = await tx.get(userSnapshot.ref);
    if (!current.exists || !current.createTime ||
        !userSnapshot.createTime?.isEqual(current.createTime) ||
        !isCurrentAccountLifecycleBillingObligation(user, current.data() as UserDoc | undefined)) return false;

    // Marcadores legados sem timestamp não identificam uma nova obrigação.
    // Nesse caso, exigir também a versão documental original.
    if (typeof user.billingCancellationRequestedAt !== 'number' &&
        (!current.updateTime || !userSnapshot.updateTime?.isEqual(current.updateTime))) return false;

    tx.update(userSnapshot.ref, patch);
    return true;
  });
}

export async function reconcileAccountLifecycleBillingCancellation(input: {
  uid: string;
  fallbackReason?: string;
}): Promise<AccountLifecycleBillingCancellationResult> {
  const userRef = db.collection('users').doc(input.uid);
  const userSnapshot = await userRef.get();
  const user = userSnapshot.exists
    ? userSnapshot.data() as UserDoc
    : null;

  if (!user || user.billingCancellationPending !== true) {
    return {
      recurringConfigured: false,
      cancellationRequested: false,
      providerCancellationStatus: 'not_configured',
    };
  }

  const reason = String(
    user.billingCancellationReason
      ?? input.fallbackReason
      ?? 'account-lifecycle'
  ).trim().slice(0, 120) || 'account-lifecycle';
  const now = Date.now();
  const persistOutcome = (patch: BillingCancellationOutcomePatch) =>
    persistAccountLifecycleBillingOutcome(userSnapshot, patch);

  try {
    const stateSnapshot = await db
      .collection(PLATFORM_SUBSCRIPTION_STATE_COLLECTION)
      .doc(input.uid)
      .get();
    const currentContractId = String(
      stateSnapshot.data()?.['currentContractId'] ?? ''
    ).trim();

    if (!currentContractId) {
      const persisted = await persistOutcome({
        billingCancellationPending: false,
        billingCancellationLastAttemptAt: now,
        billingCancellationLastErrorCode: null,
      });
      if (!persisted) {
        return {
          recurringConfigured: false,
          cancellationRequested: false,
          providerCancellationStatus: 'pending',
        };
      }

      return {
        recurringConfigured: false,
        cancellationRequested: false,
        providerCancellationStatus: 'not_configured',
      };
    }

    const requested = await requestRecurringContractCancellation({
      contractId: currentContractId,
      reason,
    });

    if (!requested) {
      throw Object.assign(
        new Error('Recurring contract could not be resolved.'),
        { code: 'billing/recurring-contract-unresolved' }
      );
    }

    let providerCancellationStatus: 'completed' | 'pending' = 'completed';

    try {
      const provider = new AsaasPaymentProvider({
        runtime: resolveAsaasApiRuntimeConfig(),
        apiKey: ASAAS_API_KEY.value(),
      });

      await cancelRecurringContractAtProvider({
        contractId: currentContractId,
        provider,
        reason,
      });
    } catch {
      // O contrato já carrega needsProviderCancellation. O reconciliador do
      // domínio financeiro assume daqui em diante a convergência externa.
      providerCancellationStatus = 'pending';
    }

    const persisted = await persistOutcome({
      billingCancellationPending: false,
      billingCancellationLastAttemptAt: now,
      billingCancellationLastErrorCode: null,
    });

    return {
      recurringConfigured: true,
      cancellationRequested: true,
      providerCancellationStatus: persisted ? providerCancellationStatus : 'pending',
    };
  } catch (error: unknown) {
    await persistOutcome({
      billingCancellationPending: true,
      billingCancellationLastAttemptAt: now,
      billingCancellationLastErrorCode: safeErrorCode(error),
    }).catch(() => undefined);

    return {
      recurringConfigured: true,
      cancellationRequested: false,
      providerCancellationStatus: 'pending',
    };
  }
}

/**
 * Compatibilidade para callers existentes. Ao ser usado fora de uma transação
 * de lifecycle, persiste a obrigação antes de tentar billing.
 */
export async function cancelRecurringBillingForAccountLifecycle(input: {
  uid: string;
  reason: string;
}): Promise<AccountLifecycleBillingCancellationResult> {
  const now = Date.now();

  await db.collection('users').doc(input.uid).set(
    buildAccountLifecycleBillingCancellationPatch({
      reason: input.reason,
      now,
    }),
    { merge: true }
  );

  return reconcileAccountLifecycleBillingCancellation({
    uid: input.uid,
    fallbackReason: input.reason,
  });
}
