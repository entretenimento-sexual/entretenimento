import { prepareRoutingRevision, type PaymentRoutingTable } from '../domain/payment-routing.policy';
import { currentStaffPermissionAllows } from '../../account_lifecycle/_shared';
import type { Firestore, DocumentReference, DocumentSnapshot, Transaction } from 'firebase-admin/firestore';
import {
  canFundCampaignDelivery,
  matchesCampaignOperation,
  applyVerifiedCampaignEvent,
  type VerifiedCampaignEvent,
  type CampaignAuthorization,
  type CampaignBinding,
  type CampaignDelivery,
} from '../domain/campaign-authorization.policy';

import { recordAuthorization, recordBlock, validDemoOperation } from './campaign-financial-audit';
export { validDemoOperation };

const ORDERS = 'test_campaign_orders';

// Called only on the new-campaign branch, after validation and request replay checks.
// The campaign ID is allocated before the transaction and survives retries.
export function stageCampaignOrder(
  tx: Transaction,
  ref: DocumentReference,
  modality: CampaignBinding['modality'],
  campaign: Omit<CampaignBinding, 'modality' | 'orderId'>
): { orderId?: string } {
  if (!process.env.FIRESTORE_EMULATOR_HOST) return {};
  if (ref.id !== campaign.campaignId) throw new Error('campaign_order_id_mismatch');
  const orderId = modality + '_' + ref.id;
  const binding: CampaignBinding = {
    orderId, modality, campaignId: ref.id, advertiserUid: campaign.advertiserUid,
    currency: campaign.currency, budgetCents: campaign.budgetCents,
    billingConfigVersion: campaign.billingConfigVersion,
  };
  tx.create(ref.firestore.collection(ORDERS).doc(orderId), {
    ...binding, status: 'pending', operationId: null,
  });
  return { orderId };
}

// This rollout is confined to the emulator. Never accept an activation flag
// or an order reference from a placement request.
export async function checkCampaignDeliveryAuthorization(
  tx: Transaction,
  ref: DocumentReference,
  modality: CampaignDelivery['modality'],
  orderId: unknown,
  campaign: Omit<CampaignDelivery, 'modality' | 'orderId' | 'dailyRemainingMilliCents'>,
  dailyRemainingMilliCents: number | null
): Promise<boolean> {
  if (!process.env.FIRESTORE_EMULATOR_HOST) return true;
  if (typeof orderId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(orderId)
      || campaign.campaignId !== ref.id) return false;

  const snapshot = await tx.get(ref.firestore.collection(ORDERS).doc(orderId));
  const order = snapshot.data() as CampaignAuthorization | undefined;
  if (!order || !canFundCampaignDelivery(order, {
    ...campaign, modality, orderId, dailyRemainingMilliCents,
  })) return false;
  if (!validDemoOperation(order.operationId)) return false;
  const link = await tx.get(ref.firestore.collection(OPERATIONS).doc(order.operationId));
  return matchesCampaignOperation(order, link.data() as CampaignBinding | undefined);
}

const OPERATIONS = 'test_campaign_operations';

// Synthetic orders only. Both deadlines start at the first server observation.
const DAY_MS = 86_400_000;
export const CAMPAIGN_INBOX_WINDOW_MS = DAY_MS;
export const CAMPAIGN_INBOX_RETENTION_MS = 30 * DAY_MS;
const PURGE_BATCH = 25;

function firstSeen(value: unknown, now: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0 || value > now) {
    throw new Error('invalid_campaign_event_time');
  }
  return value;
}

function assertSimulationOrder(order: DocumentReference): void {
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? '')
      || order.path !== ORDERS + '/' + order.id) {
    throw new Error('invalid_campaign_simulation');
  }
}

