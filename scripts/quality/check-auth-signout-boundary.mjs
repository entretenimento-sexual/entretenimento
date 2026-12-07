// scripts/quality/check-auth-signout-boundary.mjs
// -----------------------------------------------------------------------------
// AUTH SIGNOUT BOUNDARY CHECK
// -----------------------------------------------------------------------------
// LogoutService é a única fronteira autorizada a importar/chamar signOut do
// Firebase Auth. NgRx não pode expor uma segunda pseudo-autoridade de logout:
// o Store reage a authSessionChanged, derivado do AuthSessionService.
//
// O checker é intencionalmente dependency-free para também rodar cedo no
// Quality Gate, sem depender do parser TypeScript em runtime.
// -----------------------------------------------------------------------------

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..', '..');
const appRoot = path.join(root, 'src', 'app');
const canonicalRelativePath = path.normalize(
  'src/app/core/services/autentication/auth/logout.service.ts'
);

function walkTypeScriptFiles(directory) {
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const absolutePath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      files.push(...walkTypeScriptFiles(absolutePath));
      continue;
    }

    if (
      entry.isFile()
      && entry.name.endsWith('.ts')
      && !entry.name.endsWith('.spec.ts')
      && !entry.name.endsWith('.test.ts')
    ) {
      files.push(absolutePath);
    }
  }

  return files;
}

function normalizeRelativePath(absolutePath) {
  return path.normalize(path.relative(root, absolutePath));
}

