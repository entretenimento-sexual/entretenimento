import { initializeApp } from 'firebase/app';
import { BehaviorSubject, EMPTY, defer, firstValueFrom, from, map } from 'rxjs';
import { getFunctions, connectFunctionsEmulator, httpsCallable } from 'firebase/functions';
import { SessionReadInFlight } from '../../src/app/core/services/autentication/auth/session-read-in-flight.ts';
import { ControlledDocumentTransportTransition } from '../../src/test/controlled-document-transport/controlled-document-transport-transition.ts';
import { initializeAuth, inMemoryPersistence, connectAuthEmulator, signInAnonymously, createUserWithEmailAndPassword, signInWithEmailAndPassword } from 'firebase/auth';
import { initializeFirestore, connectFirestoreEmulator, doc, setDoc, getDocFromServer,
  onSnapshot, waitForPendingWrites, terminate, disableNetwork, enableNetwork } from 'firebase/firestore';

const app=initializeApp({projectId:'demo-firebase-webchannel-probe',apiKey:'fake-api-key',
  authDomain:'localhost'});
// The isolated anonymous-auth fixture does not need OAuth popup/redirect support.
const auth=initializeAuth(app,{persistence:inMemoryPersistence});
connectAuthEmulator(auth,'http://127.0.0.1:19099',{disableWarnings:true});
const forced=new URL(location.href).searchParams.get('polling')==='forced';
const db=initializeFirestore(app,forced
  ? {experimentalForceLongPolling:true,experimentalAutoDetectLongPolling:false}
  : {});
// Disposable comparison only: same-origin requests pass through a fixed
// loopback streaming proxy, never a production endpoint.
const sameOrigin=new URL(location.href).searchParams.get('topology')==='same-origin';
connectFirestoreEmulator(db,'127.0.0.1',sameOrigin?Number(location.port):18080);
let target, unsubscribe;
// Actual Functions SDK against a disposable local callable protocol fixture.
// The generation authority below is deliberately simulated, not the app AuthSessionService.
const callableAuth$=new BehaviorSubject(null);
let callableGeneration=0;
const callableSession={
  authUser$:callableAuth$,
  uid$:callableAuth$.pipe(map(user=>user?.uid??null)),
  get currentAuthUser(){return auth.currentUser;},
  get terminationVersionSnapshot(){return callableGeneration;},
  get isTerminatingSnapshot(){return false;}
};
const callableReads=new SessionReadInFlight(callableSession);
const functions=getFunctions(app,'us-central1');
connectFunctionsEmulator(functions,'127.0.0.1',Number(location.port));
const probeRead=httpsCallable(functions,'probeControlledRead');
const state=globalThis.probeState={ready:false,denied:false,serverSnapshot:false,writeAck:false,
  sdkErrors:[],cleanup:false,networkPaused:false,networkResumed:false,serverValue:null,resumeValue:null};
const code=error=>typeof error?.code==='string'&&/^[a-z/-]{1,80}$/.test(error.code)
  ? error.code:'other';
const report=error=>state.sdkErrors.push(code(error));
const transition=new ControlledDocumentTransportTransition({
  drain:()=>waitForPendingWrites(db),
  suspend:async()=>{await disableNetwork(db);state.networkPaused=true;},
  resume:async()=>{await enableNetwork(db);state.networkPaused=false;},
  report
});
let admissionOpen=true;
state.controlledAdmission=true;
state.controlledRejectedWrites=0;
state.controlledAcceptedWrites=0;
state.controlledStates=[];
transition.canAdmit$.subscribe(open=>{admissionOpen=open;state.controlledAdmission=open;});
transition.state$.subscribe(value=>state.controlledStates.push(value));
// This fixture is a real SDK consumer of the coordinator's admission stream.
// It deliberately never queues a denied write for replay.
globalThis.controlledProbeWrite=async value=>{
  if(!admissionOpen){state.controlledRejectedWrites++;return false;}
  state.controlledAcceptedWrites++;
  await setDoc(target,{value});
  return true;
};
globalThis.prepareControlledProbe=async()=>{
  const user=auth.currentUser;
  const preparing=firstValueFrom(transition.prepare$(()=>user!==null&&auth.currentUser===user));
  // Same JavaScript turn: the real SDK drain has started but no Promise
  // continuation can run before this admission check.
  const stateAtAttempt=transition.stateSnapshot;
  const admissionAtAttempt=admissionOpen;
  const denied=globalThis.controlledProbeWrite(98);
  const result=await preparing;
  return {result,stateAtAttempt,admissionAtAttempt,accepted:await denied};
};
globalThis.restoreControlledProbe=()=>firstValueFrom(transition.resume$());
globalThis.readControlledServerValue=async()=>(await getDocFromServer(target)).data()?.value??null;
state.callable={started:[],settled:[],delivered:[],errors:[],completed:[],denied:0};
const invokeProbeRead=kind=>{
  state.callable.started.push(kind);
  return probeRead({kind}).then(response=>{
    state.callable.settled.push({kind,outcome:'fulfilled'});
    return response.data;
  },error=>{
    state.callable.settled.push({kind,outcome:'rejected'});
    throw error;
  });
};
globalThis.startControlledCallable=kind=>{
  defer(()=>{
    if(!admissionOpen){state.callable.denied++;return EMPTY;}
    return callableReads.read$(kind,markStarted=>defer(()=>{
      markStarted();
      return from(invokeProbeRead(kind));
    }),auth.currentUser?.uid,true);
  }).subscribe({
    next:value=>state.callable.delivered.push(value.kind),
    error:()=>state.callable.errors.push(kind),
    complete:()=>state.callable.completed.push(kind)
  });
};
// Same UID and same technical User: a new operational generation must still revoke both reads.
globalThis.revokeControlledCallables=()=>{
  callableGeneration++;
  callableAuth$.next(auth.currentUser);
};
// Intentional positive control, outside admission: Firestore disableNetwork does not pause Functions.
globalThis.probeIndependentCallable=async()=> (await invokeProbeRead('independent')).kind;

