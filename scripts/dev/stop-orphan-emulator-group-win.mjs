// Diagnose and recover only the verified Java orphan group or isolated Pub/Sub on Windows.
// The Hub is unavailable: backup protects exported data, not live memory.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { assessOrphanEmulatorGroup, orphanGroupWatchPorts } from './orphan-emulator-group.policy.mjs';
import { validateEmulatorSnapshotImport } from './emulator-snapshot-preflight.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const execute = process.argv.includes('--execute');
const acceptLoss = process.argv.includes('--accept-unsaved-state-loss');
const projectId = 'entretenimento-sexual';
const quote = value => "'" + String(value).replaceAll("'", "''") + "'";
function refuse(message) { throw new Error(message); }

function runPowerShell(script) {
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
    { cwd: root, encoding: 'utf8', timeout: 30_000, windowsHide: true });
  if (result.error || result.status !== 0) {
    refuse('Inspeção/encerramento Windows não confirmado: ' + (result.stderr || result.error?.message || result.status));
  }
  return result.stdout.trim();
}

const inspection = [
  "$ErrorActionPreference = 'Stop'",
  '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)',
  'function Read-OrphanState {',
  '  $watch = @(' + orphanGroupWatchPorts.join(',') + ')',
  '  $all = @(Get-NetTCPConnection -State Listen)',
  '  $listeners = @($all | Where-Object { $_.LocalPort -in $watch } | Sort-Object LocalPort,OwningProcess,LocalAddress | ForEach-Object { [pscustomobject]@{port=[int]$_.LocalPort;pid=[int]$_.OwningProcess;address=[string]$_.LocalAddress} })',
  '  $processes = @(Get-CimInstance Win32_Process)',
  '  $owners = @($processes | Where-Object { $_.ProcessId -in $listeners.pid } | Sort-Object ProcessId | ForEach-Object {',
  '    $p = $_',
  '    $other = @($all | Where-Object { $_.OwningProcess -eq $p.ProcessId -and $_.LocalPort -notin $watch })',
  "    [pscustomobject]@{pid=[int]$p.ProcessId;parentPid=[int]$p.ParentProcessId;name=[string]$p.Name;created=$p.CreationDate.ToUniversalTime().ToString('o');commandLine=[string]$p.CommandLine;parentAlive=[bool]($processes | Where-Object { $_.ProcessId -eq $p.ParentProcessId });otherListeners=[bool]($other.Count -gt 0)}",
  '  })',
  '  [pscustomobject]@{listeners=$listeners;processes=$owners} | ConvertTo-Json -Compress -Depth 5',
  '}',
].join('\n');

try {
  if (process.platform !== 'win32') refuse('Comando exclusivo do Windows.');
  const original = runPowerShell(inspection + '\nRead-OrphanState');
  const state = JSON.parse(original);
  if (!state.listeners.length) {
    console.log('[emu:orphan-group] Nenhuma porta emulada ocupada.');
    process.exit(0);
  }
  const assessment = assessOrphanEmulatorGroup({ ...state, projectRoot: root, projectId });
  if (assessment.reason) refuse(assessment.reason);
  const data = path.join(root, '.emulator-data');
  const services = ['auth', 'firestore', 'storage'];
  if (!validateEmulatorSnapshotImport(data, services)) refuse('Snapshot exportado indisponível.');
  console.log('[emu:orphan-group] Grupo identificado: ' + assessment.owners.map(o => o.port + ': PID ' + o.pid).join(', '));
  console.warn('[emu:orphan-group] Hub ausente: alterações não exportadas podem se perder.');
  const { confirmation } = assessment;
  if (confirmation) {
    console.warn('[emu:orphan-group] Pub/Sub isolado sem ID de projeto. Confirme a origem do PID. Mensagens em memória não entram no backup.');
  }
  if (!execute) {
    console.log('[emu:orphan-group] Somente diagnóstico. Para aceitar a perda potencial: npm.cmd run emu:orphan-group:stop -- --accept-unsaved-state-loss' + (confirmation ? ' ' + confirmation : ''));
    process.exit(0);
  }
  if (!acceptLoss) refuse('Exige --accept-unsaved-state-loss. Nenhum processo encerrado.');
  if (confirmation && !process.argv.slice(2).includes(confirmation)) {
    refuse('Confirme o PID atual com ' + confirmation + ' após verificar a origem.');
  }
  const backup = path.join(root, '.emulator-data-backups', '.emulator-data-orphan-group-' + new Date().toISOString().replace(/[:.]/g, '-') + '-' + process.pid);
  fs.mkdirSync(path.dirname(backup), { recursive: true });
  fs.cpSync(data, backup, { recursive: true, force: false, errorOnExist: true });
  if (!validateEmulatorSnapshotImport(backup, services)) refuse('Backup não validado.');
  console.log('[emu:orphan-group] Backup do último export validado: ' + path.relative(root, backup));

  // Compare the complete observed port/identity state again in the same
  // PowerShell invocation immediately before targeting the exact processes.
  const stop = [
    inspection,
    '$expected = ' + quote(original),
    '$actual = Read-OrphanState',
    "if ($actual -cne $expected) { throw 'Identidade ou portas mudaram; nenhum processo encerrado.' }",
    '$targets = @(' + assessment.owners.map(o => o.pid).join(',') + ')',
    '$handles = @(Get-Process -Id $targets -ErrorAction Stop)',
    "if ($handles.Count -ne $targets.Count) { throw 'Processos mudaram.' }",
    ...assessment.owners.map(o =>
      "if (($handles | Where-Object { $_.Id -eq " + o.pid + " }).StartTime.ToUniversalTime().ToString('o').Substring(0,26) -cne " + quote(o.created.slice(0,26)) + ") { throw 'PID reutilizado.' }"),
    '$handles | Stop-Process -ErrorAction Stop',
  ].join('\n');
  runPowerShell(stop);
  const deadline = Date.now() + 5000;
  let remaining;
  do {
    remaining = JSON.parse(runPowerShell(inspection + '\nRead-OrphanState'));
    if (!remaining.listeners.length) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  } while (Date.now() < deadline);
  if (remaining.listeners.length) refuse('Portas ainda ocupadas; execute emu:diagnose. Nenhum processo adicional será encerrado.');
  console.log('[emu:orphan-group] Portas verificadas como livres. Execute npm.cmd run emu:start.');
} catch (error) {
  console.error('[emu:orphan-group] Operação não concluída: ' + error.message);
  process.exitCode = 2;
}
