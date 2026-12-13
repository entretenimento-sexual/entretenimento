// DISCOVERY-02.5: local-only operation. No Firebase connection or production authority.
import { isDeepStrictEqual } from 'node:util';
import { PROJECT_ID, RECOVERABLE_FIELDS, candidateFromPublicProfile, assessExistingRecovery } from '../maintenance/discovery-legacy-recovery-rehearsal.policy.mjs';
import { verifyRecoveryCandidates } from '../maintenance/discovery-legacy-recovery-transaction.policy.mjs';
import { assertRecoveryOwnerEligibleForTransactionalStaging } from '../maintenance/discovery-legacy-owner-fence.policy.mjs';
import { assertExpectedIncident } from '../maintenance/discovery-legacy-recovery-rollback-runner.policy.mjs';

export const LOCAL_HOST = '127.0.0.1:8080';
export function assertLocalSanitationInvocation(env, args) {
  if (args.length !== 1 || !['--dry-run','--apply-local-only'].includes(args[0])) throw Error('LOCAL_EXPLICIT_FLAG_REQUIRED');
  if (env.FIRESTORE_EMULATOR_HOST && env.FIRESTORE_EMULATOR_HOST !== LOCAL_HOST) throw Error('LOCAL_HOST_DENIED');
  for (const key of ['GOOGLE_APPLICATION_CREDENTIALS','FIREBASE_TOKEN','GOOGLE_OAUTH_ACCESS_TOKEN',
    'GOOGLE_CLOUD_ACCESS_TOKEN','CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE']) {
    if (env[key]) throw Error('LOCAL_CREDENTIAL_DENIED');
  }
  for (const key of ['FIREBASE_PROJECT_ID','GCLOUD_PROJECT','GCP_PROJECT','GOOGLE_CLOUD_PROJECT','CLOUDSDK_CORE_PROJECT']) {
    if (env[key] && env[key] !== PROJECT_ID) throw Error('LOCAL_PROJECT_DENIED');
  }
  if (env.FIREBASE_CONFIG) throw Error('LOCAL_INHERITED_CONFIG_DENIED');
}

export function validateCheckpointCandidates(candidates) {
  verifyRecoveryCandidates(candidates);
  assertExpectedIncident(candidates.length,
    candidates.reduce((n,c)=>n+(c.legacyRaw.interestedInGenders?.length??0),0),
    candidates.reduce((n,c)=>n+(c.legacyRaw.interestedInOrientations?.length??0),0));
}

export function planLocalSanitation(candidate, owner, source, recovery) {
  verifyRecoveryCandidates([candidate]);
  assertRecoveryOwnerEligibleForTransactionalStaging(owner);
  if (owner.suspended === true || owner.accountLocked === true ||
      ['hidden','private'].includes(String(owner.publicVisibility??'').trim().toLowerCase()) ||
      owner.accountPurpose === 'technical') throw Error('LOCAL_OWNER_INELIGIBLE');
  if (!source) throw Error('LOCAL_SOURCE_MISSING');
  const current = candidateFromPublicProfile(candidate.ownerUid, source);
  if (current && !isDeepStrictEqual(current,candidate)) throw Error('LOCAL_CHECKPOINT_MISMATCH');
  if (recovery && (!isDeepStrictEqual(recovery,candidate) ||
      assessExistingRecovery(candidate,recovery)!=='ALREADY_PRESERVED')) throw Error('LOCAL_RECOVERY_CONFLICT');
  if (!current && !recovery) throw Error('LOCAL_SOURCE_MISSING_WITHOUT_COPY');
  return {
    stage: !!current && !recovery,
    fields: current ? RECOVERABLE_FIELDS.filter(key=>Object.hasOwn(source,key)) : [],
  };
}

export function assertCurrentScope(candidates, currentCandidates) {
  validateCheckpointCandidates(candidates);
  const byUid = new Map(candidates.map(c=>[c.ownerUid,c]));
  if (currentCandidates.some(c=>!isDeepStrictEqual(byUid.get(c.ownerUid),c))) throw Error('LOCAL_SCOPE_CHANGED');
}
