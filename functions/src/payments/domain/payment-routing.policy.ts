import {
  applyVerifiedCampaignEvent,
  matchesCampaignOperation,
  type CampaignAuthorization,
} from './campaign-authorization.policy';
import type { BillingProviderId } from './billing.model';

interface Channel {
  readonly method: 'pix' | 'boleto' | 'card';
  readonly mode: 'one_off' | 'recurring';
  readonly environment: 'sandbox' | 'production';
}

export interface PaymentDestination extends Channel {
  readonly provider: Exclude<BillingProviderId, 'emulator'>;
  readonly accountId: string;
}

export interface RoutingOrder extends Channel {
  readonly orderId: string;
  readonly amountCents: number;
  readonly currency: 'BRL';
}

export interface PaymentRoute extends RoutingOrder, PaymentDestination {
  readonly version: number;
  readonly idempotencyKey: string;
}

export interface PaymentRoutingTable {
  readonly version: number;
  readonly routes: readonly (PaymentDestination & {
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

function validChannel(channel: Channel): boolean {
  return ['pix', 'boleto', 'card'].includes(channel.method)
    && ['one_off', 'recurring'].includes(channel.mode)
    && ['production', 'sandbox'].includes(channel.environment);
}

function supportsDestination(destination: PaymentDestination, installed: readonly PaymentDestination[]): boolean {
  return validChannel(destination) && validId(destination.accountId)
    && ['asaas', 'pagarme', 'mercadopago'].includes(destination.provider)
    && installed.some(adapter => sameChannel(adapter, destination)
      && adapter.provider === destination.provider && adapter.accountId === destination.accountId);
}

// Validate inside the same transaction that reads the active version and writes
// the new table and history. A rollback publishes old routes under a new version.
export function prepareRoutingRevision(
  currentVersion: number,
  expectedVersion: number,
  environment: Channel['environment'],
  routes: PaymentRoutingTable['routes'],
  installed: readonly PaymentDestination[]
): PaymentRoutingTable | null {
  if (currentVersion !== expectedVersion || !Number.isSafeInteger(currentVersion)
    || currentVersion < 0 || !positive(currentVersion + 1)
    || !['sandbox', 'production'].includes(environment)
    || !Array.isArray(routes) || routes.length === 0) return null;

  const priorities = new Set<string>();
  const destinations = new Set<string>();
  const clean: PaymentRoutingTable['routes'][number][] = [];
  for (const route of routes) {
    if (!route || route.environment !== environment || typeof route.enabled !== 'boolean'
      || !positive(route.priority) || !supportsDestination(route, installed)) return null;
    const { method, mode, provider, accountId, priority, enabled } = route;
    const channel = method + ':' + mode;
    const destination = channel + ':' + provider + ':' + accountId;
    const rank = channel + ':' + priority;
    if (destinations.has(destination) || (enabled && priorities.has(rank))) return null;
    destinations.add(destination);
    if (enabled) priorities.add(rank);
    clean.push(Object.freeze({ method, mode, environment, provider, accountId, priority, enabled }));
  }
  return Object.freeze({ version: currentVersion + 1, routes: Object.freeze(clean) });
}

// Pure server simulation. Installed capabilities must come from the trusted
// adapter registry, independently of the editable sales table and the buyer.
export function planPaymentRoute(
  order: RoutingOrder,
  existing: PaymentRoute | null,
  table: PaymentRoutingTable,
  installed: readonly PaymentDestination[]
) {
  const hold = { action: 'reconcile' } as const;
  if (!validId(order.orderId) || !positive(order.amountCents) || order.currency !== 'BRL'
    || !validChannel(order)) return hold;

  const key = `billing:${order.environment}:${order.orderId}`;
  const supported = (destination: PaymentDestination) => supportsDestination(destination, installed);

  const snapshot = (destination: PaymentDestination, version: number): PaymentRoute => Object.freeze({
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
  return capture.kind === 'captured' ? operationIdentity(route, capture) : null;
}

function operationIdentity(route: PaymentRoute, capture: Omit<SimulatedCapture, 'kind'>) {
  if (!sameChannel(route, capture)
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

// Synthetic verified events only. amountCents is the original charge, not
// the refund amount. A payment cancellation is not a subscription renewal stop.
export type SimulatedAdjustment = Omit<SimulatedCapture, 'kind'> & {
  readonly kind: 'payment_cancelled' | 'full_refund' | 'partial_refund' | 'dispute_opened';
};

export function applySimulatedAdjustment(
  route: PaymentRoute,
  order: CampaignAuthorization,
  event: SimulatedAdjustment
): CampaignAuthorization | null {
  const keys = operationIdentity(route, event);
  const binding = { ...order, orderId: route.orderId, budgetCents: route.amountCents, currency: route.currency };
  if (!keys || keys.operationKey !== order.operationId || !matchesCampaignOperation(order, binding)) return null;

  switch (event.kind) {
  case 'payment_cancelled':
  case 'full_refund':
    return applyVerifiedCampaignEvent(order, { ...order, kind: 'reversed' });
  case 'partial_refund':
    return applyVerifiedCampaignEvent(order, { ...order, kind: 'partial_refund' });
  case 'dispute_opened':
    return order.status === 'authorized' || order.status === 'pending'
      ? { ...order, status: 'review' } : order;
  default:
    return null;
  }
}

export type RoutingCommand = {
  readonly expectedVersion: number;
  readonly reason: string;
} & (
  | { readonly action: 'publish'; readonly routes: PaymentRoutingTable['routes'] }
  | { readonly action: 'restore'; readonly sourceVersion: number }
);

// Fictional capabilities for the demo only. No credentials or remote calls.
const demoA = { environment: 'sandbox', provider: 'asaas', accountId: 'test_a' } as const;
const demoB = { environment: 'sandbox', provider: 'pagarme', accountId: 'test_b' } as const;
export const demoRoutingOptions = Object.freeze({
  pixA: { ...demoA, method: 'pix', mode: 'one_off' },
  pixB: { ...demoB, method: 'pix', mode: 'one_off' },
  boletoB: { ...demoB, method: 'boleto', mode: 'one_off' },
  cardA: { ...demoA, method: 'card', mode: 'recurring' },
} as const);

export function parseRoutingCommand(raw: unknown): RoutingCommand | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;
  const { action, expectedVersion, reason, sourceVersion, routes } = input;
  if (typeof expectedVersion !== 'number' || !Number.isSafeInteger(expectedVersion)
    || expectedVersion < 0 || typeof reason !== 'string' || !reason.trim() || reason.trim().length > 500
    || Object.keys(input).length !== 4) return null;
  if (action === 'restore') {
    if (typeof sourceVersion !== 'number' || !positive(sourceVersion) || sourceVersion >= expectedVersion) return null;
    return { action, expectedVersion, reason: reason.trim(), sourceVersion };
  }
  const ids = Object.keys(demoRoutingOptions);
  if (action !== 'publish' || !Array.isArray(routes) || routes.length !== ids.length) return null;
  const selected: PaymentRoutingTable['routes'][number][] = [];
  const seen = new Set<string>();
  for (const row of routes) {
    if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).length !== 3
      || !ids.includes(row.id) || seen.has(row.id) || typeof row.enabled !== 'boolean'
      || !positive(row.priority)) return null;
    seen.add(row.id);
    const destination = demoRoutingOptions[row.id as keyof typeof demoRoutingOptions];
    selected.push({ ...destination, enabled: row.enabled, priority: row.priority });
  }
  return { action, expectedVersion, reason: reason.trim(), routes: selected };
}
