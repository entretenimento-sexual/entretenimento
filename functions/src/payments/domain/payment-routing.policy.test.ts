import assert from 'node:assert/strict';
import test from 'node:test';
import { applyVerifiedCampaignEvent } from './campaign-authorization.policy';
import {
  parseRoutingCommand,
  prepareRoutingRevision,
  applySimulatedAdjustment, captureIdentity, planPaymentRoute as plan, type RoutingOrder,
} from './payment-routing.policy';

function reserved(result: ReturnType<typeof plan>) {
  assert.equal(result.action, 'reserve');
  return result.route;
}

const order: RoutingOrder = {
  orderId: 'order_1', amountCents: 1500, currency: 'BRL',
  method: 'pix', mode: 'one_off', environment: 'sandbox',
};
const a = {
  method: 'pix', mode: 'one_off', environment: 'sandbox', enabled: true,
  priority: 1, provider: 'asaas', accountId: 'test_a',
} as const;
const b = { ...a, provider: 'pagarme', accountId: 'test_b' } as const;
const installed = [a, b];
const first = { version: 1, routes: [a] };
const second = { version: 2, routes: [b] };

test('troca e reversão preservam pedidos em aberto sem nova emissão', () => {
  const old = plan(order, null, first, installed);
  assert.equal(old.action, 'reserve');
  assert.ok(Object.isFrozen(old.route));
  assert.equal(old.route.provider, a.provider);
  assert.equal('priority' in old.route, false);
  const next = { ...order, orderId: 'order_2' };
  const fresh = plan(next, null, second, installed);
  assert.equal(fresh.action, 'reserve');
  assert.equal(fresh.route.provider, b.provider);
  assert.deepEqual(plan(order, old.route, second, installed), { action: 'lookup', route: old.route });
  const rollback = { version: 3, routes: [a] };
  assert.deepEqual(plan(next, fresh.route, rollback, installed), { action: 'lookup', route: fresh.route });
  assert.equal(plan(order, old.route, second, [b]).action, 'reconcile');
  assert.equal(plan({ ...order, amountCents: 1 }, old.route, second, installed).action, 'reconcile');
  assert.equal(plan(next, old.route, second, installed).action, 'reconcile');
  assert.equal(plan(order, { ...old.route, idempotencyKey: 'bad' }, second, installed).action, 'reconcile');
});

test('prioridade explícita sem troca automática por empate ou falta de adaptador', () => {
  const table = { version: 1, routes: [{ ...b, priority: 2 }, a] };
  assert.equal(reserved(plan(order, null, table, installed)).provider, a.provider);
  assert.equal(plan(order, null, table, [b]).action, 'unavailable');
  assert.equal(plan(order, null, { version: 1, routes: [a, b] }, installed).action, 'unavailable');
  assert.equal(plan(order, null, { ...first, version: 0 }, installed).action, 'unavailable');
  assert.equal(plan(order, null, first, [{ ...a, accountId: 'other' }]).action, 'unavailable');
});

test('Pix, boleto e cartão recorrente independem entre si e do ambiente', () => {
  const boleto = { ...b, method: 'boleto' } as const;
  const card = { ...a, method: 'card', mode: 'recurring' } as const;
  const routes = [a, boleto, card];
  const table = { version: 1, routes: [{ ...a, enabled: false }, boleto, card] };
  assert.equal(plan(order, null, table, routes).action, 'unavailable');
  assert.equal(reserved(plan({ ...order, method: 'boleto' }, null, table, routes)).provider, b.provider);
  const recurring = { ...order, method: 'card', mode: 'recurring' } as const;
  assert.equal(reserved(plan(recurring, null, table, routes)).provider, a.provider);
  assert.equal(plan({ ...order, method: 'card' }, null, table, routes).action, 'unavailable');
  assert.equal(plan({ ...recurring, environment: 'production' }, null, table, routes).action, 'unavailable');
});

test('capturas vinculam valor, rota e conta sem confundir eventos e operações', () => {
  const route = reserved(plan(order, null, first, installed));
  const capture = { ...route, eventId: 'e1', operationId: 'p1', kind: 'captured' } as const;
  const keys = captureIdentity(route, capture);
  assert.ok(keys);
  for (const change of [
    { accountId: 'other' }, { amountCents: 1 }, { orderId: 'other' },
    { operationId: 'x:y' }, { eventId: 'bad/id' }, { provider: b.provider },
    { environment: 'production' as const },
  ]) {
    assert.equal(captureIdentity(route, { ...capture, ...change }), null);
  }
  const retry = captureIdentity(route, { ...capture, eventId: 'e2' });
  assert.equal(retry?.operationKey, keys.operationKey);
  assert.notEqual(retry?.eventKey, keys.eventKey);
  for (const change of [{ accountId: 'other' }, { provider: b.provider }]) {
    const other = captureIdentity({ ...route, ...change }, { ...capture, ...change });
    assert.ok(other);
    assert.notEqual(other.eventKey, keys.eventKey);
    assert.notEqual(other.operationKey, keys.operationKey);
    assert.equal(other.benefitKey, keys.benefitKey);
  }
});