// Explicit emulator maintenance. One transaction per bounded page. A concurrent
// reservation forces a retry, so a different authorized order state is preserved.
export async function pruneSimulatedCampaignEvents(order: DocumentReference): Promise<number> {
  assertSimulationOrder(order);
  return order.firestore.runTransaction(async tx => {
    const snapshot = await tx.get(order);
    const data = snapshot.data();
    if (!data || data.orderId !== order.id) throw new Error('invalid_campaign_order');
    const now = snapshot.readTime.toMillis();
    const stale = await tx.get(order.collection('pending_events')
      .where('firstSeenMs', '<=', now - CAMPAIGN_INBOX_RETENTION_MS)
      .orderBy('firstSeenMs').limit(PURGE_BATCH));
    if (stale.empty) return 0;
    const counts = { confirmed: 0, received: 0, partial_refund: 0, reversed: 0 };
    for (const doc of stale.docs) {
      const event = doc.data() as VerifiedCampaignEvent;
      firstSeen(doc.get('firstSeenMs'), now);
      if (event.orderId !== order.id || event.operationId !== doc.id ||
          !validDemoOperation(doc.id) || !Object.hasOwn(counts, event.kind) ||
          data.operationId === doc.id) throw new Error('invalid_campaign_pending_event');
      counts[event.kind]++;
      tx.delete(doc.ref);
    }
    const previous = data.expiredEvents;
    for (const key of Object.keys(counts) as (keyof typeof counts)[]) {
      counts[key] += previous?.counts?.[key] ?? 0;
    }
    // Closing an unresolved order prevents a replay from reopening a purged
    // confirmation or bypassing a refund. Never change a different reservation.
    tx.update(order, {
      expiredEvents: { counts, lastPrunedMs: now },
      ...(data.operationId === null && data.status === 'pending' ? { status: 'review' } : {}),
    });
    return stale.size;
  });
}

function operationRef(order: DocumentReference, operationId: string): DocumentReference {
  assertSimulationOrder(order);
  if (!validDemoOperation(operationId)) {
    throw new Error('invalid_campaign_simulation');
  }
  return order.firestore.collection(OPERATIONS).doc(operationId);
}

// Emulator-only server step. The trusted order supplies all commercial fields.
// The reference comes from the simulated checkout, never from a notification.
export async function bindCampaignOperation(order: DocumentReference, operationId: string): Promise<boolean> {
  const operation = operationRef(order, operationId);
  return order.firestore.runTransaction(async tx => {
    const [snapshot, link] = await tx.getAll(order, operation);
    const data = snapshot.data();
    if (!data || data.orderId !== order.id) throw new Error('invalid_campaign_order');
    if (link.exists && link.get('orderId') !== order.id) throw new Error('campaign_operation_already_bound');
    if (data.operationId !== null || link.exists) {
      if (data.operationId === operationId &&
          matchesCampaignOperation(
            data as CampaignAuthorization, link.data() as CampaignBinding | undefined
          )) return false;
      throw new Error('campaign_payment_binding_mismatch');
    }
    const { orderId, campaignId, modality, advertiserUid, currency, budgetCents, billingConfigVersion } = data;
    const binding: CampaignBinding = {
      orderId, campaignId, modality, advertiserUid, currency, budgetCents, billingConfigVersion,
    };
    if (data.status !== 'pending' ||
        !matchesCampaignOperation({ ...binding, operationId, status: 'pending' }, binding)) {
      throw new Error('invalid_campaign_order');
    }
    // Read the exact server-selected operation. A concurrent notification
    // either invalidates this read or sees the committed reservation on retry.
    const inbox = order.collection('pending_events').doc(operationId);
    const queued = await tx.get(inbox);
    const current: CampaignAuthorization = { ...binding, operationId, status: 'pending' };
    const next = queued.exists
      ? applyVerifiedCampaignEvent(current, queued.data() as VerifiedCampaignEvent)
      : current;
    tx.create(operation, binding);
    const now = snapshot.readTime.toMillis();
    const expired = queued.exists &&
      now - firstSeen(queued.get('firstSeenMs'), now) >= CAMPAIGN_INBOX_WINDOW_MS;
    tx.update(order, {
      operationId,
      status: expired && next.status === 'authorized' ? 'review' : next.status,
      ...(expired && next.status === 'authorized' ? {
        reviewPayment: {
          ...binding, operationId, kind: queued.get('kind'), receivedCents: queued.get('receivedCents'),
        },
      } : {}),
      ...(expired ? { expiredBeforeReservation: true } : {}),
    });
    if (!expired && next.status === 'authorized') {
      recordAuthorization(tx, order, queued.data() as VerifiedCampaignEvent, 'automatic');
    }
    if (queued.exists) {
      recordBlock(tx, order, operationId, queued.get('kind'));
      tx.delete(inbox);
    }
    return true;
  });
}

