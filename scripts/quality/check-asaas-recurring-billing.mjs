// scripts/quality/check-asaas-recurring-billing.mjs
// -----------------------------------------------------------------------------
// Protege a fronteira de cobrança recorrente real.
// Não congela preços nem segredos; impede regressão para checkout simulado,
// webhook não autenticado, cartão no app ou recorrência sem reconciliação.
// -----------------------------------------------------------------------------

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

function requireIncludes(source, fragment, label) {
  if (!source.includes(fragment)) {
    throw new Error('[asaas-recurring-billing] ' + label + ': ' + fragment);
  }
}

const config = read('functions/src/payments/config/asaas.config.ts');
for (const fragment of [
  "defineSecret('ASAAS_API_KEY')",
  "defineSecret('ASAAS_WEBHOOK_TOKEN')",
  "'https://api.asaas.com/v3'",
  "'https://api-sandbox.asaas.com/v3'",
  "'https://sandbox.asaas.com/checkoutSession/show'",
  "'$aact_prod_'",
  "'$aact_hmlg_'",
  'ASAAS_RECURRING_ENABLED',
  'ASAAS_SUBSCRIPTION_UPDATE_ENABLED',
  'resolveAsaasApiRuntimeConfig',
]) requireIncludes(config, fragment, 'Asaas config drift');

const provider = read(
  'functions/src/payments/infrastructure/providers/asaas.provider.ts'
);
requireIncludes(provider, 'assertExternalPaymentEgressAllowed();', 'Asaas emulator egress guard');
for (const fragment of [
  "chargeTypes: ['RECURRENT']",
  "billingTypes: ['CREDIT_CARD']",
  "'/checkouts'",
  "'asaas-access-token'",
  'timingSafeEqual',
  'cancelRecurringSubscription',
  'updateRecurringSubscriptionAmount',
  'updatePendingPayments',
  '/subscriptions/',
  'input.expiredUrl',
  'input.expiresAt',
  'response.link',
  "candidate.hostname === 'sandbox.asaas.com'",
  "candidate.hostname === 'asaas.com'",
]) requireIncludes(provider, fragment, 'Asaas provider drift');

for (const forbidden of [
  'creditCardNumber',
  'creditCard.number',
  'cardNumber',
  'securityCode',
  'cvv',
  'holderInfo',
]) {
  if (provider.toLowerCase().includes(forbidden.toLowerCase())) {
    throw new Error(
      '[asaas-recurring-billing] hosted checkout must keep card data out of backend: '
      + forbidden
    );
  }
}

const checkout = read(
  'functions/src/payments/application/create-platform-checkout-session.handler.ts'
);
for (const fragment of [
  'secrets: platformCheckoutSecrets',
  'const resolveCheckout = preparePlatformCheckout();',
  'runtimeLabel } = resolveCheckout();',
  'provider.createCheckoutSession(',
  'assertCallableAppCheck',
  'consumeBackendRateLimitQuota',
  'acquirePlatformCheckoutLock',
]) requireIncludes(checkout, fragment, 'production checkout drift');

const runtime = read(
  'functions/src/payments/infrastructure/providers/platform-checkout-runtime.ts'
);
for (const fragment of [
  'platformCheckoutSecrets = [ASAAS_API_KEY]',
  'assertAsaasRecurringCheckoutEnabled();',
  'if (isFunctionsEmulatorRuntime())',
  'requireSafeEmulatorAppBaseUrl(',
  'new EmulatorPaymentProvider()',
  'resolveAsaasRuntimeConfig()',
  'new AsaasPaymentProvider(',
  'apiKey: ASAAS_API_KEY.value()',
]) requireIncludes(runtime, fragment, 'production provider drift');

if (/AsaasPaymentProvider|EmulatorPaymentProvider|ASAAS_API_KEY/.test(checkout)) {
  throw new Error('Checkout must resolve providers through the server runtime');
}

