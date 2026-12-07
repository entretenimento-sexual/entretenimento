import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildPushInstallationDocumentId,
  buildPushTokenDocumentId,
  isCanonicalPushTokenOwner,
  isPermanentPushTokenErrorCode,
  isPushDeviceRegistrationFresh,
  MAX_PUSH_DEVICES_PER_USER,
  normalizePushInstallationId,
  normalizePushToken,
  PUSH_DEVICE_LEASE_REFRESH_MS,
  PUSH_TOKEN_OWNER_SCHEMA_VERSION,
  resolveInvalidPushDeliveryTargets,
  resolveInvalidPushRegistryDocumentIds,
  resolvePushDeliveryTargets,
  resolvePushDevicePlatform,
  resolvePushDeviceUnregisterWrite,
  shouldDeliverPushTokenToRecipient,
  shouldPruneCurrentPushToken,
  shouldReleasePushTokenOwner,
} from './push-device.policy';

const TOKEN = 'fcm-token-value-that-is-long-enough-for-validation-1234567890';
const TOKEN_B = 'second-fcm-token-value-that-is-long-enough-0987654321';
const INSTALLATION_ID = '550e8400-e29b-41d4-a716-446655440000';
const INSTALLATION_ID_B = '660e8400-e29b-41d4-a716-446655440001';
const DEVICE_ID_A = buildPushInstallationDocumentId(INSTALLATION_ID);
const DEVICE_ID_B = buildPushInstallationDocumentId(INSTALLATION_ID_B);

function tokenOwner(uid: string, deviceId: string) {
  return {
    uid,
    deviceId,
    schemaVersion: PUSH_TOKEN_OWNER_SCHEMA_VERSION,
  };
}

test('normaliza token FCM sem aceitar payload curto, vazio ou não textual', () => {
  assert.equal(normalizePushToken(`  ${TOKEN}  `), TOKEN);
  assert.equal(normalizePushToken('short-token'), null);
  assert.equal(normalizePushToken('   '), null);
  assert.equal(normalizePushToken(undefined), null);
  assert.equal(normalizePushToken({ token: TOKEN }), null);
});

test('limita tamanho máximo do token recebido', () => {
  assert.equal(normalizePushToken('x'.repeat(4096)), 'x'.repeat(4096));
  assert.equal(normalizePushToken('x'.repeat(4097)), null);
});

test('normaliza installation id sem aceitar fingerprint ou payload arbitrário', () => {
  assert.equal(
    normalizePushInstallationId(`  ${INSTALLATION_ID}  `),
    INSTALLATION_ID
  );
  assert.equal(normalizePushInstallationId('short'), null);
  assert.equal(normalizePushInstallationId('x'.repeat(129)), null);
  assert.equal(normalizePushInstallationId('device id with spaces'), null);
  assert.equal(normalizePushInstallationId('device/../../other'), null);
  assert.equal(normalizePushInstallationId(undefined), null);
});

test('aceita somente plataformas canônicas previstas para expansão mobile', () => {
  assert.equal(resolvePushDevicePlatform('web'), 'web');
  assert.equal(resolvePushDevicePlatform(' IOS '), 'ios');
  assert.equal(resolvePushDevicePlatform('android'), 'android');
  assert.equal(resolvePushDevicePlatform('desktop'), null);
  assert.equal(resolvePushDevicePlatform(undefined), null);
});

test('gera id estável da instalação sem expor o identificador no caminho', () => {
  const id = buildPushInstallationDocumentId(INSTALLATION_ID);

  assert.equal(id.length, 64);
  assert.equal(id, buildPushInstallationDocumentId(INSTALLATION_ID));
  assert.notEqual(id, INSTALLATION_ID);
  assert.match(id, /^[a-f0-9]{64}$/);
});

test('gera hash canônico do token para ownership global sem expor token', () => {
  const id = buildPushTokenDocumentId(TOKEN);

  assert.equal(id.length, 64);
  assert.equal(id, buildPushTokenDocumentId(TOKEN));
  assert.notEqual(id, TOKEN);
  assert.match(id, /^[a-f0-9]{64}$/);
});

