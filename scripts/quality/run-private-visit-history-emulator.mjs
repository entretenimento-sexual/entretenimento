// Isolated synthetic Firestore only; never reuse developer emulators or data.
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const firebaseCli = require.resolve('firebase-tools/lib/bin/firebase.js');
const projectId = 'demo-entretenimento-visit-history';
async function freePort() {
  const server = createServer();
  await new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', ok);
  });
  const port = server.address().port;
  await new Promise((ok, fail) => server.close(error => error ? fail(error) : ok()));
  return port;
}
const directory = await mkdtemp(join(tmpdir(), 'private-visit-history-'));
try {
  const ports = new Set();
  while (ports.size < 3) ports.add(await freePort());
  const [firestore, hub, logging] = [...ports];
  await copyFile(resolve('firestore.rules'), join(directory, 'firestore.rules'));
  const config = join(directory, 'firebase.json');
  await writeFile(config, JSON.stringify({
    firestore: { rules: 'firestore.rules' },
    emulators: {
      singleProjectMode: true,
      firestore: { host: '127.0.0.1', port: firestore },
      hub: { host: '127.0.0.1', port: hub },
      logging: { host: '127.0.0.1', port: logging },
      ui: { enabled: false },
    },
  }), 'utf8');
  const env = { ...process.env };
  for (const key of ['GOOGLE_APPLICATION_CREDENTIALS', 'FIRESTORE_EMULATOR_HOST',
    'FIREBASE_AUTH_EMULATOR_HOST', 'FIREBASE_STORAGE_EMULATOR_HOST',
    'CLOUD_TASKS_EMULATOR_HOST', 'FUNCTIONS_EMULATOR', 'FIREBASE_CONFIG']) delete env[key];
  Object.assign(env, {
    GCLOUD_PROJECT: projectId, GOOGLE_CLOUD_PROJECT: projectId, GCP_PROJECT: projectId,
    FIREBASE_CONFIG: JSON.stringify({ projectId, storageBucket: `${projectId}.appspot.com` }),
    PRIVATE_VISIT_EXPECTED_EMULATOR_HOST: `127.0.0.1:${firestore}`,
  });
  const child = spawn(process.execPath, [firebaseCli, 'emulators:exec', '--only', 'firestore',
    '--project', projectId, '--config', config,
    'node --test --test-concurrency=1 scripts/quality/private-visit-history.emulator.test.mjs'], {
    cwd: process.cwd(), env, shell: false, stdio: ['inherit', 'pipe', 'pipe'],
  });
  let complexityFailure = false;
  const forbidden = /maximum of (?:1000 expressions to evaluate|10 document access calls|20 document access calls)/i;
  let tail = '';
  for (const [stream, output] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
    stream.on('data', chunk => {
      const text = chunk.toString();
      output.write(text);
      if (forbidden.test(tail + text)) complexityFailure = true;
      tail = (tail + text).slice(-300);
    });
  }
  const code = await new Promise((ok, fail) => {
    child.once('error', fail);
    child.once('close', ok);
  });
  if (complexityFailure) console.error('[visit-history] Rules evaluation limit exceeded.');
  process.exitCode = complexityFailure ? 1 : code ?? 1;
} finally {
  await rm(directory, { recursive: true, force: true });
}