test('ajustes após troca respeitam a operação original e impedem reativação tardia', () => {
  const initial = reserved(plan(order, null, first, installed));
  const retry = plan(order, initial, second, installed);
  assert.equal(retry.action, 'lookup');
  const route = retry.route;
  const capture = { ...initial, eventId: 'paid', operationId: 'p1', kind: 'captured' } as const;
  const keys = captureIdentity(initial, capture);
  assert.ok(keys);
  const authorization = {
    orderId: order.orderId, campaignId: 'campaign', advertiserUid: 'owner', modality: 'photo',
    operationId: keys.operationKey, currency: 'BRL', budgetCents: order.amountCents,
    billingConfigVersion: 7, status: 'authorized',
  } as const;
  for (const kind of ['payment_cancelled', 'full_refund', 'partial_refund', 'dispute_opened'] as const) {
    const event = { ...capture, kind, eventId: 'adjustment' };
    for (const change of [
      { provider: b.provider }, { accountId: 'wrong' }, { operationId: 'other' },
      { amountCents: 1 }, { orderId: 'other' }, { environment: 'production' as const },
    ]) {
      assert.equal(applySimulatedAdjustment(route, authorization, { ...event, ...change }), null);
    }
    const adjusted = applySimulatedAdjustment(route, authorization, event);
    assert.ok(adjusted);
    const review = kind === 'partial_refund' || kind === 'dispute_opened';
    assert.equal(adjusted.status, review ? 'review' : 'reversed');
    assert.equal(applySimulatedAdjustment(route, adjusted, event), adjusted);
    assert.equal(applyVerifiedCampaignEvent(adjusted, {
      ...authorization, kind: 'confirmed', receivedCents: order.amountCents,
    }), adjusted);
    const final = applySimulatedAdjustment(route, adjusted, { ...event, eventId: 'final', kind: 'full_refund' });
    assert.ok(final);
    assert.equal(final.status, 'reversed');
    assert.equal(applySimulatedAdjustment(route, final, event), final);
  }
});

test('publicação versionada rejeita conflitos e restaura rotas sem reutilizar versões', () => {
  const publish = (routes: typeof first.routes) => prepareRoutingRevision(0, 0, 'sandbox', routes, installed);
  const input = { ...a, extra: 'not-for-storage' };
  const initial = publish([input]);
  assert.deepEqual(initial, first);
  assert.ok(initial && Object.isFrozen(initial.routes) && Object.isFrozen(initial.routes[0]));
  assert.equal(prepareRoutingRevision(1, 0, 'sandbox', [b], installed), null);
  assert.equal(prepareRoutingRevision(1, 1, 'production', [a], installed), null);
  assert.equal(prepareRoutingRevision(1, 1, 'sandbox', [a, b], installed), null);
  assert.equal(prepareRoutingRevision(1, 1, 'sandbox', [a, { ...a, priority: 2 }], installed), null);
  assert.equal(prepareRoutingRevision(1, 1, 'sandbox', [b], [a]), null);
  assert.equal(publish([]), null);
  const disabled = prepareRoutingRevision(1, 1, 'sandbox', [{ ...a, enabled: false }], installed);
  assert.ok(disabled);
  assert.equal(plan(order, null, disabled, installed).action, 'unavailable');
  const mixed = prepareRoutingRevision(1, 1, 'sandbox', [a, { ...b, priority: 2 }], installed);
  assert.ok(mixed);
  assert.equal(reserved(plan(order, null, mixed, installed)).provider, a.provider);
  assert.deepEqual(prepareRoutingRevision(1, 1, 'sandbox', [b], installed), second);
  assert.deepEqual(prepareRoutingRevision(2, 2, 'sandbox', initial.routes, installed),
    { version: 3, routes: [a] });
});

test('administração local aceita somente a tabela completa sem identidade ou destino injetado', () => {
  const routes = ['pixA', 'pixB', 'boletoB', 'cardA'].map((id, i) => ({ id, enabled: true, priority: i + 1 }));
  const command = { action: 'publish', reason: ' teste ', expectedVersion: 0, routes };
  const result = parseRoutingCommand(command);
  assert.ok(result && result.action === 'publish');
  assert.equal(result.routes[0].accountId, 'test_a');
  assert.equal(result.reason, 'teste');
  for (const invalid of [
    { actorUid: 'admin' }, { expectedVersion: -1 }, { reason: ' ' }, { action: 'delete' },
    { routes: routes.slice(1) }, { routes: [...routes.slice(1), routes[1]] },
    ...[{ id: '__proto__' }, { accountId: 'other' }, { enabled: 'true' }, { priority: 0 }]
      .map(change => ({ routes: [{ ...routes[0], ...change }, ...routes.slice(1)] })),
  ]) {
    assert.equal(parseRoutingCommand({ ...command, ...invalid }), null);
  }
  const restore = { action: 'restore', reason: 'voltar', expectedVersion: 2, sourceVersion: 1 };
  assert.deepEqual(parseRoutingCommand(restore), restore);
  assert.equal(parseRoutingCommand({ ...restore, sourceVersion: 2 }), null);
  assert.equal(parseRoutingCommand({ ...restore, routes }), null);
});