async function setup(){
  const params=new URL(location.href).searchParams;
  const fixture=params.get('sharedFixture');
  const peer=params.get('peer')==='1';
  if(fixture!==null&&!/^[a-f0-9-]{36}$/.test(fixture))throw Error('Invalid fixture');
  // Disposable emulator-only account; each document has independent in-memory Auth.
  const credentials=fixture===null?await signInAnonymously(auth):
    peer?await signInWithEmailAndPassword(auth,fixture+'@example.test','probe-only-password'):
      await createUserWithEmailAndPassword(auth,fixture+'@example.test','probe-only-password');
  callableAuth$.next(credentials.user);
  target=doc(db,'probe',credentials.user.uid);
  if(!peer)await setDoc(target,{value:0});
  const initial=await getDocFromServer(target);
  if(initial.data()?.value!==0) throw Error('Positive control failed');
  try {await getDocFromServer(doc(db,'probe','another-owner'));}
  catch(error){if(code(error)==='permission-denied')state.denied=true;else throw error;}
  if(!state.denied)throw Error('Negative control failed');
  unsubscribe=onSnapshot(target,{includeMetadataChanges:true},snapshot=>{
    if(!snapshot.metadata.fromCache&&!snapshot.metadata.hasPendingWrites){
      state.serverSnapshot=true;
      state.serverValue=snapshot.data()?.value??null;
    }
  },report);
  state.ready=true;
}
globalThis.startProbeWrite=()=>{
  state.writeAck=false;
  void setDoc(target,{value:1}).then(()=>{state.writeAck=true;},report);
};
globalThis.unsubscribeProbe=()=>{unsubscribe?.();};
globalThis.drainProbe=()=>waitForPendingWrites(db);
globalThis.terminateProbe=()=>terminate(db);
// Pause is reversible and intentionally keeps the original listener mounted.
globalThis.pauseProbe=async()=>{
  await disableNetwork(db);
  state.networkPaused=true;
};
globalThis.resumeProbe=async()=>{
  await enableNetwork(db);
  state.networkPaused=false;
  // A distinct acknowledged write plus a server-only read proves fresh
  // transport, not cached data. The original listener must see value 2.
  await setDoc(target,{value:2});
  const fresh=await getDocFromServer(target);
  state.resumeValue=fresh.data()?.value??null;
  state.networkResumed=true;
};
// Diagnostic only: pagehide is not awaitable by the browser. The marker
// records invocation separately from successful asynchronous completion.
globalThis.armPagehideProbe=()=>{
  sessionStorage.removeItem('fixture-pagehide-state');
  addEventListener('pagehide',()=>{
    sessionStorage.setItem('fixture-pagehide-state','started');
    void globalThis.pauseProbe().then(()=>{
      sessionStorage.setItem('fixture-pagehide-state','completed');
    }).catch(()=>{
      sessionStorage.setItem('fixture-pagehide-state','rejected');
    });
  },{once:true});
};
globalThis.unsubscribeAndDrainProbe=async()=>{unsubscribe?.();await waitForPendingWrites(db);};
globalThis.stopProbe=async()=>{
  await waitForPendingWrites(db);
  unsubscribe?.();
  await terminate(db);
  state.cleanup=true;
};
void setup().catch(report);