// Internal emulator exercise only. Events cannot create or repair bindings.
export async function simulateCampaignPayment(
  order: DocumentReference,
  event: VerifiedCampaignEvent
): Promise<boolean> {
  return (await processSimulatedEvent(order, event, false)) === 'applied';
}

// Only the simulated notification ingress can defer. Direct payment commands
// retain their strict precondition and never silently accept an unbound order.
export function simulateCampaignNotification(order: DocumentReference, event: VerifiedCampaignEvent) {
  return processSimulatedEvent(order, event, true);
}

async function processSimulatedEvent(
  order: DocumentReference,
  event: VerifiedCampaignEvent,
  allowDeferral: boolean
): Promise<'applied' | 'unchanged' | 'deferred'> {
  if (event.orderId !== order.id ||
      !['confirmed', 'received', 'partial_refund', 'reversed'].includes(event.kind)) {
    throw new Error('invalid_campaign_simulation');
  }
  const operation = operationRef(order, event.operationId);
  return order.firestore.runTransaction(async tx => {
    const [snapshot, link] = await tx.getAll(order, operation);
    return applyInTransaction(tx, snapshot, link, event, allowDeferral);
  });
}

async function applyInTransaction(
  tx: Transaction, snapshot: DocumentSnapshot, link: DocumentSnapshot,
  event: VerifiedCampaignEvent, allowDeferral: boolean, receivedAt?: number
): Promise<'applied' | 'unchanged' | 'deferred'> {
  const order = snapshot.ref;
  const data = snapshot.data();
  if (!data || !['pending', 'authorized', 'review', 'rejected', 'reversed'].includes(data.status)) {
    throw new Error('invalid_campaign_order');
  }
  if (link.exists && link.get('orderId') !== order.id) throw new Error('campaign_operation_already_bound');
  if (data.operationId === null) {
    if (!allowDeferral || link.exists || data.status !== 'pending') {
      throw new Error('campaign_operation_not_bound');
    }
    const inbox = order.collection('pending_events').doc(event.operationId);
    const queued = await tx.get(inbox);
    // Fold events with the same policy as a bound order, without granting
    // delivery rights. Keep only the event responsible for the highest state.
    const pending = { ...data, operationId: event.operationId } as CampaignAuthorization;
    const prior = queued.exists
      ? applyVerifiedCampaignEvent(pending, queued.data() as VerifiedCampaignEvent)
      : pending;
    if (applyVerifiedCampaignEvent(prior, event) !== prior) {
      const { orderId, campaignId, modality, advertiserUid, currency, budgetCents,
        billingConfigVersion, operationId, kind } = event;
      const now = snapshot.readTime.toMillis();
      const priorTime = queued.exists ? firstSeen(queued.get('firstSeenMs'), now) : now;
      const firstSeenMs = Math.min(receivedAt ?? now, priorTime);
      tx.set(inbox, {
        firstSeenMs, orderId, campaignId, modality, advertiserUid, currency, budgetCents,
        billingConfigVersion, operationId, kind,
        ...(kind === 'confirmed' || kind === 'received' ? { receivedCents: event.receivedCents } : {}),
      });
    }
    return 'deferred';
  }
  const current = data as CampaignAuthorization;
  if (current.operationId !== event.operationId ||
      !matchesCampaignOperation(current, link.data() as CampaignBinding | undefined)) {
    throw new Error('campaign_payment_binding_mismatch');
  }
  const next = applyVerifiedCampaignEvent(current, event);
  if (next !== current || data.reviewPayment) recordBlock(tx, order, event.operationId, event.kind);
  if (data.reviewPayment && (event.kind === 'partial_refund' || event.kind === 'reversed')) {
    tx.update(order, { status: next.status, reviewPayment: null });
    return 'applied';
  }
  if (next === current) return 'unchanged';
  if (next.status === 'authorized') recordAuthorization(tx, order, event, 'automatic');
  tx.update(order, { status: next.status });
  return 'applied';
}

