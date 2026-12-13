// DISCOVERY-02.5 — explicit operator-authorized LOCAL emulator only.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { PROJECT_ID, TARGET_COLLECTION, MAX_PUBLIC_PROFILES, candidateFromPublicProfile } from '../maintenance/discovery-legacy-recovery-rehearsal.policy.mjs';
import { readIsolatedIncidentForLocalSanitation } from '../maintenance/rehearse-discovery-legacy-recovery-rollback.mjs';
import { LOCAL_HOST, assertLocalSanitationInvocation, validateCheckpointCandidates, planLocalSanitation, assertCurrentScope } from './discovery-legacy-local-sanitation.policy.mjs';

const require = createRequire(new URL('../../functions/package.json', import.meta.url));
const rootRequire = createRequire(new URL('../../package.json', import.meta.url));
const args = process.argv.slice(2);
let phase = 'preflight';
async function confirmHub() {
  const res = await fetch('http://127.0.0.1:4400/emulators', {signal:AbortSignal.timeout(3000),redirect:'error'});
  if (!res.ok) throw Error('LOCAL_HUB_DENIED');
  const hub = await res.json();
  if (hub.firestore?.host !== '127.0.0.1' || hub.firestore?.port !== 8080) throw Error('LOCAL_HUB_DENIED');
}
async function verifyClientDenial(candidates) {
  // No rules supplied: test the already running emulator rules, never reload them.
  const {initializeTestEnvironment} = rootRequire('@firebase/rules-unit-testing');
  const {doc,getDocFromServer} = rootRequire('firebase/firestore');
  const env = await initializeTestEnvironment({projectId:PROJECT_ID,firestore:{host:'127.0.0.1',port:8080}});
  try {
    for (const candidate of candidates) {
      const actors = [env.unauthenticatedContext(),env.authenticatedContext(candidate.ownerUid),
        env.authenticatedContext('local-sanitation-probe-visitor'),
        env.authenticatedContext('local-sanitation-probe-admin',{admin:true,superadmin:true,role:'admin'})];
      for (const actor of actors) {
        let denied = false;
        try { await getDocFromServer(doc(actor.firestore(),TARGET_COLLECTION,candidate.ownerUid)); }
        catch (err) { denied = err?.code === 'permission-denied'; }
        if (!denied) throw Error('LOCAL_QUARANTINE_RULE_DENIED');
      }
    }
  } finally { await env.cleanup(); }
}

async function main() {
  assertLocalSanitationInvocation(process.env,args);
  const apply = args[0]==='--apply-local-only';
  await confirmHub();
  const compiled = readFileSync(new URL('../../firestore.rules',import.meta.url),'utf8');
  if (!compiled.includes('match /legacy_discovery_preference_recovery/{ownerUid}') ||
      !compiled.includes('allow read, write: if false;')) throw Error('LOCAL_RULES_NOT_BUILT');
  // Existing isolated reader rejects 8080. Temporarily remove the variable;
  // it imports only the checkpoint and closes its own child before returning.
  const previousHost = process.env.FIRESTORE_EMULATOR_HOST;
  delete process.env.FIRESTORE_EMULATOR_HOST;
  let candidates;
  try { candidates = await readIsolatedIncidentForLocalSanitation(); }
  finally {
    if (previousHost !== undefined) process.env.FIRESTORE_EMULATOR_HOST = previousHost;
    else delete process.env.FIRESTORE_EMULATOR_HOST;
  }
  validateCheckpointCandidates(candidates);
  await confirmHub();
  process.env.FIRESTORE_EMULATOR_HOST = LOCAL_HOST;
  phase = 'rules';
  await verifyClientDenial(candidates);
  const {initializeApp,deleteApp} = require('firebase-admin/app');
  const {getFirestore,FieldValue} = require('firebase-admin/firestore');
  const app = initializeApp({projectId:PROJECT_ID},'local-discovery-sanitation');
  const db = getFirestore(app);
  const refs = candidates.map(c=>({
    candidate:c, source:db.doc('public_profiles/'+c.ownerUid),
    owner:db.doc('users/'+c.ownerUid), recovery:db.doc(TARGET_COLLECTION+'/'+c.ownerUid)
  }));
  async function inspect(tx) {
    const all = await tx.get(db.collection('public_profiles').limit(MAX_PUBLIC_PROFILES+1));
    if (all.size>MAX_PUBLIC_PROFILES) throw Error('LOCAL_SCOPE_LIMIT');
    assertCurrentScope(candidates,all.docs.map(s=>candidateFromPublicProfile(s.id,s.data())).filter(Boolean));
    const reads = [];
    for(const ref of refs) {
      const owner=await tx.get(ref.owner), source=await tx.get(ref.source), recovery=await tx.get(ref.recovery);
      const plan=planLocalSanitation(ref.candidate,owner.data(),source.data(),recovery.data());
      reads.push({ref,source,plan});
    }
    return reads;
  }
  try {
    phase = 'plan';
    const planned=await db.runTransaction(async tx=>(await inspect(tx)).map(x=>x.plan),{readOnly:true});
    if (!apply) {
      console.log(JSON.stringify({mode:'LOCAL_DRY_RUN',candidates:2,items:8,
        checkpointMatched:true,quarantineReadDenied:true,
        wouldCreate:planned.filter(x=>x.stage).length,
        wouldSanitize:planned.filter(x=>x.fields.length).length,writesPerformed:0},null,2));
      return;
    }
    phase = 'copy';
    const copied=await db.runTransaction(async tx=>{
      const reads=await inspect(tx);
      let count=0;
      for(const {ref,plan} of reads) if(plan.stage) {
        tx.create(ref.recovery,ref.candidate); count++;
      }
      return count;
    });
    // Committed recovery is independently checked before any source deletion.
    phase = 'verify-copy';
    await verifyClientDenial(candidates);
    await confirmHub();
    phase = 'sanitize';
    const sanitized=await db.runTransaction(async tx=>{
      const reads=await inspect(tx);
      if(reads.some(x=>x.plan.stage)) throw Error('LOCAL_COPY_NOT_VERIFIED');
      for(const {ref,plan} of reads) if(plan.fields.length) {
        tx.update(ref.source,Object.fromEntries(plan.fields.map(key=>[key,FieldValue.delete()])));
      }
      return reads.filter(x=>x.plan.fields.length).length;
    });
    phase = 'verify-final';
    await db.runTransaction(async tx=>{
      const reads=await inspect(tx);
      if(reads.some(x=>x.plan.stage||x.plan.fields.length)) throw Error('LOCAL_POSTCHECK_FAILED');
      for(const {ref} of reads) {
        const copy=await tx.get(ref.recovery);
        if(!isDeepStrictEqual(copy.data(),ref.candidate)) throw Error('LOCAL_POSTCHECK_FAILED');
      }
    },{readOnly:true});
    console.log(JSON.stringify({mode:'LOCAL_SANITATION_APPLIED',candidates:2,itemsPreserved:8,
      quarantineCopiesCreated:copied,publicProfilesSanitized:sanitized,
      legacyFieldsRemaining:0,quarantineVerified:true,activePreferencesWritten:0,
      productionModified:false,ownerVisibilityConsentChanged:false},null,2));
  } finally {
    await db.terminate(); await deleteApp(app);
  }
}
main().catch(()=>{
  // No raw SDK error, identifiers, digests or preference values in output.
  console.error('LOCAL_SANITATION_STOPPED phase='+phase+'; inspect before retry. Committed private copies are retained.');
  process.exitCode=2;
});
