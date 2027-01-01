import type { BillingProviderId } from './billing.model';

interface Channel {
  readonly method: 'pix' | 'boleto' | 'card';
  readonly mode: 'one_off' | 'recurring';
  readonly environment: 'sandbox' | 'production';
}

interface Destination extends Channel {
  readonly provider: Exclude<BillingProviderId, 'emulator'>;
  readonly accountId: string;
}

export interface RoutingOrder extends Channel {
  readonly orderId: string;
  readonly amountCents: number;
  readonly currency: 'BRL';
}

export interface PaymentRoute extends RoutingOrder, Destination {
  readonly version: number;
  readonly idempotencyKey: string;
}

export interface PaymentRoutingTable {
  readonly version: number;
  readonly routes: readonly (Destination & {
    readonly enabled: boolean;
    readonly priority: number;
  })[];
}

function sameChannel(a: Channel, b: Channel): boolean {
  return a.method === b.method && a.mode === b.mode && a.environment === b.environment;
}

function validId(value: string): boolean {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

function positive(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

// Pure server simulation. Installed capabilities must come from the trusted
// adapter registry, independently of the editable sales table and the buyer.
export function planPaymentRoute(
  order: RoutingOrder,
  existing: PaymentRoute | null,
  table: PaymentRoutingTable,
  installed: readonly Destination[]
) {
  const hold = { action: 'reconcile' } as const;
  if (!validId(order.orderId) || !positive(order.amountCents) || order.currency !== 'BRL'
    || !['pix', 'boleto', 'card'].includes(order.method)
    || !['one_off', 'recurring'].includes(order.mode)
    || !['production', 'sandbox'].includes(order.environment)) return hold;

  const key = `billing:${order.environment}:${order.orderId}`;
  const supported = (destination: Destination) => validId(destination.accountId)
    && ['asaas', 'pagarme', 'mercadopago'].includes(destination.provider)
    && installed.some(adapter => sameChannel(adapter, destination)
      && adapter.provider === destination.provider && adapter.accountId === destination.accountId);

  const snapshot = (destination: Destination, version: number): PaymentRoute => Object.freeze({
    orderId: order.orderId, amountCents: order.amountCents, currency: order.currency,
    method: order.method, mode: order.mode, environment: order.environment,
    provider: destination.provider, accountId: destination.accountId,
    version, idempotencyKey: key,
  });

  // Only an explicit absence permits a new reservation. Never resend on retry.
  if (existing !== null) {
    if (!existing || !sameChannel(order, existing) || existing.orderId !== order.orderId
      || existing.currency !== order.currency || existing.amountCents !== order.amountCents
      || existing.idempotencyKey !== key || !positive(existing.version)
      || !supported(existing)) return hold;
    return { action: 'lookup', route: snapshot(existing, existing.version) } as const;
  }

  const unavailable = { action: 'unavailable' } as const;
  if (!positive(table.version) || !Array.isArray(table.routes)) return unavailable;
  let selected: PaymentRoutingTable['routes'][number] | undefined;
  let tied = false;
  for (const route of table.routes) {
    if (!route || !sameChannel(order, route) || route.enabled !== true) continue;
    if (!positive(route.priority)) return unavailable;
    if (!selected || route.priority < selected.priority) {
      selected = route;
      tied = false;
    } else if (route.priority === selected.priority) {
      tied = true;
    }
  }
  if (!selected || tied || !supported(selected)) return unavailable;
  return { action: 'reserve', route: snapshot(selected, table.version) } as const;
}

// Synthetic, already authenticated captures only. Never infer a capture from a receipt image.
export interface SimulatedCapture extends RoutingOrder {
  readonly provider: PaymentRoute['provider'];
  readonly accountId: string;
  readonly eventId: string;
  readonly operationId: string;
  readonly kind: 'captured';
}

export function captureIdentity(route: PaymentRoute, capture: SimulatedCapture) {
  if (capture.kind !== 'captured' || !sameChannel(route, capture)
    || route.provider !== capture.provider || route.accountId !== capture.accountId
    || route.orderId !== capture.orderId || route.amountCents !== capture.amountCents
    || !positive(capture.amountCents) || capture.currency !== 'BRL' || route.currency !== capture.currency
    || ![capture.provider, capture.accountId, capture.orderId, capture.eventId,
      capture.operationId, capture.environment].every(validId)) return null;

  // Colon is excluded by validId. A new event ID does not imply a new operation.
  const scope = [route.environment, route.provider, route.accountId].join(':');
  return {
    eventKey: scope + ':' + capture.eventId,
    operationKey: scope + ':' + capture.operationId,
    benefitKey: route.environment + ':' + route.orderId,
  };
}