interface SimulatedReceipt {
  provider: string;
  environment: string;
  operationId: string;
  customerId: string;
  externalReference: string;
  currency: string;
  kind: VerifiedCampaignEvent['kind'];
  receivedCents?: number;
}

// Internal exercise only. The reservation comes from server fixtures, never
// from the notification. A subscription decision has no settlement side effect.
export async function routeSimulatedReceipt(
  db: Firestore, receipt: SimulatedReceipt
): Promise<'subscription' | 'reconcile' | 'applied' | 'unchanged' | 'deferred'> {
  return db.runTransaction(tx => routeInTransaction(db, tx, receipt));
}

type ReceiptDecision = Awaited<ReturnType<typeof routeSimulatedReceipt>>;

async function routeInTransaction(
  db: Firestore, tx: Transaction, receipt: SimulatedReceipt, receivedAt?: number
): Promise<ReceiptDecision> {
  const { operationId, kind, receivedCents } = receipt;
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? '')
      || receipt.provider !== 'demo' || receipt.environment !== 'emulator'
      || !validDemoOperation(operationId) || receipt.currency !== 'BRL'
      || typeof receipt.customerId !== 'string' || !receipt.customerId.trim()
      || !['confirmed', 'received', 'partial_refund', 'reversed'].includes(kind)) return 'reconcile';

  const operation = db.collection(OPERATIONS).doc(operationId);
  const [reservation, link] = await tx.getAll(db.collection('test_payment_routes').doc(operationId), operation);
  const route = reservation.data();
  const capture = kind === 'confirmed' || kind === 'received';
  if (!route || route.provider !== receipt.provider || route.environment !== receipt.environment
      || route.customerId !== receipt.customerId || route.currency !== receipt.currency
      || typeof route.reference !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(route.reference)
      || route.reference !== receipt.externalReference
      || !Number.isSafeInteger(route.amountCents) || route.amountCents <= 0
      || (capture && receivedCents !== route.amountCents)) return 'reconcile';
  if (route.scope === 'platform_subscription') return link.exists ? 'reconcile' : 'subscription';
  if (route.scope !== 'promotion_campaign') return 'reconcile';

  const order = db.collection(ORDERS).doc(route.reference);
  const snapshot = await tx.get(order);
  const data = snapshot.data() as CampaignAuthorization | undefined;
  if (!data || data.orderId !== order.id || data.advertiserUid !== route.advertiserUid
      || data.currency !== route.currency || data.budgetCents !== route.amountCents
      || (data.operationId === null
        ? link.exists || data.status !== 'pending'
        : data.operationId !== operationId ||
          !matchesCampaignOperation(data, link.data() as CampaignBinding | undefined))) return 'reconcile';

  const binding = { ...data, operationId };
  if (!matchesCampaignOperation(binding, binding)
      || !['pending', 'authorized', 'review', 'rejected', 'reversed'].includes(data.status)) return 'reconcile';
  if (capture && typeof receivedCents !== 'number') return 'reconcile';
  const event: VerifiedCampaignEvent = capture
    ? { ...binding, kind, receivedCents: receivedCents! }
    : { ...binding, kind };
  return applyInTransaction(tx, snapshot, link, event, true, receivedAt);
}

function receiptRef(db: Firestore, eventId: string) {
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? '')
      || typeof eventId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(eventId)) {
    throw new Error('invalid_simulated_event_id');
  }
  return db.collection('test_payment_inbox').doc('demo_' + eventId);
}

