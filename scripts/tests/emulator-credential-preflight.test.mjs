import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  findEmulatorCredentialRisks,
  assertEmulatorCredentialsIsolated,
  isolateWindowsFirebaseCliEnvironment,
} from '../dev/emulator-credential-preflight.mjs';

function temporary(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'credential-preflight-'));
  try { return run(root); }
  finally { fs.rmSync(root, { recursive: true, force: true }); }
}
function adc(dir) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'application_default_credentials.json'), '{"private_key":"never-log-this"}');
}

test('credential-free session is accepted', () => temporary(root => {
  const opts = { env: { HOME: root }, platform: 'linux' };
  assert.deepEqual(findEmulatorCredentialRisks(opts), []);
  assert.doesNotThrow(() => assertEmulatorCredentialsIsolated(opts));
}));

test('credential environment values fail closed without printing secrets', () => temporary(root => {
  for (const key of [
    'GOOGLE_APPLICATION_CREDENTIALS', 'GOOGLE_OAUTH_ACCESS_TOKEN',
    'GOOGLE_ACCESS_TOKEN', 'GOOGLE_CLOUD_CREDENTIALS',
    'FIREBASE_TOKEN', 'FIREBASE_CI_TOKEN', 'CLOUDSDK_AUTH_ACCESS_TOKEN',
  ]) {
    const opts = { env: { HOME: root, [key]: 'secret-example-value' }, platform: 'linux' };
    assert.deepEqual(findEmulatorCredentialRisks(opts), [`variável ${key}`]);
    assert.throws(() => assertEmulatorCredentialsIsolated(opts), error => {
      assert.match(error.message, new RegExp(key));
      assert.doesNotMatch(error.message, /secret-example-value/);
      return true;
    });
  }
}));

test('finds standard Linux/macOS ADC file without reading its content', () => temporary(root => {
  adc(path.join(root, '.config', 'gcloud'));
  assert.deepEqual(findEmulatorCredentialRisks({ env: { HOME: root }, platform: 'linux' }),
    ['arquivo ADC local do gcloud']);
}));

test('finds Windows APPDATA ADC file', () => temporary(root => {
  adc(path.join(root, 'gcloud'));
  assert.deepEqual(findEmulatorCredentialRisks({ env: { APPDATA: root }, platform: 'win32' }),
    ['arquivo ADC local do gcloud']);
}));

test('uses Windows USERPROFILE fallback', () => temporary(root => {
  adc(path.join(root, 'AppData', 'Roaming', 'gcloud'));
  assert.deepEqual(findEmulatorCredentialRisks({ env: { USERPROFILE: root }, platform: 'win32' }),
    ['arquivo ADC local do gcloud']);
}));

test('CLOUDSDK_CONFIG does not shadow real ADC discovery', () => temporary(root => {
  adc(path.join(root, '.config', 'gcloud'));
  const opts = { env: { HOME: root, CLOUDSDK_CONFIG: path.join(root, 'empty') }, platform: 'linux' };
  assert.deepEqual(findEmulatorCredentialRisks(opts), ['arquivo ADC local do gcloud']);
}));

test('Windows ADC is detected even with an isolated CLOUDSDK_CONFIG', () => temporary(root => {
  adc(path.join(root, 'gcloud'));
  assert.deepEqual(findEmulatorCredentialRisks({
    env: { APPDATA: root, CLOUDSDK_CONFIG: path.join(root, 'empty') },
    platform: 'win32',
  }), ['arquivo ADC local do gcloud']);
}));

test('child-only APPDATA isolates Firebase CLI without changing user files', () => temporary(root => {
  const original = path.join(root, 'original');
  const isolated = path.join(root, 'isolated');
  adc(path.join(original, 'gcloud'));
  fs.mkdirSync(isolated);
  const parent = { APPDATA: original, PATH: 'untouched' };
  const child = isolateWindowsFirebaseCliEnvironment(parent, isolated);
  assert.equal(parent.APPDATA, original);
  assert.equal(child.APPDATA, isolated);
  assert.equal(child.PATH, 'untouched');
  assert.equal(child.CLOUDSDK_CONFIG, path.join(isolated, 'gcloud-config'));
  assert.deepEqual(findEmulatorCredentialRisks({ env: parent, platform: 'win32' }), ['arquivo ADC local do gcloud']);
  assert.deepEqual(findEmulatorCredentialRisks({ env: child, platform: 'win32' }), []);
}));

test('isolation still rejects explicit inherited credentials', () => temporary(root => {
  const env = isolateWindowsFirebaseCliEnvironment({ GOOGLE_APPLICATION_CREDENTIALS: 'secret' }, root);
  assert.throws(() => assertEmulatorCredentialsIsolated({ env, platform: 'win32' }), /GOOGLE_APPLICATION_CREDENTIALS/);
}));