const webhook = read(
  'functions/src/payments/application/payment-webhook.handler.ts'
);
for (const fragment of [
  'ASAAS_WEBHOOK_TOKEN',
  'persistVerifiedProviderWebhookEvent',
  'provider.verifyWebhook',
]) requireIncludes(webhook, fragment, 'webhook ingress drift');

if (webhook.includes('settleVerifiedPaidEvent(')) {
  throw new Error(
    '[asaas-recurring-billing] public webhook must not settle inline'
  );
}
if (
  webhook.includes('resolveAsaasRuntimeConfig') ||
  webhook.includes('resolveAsaasApiRuntimeConfig')
) {
  throw new Error(
    '[asaas-recurring-billing] webhook ingress must depend only on webhook auth, not API/checkout runtime'
  );
}

const processor = read(
  'functions/src/payments/application/provider-webhook-processor.service.ts'
);
for (const fragment of [
  'settleRecurringPlatformSubscriptionPayment',
  'reverseRecurringPlatformSubscriptionPayment',
  'markRecurringSubscriptionPaymentProblem',
  'recordRecurringChargebackProgress',
  'recordRecurringPartialRefund',
  'PAYMENT_CONFIRMED',
  'PAYMENT_RECEIVED',
  'PAYMENT_OVERDUE',
  'PAYMENT_REFUNDED',
  'PAYMENT_PARTIALLY_REFUNDED',
  'PAYMENT_CHARGEBACK_REQUESTED',
  'PAYMENT_CHARGEBACK_DISPUTE',
  'PAYMENT_AWAITING_CHARGEBACK_REVERSAL',
]) requireIncludes(processor, fragment, 'async webhook processing drift');

const recurringSettlement = read(
  'functions/src/payments/application/recurring-platform-subscription-settlement.service.ts'
);
for (const fragment of [
  "transaction?.status === 'chargeback'",
  "'restore_recurring_chargeback_payment'",
  'renewalRestored: false',
]) requireIncludes(
  recurringSettlement,
  fragment,
  'chargeback reversal recovery drift'
);

const jobs = read(
  'functions/src/payments/application/process-provider-webhook.handler.ts'
);
for (const fragment of [
  'processProviderWebhookEventTrigger',
  'reconcileProviderWebhookEvents',
  'reconcileRecurringProviderCancellations',
  'reconcileRecurringProviderPlanChanges',
  'secrets: [ASAAS_API_KEY]',
]) requireIncludes(jobs, fragment, 'recurring worker drift');

const scheduleDowngrade = read(
  'functions/src/payments/application/schedule-platform-subscription-downgrade.handler.ts'
);
for (const fragment of [
  'assertAsaasSubscriptionUpdateEnabled',
  'requestRecurringPlanDowngrade',
  'applyPendingRecurringPlanChangeAtProvider',
  'assertRecentAuthentication',
]) requireIncludes(
  scheduleDowngrade,
  fragment,
  'scheduled downgrade drift'
);

const cancelDowngrade = read(
  'functions/src/payments/application/cancel-platform-subscription-downgrade.handler.ts'
);
for (const fragment of [
  'requestCancelRecurringPlanDowngrade',
  'revertPendingRecurringPlanChangeAtProvider',
  'assertRecentAuthentication',
]) requireIncludes(
  cancelDowngrade,
  fragment,
  'downgrade cancellation drift'
);

const settlementPlanPolicy = read(
  'functions/src/payments/application/recurring-platform-subscription-plan-change.policy.ts'
);
for (const fragment of [
  'scheduled_downgrade',
  'recurring_scheduled_amount_mismatch',
  'scheduled_downgrade_effective_period_pending',
]) requireIncludes(
  settlementPlanPolicy,
  fragment,
  'scheduled downgrade settlement policy drift'
);