// Persist the normalized notification first. A failed dispatch leaves a durable retry target.
export async function receiveSimulatedReceipt(
  db: Firestore, eventId: string, input: SimulatedReceipt
): Promise<ReceiptDecision | 'duplicate'> {
  const ref = receiptRef(db, eventId);
  const { provider, environment, operationId, customerId, externalReference, currency, kind, receivedCents } = input;
  if (provider !== 'demo' || environment !== 'emulator' || !validDemoOperation(operationId)
      || ![customerId, externalReference, currency].every(v => typeof v === 'string' && v.trim() && v.length <= 200)
      || !['confirmed', 'received', 'partial_refund', 'reversed'].includes(kind)
      || (receivedCents !== undefined && !Number.isSafeInteger(receivedCents))) {
    throw new Error('invalid_simulated_receipt');
  }
  const receipt = { provider, environment, operationId, customerId, externalReference, currency, kind,
    ...(receivedCents === undefined ? {} : { receivedCents }) };
  const created = await db.runTransaction(async tx => {
    const previous = await tx.get(ref);
    if (previous.exists) {
      const saved = previous.get('receipt');
      if (!saved || Object.keys(saved).length !== Object.keys(receipt).length
          || Object.entries(receipt).some(([key, value]) => saved[key] !== value)) {
        throw new Error('simulated_event_conflict');
      }
      return false;
    }
    tx.create(ref, { receipt, decision: 'reconcile', firstSeenMs: previous.readTime.toMillis() });
    return true;
  });
  return created ? retrySimulatedReceipt(db, eventId) : 'duplicate';
}

// Only unresolved routes are retryable. A deferred event belongs to the order inbox.
export function retrySimulatedReceipt(
  db: Firestore, eventId: string
): Promise<ReceiptDecision | 'duplicate'> {
  const ref = receiptRef(db, eventId);
  return db.runTransaction(async tx => {
    const snapshot = await tx.get(ref);
    if (!snapshot.exists) throw new Error('simulated_event_missing');
    if (snapshot.get('decision') !== 'reconcile') return 'duplicate' as const;
    const receipt = snapshot.get('receipt') as SimulatedReceipt;
    const age = snapshot.readTime.toMillis() - snapshot.get('firstSeenMs');
    if ((receipt.kind === 'confirmed' || receipt.kind === 'received')
        && (!Number.isFinite(age) || age < 0 || age >= CAMPAIGN_INBOX_WINDOW_MS)) return 'reconcile' as const;
    const decision = await routeInTransaction(db, tx, receipt, snapshot.get('firstSeenMs'));
    if (decision !== 'reconcile') tx.update(ref, { decision, routedAtMs: snapshot.readTime.toMillis() });
    return decision;
  });
}


