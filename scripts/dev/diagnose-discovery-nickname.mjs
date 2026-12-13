// Local emulator only. Read-only diagnostic; no document values or UIDs printed.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { FieldPath, getFirestore } from 'firebase-admin/firestore';

const [viewerName, targetName, rawPrefix, extra] = process.argv.slice(2);
const prefix = rawPrefix?.trim().toLocaleLowerCase('pt-BR');
if (!viewerName?.trim() || !targetName?.trim() || !prefix ||
    prefix.length < 2 || prefix.length > 80 || extra !== undefined) {
  throw new Error('Uso: node scripts/dev/diagnose-discovery-nickname.mjs "visitante" "alvo" "prefixo"');
}
const config = JSON.parse(readFileSync(new URL('../../firebase.json', import.meta.url), 'utf8'));
const projects = JSON.parse(readFileSync(new URL('../../.firebaserc', import.meta.url), 'utf8'));
const port = config.emulators?.firestore?.port;
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Porta local inválida.');
const host = '127.0.0.1:' + port;
if (process.env.FIRESTORE_EMULATOR_HOST && process.env.FIRESTORE_EMULATOR_HOST !== host) {
  throw new Error('Diagnóstico restrito ao emulador Firestore local configurado.');
}
process.env.FIRESTORE_EMULATOR_HOST = host;
const projectId = process.env.FIREBASE_PROJECT_ID || projects.projects.dev;
if (!/^[a-z0-9][a-z0-9-]{3,62}$/.test(projectId)) throw new Error('Projeto inválido.');

const require = createRequire(import.meta.url);
const { evaluateCanonicalOwnerLifecycle } = require('../../functions/lib/account_lifecycle/public-owner-exposure.policy.js');
const { isDiscoveryOwnerPurposeAllowed } = require('../../functions/lib/discovery/discovery-owner-exposure.policy.js');
const { hasLegacyPrivateDiscoveryFields } = require('../../functions/lib/discovery/legacy-public-profile-preservation.policy.js');
const { publicProfileHasPrivateEmailFields } = require('../../functions/lib/discovery/public-profile-discovery-projection.js');
const { isPublicProfileProjectionBlocked } = require('../../functions/lib/discovery/public-profile-projection-access.js');
const app = initializeApp({ projectId }, 'discovery-nickname-diagnostic');
const db = getFirestore(app);
const text = value => typeof value === 'string' && value.trim() ? value.trim() : null;

async function resolveExactNickname(nickname) {
  const matches = await Promise.all(['users', 'public_profiles'].map(collection =>
    db.collection(collection).where('nickname', '==', nickname).limit(3).get()
  ));
  const ids = new Set(matches.flatMap(result => result.docs.map(doc => doc.id)));
  if (ids.size !== 1) return { status: ids.size === 0 ? 'NOT_FOUND' : 'AMBIGUOUS' };
  return { status: 'RESOLVED', uid: [...ids][0] };
}

async function run() {
  const [viewer, target] = await Promise.all([
    resolveExactNickname(viewerName.trim()), resolveExactNickname(targetName.trim()),
  ]);
  const report = {
    mode: 'LOCAL_EMULATOR_READ_ONLY', host, projectId,
    viewerResolution: viewer.status, targetResolution: target.status,
  };
  if (viewer.status !== 'RESOLVED' || target.status !== 'RESOLVED') return report;
  if (viewer.uid === target.uid) return { ...report, sameAccount: true };
  const [viewerDoc, ownerDoc, projectionDoc, viewerBlock, ownerBlock] = await db.getAll(
    db.doc('users/' + viewer.uid),
    db.doc('users/' + target.uid),
    db.doc('public_profiles/' + target.uid),
    db.doc('users/' + viewer.uid + '/blocks/' + target.uid),
    db.doc('users/' + target.uid + '/blocks/' + viewer.uid),
  );
  const owner = ownerDoc.exists ? ownerDoc.data() : null;
  const projection = projectionDoc.exists ? projectionDoc.data() : null;
  const indexKey = text(projection?.nicknameNormalized);
  const publicName = text(projection?.nickname);
  const canonicalName = text(owner?.nickname);
  const firstToken = prefix.split(/\s+/, 1)[0];
  // Mirror only the current search candidate query (24 * 4 scan budget).
  // This is NOT a simulation of the callable's final account authorization.
  const candidates = await db.collection('public_profiles')
    .where('nicknameNormalized', '>=', firstToken)
    .where('nicknameNormalized', '<=', firstToken + '\uf8ff')
    .orderBy('nicknameNormalized', 'asc')
    .orderBy(FieldPath.documentId(), 'asc')
    .limit(96).get();
  const decision = evaluateCanonicalOwnerLifecycle(owner);
  return {
    ...report,
    viewerDocumentExists: viewerDoc.exists,
    ownerDocumentExists: ownerDoc.exists,
    publicProjectionExists: projectionDoc.exists,
    ownerLifecycleAllowed: decision.allowed,
    ownerLifecycleDenialReason: decision.denialReason,
    projectionSyncBlocked: isPublicProfileProjectionBlocked(owner),
    discoveryPurposeAllowed: isDiscoveryOwnerPurposeAllowed(owner),
    publicNicknamePresent: !!publicName,
    publicNicknameMatchesOwner: !!publicName && publicName === canonicalName,
    indexedNicknamePresent: !!indexKey,
    indexedNicknameMatchesPublicNickname: !!indexKey && !!publicName &&
      indexKey === publicName.toLocaleLowerCase('pt-BR'),
    publicNicknameMatchesPrefix: !!publicName && publicName.toLocaleLowerCase('pt-BR').startsWith(prefix),
    indexedNicknameMatchesPrefix: !!indexKey && indexKey.toLocaleLowerCase('pt-BR').startsWith(prefix),
    candidateQueryIncludesTarget: candidates.docs.some(doc => doc.id === target.uid),
    candidateQueryCount: candidates.size,
    candidateScanLimitReached: candidates.size === 96,
    legacyPrivateDiscoveryFieldsPresent: hasLegacyPrivateDiscoveryFields(projection),
    privateEmailFieldsPresent: !!projection && publicProfileHasPrivateEmailFields(projection),
    hiddenFromDiscoveryFlag: projection?.hideFromDiscovery === true,
    bilateralBlock: viewerBlock.data()?.isBlocked === true || ownerBlock.data()?.isBlocked === true,
    // Do not report which side blocked, preference values, emails, UIDs, or tokens.
    limitations: 'Snapshot only; does not certify viewer access, final ranking, or UI state.',
  };
}

try {
  console.log(JSON.stringify(await run(), null, 2));
} finally {
  await deleteApp(app);
}