const cancel = read(
  'functions/src/payments/application/cancel-platform-subscription-renewal.handler.ts'
);
for (const fragment of [
  'requestRecurringContractCancellation',
  'cancelRecurringContractAtProvider',
  'accessEndsAt',
  'assertCallableAppCheck',
]) requireIncludes(cancel, fragment, 'cancel-renewal drift');

const accountLifecycleBilling = read(
  'functions/src/account_lifecycle/account-lifecycle-billing.service.ts'
);
for (const fragment of [
  'requestRecurringContractCancellation',
  'cancelRecurringContractAtProvider',
  'PLATFORM_SUBSCRIPTION_STATE_COLLECTION',
  'buildAccountLifecycleBillingCancellationPatch',
  'reconcileAccountLifecycleBillingCancellation',
  'billingCancellationPending',
]) requireIncludes(
  accountLifecycleBilling,
  fragment,
  'account lifecycle billing coordination drift'
);

const accountDeletion = read(
  'functions/src/account_lifecycle/requestAccountDeletion.ts'
);
for (const fragment of [
  'buildAccountLifecycleBillingCancellationPatch',
  'reconcileAccountLifecycleBillingCancellation',
  'secrets: [ASAAS_API_KEY]',
]) requireIncludes(
  accountDeletion,
  fragment,
  'self account deletion billing drift'
);

const moderatedAccountDeletion = read(
  'functions/src/account_lifecycle/moderateScheduleDeletion.ts'
);
for (const fragment of [
  'buildAccountLifecycleBillingCancellationPatch',
  'reconcileAccountLifecycleBillingCancellation',
  'secrets: [ASAAS_API_KEY]',
]) requireIncludes(
  moderatedAccountDeletion,
  fragment,
  'moderated account deletion billing drift'
);

const selfSuspension = read(
  'functions/src/account_lifecycle/requestSelfSuspension.ts'
);
for (const fragment of [
  'buildAccountLifecycleBillingCancellationPatch',
  'reconcileAccountLifecycleBillingCancellation',
  'secrets: [ASAAS_API_KEY]',
]) requireIncludes(
  selfSuspension,
  fragment,
  'self suspension billing drift'
);

const moderatedSuspension = read(
  'functions/src/account_lifecycle/moderateSuspendAccount.ts'
);
for (const fragment of [
  'buildAccountLifecycleBillingCancellationPatch',
  'reconcileAccountLifecycleBillingCancellation',
  'secrets: [ASAAS_API_KEY]',
]) requireIncludes(
  moderatedSuspension,
  fragment,
  'moderated suspension billing drift'
);

const accountLifecycleBillingWorker = read(
  'functions/src/account_lifecycle/reconcileAccountLifecycleBilling.ts'
);
for (const fragment of [
  "where('billingCancellationPending', '==', true)",
  'reconcileAccountLifecycleBillingCancellation',
  'secrets: [ASAAS_API_KEY]',
]) requireIncludes(
  accountLifecycleBillingWorker,
  fragment,
  'account lifecycle billing reconciliation drift'
);

const rules = read('firestore-rules/billing.rules');
for (const collection of [
  'provider_webhook_events',
  'platform_subscription_state',
  'platform_subscription_checkout_locks',
  'subscriptions',
]) {
  requireIncludes(
    rules,
    `match /${collection}/`,
    'backend-only billing collection missing from rules'
  );
}

const exports = read('functions/src/payments/index.ts');
for (const symbol of [
  'cancelPlatformSubscriptionRenewal',
  'schedulePlatformSubscriptionDowngrade',
  'cancelPlatformSubscriptionDowngrade',
  'processProviderWebhookEventTrigger',
  'reconcileProviderWebhookEvents',
  'reconcileRecurringProviderCancellations',
]) requireIncludes(exports, symbol, 'recurring handler export missing');

console.log(
  '[asaas-recurring-billing] OK: hosted recurring checkout, authenticated inbox, async settlement, retries, cancellation and backend-only state are enforced.'
);