test('isolation rejects relative paths', () => {
  assert.throws(() => isolateWindowsFirebaseCliEnvironment({}, 'relative'), /APPDATA temporário absoluto/);
});

test('failed ADC inspection fails closed without leaking paths', () => temporary(root => {
  assert.throws(() => assertEmulatorCredentialsIsolated({
    env: { HOME: root }, platform: 'linux',
    isFile: () => { throw new Error('SECRET PATH'); },
  }), error => {
    assert.match(error.message, /Falha ao verificar/);
    assert.doesNotMatch(error.message, /SECRET PATH/);
    return true;
  });
}));

test('credential preflight never changes existing ADC data', () => temporary(root => {
  const dir = path.join(root, 'gcloud');
  adc(dir);
  const filename = path.join(dir, 'application_default_credentials.json');
  const before = fs.readFileSync(filename, 'utf8');
  assert.throws(() => assertEmulatorCredentialsIsolated({ env: { APPDATA: root }, platform: 'win32' }));
  assert.equal(fs.readFileSync(filename, 'utf8'), before);
}));

test('age E2E starts all required emulators and isolates credentials before spawning', () => {
  const runner = fs.readFileSync(new URL('./run-profile-age-reverification-e2e.mjs', import.meta.url), 'utf8');
  const config = JSON.parse(fs.readFileSync(new URL('../../firebase.media-e2e.json', import.meta.url), 'utf8'));
  assert.match(runner, /'auth,firestore,storage,functions'/);
  assert.match(runner, /const PROJECT_ID = 'demo-entretenimento-media-e2e'/);
  assert.match(runner, /isolateWindowsFirebaseCliEnvironment\(nodeRuntime\.environment, isolatedDirectory\)/);
  assert.ok(runner.indexOf('assertEmulatorCredentialsIsolated({ env: credentialEnvironment })') <
    runner.indexOf('const child = spawn('));
  assert.match(runner, /\.\.\.credentialEnvironment/);
  assert.doesNotMatch(runner, /--import|--export-on-exit/);
  for (const name of ['auth', 'firestore', 'storage', 'functions']) {
    assert.equal(config.emulators[name].host, '127.0.0.1');
    assert.ok(Number.isInteger(config.emulators[name].port));
  }
  assert.equal(config.emulators.storage.port, 19199);
});

test('age E2E isolates the real provider trigger before legacy profile and media cases', () => {
  const runner = fs.readFileSync(new URL('./run-profile-age-reverification-e2e.mjs', import.meta.url), 'utf8');
  const scenario = fs.readFileSync(new URL('./profile-age-reverification.e2e.mjs', import.meta.url), 'utf8');
  const workflow = fs.readFileSync(new URL('../../.github/workflows/media-e2e.yml', import.meta.url), 'utf8');
  assert.ok(runner.indexOf('--provider-conflict-only') < runner.indexOf('profile-age-reverification-media.e2e.mjs'));
  assert.match(runner, /for \(const testCommand of testCommands\)/);
  assert.match(runner, /child\.once\('close'/);
  assert.match(runner, /if \(code !== 0\)/);
  assert.match(scenario, /const WAIT_TIMEOUT_MS = 20_000;/);
  assert.ok(scenario.indexOf('if (PROVIDER_CONFLICT_ONLY)') < scenario.indexOf('const reportAsReporter ='));
  assert.match(scenario, /await assertionRef\.create\(assertion\)/);
  assert.match(scenario, /providerConflictAccessRestored, true/);
  assert.match(scenario, /providerConflictAccessRestored, false/);
  assert.match(workflow, /npm run test:compliance:age:e2e/);
});

test('age provider scenario waits for real fixture readiness and retains positive recovery assertion', () => {
  const scenario = fs.readFileSync(new URL('./profile-age-reverification.e2e.mjs', import.meta.url), 'utf8');
  assert.match(scenario, /const WAIT_TIMEOUT_MS = 20_000;/);
  assert.match(scenario, /const PROVIDER_EVENT_TIMEOUT_MS = 60_000;/);
  assert.ok(scenario.indexOf("await waitFor('provider fixture ready'") < scenario.indexOf('await assertionRef.create(assertion)'));
  assert.match(scenario, /billingProjectionVersion === 1/);
  assert.match(scenario, /providerConflictAccessRestored, true/);
  assert.match(scenario, /providerConflictAccessRestored, false/);
  assert.match(scenario, /providerConflictRecoveryChecks/);
});