test('mantém limite explícito de dispositivos por usuário', () => {
  assert.equal(MAX_PUSH_DEVICES_PER_USER, 10);
});

test('mantém lease diário para evitar write amplification no bootstrap', () => {
  assert.equal(PUSH_DEVICE_LEASE_REFRESH_MS, 24 * 60 * 60 * 1000);

  const now = 2_000_000_000_000;
  const freshRegistration = {
    token: TOKEN,
    platform: 'web',
    schemaVersion: 2,
    lastSeenAt: {
      toMillis: () => now - PUSH_DEVICE_LEASE_REFRESH_MS + 1,
    },
  };

  assert.equal(
    isPushDeviceRegistrationFresh(freshRegistration, TOKEN, 'web', now),
    true
  );
  assert.equal(
    isPushDeviceRegistrationFresh(
      {
        ...freshRegistration,
        lastSeenAt: {
          toMillis: () => now - PUSH_DEVICE_LEASE_REFRESH_MS,
        },
      },
      TOKEN,
      'web',
      now
    ),
    false
  );
});

test('lease nunca oculta rotação de token, plataforma ou schema', () => {
  const now = 2_000_000_000_000;
  const current = {
    token: TOKEN,
    platform: 'web',
    schemaVersion: 2,
    lastSeenAt: now - 1000,
  };

  assert.equal(isPushDeviceRegistrationFresh(current, TOKEN_B, 'web', now), false);
  assert.equal(isPushDeviceRegistrationFresh(current, TOKEN, 'ios', now), false);
  assert.equal(
    isPushDeviceRegistrationFresh(
      { ...current, schemaVersion: 1 },
      TOKEN,
      'web',
      now
    ),
    false
  );
  assert.equal(
    isPushDeviceRegistrationFresh(
      { ...current, lastSeenAt: now + 1 },
      TOKEN,
      'web',
      now
    ),
    false
  );
});

test('handoff do mesmo token torna somente o último owner entregável', () => {
  const ownerA = tokenOwner('user-a', DEVICE_ID_A);
  const ownerB = tokenOwner('user-b', DEVICE_ID_B);

  assert.equal(isCanonicalPushTokenOwner(ownerA, 'user-a', DEVICE_ID_A), true);
  assert.equal(isCanonicalPushTokenOwner(ownerB, 'user-b', DEVICE_ID_B), true);
  assert.equal(shouldDeliverPushTokenToRecipient(true, ownerB, 'user-a'), false);
  assert.equal(shouldDeliverPushTokenToRecipient(true, ownerB, 'user-b'), true);
});

test('logout atrasado não libera ownership já transferido a outro usuário', () => {
  const ownerB = tokenOwner('user-b', DEVICE_ID_B);

  assert.equal(
    shouldReleasePushTokenOwner(ownerB, 'user-a', DEVICE_ID_A),
    false
  );
});

test('owner ausente falha fechado depois do encerramento da migração', () => {
  assert.equal(
    shouldDeliverPushTokenToRecipient(false, undefined, 'user-a'),
    false
  );
});

test('unregister do owner atual libera ownership canônico', () => {
  const ownerB = tokenOwner('user-b', DEVICE_ID_B);

  assert.equal(
    shouldReleasePushTokenOwner(ownerB, 'user-b', DEVICE_ID_B),
    true
  );
});

test('owner existente e malformado falha fechado no envio', () => {
  assert.equal(
    shouldDeliverPushTokenToRecipient(
      true,
      {
        uid: 'user-a',
        deviceId: 'invalid-device-id',
        schemaVersion: PUSH_TOKEN_OWNER_SCHEMA_VERSION,
      },
      'user-a'
    ),
    false
  );
});

test('entrega usa exclusivamente registros privados de dispositivo', () => {
  assert.deepEqual(
    resolvePushDeliveryTargets([
      { documentId: 'device-a', token: TOKEN },
      { documentId: 'device-b', token: TOKEN_B },
    ]),
    [
      { token: TOKEN, registryDocumentIds: ['device-a'] },
      { token: TOKEN_B, registryDocumentIds: ['device-b'] },
    ]
  );
  assert.deepEqual(resolvePushDeliveryTargets([]), []);
});

