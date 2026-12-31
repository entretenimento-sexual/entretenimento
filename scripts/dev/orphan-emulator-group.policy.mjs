// Recovery of the narrow Windows Java-emulator orphan group, never a live suite.
import { assessOrphanFirestore } from './orphan-firestore-stop.policy.mjs';

const servicePorts = [8080, 8087, 9000];
export const orphanGroupWatchPorts = [4000, 4400, 4500, 5001, 8080, 8087, 9000, 9099, 9150, 9199];
const permitted = new Set([...servicePorts, 9150]);
const refuse = reason => ({ reason, owners: [] });

export function assessOrphanEmulatorGroup({ listeners, processes, projectRoot, projectId }) {
  if (!Array.isArray(listeners) || !Array.isArray(processes)) return refuse('Inspeção incompleta.');
  if (!listeners.length) return refuse('Nenhuma porta emulada ocupada.');
  if (listeners.some(item => !permitted.has(item.port) || item.address !== '127.0.0.1')) {
    return refuse('Há Hub, outro serviço ou listener fora do loopback esperado.');
  }
  const byPort = new Map();
  for (const listener of listeners) {
    if (!Number.isSafeInteger(listener.pid) || listener.pid < 1 || byPort.has(listener.port)) {
      return refuse('Proprietário de porta ambíguo.');
    }
    byPort.set(listener.port, listener.pid);
  }
  const isolatedPubSub = byPort.size === 1 && byPort.has(8087);
  if (!isolatedPubSub && (!byPort.has(8080) || !byPort.has(9150) || byPort.get(9150) !== byPort.get(8080) ||
      servicePorts.filter(port => byPort.has(port)).length < 2)) {
    return refuse('Grupo incompleto: requer Firestore/WebSocket e Pub/Sub ou Database.');
  }
  const owners = servicePorts.filter(port => byPort.has(port)).map(port => {
    const matches = processes.filter(item => item.pid === byPort.get(port));
    return matches.length === 1 ? { ...matches[0], port } : null;
  });
  if (owners.some(owner => !owner) || new Set(owners.map(owner => owner.pid)).size !== owners.length) {
    return refuse('Processos não identificados de forma exclusiva.');
  }
  const parentPid = owners[0].parentPid;
  if (!Number.isSafeInteger(parentPid) || parentPid < 1 || owners.some(owner =>
      owner.parentPid !== parentPid || owner.parentAlive !== false ||
      owner.name?.toLowerCase() !== 'java.exe' || !owner.created ||
      typeof owner.commandLine !== 'string' || !owner.commandLine ||
      owner.otherListeners !== false)) {
    return refuse('Não foi comprovado um único pai ausente e processos Java exclusivos.');
  }
  if (isolatedPubSub) {
    // No project ID in the standalone Firebase Java command. Constrain the
    // launcher, cache layout and arguments, then require operator confirmation.
    const owner = owners[0];
    const command = owner.commandLine.replaceAll('\\', '/');
    const launcher = /^(?:"[A-Z]:\/[^"]+\/java\.exe"|[A-Z]:\/[^\s"]+\/java\.exe)(?:\s+(?:-XX:[\w+=.-]+|-Duser\.language=\w+))*\s+-jar\s+/i;
    const jar = /^("?)[A-Z]:\/[^"]+\/\.cache\/firebase\/emulators\/pubsub-emulator-(\d+\.\d+\.\d+)\/pubsub-emulator\/lib\/cloud-pubsub-emulator-\2-all\.jar\1\s+--host=127\.0\.0\.1\s+--port=8087$/i;
    const args = command.replace(launcher, '');
    if (args === command || !jar.test(args) || (!args.startsWith('"') && /\s/.test(args.split(' --host=')[0]))) {
      return refuse('Pub/Sub isolado não reconhecido.');
    }
    return { reason: null, owners, confirmation: '--confirm-pubsub-pid=' + owner.pid };
  }
  const firestore = owners.find(owner => owner.port === 8080);
  const reason = assessOrphanFirestore({
    owner: { ...firestore, count: 1 }, hubOccupied: false, otherPorts: [],
    projectRoot, projectId,
  });
  if (reason) return refuse(reason);
  for (const owner of owners) {
    const cmd = owner.commandLine.toLowerCase();
    if (owner.port === 8087 && !(
      /cloud-pubsub-emulator-[^\s"\\\/]+-all\.jar(?:["\s]|$)/.test(cmd) &&
      /(?:^|\s)--host=127\.0\.0\.1(?:\s|$)/.test(cmd) &&
      /(?:^|\s)--port=8087(?:\s|$)/.test(cmd))) return refuse('Pub/Sub não reconhecido.');
    if (owner.port === 9000 && !(
      /firebase-database-emulator-v[^\s"\\\/]+\.jar(?:["\s]|$)/.test(cmd) &&
      /(?:^|\s)--host 127\.0\.0\.1(?:\s|$)/.test(cmd) &&
      /(?:^|\s)--port 9000(?:\s|$)/.test(cmd) &&
      /(?:^|\s)--functions_emulator_host 127\.0\.0\.1(?:\s|$)/.test(cmd) &&
      /(?:^|\s)--functions_emulator_port 5001(?:\s|$)/.test(cmd))) {
      return refuse('Realtime Database não reconhecido.');
    }
  }
  return { reason: null, owners };
}
