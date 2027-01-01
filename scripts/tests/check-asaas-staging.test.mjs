import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnose } from '../admin/check-asaas-staging.mjs';

async function exercise(options = {}) {
  const calls = [];
  const key = options.key ?? '$aact_hmlg_synthetic';
  const get = async (url, init) => {
    calls.push({ url, ...init });
    const json = async () => {
      if (calls.length === 1) return {
        name: 'projects/entretenimento-staging/locations/us-central1/functions/createPlatformCheckoutSession',
        state: 'ACTIVE',
        serviceConfig: {
          environmentVariables: { ASAAS_ENVIRONMENT: options.env ?? 'sandbox' },
          secretEnvironmentVariables: [{
            key: 'ASAAS_API_KEY', projectId: options.projectId ?? '123',
            secret: 'ASAAS_API_KEY', version: options.version ?? '7',
          }],
        },
      };
      if (calls.length === 2) return {
        name: 'projects/123/secrets/ASAAS_API_KEY/versions/7',
        payload: { data: Buffer.from(key).toString('base64') },
      };
      if (options.error) throw new Error(key);
      return options.body ?? { general: 'PENDING' };
    };
    return { status: calls.length === 3 ? options.status ?? 200 : 200, json };
  };
  const result = await diagnose({ projects: { staging: 'entretenimento-staging', default: options.default },
    token: options.token ?? 'fake', get });
  return { result, calls };
}

test('GET only, no redirects, separate credentials and no account data in result', async () => {
  const { result, calls } = await exercise();
  assert.equal(result, 'OK');
  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.equal(call.method, 'GET');
    assert.equal(call.redirect, 'error');
    assert.equal(call.body, undefined);
  }
  assert.equal(calls[0].headers.access_token, undefined);
  assert.equal(calls[1].headers.access_token, undefined);
  assert.equal(calls[1].url,
    'https://secretmanager.googleapis.com/v1/projects/entretenimento-staging/secrets/ASAAS_API_KEY/versions/7:access');
  assert.equal(calls[2].url, 'https://api-sandbox.asaas.com/v3/myAccount/status/');
  assert.equal(calls[2].headers.Authorization, undefined);
  assert.equal(calls[2].headers.access_token, '$aact_hmlg_synthetic');
});

for (const [options, expected, count] of [
  [{ default: 'entretenimento-staging' }, 'PROJECT_MISMATCH', 0],
  [{ token: '' }, 'NO_GOOGLE_IDENTITY', 0],
  [{ env: 'production' }, 'NOT_SANDBOX', 1],
  [{ projectId: 'another-project' }, 'SECRET_PROJECT_MISMATCH', 1],
  [{ version: '../other' }, 'SECRET_REFERENCE_INVALID', 1],
  [{ projectId: '456' }, 'SECRET_RESOURCE_MISMATCH', 2],
  [{ key: '$aact_prod_synthetic' }, 'NOT_SANDBOX_KEY', 2],
  [{ status: 401 }, 'ASAAS_HTTP_401_FAILED', 3],
  [{ status: 302 }, 'ASAAS_HTTP_302_FAILED', 3],
  [{ error: true }, 'ASAAS_FAILED', 3],
  [{ body: {} }, 'ASAAS_UNEXPECTED_RESPONSE', 3],
]) {
  test(expected, async () => {
    const { result, calls } = await exercise(options);
    assert.equal(result, expected);
    assert.equal(calls.length, count);
  });
}