test('preserva todas as referências privadas quando houver token duplicado', () => {
  assert.deepEqual(
    resolvePushDeliveryTargets([
      { documentId: 'device-a', token: TOKEN },
      { documentId: 'device-a-copy', token: TOKEN },
      { documentId: '', token: TOKEN_B },
      { documentId: 'invalid', token: 'short-token' },
    ]),
    [
      {
        token: TOKEN,
        registryDocumentIds: ['device-a', 'device-a-copy'],
      },
    ]
  );
});

test('classifica somente erros de token permanentemente inválido para limpeza', () => {
  assert.equal(
    isPermanentPushTokenErrorCode(
      'messaging/registration-token-not-registered'
    ),
    true
  );
  assert.equal(
    isPermanentPushTokenErrorCode('messaging/invalid-registration-token'),
    true
  );
  assert.equal(isPermanentPushTokenErrorCode('messaging/internal-error'), false);
  assert.equal(
    isPermanentPushTokenErrorCode('messaging/server-unavailable'),
    false
  );
  assert.equal(isPermanentPushTokenErrorCode('messaging/invalid-argument'), false);
  assert.equal(isPermanentPushTokenErrorCode(undefined), false);
});

test('seleciona somente alvos ligados a falhas permanentes', () => {
  const targets = resolvePushDeliveryTargets([
    { documentId: 'device-a', token: TOKEN },
    { documentId: 'device-b', token: TOKEN_B },
  ]);

  assert.deepEqual(
    resolveInvalidPushDeliveryTargets(targets, [
      'messaging/registration-token-not-registered',
      'messaging/internal-error',
    ]),
    [
      {
        token: TOKEN,
        registryDocumentIds: ['device-a'],
      },
    ]
  );
});

test('limpa somente referências privadas ligadas a falhas permanentes', () => {
  const targets = resolvePushDeliveryTargets([
    { documentId: 'device-a', token: TOKEN },
    { documentId: 'device-b', token: TOKEN_B },
  ]);

  assert.deepEqual(
    resolveInvalidPushRegistryDocumentIds(targets, [
      'messaging/registration-token-not-registered',
      'messaging/internal-error',
    ]),
    ['device-a']
  );
});

test('cleanup condicional preserva token que já rotacionou', () => {
  assert.equal(shouldPruneCurrentPushToken(TOKEN, TOKEN), true);
  assert.equal(shouldPruneCurrentPushToken(TOKEN_B, TOKEN), false);
  assert.equal(shouldPruneCurrentPushToken(undefined, TOKEN), false);
});


test('desregistro repetido dispensa escrita apenas no estado final exato', () => {
  const cancelled = [INSTALLATION_ID, INSTALLATION_ID_B];
  assert.equal(resolvePushDeviceUnregisterWrite(undefined, []), 'none');
  assert.equal(resolvePushDeviceUnregisterWrite(
    { cancelledRegistrationIds: [...cancelled] }, cancelled
  ), 'none');
  assert.equal(resolvePushDeviceUnregisterWrite(undefined, cancelled), 'set');
  assert.equal(resolvePushDeviceUnregisterWrite({}, []), 'delete');
});

test('desregistro preserva revogação de registro ativo e novos cancelamentos', () => {
  const cancelled = [INSTALLATION_ID, INSTALLATION_ID_B];
  const active = { cancelledRegistrationIds: cancelled, token: TOKEN, lastSeenAt: 1 };
  assert.equal(resolvePushDeviceUnregisterWrite(active, cancelled), 'set');
  assert.equal(resolvePushDeviceUnregisterWrite(active, []), 'delete');
  assert.equal(resolvePushDeviceUnregisterWrite(
    { cancelledRegistrationIds: [INSTALLATION_ID] }, cancelled
  ), 'set');
  assert.equal(resolvePushDeviceUnregisterWrite(
    { cancelledRegistrationIds: [...cancelled].reverse() }, cancelled
  ), 'set');
  assert.equal(resolvePushDeviceUnregisterWrite(
    { cancelledRegistrationIds: 'invalid' }, cancelled
  ), 'set');
});