// Internal only. The caller supplies the authenticated operator independently
// of the decision. A refund after approval can only lead to a new denial.
export async function reviewSimulatedCampaignOrder(
  order: DocumentReference, actorUid: string, decision: 'approve' | 'reject', reason: string
): Promise<boolean> {
  assertSimulationOrder(order);
  if (typeof actorUid !== 'string' || !actorUid || actorUid.trim() !== actorUid ||
      actorUid.includes('/') || actorUid.length > 128 ||
      (decision !== 'approve' && decision !== 'reject') ||
      typeof reason !== 'string' || !reason.trim() || reason.trim().length > 500) {
    throw new Error('invalid_campaign_review');
  }
  const staff = order.firestore.collection('users').doc(actorUid);
  const audit = order.collection('admin_reviews').doc(decision);
  return order.firestore.runTransaction(async tx => {
    const [snapshot, user, previous] = await tx.getAll(order, staff, audit);
    const data = snapshot.data();
    if (!currentStaffPermissionAllows(user.data() ?? null, 'platform:admin') ||
        data?.advertiserUid === actorUid) throw new Error('campaign_review_forbidden');
    if (!data || data.orderId !== order.id) throw new Error('invalid_campaign_order');
    if (previous.exists) {
      if (previous.get('actorUid') === actorUid && previous.get('reason') === reason.trim()) return false;
      throw new Error('campaign_review_conflict');
    }
    if (data.status !== 'review') throw new Error('campaign_review_unavailable');
    const payment = data.reviewPayment as VerifiedCampaignEvent | undefined;
    if (decision === 'approve') {
      if (data.expiredBeforeReservation !== true || !validDemoOperation(data.operationId) ||
          !payment || (payment.kind !== 'confirmed' && payment.kind !== 'received')) {
        throw new Error('campaign_review_missing_receipt');
      }
      const link = await tx.get(operationRef(order, data.operationId));
      const current = data as CampaignAuthorization;
      if (!matchesCampaignOperation(current, link.data() as CampaignBinding | undefined) ||
          applyVerifiedCampaignEvent({ ...current, status: 'pending' }, payment).status !== 'authorized') {
        throw new Error('campaign_payment_binding_mismatch');
      }
      recordAuthorization(tx, order, payment, 'admin');
    }
    const status = decision === 'approve' ? 'authorized' : 'rejected';
    tx.create(audit, {
      actorUid, decision, reason: reason.trim(), reviewedAt: snapshot.readTime,
      orderId: order.id, operationId: data.operationId, from: 'review', to: status,
      receipt: payment ?? null,
    });
    tx.update(order, { status, reviewPayment: null });
    return true;
  });
}

type RoutingCommand = {
  readonly expectedVersion: number;
  readonly reason: string;
} & (
  | { readonly action: 'publish'; readonly routes: PaymentRoutingTable['routes'] }
  | { readonly action: 'restore'; readonly sourceVersion: number }
);

// Internal emulator command. Identity and installed capabilities come from the
// trusted caller, never from the editable routing command.
export async function manageSimulatedRouting(
  root: DocumentReference,
  actorUid: string,
  installed: Parameters<typeof prepareRoutingRevision>[3],
  command: RoutingCommand
): Promise<boolean> {
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? '')
    || root.path !== 'test_routing_races/' + root.id) throw new Error('invalid_routing_simulation');
  if (typeof actorUid !== 'string' || !actorUid || actorUid.trim() !== actorUid
    || actorUid.includes('/') || actorUid.length > 128 || !command
    || typeof command.reason !== 'string' || !command.reason.trim() || command.reason.trim().length > 500
    || !Number.isSafeInteger(command.expectedVersion) || command.expectedVersion < 0
    || (command.action !== 'publish' && command.action !== 'restore')) {
    throw new Error('invalid_routing_command');
  }
  const staff = root.firestore.collection('users').doc(actorUid);
  const history = root.collection('history');
  return root.firestore.runTransaction(async tx => {
    const [user, current] = await tx.getAll(staff, root);
    if (!currentStaffPermissionAllows(user.data() ?? null, 'platform:admin')) {
      throw new Error('routing_admin_forbidden');
    }
    const previous = current.exists ? current.get('version') : 0;
    if (previous !== command.expectedVersion) return false;
    let routes: PaymentRoutingTable['routes'];
    if (command.action === 'restore') {
      const source = command.sourceVersion;
      if (!Number.isSafeInteger(source) || source < 1 || source >= previous) return false;
      const archived = await tx.get(history.doc(String(source)));
      if (!archived.exists || archived.get('version') !== source) return false;
      routes = archived.get('routes');
    } else {
      routes = command.routes;
    }
    const table = prepareRoutingRevision(previous, command.expectedVersion, 'sandbox', routes, installed);
    if (!table) return false;
    tx.create(history.doc(String(table.version)), {
      ...table, previous, actorUid, action: command.action, reason: command.reason.trim(),
      sourceVersion: command.action === 'restore' ? command.sourceVersion : null,
      recordedAt: current.readTime,
    });
    tx.set(root, table);
    return true;
  });
}
