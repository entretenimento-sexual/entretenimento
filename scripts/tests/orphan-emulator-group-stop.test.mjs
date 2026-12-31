import assert from 'node:assert/strict';
import test from 'node:test';
import { assessOrphanEmulatorGroup } from '../dev/orphan-emulator-group.policy.mjs';

const root = 'C:\\entretenimento';
const make = (pid, commandLine) => ({
  pid, parentPid: 100, parentAlive: false, name: 'java.exe', created: '2026-12-11T11:00:00.0000000Z',
  commandLine, otherListeners: false,
});
const safe = {
  projectRoot: root, projectId: 'entretenimento-sexual',
  listeners: [[8080, 101], [9150, 101], [8087, 102], [9000, 103]].map(([port, pid]) => ({ port, pid, address: '127.0.0.1' })),
  processes: [
    make(101, 'java -jar C:\\cache\\cloud-firestore-emulator-v1.22.0.jar --host 127.0.0.1 --port 8080 --project_id entretenimento-sexual --seed_from_export C:\\entretenimento\\.emulator-data\\firestore_export\\firestore_export.overall_export_metadata --rules C:\\entretenimento\\firestore.rules'),
    make(102, 'java -jar C:\\cache\\cloud-pubsub-emulator-0.8.38-all.jar --host=127.0.0.1 --port=8087'),
    make(103, 'java -jar C:\\cache\\firebase-database-emulator-v4.11.2.jar --host 127.0.0.1 --port 9000 --functions_emulator_host 127.0.0.1 --functions_emulator_port 5001'),
  ],
};
test('recognizes a verified group and deduplicates Firestore WebSocket', () => {
  const result = assessOrphanEmulatorGroup(safe);
  assert.equal(result.reason, null);
  assert.deepEqual(result.owners.map(o => o.pid), [101, 102, 103]);
});
test('recognizes Firestore and one verified companion only', () => {
  const result = assessOrphanEmulatorGroup({ ...safe, listeners: safe.listeners.filter(x => x.port !== 9000), processes: safe.processes.slice(0, 2) });
  assert.equal(result.reason, null);
});
for (const [label, mutate] of [
  ['live Hub', s => s.listeners.push({ port: 4400, pid: 104, address: '127.0.0.1' })],
  ['live Authentication', s => s.listeners.push({ port: 9099, pid: 104, address: '127.0.0.1' })],
  ['foreign address', s => s.listeners[0].address = '0.0.0.0'],
  ['ambiguous port', s => s.listeners.push({ ...s.listeners[0] })],
  ['different websocket owner', s => s.listeners[1].pid = 102],
  ['different parent', s => s.processes[1].parentPid = 200],
  ['live parent', s => s.processes[1].parentAlive = true],
  ['unverified parent', s => delete s.processes[1].parentAlive],
  ['missing creation time', s => delete s.processes[1].created],
  ['other executable', s => s.processes[1].name = 'node.exe'],
  ['unrecognized pubsub', s => s.processes[1].commandLine = 'java -jar other.jar --host=127.0.0.1 --port=8087'],
  ['foreign database endpoint', s => s.processes[2].commandLine = s.processes[2].commandLine.replace('--functions_emulator_port 5001', '--functions_emulator_port 5002')],
  ['other project', s => s.projectId = 'other-project'],
  ['other repository', s => s.projectRoot = 'C:\\other'],
  ['extra listener', s => s.processes[1].otherListeners = true],
  ['missing process', s => s.processes.pop()],
  ['only firestore', s => { s.listeners = s.listeners.slice(0, 2); s.processes = s.processes.slice(0, 1); }],
]) {
  test('refuses ' + label, () => {
    const state = structuredClone(safe);
    mutate(state);
    const result = assessOrphanEmulatorGroup(state);
    assert.ok(result.reason);
    assert.deepEqual(result.owners, []);
  });
}

const isolated = {
  ...safe, listeners: [safe.listeners[2]],
  processes: [make(102, String.raw`"C:\Program Files\Java\bin\java.exe" -XX:+IgnoreUnrecognizedVMOptions -XX:UseAVX=2 -Duser.language=en -jar C:\Users\dev\.cache\firebase\emulators\pubsub-emulator-0.8.38\pubsub-emulator\lib\cloud-pubsub-emulator-0.8.38-all.jar --host=127.0.0.1 --port=8087`)],
};
test('isolated Pub/Sub requires explicit PID confirmation before shutdown', () => {
  const result = assessOrphanEmulatorGroup(isolated);
  assert.equal(result.reason, null);
  assert.equal(result.confirmation, '--confirm-pubsub-pid=102');
  assert.deepEqual(result.owners.map(o => o.pid), [102]);
});
for (const [label, change] of [
  ['active parent', p => p.parentAlive = true],
  ['extra listener', p => p.otherListeners = true],
  ['foreign jar', p => p.commandLine = p.commandLine.replace('cloud-pubsub', 'other-cloud-pubsub')],
  ['wrong port', p => p.commandLine += ' --port=9000'],
  ['other cache', p => p.commandLine = p.commandLine.replace('firebase', 'other')],
  ['wrong host', p => p.commandLine = p.commandLine.replace('127.0.0.1', '0.0.0.0')],
]) {
  test('rejects isolated Pub/Sub with ' + label, () => {
    const state = structuredClone(isolated);
    change(state.processes[0]);
    assert.deepEqual(assessOrphanEmulatorGroup(state).owners, []);
  });
}
