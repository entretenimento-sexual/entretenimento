import type { PaymentProviderPort } from '../../domain/payment-provider.port';
import {
  EmulatorPaymentProvider,
} from './emulator-payment.provider';
import {
  AsaasPaymentProvider,
} from './asaas.provider';

import {
  isFunctionsEmulatorRuntime,
  requireSafeEmulatorAppBaseUrl,
} from '../../security/payment-runtime.guard';
import {
  ASAAS_API_KEY,
  assertAsaasRecurringCheckoutEnabled,
  resolveAsaasRuntimeConfig,
} from '../../config/asaas.config';

export const platformCheckoutSecrets = [ASAAS_API_KEY];

interface PlatformCheckoutRuntime {
  readonly provider: Pick<
    PaymentProviderPort,
    'providerId' | 'createCheckoutSession' | 'cancelCheckoutSession'
  >;
  readonly appBaseUrl: string;
  readonly eventSource: 'emulator' | 'provider';
  readonly runtimeLabel: string;
}

// Gate before quota and database reads. Resolve credentials only after plan checks.
export function preparePlatformCheckout(): () => PlatformCheckoutRuntime {
  assertAsaasRecurringCheckoutEnabled();
  if (isFunctionsEmulatorRuntime()) {
    return () => ({
      provider: new EmulatorPaymentProvider(),
      appBaseUrl: requireSafeEmulatorAppBaseUrl(process.env.APP_BASE_URL),
      eventSource: 'emulator',
      runtimeLabel: 'emulator',
    });
  }

  return () => {
    const runtime = resolveAsaasRuntimeConfig();
    return {
      provider: new AsaasPaymentProvider({
        runtime,
        apiKey: ASAAS_API_KEY.value(),
      }),
      appBaseUrl: runtime.appBaseUrl,
      eventSource: 'provider',
      runtimeLabel: runtime.environment,
    };
  };
}