function findRawSignOutImports(source) {
  const findings = [];
  const directImport = /import\s*{[^}]*\bsignOut\b[^}]*}\s*from\s*['"](?:@angular\/fire\/auth|firebase\/auth)['"]/gms;

  for (const match of source.matchAll(directImport)) {
    findings.push(match.index ?? 0);
  }

  const namespaceImport = /import\s*\*\s*as\s*([A-Za-z_$][\w$]*)\s*from\s*['"](?:@angular\/fire\/auth|firebase\/auth)['"]/gm;

  for (const match of source.matchAll(namespaceImport)) {
    const namespace = match[1];
    if (!namespace) continue;

    const escapedNamespace = namespace.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const callPattern = new RegExp(`\\b${escapedNamespace}\\.signOut\\s*\\(`, 'm');
    const callMatch = callPattern.exec(source);

    if (callMatch) {
      findings.push(callMatch.index);
    }
  }

  return findings;
}

function findParallelLogoutActions(source) {
  const findings = [];

  /**
   * A action type exata é a fronteira mais estável para impedir que o antigo
   * contrato NgRx volte com outro nome de variável/import.
   */
  const legacyLogoutAction = /createAction\s*\(\s*['"]\[Auth\]\s+Logout(?:\s+Success)?['"]/gm;

  for (const match of source.matchAll(legacyLogoutAction)) {
    findings.push(match.index ?? 0);
  }

  return findings;
}

function lineAndColumn(source, index) {
  const before = source.slice(0, index);
  const lines = before.split('\n');

  return {
    line: lines.length,
    column: (lines.at(-1)?.length ?? 0) + 1,
  };
}

if (!fs.existsSync(appRoot)) {
  console.error(`[auth-boundary] Diretório não encontrado: ${appRoot}`);
  process.exit(1);
}

const signOutViolations = [];
const parallelLogoutViolations = [];

for (const absolutePath of walkTypeScriptFiles(appRoot)) {
  const relativePath = normalizeRelativePath(absolutePath);
  const source = fs.readFileSync(absolutePath, 'utf8');

  if (relativePath !== canonicalRelativePath) {
    for (const index of findRawSignOutImports(source)) {
      const position = lineAndColumn(source, index);
      signOutViolations.push(
        `${relativePath}:${position.line}:${position.column}`
      );
    }
  }

  for (const index of findParallelLogoutActions(source)) {
    const position = lineAndColumn(source, index);
    parallelLogoutViolations.push(
      `${relativePath}:${position.line}:${position.column}`
    );
  }
}

// Actions persistidas no DevTools nunca podem transportar credenciais.
const authActionsPath = path.join(root, 'src/app/store/actions/actions.user/auth.actions.ts');
const authEffectsPath = path.join(root, 'src/app/store/effects/effects.user/auth.effects.ts');
const storeModulePath = path.join(root, 'src/app/store/store.module.ts');
const credentialViolations = [];
if (!fs.existsSync(authActionsPath) || !fs.existsSync(storeModulePath)) {
  credentialViolations.push('Arquivos canônicos de auth/store ausentes');
} else {
  const authActions = fs.readFileSync(authActionsPath, 'utf8');
  const storeModule = fs.readFileSync(storeModulePath, 'utf8');
  if (/\bpassword\s*:/i.test(authActions) || /\b(?:login|register)\s*=\s*createAction\s*\(/.test(authActions)) {
    credentialViolations.push('auth.actions.ts recriou intent de credenciais');
  }
  if (/\bAuthEffects\b/.test(storeModule) || fs.existsSync(authEffectsPath)) {
    credentialViolations.push('AuthEffects legado voltou a ser carregado');
  }
}
// Rules também não podem usar a claim admin como única autoridade.
const firestoreHelpers = fs.readFileSync(
  path.join(root, 'firestore-rules/_helpers.rules'), 'utf8'
);
const firestoreAdminRule = firestoreHelpers.slice(
  firestoreHelpers.indexOf('function isAdmin()'),
  firestoreHelpers.indexOf('// Optional fields helpers')
);
if (
  !firestoreAdminRule.includes('hasClaim("admin") && exists(actorPath)') ||
  !firestoreAdminRule.includes('get(actorPath).data') ||
  !firestoreAdminRule.includes('mapFieldOrNull(actor, "role") == "admin"') ||
  !firestoreAdminRule.includes('mapFieldOrNull(actor, "suspended") != true')
) {
  credentialViolations.push('Firestore isAdmin deve revalidar a conta atual e a claim.');
}

// O router precisa negar privilégios revogados mesmo com claim antiga.
const adminGuardSource = fs.readFileSync(
  path.join(root, 'src/app/core/guards/access-guard/admin.guard.ts'), 'utf8'
);
for (const required of [
  'getDocFromServer',
  "doc(firestore, 'users', actor.uid)",
  "token?.claims['admin'] !== true",
  'auth.currentUser !== actor',
  'auth.currentUser === actor && adminPrivilegeSnapshotAllows(',
  'snapshot.exists() ? snapshot.data() : null',
  'snapshot.metadata.fromCache',
  'snapshot.metadata.hasPendingWrites',
]) {
  if (!adminGuardSource.includes(required)) {
    credentialViolations.push('Guard admin não verifica privilégio atual: ' + required);
  }
}
if (!/import\s*{\s*adminPrivilegeSnapshotAllows\s*}\s*from\s*['"][^'"]*admin-privilege-watch\.service['"]/.test(adminGuardSource)) {
  credentialViolations.push('Guard admin deve consumir a política compartilhada de privilégio.');
}

// Dashboard e listener precisam preservar a revogação reativa.
const adminDashboardSource = fs.readFileSync(
  path.join(root, 'src/app/admin-dashboard/admin-dashboard.component.ts'), 'utf8'
);
const adminPrivilegeWatchSource = fs.readFileSync(
  path.join(root, 'src/app/admin-dashboard/admin-privilege-watch.service.ts'), 'utf8'
);
for (const required of [
  'authSession.authUser$',
  'privilegeWatch.watch(user.uid)',
  'this.exitAdmin()',
  'this.sessionSubscription?.unsubscribe()',
]) {
  if (!adminDashboardSource.includes(required)) {
    credentialViolations.push('Dashboard admin deve observar revogação: ' + required);
  }
}
for (const required of [
  'onSnapshot(',
  'includeMetadataChanges: true',
  'subscriber.error(error)',
]) {
  if (!adminPrivilegeWatchSource.includes(required)) {
    credentialViolations.push('Listener admin deve observar revogação: ' + required);
  }
}
if (!/subscriber\.next\(adminPrivilegeSnapshotAllows\(\s*value,\s*snapshot\.metadata\.fromCache,\s*snapshot\.metadata\.hasPendingWrites\s*\)\)/.test(adminPrivilegeWatchSource)) {
  credentialViolations.push('Listener admin deve usar a política compartilhada com ambos os metadados.');
}
const adminPolicy = adminPrivilegeWatchSource.slice(
  adminPrivilegeWatchSource.indexOf('export function adminPrivilegeSnapshotAllows'),
  adminPrivilegeWatchSource.indexOf('@Injectable')
);
for (const required of [
  "value['accountStatus'] === 'active'",
  "value['suspended'] !== true",
  "value['accountLocked'] !== true",
  "value['interactionBlocked'] !== true",
  "value['loginAllowed'] !== false",
  "value['deletionRequestedAt'] == null",
  "value['ageReverificationRestrictedAt'] == null",
  "value['role'] === 'admin'",
  "value['admin'] === true",
  "value['superadmin'] === true",
  "hasAdminRole(value['roles'])",
  "hasAdminRole(value['staffRoles'])",
  "role === 'admin' || role === 'superadmin'",
]) {
  if (!adminPolicy.includes(required)) {
    credentialViolations.push('Política admin compartilhada deve preservar a condição: ' + required);
  }
}
if (!/return\s+!fromCache\s*&&\s*!hasPendingWrites\s*&&\s*!!value/.test(adminPolicy)) {
  credentialViolations.push('Política admin deve negar cache, escrita pendente e documento ausente.');
}

// Revogação de staff não pode depender exclusivamente de claims do JWT.
const staffSecurity = fs.readFileSync(
  path.join(root, 'functions/src/account_lifecycle/_shared.ts'), 'utf8'
);
const staffBoundary = staffSecurity.slice(
  staffSecurity.indexOf('export function isActiveStaffAccount'),
  staffSecurity.indexOf('export function createLifecycleAudit')
);
if (
  !staffBoundary.includes("db.collection('users').doc(uid)") ||
  !staffBoundary.includes('transaction ? transaction.get(ref) : ref.get()') ||
  !staffBoundary.includes('assertStaffAuthorizationWithReader(params, (uid) => readCurrentStaffAccount(uid, transaction))') ||
  !staffBoundary.includes('currentStaffPermissionAllows(await readActor(actorUid), requiredPermission)') ||
  !staffBoundary.includes('isActiveStaffAccount(user)') ||
  !staffBoundary.includes('collectRolesAndPermissions(user)') ||
  /\b(?:authToken|fromClaims)\b/.test(staffBoundary) ||
  !staffSecurity.includes("source.role ?? ''") ||
  !staffBoundary.includes("user['accountStatus']")
) {
  credentialViolations.push('Autorização staff deve revalidar documento canônico e lifecycle, nunca aceitar somente JWT.');
}

if (signOutViolations.length > 0 || parallelLogoutViolations.length > 0 || credentialViolations.length > 0) {
  if (signOutViolations.length > 0) {
    console.error(
      '[auth-boundary] Firebase Auth signOut fora da fronteira canônica:'
    );
    for (const violation of signOutViolations) {
      console.error(`  - ${violation}`);
    }
  }

  if (parallelLogoutViolations.length > 0) {
    console.error(
      '[auth-boundary] Action NgRx paralela de logout detectada:'
    );
    for (const violation of parallelLogoutViolations) {
      console.error(`  - ${violation}`);
    }
  }

  for (const issue of credentialViolations) console.error('[auth-boundary] ' + issue);
  console.error(
    '[auth-boundary] Use AuthFacade.logout$()/logoutNow() ou LogoutService. '
      + 'Somente logout.service.ts pode importar/chamar Firebase signOut; '
      + 'NgRx deve reagir exclusivamente a authSessionChanged.'
  );
  process.exit(1);
}

console.log(
  '[auth-boundary] OK: logout global permanece exclusivo de LogoutService; '
    + 'NgRx reage somente à sessão canônica.'
);
