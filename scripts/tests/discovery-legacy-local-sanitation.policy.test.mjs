import test from 'node:test';
import assert from 'node:assert/strict';
import {candidateFromPublicProfile} from '../maintenance/discovery-legacy-recovery-rehearsal.policy.mjs';
import {assertLocalSanitationInvocation,planLocalSanitation,assertCurrentScope,validateCheckpointCandidates} from '../dev/discovery-legacy-local-sanitation.policy.mjs';
const owner={accountStatus:'active'};
const source={nickname:'Synthetic',interestedInGenders:['A','B','C'],interestedInOrientations:[]};
const other={interestedInGenders:['D','E'],interestedInOrientations:['F','G','H']};
const a=candidateFromPublicProfile('fixture-a',source),b=candidateFromPublicProfile('fixture-b',other);
test('explicit modes and loopback only',()=>{
  for(const flag of ['--dry-run','--apply-local-only']) assert.doesNotThrow(()=>assertLocalSanitationInvocation({},[flag]));
  for(const env of [{FIRESTORE_EMULATOR_HOST:'remote:8080'},{FIRESTORE_EMULATOR_HOST:'127.0.0.1:28080'},{GOOGLE_APPLICATION_CREDENTIALS:'x'},{GCLOUD_PROJECT:'remote'},{FIREBASE_CONFIG:'{}'}]) assert.throws(()=>assertLocalSanitationInvocation(env,['--apply-local-only']));
  for(const args of [[],['--apply'],['--apply-local-only','--force']]) assert.throws(()=>assertLocalSanitationInvocation({},args));
});
test('exact checkpoint scope and counts',()=>{
  validateCheckpointCandidates([a,b]);
  assertCurrentScope([a,b],[a]);
  assert.throws(()=>validateCheckpointCandidates([a]));
  assert.throws(()=>assertCurrentScope([a,b],[candidateFromPublicProfile('other',source)]));
  assert.throws(()=>assertCurrentScope([a,b],[candidateFromPublicProfile('fixture-a',{...source,interestedInGenders:['X','B','C']})]));
});
test('copy first, exact fields only, idempotent after sanitation',()=>{
  assert.deepEqual(planLocalSanitation(a,owner,source,null),{stage:true,fields:['interestedInGenders','interestedInOrientations']});
  assert.deepEqual(planLocalSanitation(a,owner,source,a),{stage:false,fields:['interestedInGenders','interestedInOrientations']});
  assert.deepEqual(planLocalSanitation(a,owner,{nickname:'Synthetic'},a),{stage:false,fields:[]});
  assert.throws(()=>planLocalSanitation(a,owner,{nickname:'Synthetic'},null));
  assert.throws(()=>planLocalSanitation(a,owner,source,{...a,extra:true}));
  assert.throws(()=>planLocalSanitation(a,owner,{...source,preferences:{}},null));
  assert.throws(()=>planLocalSanitation(a,owner,{...source,interestedInGenders:['X']},a));
});
test('owner fence never relaxed',()=>{
  for(const bad of [{},{accountStatus:'deleted'},{...owner,accountLocked:true},{...owner,suspended:true},{...owner,publicVisibility:'private'},{...owner,accountPurpose:'technical'},{...owner,deletionRequestedAt:123}]) assert.throws(()=>planLocalSanitation(a,bad,source,a));
});
