import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { globSync, createWriteStream, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { observeVendorGlyphs, classifyGlyphEvidence, verifyBootstrapObserverControl, summarizeBootstrapRuntime } from './chat-integrated-browser-css-observation.mjs';
import { certifyGlobalNavigation } from './chat-integrated-browser-navigation.mjs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { initializeApp as initializeAdminApp, deleteApp as deleteAdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { getFirestore as getAdminFirestore, Timestamp as AdminTimestamp } from 'firebase-admin/firestore';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword } from 'firebase/auth';
import { getFunctions, connectFunctionsEmulator, httpsCallable } from 'firebase/functions';
import { getStorage, connectStorageEmulator, ref, uploadBytes } from 'firebase/storage';
import { certifyDiscoveryForeground } from './chat-integrated-browser-discovery-foreground.mjs';
import { seedPublicMediaCompliance } from './media-e2e-compliance-fixture.mjs';
import { discoveryModuleIndex, discoveryBatchLabeler, discoveryReadSummary, summarizePendingAttempts, settlePendingAttemptAccounting, recoverPendingAttempt, summarizeSharedFriendsWatch, resolveBrowserEngine, mountedDocumentReadsComplete, correlateBrowserNetworkErrors, resolveBrowserChannel, browserTransportFailureCategory, summarizeBrowserNetworkLifecycle, summarizeBrowserNavigationProximity, classifyWebKitPageErrors, describeWebKitErrorSignature, summarizeNativeXhrEvidence, installNativeXhrObservation } from './chat-integrated-browser-metrics.mjs';

const PROJECT = 'demo-entretenimento-media-e2e';
const BASE = 'http://127.0.0.1:4200';
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:19099');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18080');
assert.equal(process.env.FIREBASE_STORAGE_EMULATOR_HOST, '127.0.0.1:19199');
assert.equal(process.env.FIREBASE_EMULATOR_HUB, '127.0.0.1:14410');
assert.equal(process.env.GCLOUD_PROJECT ?? process.env.GCP_PROJECT ?? PROJECT, PROJECT);
process.env.GCLOUD_PROJECT = PROJECT;
process.env.GCP_PROJECT = PROJECT;
const out = resolve(process.env.CHAT_BROWSER_ARTIFACTS ?? 'artifacts/chat-browser');
mkdirSync(out, { recursive: true });
const cssCandidate = process.env.CHAT_BROWSER_CSS_CANDIDATE === 'true'
  ? JSON.parse(readFileSync(resolve(out, 'css-candidate-manifest.json'), 'utf8')) : null;
if (cssCandidate) {
  assert.equal(cssCandidate.status, 'CANDIDATE_ONLY');
  assert.ok(cssCandidate.removed.length && cssCandidate.retained.length);
}
const bootstrapCandidate = cssCandidate ? JSON.parse(readFileSync(resolve(out, 'bootstrap-candidate-manifest.json'), 'utf8')) : null;
if (bootstrapCandidate) {
  assert.equal(bootstrapCandidate.status, 'BOOTSTRAP_CANDIDATE_ONLY');
  assert.ok(bootstrapCandidate.removed.length && bootstrapCandidate.retained.length);
}
const cssGlyphNames = new Set(cssCandidate ? [...cssCandidate.retained, ...cssCandidate.removed, ...bootstrapCandidate.retained, ...bootstrapCandidate.removed] : []);
const cssObserved = new Set();
let cssObserverDocuments = 0;
let bootstrapObserverControl = null;
let nativeXhrObserverControl = null;
const browserEngine = resolveBrowserEngine(process.env.CHAT_BROWSER_ENGINE);
const browserChannel = resolveBrowserChannel(browserEngine,process.env.CHAT_BROWSER_CHANNEL);
const browserName = browserChannel ?? browserEngine;
// Explicit opt-in only in the independent, manually dispatched WPE candidate.
// The official browser matrices still launch their distributed engines locally.
const p3EndpointFile=process.env.CHAT_BROWSER_P3_ENDPOINT_FILE;
if(p3EndpointFile){
  assert.equal(process.env.GITHUB_EVENT_NAME,'workflow_dispatch');
  assert.equal(process.env.GITHUB_REF,'refs/heads/main');
  assert.equal(process.env.GITHUB_WORKFLOW,'WebKit Cancellation Source Build');
  assert.equal(browserEngine,'webkit');
  assert.ok(!browserChannel&&!cssCandidate);
}
// R1.4.15.2.35: compare the real migration workload, not a synthetic page.
// The candidate bypasses only the explicit loopback route handler. Playwright
// may still enable interception internally when the external guard is installed.
// Keep the official matrices, offline barriers and strict assertions unchanged.
const nativeLoopbackCandidate=process.env.CHAT_BROWSER_NATIVE_LOOPBACK==='true';
if(nativeLoopbackCandidate){
  assert.equal(process.env.GITHUB_WORKFLOW,'Pending Read Browser Migration Certification');
  assert.equal(process.env.GITHUB_REF,'refs/heads/main');
  assert.equal(process.env.CHAT_BROWSER_MIGRATION_ONLY,'true');
  assert.equal(browserEngine,'webkit');
  assert.ok(!browserChannel&&!cssCandidate&&!p3EndpointFile);
}
const migrationRoutePolicy={
  mode:nativeLoopbackCandidate?'loopback-handler-bypass-candidate':'intercepted-control',
  diagnosticOnly:true,externalGuard:true,contexts:0,loopbackRequests:0,loopbackRouted:0,externalBlocked:0
};
const runnerKind=p3EndpointFile?'preserved-native-wpe':'distributed-playwright';
const playwright = await import(pathToFileURL(resolve(process.env.CHAT_BROWSER_PLAYWRIGHT)).href);
const browserType = playwright[browserEngine];
assert.equal(browserType?.name(), browserEngine, 'Requested Playwright engine unavailable');
console.log('Browser engine '+browserEngine+'; browser '+browserName);
const id = randomUUID().replaceAll('-', '').slice(0, 12);
const password = 'Emulator-Only-123Aa!';
const uid = key => 'chat-browser-' + key + '-' + id;
const [aUid,bUid,cUid,dUid,eUid] = ['a','b','c','d','e'].map(uid);
const email = user => user + '@example.test';
const admin = initializeAdminApp({ projectId: PROJECT, storageBucket: PROJECT + '.appspot.com' }, 'browser-admin');
const db = getAdminFirestore(admin);
const adminAuth = getAdminAuth(admin);
const sdk = initializeApp({projectId: PROJECT,apiKey:'fake-api-key',authDomain:'localhost'},'browser-control');
const auth = getAuth(sdk);
connectAuthEmulator(auth, 'http://127.0.0.1:19099', {disableWarnings:true});
const functions = getFunctions(sdk, 'us-central1');
connectFunctionsEmulator(functions,'127.0.0.1',15001);
const log = createWriteStream(resolve(out,'angular.log'));
let server, browser;
const pages = [];
const browserErrors = [];
const nativeRuntimeFailures = [], browserNetworkFailures = [], browserNetworkErrors = [];
const browserNetworkRequests = new Map();
const provenanceErrors=[], provenanceNavigations=[], nativeXhrEvents=[];
const phases = [];
// Diagnostic-only counters: no request body, auth header, UID or URL query recorded.
const callableCounts = new Map();
const pendingReadTrace = [], friendshipSamples = [], pendingOrigins = [];
const requestStarts = new WeakMap();
// Runner-local handles only; never serialize request contents.
const pendingRequestHandles = new Map();
const recordedTransportFailures = new WeakSet();
const pendingAttempts = [];
const originalContexts = new Set(['a','b','d-history']);
const spaContext = 'spa-lifecycle';
const spaSamples = [];
const resilienceContext = 'resilience';
const resilienceSamples = {};
const adaptiveContext = 'adaptive-polling';
const adaptiveSamples = {};
const concurrencyContexts = new Set(['concurrency-tab-a','concurrency-tab-b','concurrency-peer']);
const concurrencySamples = {stages:[], resources:[], convergences:[]};
const pendingResources = [];
const sharedFriendsTrace = [], sharedFriendsSamples = [], friendsPointReads = [];
const pendingAdmission = [], pendingAdmissionDecisions = [], pendingAdmissionLedger = [], pendingAdmissionVersions = [];
const admissionCancellationContext = 'admission-cancellation';
const admissionCancellationSamples = {};
// Independent transport barrier for the complementary offline proof.
const offlineContexts = new WeakSet();
// Track the mounted document per page; navigation counts vary by engine.
const mountedDocumentNumbers = new WeakMap();
const isComplementary = row => !originalContexts.has(row.context) && row.context!==spaContext && row.context!==resilienceContext && row.context!==adaptiveContext && !concurrencyContexts.has(row.context);
const accountingTasks = new Set();
let currentPhase = 'initial';
const callableTransportFailures = new Map();
function recordCallableTransportFailure(name, request) {
  const url = new URL(request.url());
  if(url.hostname!=='127.0.0.1' || url.port!=='15001' || request.method()!=='POST') return;
  const endpoint = url.pathname.split('/').at(-1);
  if(!endpoint || !/^[A-Za-z][A-Za-z0-9]*$/.test(endpoint)) return;
  const error = request.failure()?.errorText;
  if(!error || recordedTransportFailures.has(request)) return;
  recordedTransportFailures.add(request);
  const category = browserTransportFailureCategory(error);
  if(endpoint==='getPendingFriendRequests') {
    const attempt=requestStarts.get(request);
    if(attempt) { attempt.transportFailure=category; attempt.failureMs=elapsed(attempt.startMs); }
  }
  const key = name+':'+endpoint+':'+category;
  const row = callableTransportFailures.get(key) ?? {context:name,endpoint,category,total:0};
  row.total++;
  callableTransportFailures.set(key,row);
}
const historyFixtureChecks = {publicProfileAuthorized:false, bilateralProjectionConfirmed:false};
function recordCallable(name, response) {
  const url = new URL(response.url());
  if(url.hostname!=='127.0.0.1' || url.port!=='15001' || response.request().method()!=='POST') return;
  const endpoint = url.pathname.split('/').at(-1);
  if(!endpoint || !/^[A-Za-z][A-Za-z0-9]*$/.test(endpoint)) return;
  const key = name+':'+endpoint;
  const timingForDedup=requestStarts.get(response.request());
  if(endpoint==='getPendingFriendRequests' && timingForDedup && timingForDedup.httpStatus!==null) return;
  const row = callableCounts.get(key) ?? {context:name,endpoint,total:0,rateLimited:0,failed:0};
  row.total++;
  if(endpoint==='getPendingFriendRequests') {
    const timing=requestStarts.get(response.request());
    if(timing) { timing.httpStatus=response.status(); timing.responseMs=elapsed(timing.startMs); }
    pendingReadTrace.push({context:name,phase:timing?.phase??'unknown',direction:timing?.direction??'unknown',status:response.status(),startMs:timing?.startMs??null,latencyMs:timing?elapsed(timing.startMs):null});
  }
  if(response.status()===429) row.rateLimited++;
  if(response.status()>=400) row.failed++;
  callableCounts.set(key,row);
}

const performanceSamples = {roundTrips: [], recoveryMs: null, switches: [], receiptConvergenceMs: null};
const PHASE_BUDGET_MS = 60_000;
// Immutable measurements extracted from the successful 4.3A runner artifact.
// Compare like-for-like before adding the larger workload; deltas are descriptive.
const baseline = {
  commit:'9d4c779d48ec628b893cb405522c744ce50d6e44', runId:45813552581, artifactId:15114198896,
  sendReceive:{count:8,p50:232,p95:256,max:256},
  conversationSwitch:{count:6,p50:119,p95:218,max:218},
  recoveryMs:2306,receiptConvergenceMs:10,
};
const historySamples = {initialCount:null,pagination:[],liveArrivalMs:null,
  offlineAdded:0,offlineRecoveryMs:null,gapPages:0,recoveryPages:0,
  recoveredCount:null,profileEntryMs:null,revocationMs:null};
function baselineComparison() {
  const sendReceive = sampleSummary(performanceSamples.roundTrips.map(row=>row.ms));
  const conversationSwitch = sampleSummary(performanceSamples.switches.map(row=>row.ms));
  const delta = (current,previous) => current===null ? null : current-previous;
  return {baseline, deltaMs:{
    sendReceiveP50:delta(sendReceive?.p50 ?? null,baseline.sendReceive.p50),
    sendReceiveP95:delta(sendReceive?.p95 ?? null,baseline.sendReceive.p95),
    conversationSwitchP50:delta(conversationSwitch?.p50 ?? null,baseline.conversationSwitch.p50),
    conversationSwitchP95:delta(conversationSwitch?.p95 ?? null,baseline.conversationSwitch.p95),
    recovery:delta(performanceSamples.recoveryMs,baseline.recoveryMs),
    receiptConvergence:delta(performanceSamples.receiptConvergenceMs,baseline.receiptConvergenceMs),
  }};
}
function elapsed(start) { return Math.round(performance.now() - start); }
function withinBudget(label, ms) {
  assert.ok(ms <= PHASE_BUDGET_MS, label + ': ' + ms + 'ms exceeds ' + PHASE_BUDGET_MS + 'ms');
}
function sampleSummary(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a,b)=>a-b);
  return {count: sorted.length, p50: sorted[Math.ceil(sorted.length*0.5)-1],
    p95: sorted[Math.ceil(sorted.length*0.95)-1], p99: sorted[Math.ceil(sorted.length*0.99)-1], max: sorted.at(-1)};
}
const sleep = ms => new Promise(r => setTimeout(r,ms));
async function until(label, read, accepts, timeout=60_000) {
  const end = Date.now()+timeout;
  while (Date.now()<end) {
    const value = await read();
    if (accepts(value)) return value;
    await sleep(200);
  }
  throw new Error('Timeout: ' + label);
}
function pass(phase) {
  phases.push(phase);
  console.log('PASS ' + phase);
  currentPhase='after: '+phase;
}
// SCORING-R1.4.15.2.21: temporary passive transport evidence. Do not
// wrap fetch or consume its promises: that would affect rejection semantics.
// Remove this diagnostic once transport attribution is certified.
function browserResourceKind(request) {
  const kind=request.resourceType();
  return ['xhr','fetch','document','preflight'].includes(kind)?kind:'other';
}
function summarizeWebKitTransportKinds(errors,requests) {
  const counts=rows=>rows.reduce((out,row)=>{
    const kind=row.resourceKind??'other';
    out[kind]=(out[kind]??0)+1;
    return out;
  },{});
  return {diagnosticOnly:true,requestKinds:counts(requests),errors:errors.map(error=>{
    const inWindow=row=>row.name===error.name&&row.document===error.document&&
      row.startMs<=error.atMs&&Number.isFinite(row.endMs)&&Math.abs(row.endMs-error.atMs)<=500;
    const exact=error.url?requests.filter(row=>inWindow(row)&&row.url===error.url):[];
    const endpoint=error.endpoint?requests.filter(row=>inWindow(row)&&row.endpoint===error.endpoint):[];
    return {id:error.id,document:error.document,endpoint:error.endpoint,
      exactKinds:counts(exact),endpointKinds:counts(endpoint),exactCandidateCount:exact.length,
      endpointCandidateCount:endpoint.length,
      exactCandidates:exact.map(row=>({kind:row.resourceKind,terminal:row.terminal,status:row.status,
        failureCategory:row.failureCategory??null,endDeltaMs:Math.round(row.endMs-error.atMs)}))};
  })};
}

// Shared receiver: the isolated positive control exercises the same observer,
// binding validation and document attribution as the real WebKit scenarios.
async function attachNativeXhrObservation(page,name,documentNumber,events) {
  await page.exposeBinding('__chatCertificationReportXhr',(source,row)=>{
    if(source.frame!==page.mainFrame()||!row||!['send','load','error','abort','timeout','loadend','throw'].includes(row.event)||
      !['GET','POST','OPTIONS'].includes(row.method)||typeof row.token!=='string'||!Number.isInteger(row.sequence)||
      !Number.isFinite(row.wallMs))return;
    try{
      const url=new URL(row.url);
      if(url.origin!=='http://127.0.0.1:18080'&&url.origin!=='http://127.0.0.1:15001')return;
      // Only runner-local memory contains the exact request URL and document token.
      events.push({name,document:documentNumber(),token:row.token,sequence:row.sequence,
        method:row.method,url:url.href,event:row.event,status:Number.isInteger(row.status)?row.status:null,
        wallMs:row.wallMs,atMs:performance.now()});
    }catch{/* invalid evidence is not attributed */}
  });
  await page.addInitScript(installNativeXhrObservation);
}

// SCORING-R1.4.15.2.20: diagnostic control only. Synthetic routes are fulfilled
// inside a disposable browser context; no emulator/backend requests, app state,
// quota measurements or global pageerror counters are modified. Remove this
// probe once transport attribution is certified; retain the strict runtime gate.
async function certifyNativeXhrObserver(browser) {
  const origin='http://127.0.0.1:18080';
  const prefix=origin+'/__chat-certification-observer/';
  const events=[],pageErrors=[],network=new Map();
  let context,documentNumber=0,stage='context';
  const result={status:'CONTROL_FAILED',documents:0,xhrLoads:0,xhrAborts:0,fetchSuccess:false,
    distinctDocuments:false,observedEvents:0,syntheticPageErrors:0,transportKinds:{}};
  try {
    context=await browser.newContext({serviceWorkers:'block'});
    await context.route('**/*',async route=>{
      const url=route.request().url();
      if(!url.startsWith(prefix))return route.abort();
      if(['document-1','document-2'].some(name=>url===prefix+name))
        return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>Observer control</title>'});
      if(['xhr-1','xhr-2','fetch-1','abort-2'].some(name=>url===prefix+name))
        return route.fulfill({status:200,contentType:'text/plain',body:'ok'});
      return route.abort();
    });
    const page=await context.newPage();
    page.on('domcontentloaded',()=>documentNumber++);
    page.on('pageerror',()=>pageErrors.push(true));
    page.on('request',request=>{
      if(!['xhr-1','xhr-2','fetch-1'].some(name=>request.url()===prefix+name))return;
      network.set(request,{path:request.url().slice(prefix.length),
        kind:browserResourceKind(request),document:documentNumber,status:null,terminal:null});
    });
    page.on('response',response=>{
      const row=network.get(response.request());
      if(row)row.status=response.status();
    });
    page.on('requestfinished',request=>{
      const row=network.get(request);
      if(row)row.terminal='finished';
    });
    page.on('requestfailed',request=>{
      const row=network.get(request);
      if(row)row.terminal='failed';
    });
    stage='install';
    await attachNativeXhrObservation(page,'xhr-observer-control',()=>documentNumber,events);
    const evidence=(path,terminal,status,doc)=>{
      const rows=events.filter(row=>row.url===prefix+path);
      const sends=rows.filter(row=>row.event==='send');
      const ends=rows.filter(row=>row.event==='loadend');
      const terminals=rows.filter(row=>['load','error','abort','timeout','throw'].includes(row.event));
      if(rows.length!==3||sends.length!==1||ends.length!==1||terminals.length!==1)return null;
      if(terminals[0].event!==terminal||ends[0].status!==status||
        rows.some(row=>row.document!==doc||row.token!==sends[0].token||row.sequence!==sends[0].sequence))return null;
      return sends[0];
    };
    const runXhr=async(path,abort=false)=>page.evaluate(({path,abort})=>new Promise((resolve,reject)=>{
      const xhr=new XMLHttpRequest();
      xhr.open('GET',path);
      xhr.timeout=5000;
      xhr.addEventListener('loadend',()=>resolve(xhr.status),{once:true});
      xhr.addEventListener('timeout',()=>reject(new Error('XHR control timeout')),{once:true});
      xhr.send();
      if(abort)xhr.abort();
    }),{path:prefix+path,abort});
    stage='document-1';
    await page.goto(prefix+'document-1',{waitUntil:'domcontentloaded',timeout:15000});
    assert.equal(documentNumber,1);
    stage='xhr-1';
    assert.equal(await runXhr('xhr-1'),200);
    const first=await until('XHR observer first document',()=>evidence('xhr-1','load',200,1),Boolean,5000);
    result.xhrLoads++;
    stage='fetch';
    assert.equal(await page.evaluate(async url=>(await fetch(url)).status,prefix+'fetch-1'),200);
    result.fetchSuccess=true;
    stage='document-2';
    await page.goto(prefix+'document-2',{waitUntil:'domcontentloaded',timeout:15000});
    assert.equal(documentNumber,2);
    stage='xhr-2';
    assert.equal(await runXhr('xhr-2'),200);
    const second=await until('XHR observer replacement document',()=>evidence('xhr-2','load',200,2),Boolean,5000);
    result.xhrLoads++;
    assert.notEqual(first.token,second.token,'Observer token must identify a new document');
    result.distinctDocuments=true;
    stage='abort';
    assert.equal(await runXhr('abort-2',true),0);
    const aborted=await until('XHR observer explicit abort',()=>evidence('abort-2','abort',0,2),Boolean,5000);
    assert.equal(aborted.token,second.token);
    assert.notEqual(aborted.sequence,second.sequence);
    result.xhrAborts++;
    stage='transport-kind';
    await until('WebKit transport kind control',()=>[...network.values()],
      rows=>rows.length===3&&rows.every(row=>row.terminal!==null),5000);
    for(const [path,kind,doc] of [['xhr-1','xhr',1],['fetch-1','fetch',1],['xhr-2','xhr',2]]){
      const rows=[...network.values()].filter(row=>row.path===path);
      assert.equal(rows.length,1);
      assert.equal(rows[0].kind,kind);
      assert.equal(rows[0].document,doc);
      assert.equal(rows[0].status,200);
      assert.equal(rows[0].terminal,'finished');
    }
    stage='isolation';
    assert.equal(events.filter(row=>row.url===prefix+'fetch-1').length,0,'Fetch must not be attributed to XHR');
    assert.equal(events.length,9,'Unexpected or duplicate observer events');
    assert.equal(pageErrors.length,0,'Unexpected pageerror in synthetic observer control');
    result.status='CONTROL_PASSED';
  }catch{
    // No arbitrary messages, URLs, stacks or document tokens in artifacts.
    // Continue the real scenarios to retain independent failure evidence.
    result.failedStage=stage;
  }finally{
    result.documents=documentNumber;
    result.observedEvents=events.length;
    result.syntheticPageErrors=pageErrors.length;
    result.transportKinds=Object.fromEntries([...network.values()].map(row=>[row.path,row.kind]));
    await context?.close();
  }
  return result;
}

// SCORING-R1.4.15.2.34: A/B experiment with real cross-origin loopback HTTP.
// Unlike route.fulfill, both arms exercise actual sockets. Synthetic documents
// never load Angular/Firebase or affect the application counters or strict gates.
// Keep this temporary probe until WebKit navigation provenance is established.
async function certifyWebKitNavigationTransport(browser) {
  const result={diagnosticOnly:true,strictGateUnchanged:true,status:'INCOMPLETE',trials:[]};
  const held=new Map();
  let docServer, dataServer, stage='server';
  const listen=server=>new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(0,'127.0.0.1',()=>{
      server.removeListener('error',reject);
      resolve('http://127.0.0.1:'+server.address().port);
    });
  });
  const close=server=>new Promise(resolve=>{
    if(!server?.listening){resolve();return;}
    server.close(()=>resolve());
    server.closeAllConnections();
  });
  try{
    let docOrigin;
    dataServer=createServer((req,res)=>{
      // No credentials, real user IDs, Firebase state or external destinations.
      if(req.method!=='GET'||req.headers.origin!==docOrigin){
        res.writeHead(403);res.end();return;
      }
      const headers={'Access-Control-Allow-Origin':docOrigin,'Cache-Control':'no-store',
        'Content-Type':'text/plain'};
      if(req.url==='/stable'){
        res.writeHead(200,headers);res.end('ok');return;
      }
      const hold=held.get(req.url);
      if(!hold||hold.ingress){res.writeHead(404,headers);res.end();return;}
      hold.ingress=true;
      hold.res=res;
      res.once('close',()=>{if(!res.writableFinished)hold.cancelled=true;});
      if(hold.pending==='body'){
        res.writeHead(200,headers);
        res.flushHeaders();
        res.write('partial');
      }
    });
    const dataOrigin=await listen(dataServer);
    docServer=createServer((req,res)=>{
      if(!['/before','/after'].includes(req.url)){res.writeHead(404);res.end();return;}
      res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store',
        'Content-Security-Policy':"default-src 'none'; connect-src "+dataOrigin});
      res.end('<!doctype html><title>Navigation transport control</title>');
    });
    docOrigin=await listen(docServer);
    stage='trials';
    // Alternate the execution order to reduce systematic warm-up bias.
    for(const [scenario,pending,transport] of [
      [1,'headers','fetch'],[2,'headers','xhr'],[3,'body','fetch'],[4,'body','xhr']
    ]){
      const modes=scenario%2?['native','intercepted']:['intercepted','native'];
      for(const mode of modes){
        const trial={scenario,pending,transport,mode,status:'INCOMPLETE',stableStatus:null,
          ingress:false,headersObserved:false,cancelledByServer:false,routeHits:0,
          navigationCompleted:false,pageErrors:[],nativeErrors:[],network:[]};
        result.trials.push(trial);
        const path='/hold-'+scenario+'-'+mode;
        const hold={pending,ingress:false,cancelled:false,res:null};
        held.set(path,hold);
        const target=dataOrigin+path;
        let context,phase='context';
        const requests=new Map();
        try{
          context=await browser.newContext({serviceWorkers:'block'});
          if(mode==='intercepted'){
            // Match the production E2E harness: continue local requests only.
            await context.route('**/*',route=>{
              const url=new URL(route.request().url());
              if(!['127.0.0.1','localhost'].includes(url.hostname))return route.abort();
              if(url.href===target)trial.routeHits++;
              return route.continue();
            });
          }
          const page=await context.newPage();
          page.on('pageerror',error=>{
            const message=String(error.message);
            // Preserve every event; only classify synthetic URL/suffix, not raw text.
            trial.pageErrors.push({phase,target:message.includes(target)||message.includes(target.slice('http:/'.length)),
              accessControl:/ due to access control checks\.?$/.test(message)});
          });
          await page.exposeBinding('__chatNavigationProbeNativeError',(source,kind)=>{
            if(source.frame===page.mainFrame()&&['error','unhandledrejection'].includes(kind))
              trial.nativeErrors.push({phase,kind});
          });
          await page.addInitScript(()=>{
            const report=kind=>{void window.__chatNavigationProbeNativeError(kind).catch(()=>{});};
            window.addEventListener('error',event=>{if(event instanceof ErrorEvent)report('error');},true);
            window.addEventListener('unhandledrejection',()=>report('unhandledrejection'));
          });
          page.on('request',request=>{
            if(request.url()!==target)return;
            const row={kind:browserResourceKind(request),status:null,terminal:null,failureCategory:null};
            requests.set(request,row);trial.network.push(row);
          });
          page.on('response',response=>{
            const row=requests.get(response.request());if(row)row.status=response.status();
          });
          page.on('requestfinished',request=>{
            const row=requests.get(request);if(row)row.terminal='finished';
          });
          page.on('requestfailed',request=>{
            const row=requests.get(request);if(row){
              row.terminal='failed';
              row.failureCategory=browserTransportFailureCategory(request.failure()?.errorText);
            }
          });
          phase='stable';
          await page.goto(docOrigin+'/before',{waitUntil:'domcontentloaded',timeout:10000});
          trial.stableStatus=await page.evaluate(({url,transport})=>{
            if(transport==='fetch'){
              const abort=new AbortController();
              const timer=setTimeout(()=>abort.abort(),5000);
              return fetch(url,{signal:abort.signal}).then(async response=>{
                await response.text();return response.status;
              }).finally(()=>clearTimeout(timer));
            }
            return new Promise(resolve=>{
              const xhr=new XMLHttpRequest();xhr.open('GET',url);
              xhr.timeout=5000;xhr.onloadend=()=>resolve(xhr.status);xhr.send();
            });
          },{url:dataOrigin+'/stable',transport});
          assert.equal(trial.stableStatus,200,'Synthetic cross-origin control must succeed');
          assert.equal(trial.pageErrors.length,0);
          assert.equal(trial.nativeErrors.length,0);
          phase='pending';
          await page.evaluate(({url,transport})=>{
            if(transport==='fetch'){
              // Handle the synthetic request rejection (as an SDK would).
              void fetch(url).then(response=>response.text()).catch(()=>{});
            }else{
              const xhr=new XMLHttpRequest();xhr.open('GET',url);xhr.send();
            }
          },{url:target,transport});
          await until('Synthetic HTTP ingress',()=>hold.ingress,Boolean,5000);
          trial.ingress=true;
          if(pending==='body'){
            await until('Synthetic response headers',()=>trial.network.some(row=>row.status===200),Boolean,5000);
            trial.headersObserved=true;
          }
          phase='navigation';
          await page.goto(docOrigin+'/after',{waitUntil:'domcontentloaded',timeout:10000});
          assert.equal(page.url(),docOrigin+'/after');
          trial.navigationCompleted=true;
          // Observe cancellation before releasing the fixture. Do not wait
          // for networkidle or force completion before document replacement.
          await sleep(750);
          trial.cancelledByServer=hold.cancelled;
          trial.terminalBeforeRelease=trial.network.map(row=>({...row}));
          assert.equal(trial.routeHits,mode==='intercepted'?1:0);
          trial.status='OBSERVED';
        }catch{
          trial.failedStage=phase;
        }finally{
          phase='cleanup';
          if(hold.res&&!hold.res.destroyed&&!hold.res.writableEnded){
            if(!hold.res.headersSent)hold.res.writeHead(200,{'Access-Control-Allow-Origin':docOrigin,
              'Content-Type':'text/plain'});
            hold.res.end('released');
          }
          await context?.close().catch(()=>{trial.cleanupFailed=true;trial.status='INCOMPLETE';});
          held.delete(path);
        }
      }
    }
    if(result.trials.length===8&&result.trials.every(trial=>trial.status==='OBSERVED'))
      result.status='OBSERVED';
  }catch{
    result.failedStage=stage;
  }finally{
    await Promise.all([close(docServer),close(dataServer)]);
  }
  return result;
}

async function newPage(name, viewport={width:1440,height:1000}, existingContext=null, freshContext=null) {
  const context = existingContext ?? freshContext ?? await browser.newContext({viewport,serviceWorkers:'block'});
  if(!existingContext) {
  // Browser traffic cannot reach a cloud Firebase service or external provider.
  const isLoopback=url=>['127.0.0.1','localhost'].includes(url.hostname);
  const migrationEvidence=process.env.CHAT_BROWSER_MIGRATION_ONLY==='true';
  if(migrationEvidence){
    migrationRoutePolicy.contexts++;
    context.on('request',request=>{
      if(isLoopback(new URL(request.url())))migrationRoutePolicy.loopbackRequests++;
    });
  }
  await context.route(nativeLoopbackCandidate ? url=>!isLoopback(url) : '**/*', route => {
    const url = new URL(route.request().url());
    if (!isLoopback(url)){
      if(migrationEvidence)migrationRoutePolicy.externalBlocked++;
      return route.abort();
    }
    if(migrationEvidence)migrationRoutePolicy.loopbackRouted++;
    // Intercepted requests must not bypass an offline emulation boundary.
    if (offlineContexts.has(context)) return route.abort('internetdisconnected');
    return route.continue();
  });
  // A second observation surface, once per context (including shared tabs).
  context.on('response', response => {
    const row=requestStarts.get(response.request());
    if(row) recordCallable(row.context,response);
  });
  context.on('requestfailed', request => {
    const row=requestStarts.get(request);
    if(row) recordCallableTransportFailure(row.context,request);
  });
  await context.addInitScript(() => localStorage.setItem('DEBUG_FRIENDS', '1'));
  }
  const page = await context.newPage();
  if (cssCandidate) {
    page.on('console', message => {
      if (message.text() === '[CSS candidate observer] ready') cssObserverDocuments++;
      const match = /^\[CSS candidate glyph\] ([a-z][a-z0-9-]*)$/.exec(message.text());
      if (match && cssGlyphNames.has(match[1])) cssObserved.add(match[1]);
    });
    await page.addInitScript(observeVendorGlyphs, [...cssGlyphNames]);
  }
  const routeCategory = () => {
    const route = new URL(page.url()).pathname.split('/')[1];
    return ['login','perfil','friends','chat','notificacoes','dashboard'].includes(route) ? route : 'other';
  };
  let documentNumber=0;
  let replacement=null;
  page.on('framenavigated', frame => {
    if(frame===page.mainFrame()) pendingOrigins.push({context:name,event:'navigation',route:routeCategory(),phase:currentPhase,atMs:performance.now()});
  });
  page.on('domcontentloaded',()=>{
    documentNumber++;
    if(replacement){
      replacement.to=documentNumber;
      replacement.commitMs=performance.now();
      replacement=null;
    }
    mountedDocumentNumbers.set(page,documentNumber);
  });
  page.setDefaultTimeout(60_000);
  page.on('request',request=>{
    const url=new URL(request.url());
    if(browserEngine==='webkit' && url.hostname==='127.0.0.1' && ['15001','18080'].includes(url.port)) {
      browserNetworkRequests.set(request,{name,url:url.href,endpoint:url.origin+url.pathname,method:request.method(),resourceKind:browserResourceKind(request),document:documentNumber,
        phase:currentPhase,startMs:performance.now(),status:null,endMs:null,terminal:null});
    }
    if(request.isNavigationRequest() && request.resourceType()==='document' && request.frame()===page.mainFrame()) {
      // This is a document request, not merely an Angular URL change.
      const first=url.pathname.split('/')[1];
      const route=['login','perfil','friends','chat','notificacoes','dashboard'].includes(first)?first:'other';
      const atMs=performance.now();
      pendingOrigins.push({context:name,event:'document-request',route,phase:currentPhase,atMs});
      if(browserEngine==='webkit'){
        const ambiguous=replacement!==null;
        if(replacement)replacement.ambiguous=true;
        replacement={name,from:documentNumber,to:null,startMs:atMs,commitMs:null,ambiguous};
        provenanceNavigations.push(replacement);
      }
    }
    if(url.hostname!=='127.0.0.1'||url.port!=='15001'||request.method()!=='POST'||url.pathname.split('/').at(-1)!=='getPendingFriendRequests') return;
    let direction='unknown';
    try { const value=request.postDataJSON()?.data?.direction;
      if(value==='inbound'||value==='outbound') direction=value;
    } catch { /* diagnostics only; never store request body */ }
    const attempt={context:name,phase:currentPhase,direction,route:routeCategory(),document:documentNumber,startMs:performance.now(),httpStatus:null,responseMs:null,transportFailure:null,failureMs:null};
    pendingAttempts.push(attempt);
    requestStarts.set(request,attempt);
    pendingRequestHandles.set(request,attempt);
  });
  page.on('response', response => {
    const evidence=browserNetworkRequests.get(response.request());
    if(evidence) evidence.status=response.status();
    recordCallable(name,response);
  });
  page.on('requestfinished', request => {
    const evidence=browserNetworkRequests.get(request);
    if(evidence) {evidence.endMs=performance.now();evidence.terminal='finished';}
    const row=requestStarts.get(request);
    if(!row) return;
    row.finishedMs=elapsed(row.startMs);
    const task=request.response().then(response=>{
      if(response && row.httpStatus===null) {
        row.responseRecoveredAtFinish=true;
        recordCallable(name,response);
      }
    }).catch(()=>{});
    accountingTasks.add(task);
    void task.finally(()=>accountingTasks.delete(task));
  });
  page.on('requestfailed', request => {
    recordCallableTransportFailure(name,request);
    const evidence=browserNetworkRequests.get(request);
    if(evidence) {evidence.endMs=performance.now();evidence.terminal='failed';evidence.failureCategory=browserTransportFailureCategory(request.failure()?.errorText);}
    if(browserEngine==='webkit') {
      const url=new URL(request.url());
      if(url.hostname==='127.0.0.1' && ['15001','18080'].includes(url.port)) {
        browserNetworkFailures.push({name,phase:currentPhase,document:documentNumber,atMs:performance.now(),
          url:url.href,endpoint:url.origin+url.pathname});
      }
    }
  });
  page.on('close',()=>{
    for(const row of pendingAttempts) if(row.context===name && row.httpStatus===null && !row.transportFailure) row.contextClosedWithoutTerminalEvent=true;
  });
  // Native runtime errors are an independent signal; never excuse a pageerror.
  await page.exposeBinding('__chatCertificationReportRuntimeError', (source, kind) => {
    if(source.frame!==page.mainFrame() || !['error','unhandledrejection'].includes(kind)) return;
    nativeRuntimeFailures.push({name,kind,phase:currentPhase,document:documentNumber,atMs:performance.now()});
  });
  await page.addInitScript(()=>{
    const report=kind=>{ void window.__chatCertificationReportRuntimeError(kind).catch(()=>{}); };
    window.addEventListener('error',event=>{if(event instanceof ErrorEvent) report('error');},true);
    window.addEventListener('unhandledrejection',()=>report('unhandledrejection'));
  });
  if(browserEngine==='webkit'){
    await attachNativeXhrObservation(page,name,()=>documentNumber,nativeXhrEvents);
  }
  page.on('pageerror', error => {
    const message=String(error.message);
    const eventId=provenanceErrors.length+1;
    const atMs=performance.now();
    const provenance={id:eventId,name,document:documentNumber,phase:currentPhase,atMs,wallMs:Date.now(),
      offlineBarrier:offlineContexts.has(context),exactSignature:false,url:null,endpoint:null};
    provenanceErrors.push(provenance);
    const raw=message.match(/(?:https?:\/\/|\/)127\.0\.0\.1:(?:18080|15001)\/\S+(?= due to access control checks\.?$)/)?.[0];
    provenance.signature=describeWebKitErrorSignature(error,raw);
    if(browserEngine==='webkit' && raw) {
      try {
        const url=new URL(raw.startsWith('/')?'http:/'+raw:raw);
        // Playwright WebKit can split the native console message at the first colon.
        // Require the exact known XHR signature rather than a generic substring.
        const full='XMLHttpRequest cannot load '+url.href+' due to access control checks.';
        const split=url.href.slice('http:/'.length)+' due to access control checks.';
        provenance.exactSignature=(error.name==='XMLHttpRequest cannot load http'&&message===split)||
          (error.name==='Error'&&message===full);
        provenance.url=url.href;
        provenance.endpoint=url.origin+url.pathname;
        browserNetworkErrors.push({name,phase:currentPhase,document:documentNumber,atMs:performance.now(),
          url:url.href,endpoint:url.origin+url.pathname});
      } catch { /* Malformed diagnostic must not suppress the strict pageerror gate. */ }
    }
    browserErrors.push({id:eventId,name,type:'pageerror',phase:currentPhase,document:documentNumber,
      route:routeCategory(),offlineBarrier:offlineContexts.has(context),
      message:message.replace(/\?\S+/g,'?[redacted]').slice(0,600)});
  });
  page.on('console', message => {
    const match=/^\[Friends\] pending-read (start|subscribe|join|signal|unsubscribe) (inbound|outbound) (session|profile|post-mutation|explicit|other|session-retry|subscriber-join|canonical-event|listener-recovery|poll|quota-wait)\s*$/.exec(message.text());
    if(match) pendingOrigins.push({context:name,event:match[1],direction:match[2],reason:match[3],route:routeCategory(),document:documentNumber,phase:currentPhase,atMs:performance.now()});
    const admission=/^\[Friends\] pending-admission (\d+) (inbound|outbound) (queued|waiting|admitted|expired|failed|cancelled|transport-started)\s*$/.exec(message.text());
    if(admission) pendingAdmission.push({context:name,document:documentNumber,operation:Number(admission[1]),direction:admission[2],event:admission[3],phase:currentPhase,atMs:performance.now()});
    const decision=/^\[Friends\] pending-admission-decision (\d+) (inbound|outbound) (reserved|waiting|no-window|no-locks|no-crypto|digest-failed|storage-failed|lock-failed)\s*$/.exec(message.text());
    if(decision) pendingAdmissionDecisions.push({context:name,document:documentNumber,operation:Number(decision[1]),direction:decision[2],decision:decision[3],phase:currentPhase,atMs:performance.now()});
    const version=/^\[Friends\] pending-admission-version ([12])\s*$/.exec(message.text());
    if(version) pendingAdmissionVersions.push({context:name,document:documentNumber,version:Number(version[1])});
    const ledger=/^\[Friends\] pending-admission-ledger (\d+) (inbound|outbound) (\d+) (\d+) (\d+) (\d+)\s*$/.exec(message.text());
    if(ledger) pendingAdmissionLedger.push({context:name,document:documentNumber,operation:Number(ledger[1]),
      direction:ledger[2],live:Number(ledger[3]),burst:Number(ledger[4]),future:Number(ledger[5]),delayMs:Number(ledger[6]),
      phase:currentPhase,atMs:performance.now()});
    const resource=/^\[Friends\] pending-resource (listener|inbound|outbound) (open|close)\s*$/.exec(message.text());
    if(resource) pendingResources.push({context:name,document:documentNumber,resource:resource[1],event:resource[2],phase:currentPhase,atMs:performance.now()});
    if (/^\[Friends\] point-read start\s*$/.test(message.text())) {
      friendsPointReads.push({context:name,document:documentNumber,phase:currentPhase,atMs:performance.now()});
    }
    const shared=/^\[Friends\] shared-watch (\d+) (\d+) (listener|consumer|hydration) (open|close) (\d+)\s*$/.exec(message.text());
    if(shared) sharedFriendsTrace.push({context:name,document:documentNumber,entry:Number(shared[1]),
      size:Number(shared[2]),resource:shared[3],event:shared[4],snapshot:Number(shared[5]),
      phase:currentPhase,atMs:performance.now()});
    if (message.type()==='error' || message.type()==='warning') {
      browserErrors.push({name,type:message.type(),message:message.text().slice(0,600)});
    }
  });
  pages.push({name,page});
  return page;
}
function writePendingUnsettledEvidence(accepts=()=>true, filename='pending-unsettled-evidence.json') {
    const unresolved = [...pendingRequestHandles]
      .filter(([, row]) => accepts(row) && row.httpStatus === null && !row.transportFailure)
      .map(([request, row]) => {
        const network = browserNetworkRequests.get(request);
        const sameDocument = event => (event.context ?? event.name) === row.context &&
          (event.document === row.document || event.from === row.document);
        return {
          attemptIndex: pendingAttempts.indexOf(row),
          attempt: { ...row },
          network: network ? {
            status: network.status, terminal: network.terminal, startMs: network.startMs,
            endMs: network.endMs, failureCategory: network.failureCategory,
            resourceKind: network.resourceKind, document: network.document, phase: network.phase
          } : null,
          origins: pendingOrigins.filter(sameDocument).slice(-40),
          admission: pendingAdmission.filter(sameDocument).slice(-40),
          navigations: provenanceNavigations.filter(sameDocument).slice(-20),
          nativeXhr: nativeXhrEvents.filter(sameDocument).map(event => ({
            kind: event.kind, event: event.event, atMs: event.atMs,
            document: event.document, status: event.status
          })).slice(-40),
          pageClosed: pages.find(entry => entry.name === row.context)?.page.isClosed() ?? null
        };
      });
    writeFileSync(resolve(out, filename), JSON.stringify(unresolved, null, 2));
    console.log('Pending unsettled evidence '+JSON.stringify({filename, unresolved}));
 }
async function reconcilePendingTransportEvidence(accepts=()=>true, timeoutMs=1500) {
  await Promise.allSettled([...accountingTasks]);
  const unresolved=[...pendingRequestHandles].filter(([,row])=>accepts(row)&&row.httpStatus===null&&!row.transportFailure);
  await Promise.all(unresolved.map(([request,row])=>recoverPendingAttempt(request,row,{
    onResponse: response=>{
      if(row.httpStatus===null) {
        row.responseRecoveredFromHandle=true;
        recordCallable(row.context,response);
      }
    },
    onFailure: ()=>recordCallableTransportFailure(row.context,request),
    timeoutMs,
  })));
}
async function setVerifiedOffline(page, offline) {
  // Experimental mode is restricted to the migration-only workload, which
  // contains no offline simulation. Fail closed if that scope changes.
  assert.ok(!nativeLoopbackCandidate,'Loopback candidate must not enter an offline scenario');
  const context=page.context();
  if(offline) offlineContexts.add(context);
  else offlineContexts.delete(context);
  await context.setOffline(offline);
  await page.waitForFunction(value=>navigator.onLine===!value,offline,{timeout:10_000});
}
async function login(page,user) {
  // A logout already presents the real login form. Do not replace its document
  // just to submit the next credentials; isolation must also hold in-place.
  const existingLogin=new URL(page.url()).pathname==='/login'&&await page.locator('#email').isVisible();
  if(!existingLogin) await page.goto(BASE+'/login');
  const previousDocument=mountedDocumentNumbers.get(page);
  await loginFromCurrentPage(page,user);
  if(existingLogin) assert.equal(mountedDocumentNumbers.get(page),previousDocument,'In-place login replaced document');
}
async function loginFromCurrentPage(page,user) {
  await page.locator('#email').fill(email(user));
  await page.locator('#password').fill(password);
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await page.waitForURL(url => url.pathname !== '/login', {timeout:60_000});
}
async function logout(page) {
  // Session/admission events can precede the authenticated navbar render.
  // Wait for a real actionable control, not a one-time visibility snapshot.
  // A native details menu that is already open must never be toggled shut.
  const exit = page.getByRole('button',{name:'Sair',exact:true})
    .and(page.locator('button:not(details.account-menu:not([open]) button)'))
    .filter({visible:true});
  const closedMenu = page.locator('details.account-menu:not([open]) > summary.account-menu__summary').filter({visible:true});
  const deadline = Date.now()+60_000;
  const remaining = () => {
    const ms=deadline-Date.now();
    assert.ok(ms>0,'Logout control deadline exceeded');
    return ms;
  };
  try {
    const control = exit.or(closedMenu).first();
    await control.waitFor({state:'visible',timeout:remaining()});
    if (!await exit.isVisible()) {
      await closedMenu.click({timeout:remaining()});
      // A remounted navbar can expose a closed menu again. Use the native
      // keyboard action once, only on a still-closed visible summary.
      await control.waitFor({state:'visible',timeout:remaining()});
      if (!await exit.isVisible() && await closedMenu.isVisible()) {
        await closedMenu.press('Enter',{timeout:remaining()});
      }
    }
    await exit.click({timeout:remaining()});
    await page.locator('#email').waitFor({state:'visible'});
  } catch (error) {
    // Record the state before the caller's finally closes the context. No URL,
    // identity, cookie, local-storage contents or request payload in the snapshot.
    const name=pages.find(entry=>entry.page===page)?.name??'unknown';
    const state=await page.evaluate(()=>{
      const summary=document.querySelector('.account-menu__summary');
      const details=summary?.closest('details');
      const visible=element=>!!element?.getClientRects().length &&
        getComputedStyle(element).visibility==='visible' &&
        (!element.matches('button') || !element.closest('details:not([open])'));
      const buttons=[...document.querySelectorAll('button')];
      return {
        loginVisible:visible(document.querySelector('#email')),
        accountMenuPresent:!!summary,
        accountMenuVisible:visible(summary),
        accountMenuOpen:details?.open??null,
        signOutPresent:buttons.some(button=>button.textContent.trim()==='Sair'),
        signOutVisible:buttons.some(button=>button.textContent.trim()==='Sair'&&visible(button)),
        signOutPending:buttons.some(button=>button.textContent.trim()==='Encerrando sessão…'),
        online:navigator.onLine,
        documentReadyState:document.readyState
      };
    }).catch(()=>({snapshotUnavailable:true}));
    writeFileSync(resolve(out,name+'-logout-failure.json'),JSON.stringify(state,null,2));
    await page.screenshot({path:resolve(out,name+'-logout-failure.png'),timeout:5000}).catch(()=>{});
    throw error;
  }
}
// Use real Angular links for incidental authenticated screen entry. The explicit
// deep-link, hard-reload, concurrent-tab and history-reentry scenarios below
// remain document navigations; never bypass a real link with goto on failure.
async function enterMountedRoute(page,link,path) {
  const before=mountedDocumentNumbers.get(page);
  assert.ok(Number.isInteger(before)&&before>0,'Mounted document required: '+path);
  await link.click();
  await page.waitForURL(url=>url.pathname===path);
  assert.equal(mountedDocumentNumbers.get(page),before,'Incidental route replaced document: '+path);
}
async function enterNotifications(page) {
  await enterMountedRoute(page,page.locator('app-user-activity-hub a[href="/notificacoes"]'),'/notificacoes');
  await page.getByRole('heading',{name:'Notificações',exact:true}).waitFor({state:'visible'});
}
async function enterFriendsList(page) {
  if(new URL(page.url()).pathname!=='/dashboard/principal')
    await enterMountedRoute(page,page.locator('#app-sidebar').getByRole('link',{name:'Ir para Hoje',exact:true}),'/dashboard/principal');
  await enterMountedRoute(page,page.getByRole('link',{name:'Ver todas as conexões',exact:true}),'/dashboard/friends/list');
  await page.locator('app-friend-list-page').waitFor({state:'visible'});
}
const composer = page => page.locator('.chat-shell__composer-main textarea');
const send = page => page.getByRole('button',{name:'Enviar',exact:true});
const message = (page, text) => page.locator('app-chat-message').getByText(text,{exact:true});
async function ready(page) {
  await composer(page).waitFor({state:'visible'});
  await until('composer writable', () => composer(page).getAttribute('aria-readonly'), value=>value==='false');
}
async function openChat(page, chatId) {
  await page.goto(BASE+'/chat?openChatId='+encodeURIComponent(chatId));
  await ready(page);
}
async function screenshot(page,name) {
  await page.screenshot({path:resolve(out,name+'.png')});
}
const threadIds = page => page.locator('app-chat-message[data-chat-message-id]')
  .evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-chat-message-id')));
async function expectThread(page, expected, label) {
  await until(label,()=>threadIds(page),ids=>ids.length===expected.length &&
    ids.every((value,index)=>value===expected[index]));
  assert.deepEqual(await threadIds(page),expected,label);
  assert.equal(new Set(expected).size,expected.length,'Fixture IDs unique');
}
async function canonicalIds(chatId) {
  const snap = await db.collection('chats/'+chatId+'/messages')
    .orderBy('timestamp','asc').orderBy('__name__','asc').get();
  return snap.docs.map(doc=>doc.id);
}
async function seedHistory(chatId, prefix, count, baseMs, sender, recipient) {
  // Admin fixture ONLY: synthetic pre-read rows isolate history pagination from
  // sending quota, receipt throughput and notification production.
  const ref = db.collection('chats/'+chatId+'/messages');
  const batch = db.batch();
  const ids = [];
  for(let i=0;i<count;i++) {
    const key = prefix+'-'+String(i).padStart(3,'0');
    const timestamp = new Date(baseMs+Math.floor(i/4)*1000);
    batch.create(ref.doc(key),{messageId:key,content:'Browser history '+id+' '+key,
      senderId:sender,senderUid:sender,recipientUid:recipient,nickname:'Browser Pessoa E',
      timestamp,createdAt:timestamp,status:'read',messageType:'text',clientRequestId:key});
    ids.push(key);
  }
  await batch.commit();
  return ids;
}
const older = page=>page.getByRole('button',{name:'Carregar mensagens anteriores',exact:true});
const gap = page=>page.getByRole('button',{name:'Recuperar mensagens pendentes',exact:true});
async function loadHistoryPage(page, control, label) {
  await control.waitFor({state:'visible'});
  const before = (await threadIds(page)).length;
  const start = performance.now();
  await control.click();
  await until(label,()=>threadIds(page),ids=>ids.length>before);
  const ms = elapsed(start);
  withinBudget(label,ms);
  return ms;
}
// D.2: separate principals preserve the original workload and real quotas.
// Passive observers exclude optimistic local actions from the DOM proof.
async function certifyFriendshipPair(label,keys,actions) {
  const [sender,receiver]=keys.map(uid);
  for(const user of [sender,receiver]) {
    await adminAuth.createUser({uid:user,email:email(user),password,emailVerified:true});
    await until('reactive registration seed',()=>db.doc('users/'+user).get(),s=>s.exists);
  }
  await seedPublicMediaCompliance(db,[sender,receiver]);
  for(const [user,nickname] of [[sender,'Browser Reactive Sender '+label],[receiver,'Browser Reactive Receiver '+label]]) {
    const profile={uid:user,nickname,nicknameNormalized:nickname.toLowerCase(),gender:'mulher',
      identityCode:'mulher',identityCatalogVersion:1,orientation:'bissexual',role:'free',
      municipio:'Rio de Janeiro',estado:'RJ',createdAt:new Date(),updatedAt:new Date()};
    await db.doc('users/'+user).set({...profile,emailVerified:true,loginAllowed:true,accountLocked:false},{merge:true});
    await db.doc('public_profiles/'+user).set(profile);
    await db.doc('preferences/'+user).set({notificationPreferences:{connections:false}},{merge:true});
  }
  const senderName=label+'-sender',receiverName=label+'-receiver';
  const s=await newPage(senderName),t=await newPage(receiverName);
  const requestId=sender+'_'+receiver;
  const outbound=s.locator('.request-card--outbound[aria-labelledby="request-outbound-'+requestId+'"]');
  const inbound=t.locator('.request-card--inbound[aria-labelledby="request-inbound-'+requestId+'"]');
  const reads=(context,direction)=>pendingReadTrace.filter(row=>row.context===context&&row.direction===direction&&row.status===200&&row.startMs!==null);
  const notifyRef=db.doc('notifications/friend_request_received_'+requestId);
  try {
    currentPhase=label+': mount';
    await Promise.all([login(s,sender),login(t,receiver)]);
    await Promise.all([s.goto(BASE+'/friends/requests'),t.goto(BASE+'/friends/requests')]);
    const mountedDocuments=[
      {context:senderName,document:mountedDocumentNumbers.get(s)},
      {context:receiverName,document:mountedDocumentNumbers.get(t)},
    ];
    assert.ok(mountedDocuments.every(row=>Number.isInteger(row.document)&&row.document>0),'Mounted requests document must be observed');
    await s.getByRole('tab',{name:/Enviadas/}).click();
    await t.getByRole('tab',{name:/Recebidas/}).waitFor({state:'visible'});
    for(const page of [s,t]) await page.evaluate(()=>{window.__chatFriendshipCertificationDocument=true;});
    // The login document may already have completed reads. Wait for BOTH
    // directions in the mounted requests document before interrupting transport.
    await until(label+' initial canonical reads in mounted documents',()=>
      mountedDocumentReadsComplete(pendingAttempts,mountedDocuments),Boolean);
    assert.equal(mountedDocumentNumbers.get(s),mountedDocuments[0].document,'Sender document replaced during bootstrap');
    assert.equal(mountedDocumentNumbers.get(t),mountedDocuments[1].document,'Receiver document replaced during bootstrap');
    await s.getByText('Nenhuma solicitação enviada',{exact:true}).waitFor({state:'visible'});
    await t.getByText('Nenhuma solicitação recebida',{exact:true}).waitFor({state:'visible'});
    for(const action of actions) {
      const sending=action==='send'||action==='offline-send',offline=action==='offline-send';
      await signInWithEmailAndPassword(auth,email(sending||action==='cancel'?sender:receiver),password);
      const prevS=reads(senderName,'outbound').at(-1),prevT=reads(receiverName,'inbound').at(-1);
      currentPhase=label+': '+action;
      if(offline) await setVerifiedOffline(t,true);
      const start=performance.now();
      try {
        const endpoint=sending?'sendFriendRequest':action==='cancel'?'cancelFriendRequest':action==='decline'?'declineFriendRequest':'acceptFriendRequest';
        const result=(await httpsCallable(functions,endpoint)(sending?{targetUid:receiver}:{requestId})).data;
        assert.equal(result.requestId,requestId);
        assert.equal(result.status,sending?'pending':action==='cancel'?'canceled':action==='decline'?'declined':'accepted');
        if(sending) assert.equal((await notifyRef.get()).exists,false,'Connection notifications disabled');
        const state=sending?'visible':'hidden';
        // Online assertion precedes the existing 60s periodic deadline.
        await outbound.waitFor({state,timeout:20_000});
        const senderMs=elapsed(start);
        assert.ok(performance.now()-prevS.startMs<60_000,'Sender converged before prior polling deadline');
        let reconnectStart=null;
        if(offline) {
          assert.equal(await t.evaluate(()=>navigator.onLine),false,'Receiver must remain offline before observation');
          assert.equal(await inbound.count(),0,'Offline observer received new request');
          reconnectStart=performance.now();
          await setVerifiedOffline(t,false);
        }
        await inbound.waitFor({state,timeout:offline?60_000:20_000});
        const receiverMs=elapsed(reconnectStart??start);
        if(!offline) assert.ok(performance.now()-prevT.startMs<60_000,'Receiver converged before prior polling deadline');
        assert.ok(reads(senderName,'outbound').some(row=>row.startMs>=start),'Sender performed fresh canonical read');
        assert.ok(reads(receiverName,'inbound').some(row=>row.startMs>=start),'Receiver performed fresh canonical read');
        for(const page of [s,t]) {
          assert.equal(await page.evaluate(()=>window.__chatFriendshipCertificationDocument),true,'No document reload');
          assert.equal(new URL(page.url()).pathname,'/friends/requests');
        }
        friendshipSamples.push({scenario:label,action,senderMs,receiverMs,reconnect:offline});
      } finally { if(offline) await setVerifiedOffline(t,false); }
    }
    pass('mounted independent friendship observers '+label);
  } catch(error) {
    await Promise.allSettled([screenshot(s,label+'-sender-failure'),screenshot(t,label+'-receiver-failure')]);
    throw error;
  } finally {
    // Resolve original request evidence while the complementary contexts are alive.
    try { await reconcilePendingTransportEvidence(row=>row.context===senderName||row.context===receiverName); }
    finally { await Promise.all([s.context().close(),t.context().close()]); }
  }
}

// A1.1: exercise the actual visited-profile action, independently of the
// existing SDK-triggered Chat revocation and original performance workload.
async function certifyProfileBlockFromUi() {
  let transportSettled=false;
  const context='profile-block-ui';
  const viewer=uid('profile-block-owner'), peer=uid('profile-block-peer');
  const peerName='Browser UI Block Peer '+id;
  const ownerName='Browser UI Block Owner '+id;
  const recipientContext=context+'-recipient';
  currentPhase=context+': seed';
  for(const user of [viewer,peer]) {
    await adminAuth.createUser({uid:user,email:email(user),password,emailVerified:true});
    await until('UI block registration seed',()=>db.doc('users/'+user).get(),snap=>snap.exists);
  }
  await seedPublicMediaCompliance(db,[viewer,peer]);
  for(const [user,nickname] of [[viewer,ownerName],[peer,peerName]]) {
    const profile={uid:user,nickname,nicknameNormalized:nickname.toLowerCase(),gender:'mulher',
      identityCode:'mulher',identityCatalogVersion:1,orientation:'bissexual',role:'free',
      municipio:'Rio de Janeiro',estado:'RJ',createdAt:new Date(),updatedAt:new Date()};
    await db.doc('users/'+user).set({...profile,emailVerified:true,loginAllowed:true,accountLocked:false},{merge:true});
    await db.doc('public_profiles/'+user).set(profile);
  }
  const blockRef=db.doc('users/'+viewer+'/blocks/'+peer);
  const reverseRef=db.doc('users/'+peer+'/blocks/'+viewer);
  const page=await newPage(context,{width:390,height:844});
  const isBlockRequest=request=>{
    const url=new URL(request.url());
    return url.hostname==='127.0.0.1'&&url.port==='15001'&&
      url.pathname.split('/').at(-1)==='blockUser'&&request.method()==='POST';
  };
  let recipient;
  let blockRequests=0;
  page.on('request',request=>{if(isBlockRequest(request)) blockRequests++;});
  const dialog=page.getByRole('dialog',{name:'Bloquear perfil?',exact:true});
  const openConfirmation=async()=>{
    await page.getByRole('button',{name:'Mais ações para este perfil',exact:true}).click();
    await page.getByRole('menuitem',{name:'Bloquear perfil',exact:true}).click();
    await dialog.waitFor({state:'visible'});
  };
  try {
    currentPhase=context+': open profile';
    await login(page,viewer);
    // Explicit deep link is the access boundary under test, not incidental navigation.
    await page.goto(BASE+'/perfil/'+peer);
    await page.getByRole('heading',{name:peerName,exact:true}).waitFor({state:'visible'});
    const document=mountedDocumentNumbers.get(page);
    assert.ok(Number.isInteger(document)&&document>0,'Mounted profile document required');
    // This scenario certifies UI confirmation and canonical block revocation,
    // not interruption of bootstrap reads. Establish an actual profile-document
    // baseline before the mutation, while keeping deep-link cancellation strict.
    // A missing terminal event must fail here, never be inferred from closure.
    const profileReads=row=>row.context===context&&row.document===document&&row.route==='perfil';
    await until(context+' mounted profile canonical read baseline',async()=>{
      await reconcilePendingTransportEvidence(profileReads,1000);
      return pendingAttempts.filter(profileReads);
    },rows=>['inbound','outbound'].every(direction=>rows.some(row=>row.direction===direction&&row.httpStatus===200))&&
      summarizePendingAttempts(rows).unsettled===0&&summarizePendingAttempts(rows).httpFailures===0,15_000);
    assert.equal(mountedDocumentNumbers.get(page),document,'Profile document replaced during bootstrap');
    assert.equal((await blockRef.get()).exists,false,'Initial block must not exist');
    // Independent authenticated recipient: establish that the exact profile
    // was accessible before the mutation, without reading another user's blocks.
    currentPhase=context+': recipient baseline';
    recipient=await newPage(recipientContext,{width:1440,height:1000});
    const ownerPath='/perfil/'+viewer;
    await recipient.goto(BASE+'/login?redirectTo='+encodeURIComponent(ownerPath));
    await loginFromCurrentPage(recipient,peer);
    await recipient.waitForURL(url=>url.pathname===ownerPath);
    await recipient.getByRole('heading',{name:ownerName,exact:true}).waitFor({state:'visible'});
    const recipientDocument=mountedDocumentNumbers.get(recipient);
    assert.ok(Number.isInteger(recipientDocument)&&recipientDocument>0,'Recipient profile document required');
    const recipientReads=row=>row.context===recipientContext&&row.document===recipientDocument;
    await until(context+' recipient canonical read baseline',async()=>{
      await reconcilePendingTransportEvidence(recipientReads,1000);
      return pendingAttempts.filter(recipientReads);
    },rows=>['inbound','outbound'].every(direction=>rows.some(row=>row.direction===direction&&row.httpStatus===200))&&
      summarizePendingAttempts(rows).unsettled===0&&summarizePendingAttempts(rows).httpFailures===0,15_000);
    currentPhase=context+': cancel';
    await openConfirmation();
    await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();
    await dialog.waitFor({state:'hidden'});
    assert.equal(blockRequests,0,'Cancelled dialog must not call blockUser');
    assert.equal((await blockRef.get()).exists,false,'Cancelled dialog must not persist a block');
    await page.getByRole('heading',{name:peerName,exact:true}).waitFor({state:'visible'});
    currentPhase=context+': confirm';
    await openConfirmation();
    const [response]=await Promise.all([
      page.waitForResponse(value=>isBlockRequest(value.request())),
      dialog.getByRole('button',{name:'Bloquear perfil',exact:true}).click(),
    ]);
    assert.equal(response.status(),200,'Confirmed block must succeed through real callable');
    await until('canonical owner block committed',()=>blockRef.get(),snap=>snap.exists);
    await page.getByText('Perfil indisponível',{exact:true}).waitFor({state:'visible',timeout:60_000});
    assert.equal(await page.locator('#profile-heading').count(),0,'Revoked profile identity must disappear');
    assert.equal((await reverseRef.get()).exists,false,'Owner action must not write reverse block');
    assert.equal(blockRequests,1,'Exactly one block mutation after explicit confirmation');
    assert.equal(mountedDocumentNumbers.get(page),document,'Block must revoke profile without document reload');
    await screenshot(page,context+'-revoked');
    pass('visited profile UI cancellation and confirmed block revoke profile without reload');
    // Explicit new access, not a claim of immediate received-block convergence.
    currentPhase=context+': recipient direct reentry';
    await recipient.goto(BASE+ownerPath);
    await recipient.waitForURL(url=>url.pathname===ownerPath);
    await recipient.getByText('Perfil indisponível',{exact:true}).waitFor({state:'visible',timeout:60_000});
    assert.equal(await recipient.locator('#profile-heading').count(),0,'Received block must hide profile identity');
    assert.equal(await recipient.getByRole('heading',{name:ownerName,exact:true}).count(),0,'Received block must not disclose owner nickname');
    assert.equal(await recipient.getByRole('button',{name:'Mais ações para este perfil',exact:true}).count(),0,'Received block must revoke profile actions');
    assert.notEqual(mountedDocumentNumbers.get(recipient),recipientDocument,'Recipient must exercise a new document access');
    assert.equal((await reverseRef.get()).exists,false,'Received denial must not create a reciprocal block');
    await screenshot(recipient,recipientContext+'-revoked');
    await reconcilePendingTransportEvidence(row=>row.context===recipientContext,15_000);
    pass('received block denies direct profile reentry in an independent authenticated session');
    // The reverse block is a defensive authenticated SDK action: the received
    // denial deliberately hides the visited-profile action menu.
    currentPhase=context+': reciprocal block';
    const friendRefs=[db.doc('users/'+viewer+'/friends/'+peer),db.doc('users/'+peer+'/friends/'+viewer)];
    const assertNoFriendship=async()=>{
      const edges=await Promise.all(friendRefs.map(ref=>ref.get()));
      assert.ok(edges.every(edge=>!edge.exists),'Unblock must not create a friendship for unrelated users');
    };
    await assertNoFriendship();
    await signInWithEmailAndPassword(auth,email(peer),password);
    const reverse=(await httpsCallable(functions,'blockUser')({targetUid:viewer})).data;
    assert.equal(reverse.status,'blocked');
    assert.equal(reverse.changed,true);
    const assertAccess=async(leftBlocked,rightBlocked,mediaAvailable)=>{
      const refs=[blockRef,reverseRef,
        db.doc('public_media_access/'+viewer+'/owners/'+peer),
        db.doc('public_media_access/'+peer+'/owners/'+viewer),
        db.doc('direct_chat_access/'+viewer+'/peers/'+peer),
        db.doc('direct_chat_access/'+peer+'/peers/'+viewer)];
      const states=await Promise.all(refs.map(ref=>ref.get()));
      assert.deepEqual(states.slice(0,2).map(state=>state.data()?.isBlocked),[leftBlocked,rightBlocked]);
      assert.deepEqual(states.slice(2,4).map(state=>state.data()?.available),[mediaAvailable,mediaAvailable]);
      assert.deepEqual(states.slice(4).map(state=>state.data()?.available),[false,false],
        'Without friendship, unblocking must not grant direct chat');
      await assertNoFriendship();
    };
    await assertAccess(true,true,false);
    const unblockFromList=async(browserPage,targetUid)=>{
      await enterMountedRoute(browserPage,browserPage.getByRole('link',{name:'Abrir a lista dos meus perfis bloqueados',exact:true}),'/friends/blocked');
      const item=browserPage.locator('.friend-blocked__item').filter({
        has:browserPage.getByText('Identificador final: '+targetUid.slice(-8),{exact:true})
      });
      const action=item.getByRole('button',{name:/^Desbloquear perfil /});
      await action.waitFor({state:'visible'});
      const before=mountedDocumentNumbers.get(browserPage);
      await action.click();
      const confirmation=browserPage.getByRole('dialog',{name:'Desbloquear perfil?',exact:true});
      await confirmation.waitFor({state:'visible'});
      const [result]=await Promise.all([
        browserPage.waitForResponse(value=>{
          const req=value.request(),url=new URL(req.url());
          return url.hostname==='127.0.0.1'&&url.port==='15001'&&
            url.pathname.split('/').at(-1)==='unblockUser'&&req.method()==='POST';
        }),
        confirmation.getByRole('button',{name:'Desbloquear',exact:true}).click(),
      ]);
      assert.equal(result.status(),200,'Real unblock callable failed');
      const payload=(await result.json()).result;
      assert.equal(payload?.targetUid,targetUid);
      assert.equal(payload?.status,'unblocked');
      assert.equal(payload?.changed,true);
      await browserPage.getByText('Nenhum perfil bloqueado',{exact:true}).waitFor({state:'visible'});
      assert.equal(await item.count(),0,'Own block remained in reactive list');
      assert.equal(mountedDocumentNumbers.get(browserPage),before,'Unblock must update list without reload');
    };
    const settleProfileTransport=async(browserPage,contextName)=>{
      const documentNumber=mountedDocumentNumbers.get(browserPage);
      const accepts=row=>row.context===contextName&&row.document===documentNumber;
      await until(contextName+' profile document transport',async()=>{
        await reconcilePendingTransportEvidence(accepts,1000);
        return pendingAttempts.filter(accepts);
      },rows=>['inbound','outbound'].every(direction=>rows.some(row=>row.direction===direction&&row.httpStatus===200))&&
        summarizePendingAttempts(rows).unsettled===0&&summarizePendingAttempts(rows).httpFailures===0,85_000);
    };
    currentPhase=context+': unilateral unblock';
    await unblockFromList(page,peer);
    await assertAccess(false,true,false);
    await reconcilePendingTransportEvidence(row=>row.context===context,15_000);
    await page.goto(BASE+'/perfil/'+peer);
    await page.waitForURL(url=>url.pathname==='/perfil/'+peer);
    await page.getByText('Perfil indisponível',{exact:true}).waitFor({state:'visible'});
    assert.equal(await page.locator('#profile-heading').count(),0,'Reverse block must prevent unilateral restoration');
    assert.equal(await page.getByRole('button',{name:'Mais ações para este perfil',exact:true}).count(),0);
    await settleProfileTransport(page,context);
    pass('unilateral UI unblock preserves reverse block and bilateral access denial');

    currentPhase=context+': bilateral restoration';
    await unblockFromList(recipient,viewer);
    await assertAccess(false,false,true);
    await reconcilePendingTransportEvidence(row=>row.context===recipientContext,15_000);
    await Promise.all([page.goto(BASE+'/perfil/'+peer),recipient.goto(BASE+ownerPath)]);
    await Promise.all([
      page.getByRole('heading',{name:peerName,exact:true}).waitFor({state:'visible'}),
      recipient.getByRole('heading',{name:ownerName,exact:true}).waitFor({state:'visible'}),
    ]);
    await Promise.all([settleProfileTransport(page,context),settleProfileTransport(recipient,recipientContext)]);
    assert.equal(await page.getByRole('button',{name:'Conversar com '+peerName,exact:true}).count(),0);
    assert.equal(await recipient.getByRole('button',{name:'Conversar com '+ownerName,exact:true}).count(),0);
    await assertAccess(false,false,true);
    // SCORING-R1.4.15.2.33: a late read may start during the final access
    // assertion, after both mounted-document checks passed (Edge run
    // 50678841709: unsettled=1, final artifact 18/18 HTTP 200). Reconcile
    // both contexts together before the aggregate assertions, without
    // discarding any attempts or relaxing the error/rate-limit gates.
    const restoredContexts=row=>row.context===context||row.context===recipientContext;
    const restoredAccounting=await settlePendingAttemptAccounting({
      readAttempts:()=>pendingAttempts.filter(restoredContexts),
      reconcile:()=>reconcilePendingTransportEvidence(restoredContexts,1000),
      // Edge job 160762605975 recorded a new attempt after PASS. Require
      // one second of stable accounting within the existing deadline.
      until,label:'bilateral profile transport accounting',timeoutMs:85_000,quietMs:1000,
    }).catch(error=>{
      // Capture before the finally block closes the affected contexts.
      try {
        writePendingUnsettledEvidence(restoredContexts,'pending-bilateral-unsettled-evidence.json');
      } catch (diagnosticError) {
        console.warn('Bilateral transport diagnostic failed', String(diagnosticError));
      }
      throw error;
    });
    assert.equal(restoredAccounting.rateLimited,0);
    assert.equal(restoredAccounting.httpFailures,0);
    assert.equal(restoredAccounting.unsettled,0);
    transportSettled=true;
    pass('bilateral UI unblock restores eligible profiles without creating friendship or chat permission');
  } finally {
    try { if (!transportSettled) await reconcilePendingTransportEvidence(row=>row.context===context||row.context===recipientContext); }
    finally {
      await Promise.all([page.context().close(),...(recipient?[recipient.context().close()]:[])]);
    }
  }
}

// Real authenticated authoring of a harmless synthetic asset in the isolated
// demo topology. Keep the viewer's browser session independent of the author.
async function publishVisitedProfilePhoto(ownerUid) {
  const photoId='timeline-photo-'+id;
  const storagePath='users/'+ownerUid+'/uploads/images/'+photoId+'.png';
  const bytes=new Uint8Array(Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'));
  const author=initializeApp({projectId:PROJECT,apiKey:'fake-api-key',
    authDomain:PROJECT+'.firebaseapp.com',storageBucket:PROJECT+'.appspot.com'},'timeline-author-'+id);
  try{
    const authorAuth=getAuth(author), authorFunctions=getFunctions(author,'us-central1'), storage=getStorage(author);
    connectAuthEmulator(authorAuth,'http://127.0.0.1:19099',{disableWarnings:true});
    connectFunctionsEmulator(authorFunctions,'127.0.0.1',15001);
    connectStorageEmulator(storage,'127.0.0.1',19199);
    const credential=await signInWithEmailAndPassword(authorAuth,email(ownerUid),password);
    assert.equal(credential.user.uid,ownerUid);
    await credential.user.getIdToken(true);
    const reservation=await httpsCallable(authorFunctions,'reservePhotoUpload')({
      ownerUid,storagePath,sizeBytes:bytes.byteLength,contentType:'image/png',
    });
    const reservationId=String(reservation.data?.reservationId??'');
    assert.ok(reservationId,'Photo upload reservation missing');
    await uploadBytes(ref(storage,storagePath),bytes,{
      contentType:'image/png',cacheControl:'private, max-age=0, no-store',
      customMetadata:{mediaPhotoReservationId:reservationId},
    });
    await httpsCallable(authorFunctions,'registerPrivatePhotoUpload')({
      ownerUid,photoId,reservationId,fileName:photoId+'.png',mode:'create',
    });
    const result=await httpsCallable(authorFunctions,'publishPhoto')({
      ownerUid,photoId,visibility:'PUBLIC',isCover:false,orderIndex:0,
      commentsEnabled:true,commentsPolicy:'EVERYONE',reactionsEnabled:true,
    });
    assert.equal(result.data?.photoId,photoId);
    assert.equal(result.data?.moderationStatus,'APPROVED');
    const publication=await db.doc('users/'+ownerUid+'/photo_publications/'+photoId).get();
    assert.equal(publication.get('isPublished'),true);
    return photoId;
  }finally{await deleteApp(author);}
}

// Diagnostic only. No interception, script injection or extra network reads.
async function observeDiscoveryModules(page, context, phase, evidence) {
  const session = await page.context().newCDPSession(page);
  const allowed = new Set(globSync('src/app/**/*.ts').map(path => path.replaceAll('\\', '/')));
  if (!evidence.length && context.endsWith('observer-a')) {
    const callers = [...allowed].filter(path => !path.endsWith('.spec.ts') &&
      /\.(getPublicUserById|getProfilesByUids|readByUids|getPublicUsersByIds)\$\s*\(/.test(readFileSync(path,'utf8')));
    writeFileSync(resolve(out,'discovery-callers.json'),JSON.stringify(callers));
  }
  const indexes = new Map(), pending = [];
  await session.send('Debugger.enable');
  await session.send('Debugger.setAsyncCallStackDepth', {maxDepth: 24});
  await session.send('Network.enable');
  session.on('Network.requestWillBeSent', ({ request, initiator }) => {
    if (request.method !== 'POST' || !request.url.endsWith('/getPublicProfilesPage')) return;
    const entry = {context, phase: phase(), modules: []};
    evidence.push(entry);
    const frames = [];
    for (let stack = initiator.stack; stack; stack = stack.parent) {
      frames.push(...stack.callFrames.filter(frame => frame.url.startsWith(BASE + '/')));
    }
    pending.push(Promise.all(frames.map(async ({scriptId, lineNumber}) => {
      if (!indexes.has(scriptId)) {
        indexes.set(scriptId, session.send('Debugger.getScriptSource', {scriptId})
          .then(({scriptSource}) => discoveryModuleIndex(scriptSource, allowed))
          .catch(() => () => null));
      }
      return (await indexes.get(scriptId))(lineNumber);
    })).then(paths => { entry.modules = [...new Set(paths.filter(Boolean))]; }));
  });
  return async () => {
    await Promise.all(pending);
    await session.detach();
  };
}

async function certifyDiscoveryBlockAcrossTabs() {
  const label='discovery-block-cross-tabs';
  const viewer=uid(label+'-owner'), target=uid(label+'-target'), control=uid(label+'-control');
  const names=new Map([[viewer,'Discovery Owner '+id],[target,'TimelineTarget'+id],[control,'Discovery Control '+id]]);
  currentPhase=label+': seed';
  for(const user of [viewer,target,control]){
    await adminAuth.createUser({uid:user,email:email(user),password,emailVerified:true});
    await until('Discovery block registration seed',()=>db.doc('users/'+user).get(),snap=>snap.exists);
  }
  await seedPublicMediaCompliance(db,[viewer,target,control]);
  for(const user of [viewer,target,control]){
    const nickname=names.get(user);
    const profile={uid:user,nickname,nicknameNormalized:nickname.toLowerCase(),gender:'mulher',
      identityCode:'mulher',identityCatalogVersion:1,orientation:'bissexual',role:'free',
      municipio:'Rio de Janeiro',estado:'RJ',createdAt:new Date(),updatedAt:new Date()};
    await db.doc('users/'+user).set({...profile,emailVerified:true,loginAllowed:true,accountLocked:false},{merge:true});
    await db.doc('public_profiles/'+user).set(profile);
  }
  const blockRef=db.doc('users/'+viewer+'/blocks/'+target);
  const reverseRef=db.doc('users/'+target+'/blocks/'+viewer);
  const contexts=[label+'-observer-a',label+'-observer-b',label+'-actor'];
  const tabs=[];
  const endpoint=(request,name)=>{
    const url=new URL(request.url());
    return url.hostname==='127.0.0.1'&&url.port==='15001'&&url.pathname.split('/').at(-1)===name&&request.method()==='POST';
  };
  let blockRequests=0,rateLimited=0;
  const quotaEvidence=[];
  const quotaAttempts=new Map();
  const quotaClockStart=performance.now();
  // Diagnostic estimate only; the backend remains authoritative.
  const traces=[],stopTracing=[];
  const batchLabel=discoveryBatchLabeler();
  const profileQuotaShape=request=>{
    try{
      const data=request.postDataJSON()?.data??{};
      const uidCount=Array.isArray(data.uids)
        ? Math.min(50,new Set(data.uids.filter(uid=>typeof uid==='string').map(uid=>uid.trim()).filter(Boolean)).size):0;
      const parsed=Number(data.pageSize);
      const pageSize=Math.min(120,Math.max(1,Number.isFinite(parsed)?Math.trunc(parsed):24));
      const uidRecommendation=data.mode!==undefined&&data.uids!==undefined;
      const byUids=uidCount>0||uidRecommendation;
      return {
        modality:byUids?(uidRecommendation?'uid-recommendation':'uid-hydration'):
          data.nearby?'nearby':data.filters?.nicknamePrefix?'nickname-search':
          data.cursor?'pagination':data.filters?'filtered-list':'list',
        batch:byUids&&!uidRecommendation?batchLabel(data.uids):null,
        uidCount,pageSize:byUids?null:pageSize,
        estimatedCost:byUids?Math.max(1,Math.ceil(uidCount/25)):Math.ceil(pageSize/24)
      };
    }catch{return {modality:'unknown',estimatedCost:null};}
  };
  // Permanent regression contract (SCORING-R1.4.15.2.18): each observer
  // returning to Discovery with active blocks admits exactly one canonical
  // first-page transport. Observe only Playwright network events, without
  // Angular debug APIs, monkey patches, extra requests or raw profile logs.
  const returnReads=new Map();
  const isDiscoveryFirstPage=request=>{
    if(!endpoint(request,'getPublicProfilesPage'))return false;
    try{
      const data=request.postDataJSON()?.data;
      return data?.mode==='all'&&data.pageSize===24&&data.cursor==null
        &&data.suggestByIntimateInterests===true&&!data.uids?.length
        &&data.filters==null&&data.nearby==null;
    }catch{return false;}
  };
  const returnReadEvidence=()=>[...returnReads.values()].map((reads,observer)=>({
    observer,started:reads.size,http200:[...reads.values()].filter(status=>status===200).length,
    otherHttp:[...reads.values()].filter(status=>status!==null&&status!==200).length,
    withoutResponse:[...reads.values()].filter(status=>status===null).length,
  }));
  const timelineEndpoints=['getAuthorizedPhotoOwnerPage','getPublicMediaDiscovery','getPublicPhotoAccessUrls'];
  const card=(page,user)=>page.locator('app-public-profiles-list').getByRole('link',{name:'Ver perfil adulto de '+names.get(user),exact:true});
  const pageResponse=(page,expectedTarget)=>page.waitForResponse(async response=>{
    const request=response.request();
    if(!isDiscoveryFirstPage(request)||response.status()!==200)return false;
    const items=(await response.json())?.result?.items;
    if(!Array.isArray(items))return false;
    const uids=new Set(items.map(item=>item.uid));
    return uids.has(control)&&uids.has(target)===expectedTarget;
  },{timeout:60_000});
  try{
    for(const context of contexts){
      const page=await newPage(context,{width:1440,height:1000});
      tabs.push(page);
      if(browserEngine==='chromium' && !browserChannel && !cssCandidate){
        stopTracing.push(await observeDiscoveryModules(page,context,()=>currentPhase,traces));
      }
      page.on('request',request=>{
        if(endpoint(request,'blockUser'))blockRequests++;
        const operation=['getPublicProfilesPage',...timelineEndpoints].find(name=>endpoint(request,name));
        if(operation)quotaAttempts.set(request,{operation,context,phase:currentPhase,document:mountedDocumentNumbers.get(page),firstPage:isDiscoveryFirstPage(request),status:null,startedMs:Math.round(performance.now()-quotaClockStart),settledMs:null,failed:false,...(operation==='getPublicProfilesPage'?profileQuotaShape(request):{})});
        const reads=returnReads.get(page);
        if(reads&&isDiscoveryFirstPage(request))reads.set(request,null);
      });
      page.on('response',response=>{
        const request=response.request(),reads=returnReads.get(page);
        if(reads?.has(request))reads.set(request,response.status());
        const attempt=quotaAttempts.get(request);
        if(attempt){attempt.status=response.status();attempt.settledMs=Math.round(performance.now()-quotaClockStart);}
        if(response.status()===429&&['getPublicProfilesPage',...timelineEndpoints].some(name=>endpoint(request,name))){
          rateLimited++;
          const evidence={operation:new URL(request.url()).pathname.split('/').at(-1),context,phase:currentPhase,document:mountedDocumentNumbers.get(page),attempt:attempt??null};
          quotaEvidence.push(evidence);
          console.log('Discovery quota rejection '+JSON.stringify(evidence));
        }
      });
      page.on('requestfailed',request=>{
        const attempt=quotaAttempts.get(request);
        if(attempt){attempt.failed=true;attempt.settledMs=Math.round(performance.now()-quotaClockStart);}
      });
      // Use the real post-auth redirect, not a second document navigation
      // immediately after login. Independent contexts still share the backend
      // quota by UID, but each has its own browser admission ledger.
      const destination='/dashboard/explorar';
      await page.goto(BASE+'/login?redirectTo='+encodeURIComponent(destination));
    }
    const observers=tabs.slice(0,2),actor=tabs[2];
    const loginDocuments=tabs.map(page=>mountedDocumentNumbers.get(page));
    currentPhase=label+': baseline';
    await Promise.all(observers.map(page=>Promise.all([
      pageResponse(page,true),
      loginFromCurrentPage(page,viewer),
    ])));
    for(let i=0;i<observers.length;i++){
      assert.equal(new URL(observers[i].url()).pathname,'/dashboard/explorar','Post-login Discovery redirect failed');
      assert.equal(mountedDocumentNumbers.get(observers[i]),loginDocuments[i],'Discovery login replaced the document');
    }
    await Promise.all(observers.map(async page=>{
      await card(page,target).waitFor({state:'visible'});
      await card(page,control).waitFor({state:'visible'});
      await page.evaluate(({targetUid,marker})=>{
        const selector='#uc-title-'+targetUid;
        const state={marker,removed:false,reappearances:0};
        window.__discoveryBlockCertification=state;
        new MutationObserver(()=>{
          const present=!!document.querySelector(selector);
          if(!present)state.removed=true;
          else if(state.removed)state.reappearances++;
        }).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['id']});
      },{targetUid:target,marker:label});
    }));
    const documents=observers.map(page=>mountedDocumentNumbers.get(page));
    assert.ok(documents.every(value=>Number.isInteger(value)&&value>0),'Missing mounted Discovery documents');
    await loginFromCurrentPage(actor,viewer);
    assert.equal(new URL(actor.url()).pathname,'/dashboard/explorar','Actor Discovery redirect failed');
    assert.equal(mountedDocumentNumbers.get(actor),loginDocuments[2],'Actor login replaced the document');
    await card(actor,target).waitFor({state:'visible'});
    currentPhase=label+': real nickname search and visited timeline';
    const search=actor.getByRole('searchbox',{name:'Buscar pessoas por apelido',exact:true});
    const searchResponse=actor.waitForResponse(response=>{
      const request=response.request();
      return endpoint(request,'getPublicProfilesPage')&&
        request.postDataJSON()?.data?.filters?.nicknamePrefix===names.get(target).toLowerCase();
    },{timeout:60_000});
    await search.fill(names.get(target));
    const searchRead=await searchResponse;
    assert.equal(searchRead.status(),200,'Nickname search callable failed');
    const searchItems=(await searchRead.json())?.result?.items;
    assert.ok(Array.isArray(searchItems)&&searchItems.some(item=>item.uid===target),'Real nickname search omitted target');
    const resultLink=actor.getByRole('link',{name:'Ver perfil de '+names.get(target),exact:true});
    // Publications are the initial view; account for every target-owner attempt,
    // not only the first successful response of each type. Exclude other owners,
    // Discovery suggestions and other tabs from this isolated visit budget.
    const ownerMediaKind=request=>{
      const photo=endpoint(request,'getAuthorizedPhotoOwnerPage');
      const video=endpoint(request,'getPublicMediaDiscovery');
      if(!photo&&!video)return null;
      const data=request.postDataJSON()?.data;
      if(data?.ownerUids?.length!==1||data.ownerUids[0]!==target)return null;
      if(photo)return 'PHOTO';
      return data.mediaType==='VIDEO'&&data.mode==='RECENT_BY_OWNERS'?'VIDEO':null;
    };
    const ownerAttempts=new Map();
    actor.on('request',request=>{
      const kind=ownerMediaKind(request);
      if(kind)ownerAttempts.set(request,{kind,status:null,failed:false});
    });
    actor.on('response',response=>{
      const attempt=ownerAttempts.get(response.request());
      if(attempt)attempt.status=response.status();
    });
    actor.on('requestfailed',request=>{
      const attempt=ownerAttempts.get(request);
      if(attempt)attempt.failed=true;
    });
    const ownerReadAccounting=()=>Object.fromEntries(['PHOTO','VIDEO'].map(kind=>{
      const attempts=[...ownerAttempts.values()].filter(attempt=>attempt.kind===kind);
      return [kind,{started:attempts.length,http200:attempts.filter(attempt=>attempt.status===200).length,
        rateLimited:attempts.filter(attempt=>attempt.status===429).length,
        failed:attempts.filter(attempt=>attempt.failed).length}];
    }));
    const photoPage=actor.waitForResponse(response=>ownerMediaKind(response.request())==='PHOTO',{timeout:60_000});
    const videoPage=actor.waitForResponse(response=>ownerMediaKind(response.request())==='VIDEO',{timeout:60_000});
    currentPhase=label+': enter visited profile';
    const [timelineResponses]=await Promise.all([
      Promise.all([photoPage,videoPage]),
      enterMountedRoute(actor,resultLink,'/perfil/'+target),
    ]);
    await actor.getByRole('heading',{name:names.get(target),exact:true}).waitFor({state:'visible'});
    const timelineButton=actor.getByRole('button',{name:'Publicações',exact:true});
    await timelineButton.waitFor({state:'visible'});
    assert.equal(await actor.getByRole('button',{name:'Mídias',exact:true}).getAttribute('aria-pressed'),'false');
    for(const response of timelineResponses){
      assert.equal(response.status(),200,'Authorized owner page failed');
      const items=(await response.json())?.result?.items;
      assert.deepEqual(items,[],'Fresh target fixture must have no publications');
    }
    const timeline=actor.getByRole('region',{name:'Publicações',exact:true});
    // ContentState deliberately renders visible copy and a separate live
    // announcement. Assert both independently rather than selecting ambiguous text.
    await timeline.locator('app-content-state .content-state--empty .content-state__copy p')
      .filter({hasText:/^Nenhuma publicação disponível\.$/u}).waitFor({state:'visible'});
    const announcement=timeline.locator('app-content-state').getByRole('status')
      .filter({hasText:/^Nenhuma publicação disponível\.$/u});
    await announcement.waitFor({state:'attached'});
    assert.equal(await announcement.getAttribute('aria-live'),'polite');
    assert.equal(await announcement.getAttribute('aria-atomic'),'true');
    assert.equal(await actor.locator('app-profile-media-showcase').count(),0,'Timeline must unmount the mosaic');
    assert.equal(await timelineButton.getAttribute('aria-pressed'),'true');
    assert.equal(mountedDocumentNumbers.get(actor),loginDocuments[2],'Search visit replaced the authenticated document');
    await screenshot(actor,label+'-timeline-empty');
    assert.equal((await blockRef.get()).exists,false,'Initial canonical block must not exist');
    const initialOwnerReads=ownerReadAccounting();
    console.log('Visited profile initial owner read accounting '+JSON.stringify(initialOwnerReads));
    for(const kind of ['PHOTO','VIDEO']){
      assert.deepEqual(initialOwnerReads[kind],{started:1,http200:1,rateLimited:0,failed:0},
        'Initial visited profile must issue exactly one successful '+kind+' owner request');
    }
    // Preserve the empty-visit budget above; this next phase deliberately changes
    // the owner's media revision and must not be counted as an initial duplicate.
    currentPhase=label+': publish and consume real photo';
    const publicProfileRef=db.doc('public_profiles/'+target);
    const beforeRevision=Number((await publicProfileRef.get()).get('publicMediaRevision')??0);
    const photoId=await publishVisitedProfilePhoto(target);
    const afterRevision=Number((await publicProfileRef.get()).get('publicMediaRevision')??0);
    console.log('Visited profile publication revision '+JSON.stringify({before:beforeRevision,after:afterRevision}));
    assert.ok(Number.isSafeInteger(afterRevision)&&afterRevision>beforeRevision,
      'Real photo publication must advance the canonical public media revision');
    const photoCard=timeline.locator('app-public-photo-card');
    await photoCard.waitFor({state:'visible',timeout:60_000});
    assert.equal(await photoCard.count(),1,'Exactly one real photo publication expected');
    const thumbnail=photoCard.locator('img.photo');
    await thumbnail.scrollIntoViewIfNeeded();
    await until('Real timeline thumbnail decoded',()=>thumbnail.evaluate(img=>img.complete&&img.naturalWidth>0),Boolean);
    assert.equal(await actor.locator('app-profile-media-showcase').count(),0);
    const accessResponse=actor.waitForResponse(response=>{
      const request=response.request();
      if(!endpoint(request,'getPublicPhotoAccessUrls'))return false;
      return request.postDataJSON()?.data?.items?.some(item=>item.ownerUid===target&&item.photoId===photoId)===true;
    },{timeout:60_000});
    currentPhase=label+': open photo viewer';
    const [freshAccess]=await Promise.all([accessResponse,
      photoCard.getByRole('button',{name:'Abrir publicação de '+names.get(target),exact:true}).click()]);
    assert.equal(freshAccess.status(),200,'Opening photo must reauthorize the selected asset');
    const accessItems=(await freshAccess.json())?.result?.items;
    assert.ok(Array.isArray(accessItems)&&accessItems.some(item=>item.ownerUid===target&&item.photoId===photoId&&typeof item.url==='string'&&item.url.length>0),
      'Fresh authorization omitted selected photo');
    const viewerRegion=actor.getByRole('region',{name:'Visualizador de foto',exact:true});
    await viewerRegion.waitFor({state:'visible'});
    const viewerImage=viewerRegion.locator('img.viewer-img');
    await until('Real viewer image decoded',()=>viewerImage.evaluate(img=>img.complete&&img.naturalWidth>0),Boolean);
    await screenshot(actor,label+'-real-photo');
    currentPhase=label+': close photo viewer';
    await viewerRegion.getByRole('button',{name:'Fechar visualizador',exact:true}).click();
    await viewerRegion.waitFor({state:'detached'});
    await photoCard.waitFor({state:'visible'});
    assert.equal(mountedDocumentNumbers.get(actor),loginDocuments[2],'Opening photo replaced authenticated document');
    console.log('Visited profile real photo certification '+JSON.stringify({published:true,thumbnailDecoded:true,freshAccess:true,viewerDecoded:true,closed:true}));
    currentPhase=label+': open profile actions';
    await actor.getByRole('button',{name:'Mais ações para este perfil',exact:true}).click();
    await actor.getByRole('menuitem',{name:'Bloquear perfil',exact:true}).click();
    const dialog=actor.getByRole('dialog',{name:'Bloquear perfil?',exact:true});
    await dialog.waitFor({state:'visible'});
    currentPhase=label+': block and revalidate';
    const [response]=await Promise.all([
      actor.waitForResponse(value=>endpoint(value.request(),'blockUser')),
      ...observers.map(page=>pageResponse(page,false)),
      dialog.getByRole('button',{name:'Bloquear perfil',exact:true}).click(),
    ]);
    assert.equal(response.status(),200,'Block callable failed');
    await until('Discovery canonical block committed',()=>blockRef.get(),snap=>snap.exists);
    assert.equal((await reverseRef.get()).exists,false,'Unexpected reverse block');
    await actor.locator('.other-profile-page__timeline').waitFor({state:'detached'});
    assert.equal(await actor.locator('app-public-photo-card, app-public-video-card').count(),0,'Revoked timeline retained cards');
    assert.equal(mountedDocumentNumbers.get(actor),loginDocuments[2],'Timeline revocation replaced document');
    // A legitimate in-flight invalidation before revocation is reported
    // separately. Once the timeline has detached, no new target read may start.
    const ownerStartsAtRevocation=ownerAttempts.size;
    console.log('Visited profile timeline certification '+JSON.stringify({search:true,ownerPages:2,emptyState:true,mosaicUnmounted:true,revoked:true}));
    for(let i=0;i<observers.length;i++){
      const page=observers[i];
      await card(page,target).waitFor({state:'detached'});
      await card(page,control).waitFor({state:'visible'});
      assert.equal(mountedDocumentNumbers.get(page),documents[i],'Block must not reload observer document');
    }
    // Verify revocation on every observer before activating any tab for input.
    for(let i=0;i<observers.length;i++){
      const page=observers[i];
      currentPhase=label+': return observer '+i;
      try {
        await page.bringToFront();
        await page.waitForFunction(()=>document.visibilityState==='visible');
        const link=card(page,control);
        await link.waitFor({state:'visible'});
        assert.equal(await card(page,target).count(),0,'Blocked card returned on activation');
        const path='/perfil/'+control;
        assert.equal(await link.getAttribute('href'),path,'Unexpected control destination');
        // Dwell beyond the 340 ms preview delay before exercising the real link.
        await link.hover();
        await sleep(500);
        assert.equal(await page.locator('.public-user-preview__header').filter({visible:true}).count(),0,
          'Profile summary must not cover the primary profile link');
        await page.evaluate(expected=>{
          const trace={received:false};
          window.__discoveryControlClick=trace;
          document.addEventListener('click',event=>{
            const anchor=event.target instanceof Element ? event.target.closest('a') : null;
            trace.received=true;
            trace.expectedLink=anchor?.pathname===expected;
            trace.trusted=event.isTrusted;
            trace.focused=document.hasFocus();
            trace.visible=document.visibilityState==='visible';
            setTimeout(()=>{trace.prevented=event.defaultPrevented;},0);
          },{capture:true,once:true,passive:true});
        },path);
        await enterMountedRoute(page,link,path);
      } catch (error) {
        // Diagnostic only: preserve the original navigation failure and strict gate.
        try {
          const state=await page.evaluate(()=>{
            const observation=window.__discoveryBlockCertification;
            return {
              pathname:location.pathname,
              readyState:document.readyState,
              online:navigator.onLine,
              controlClick:window.__discoveryControlClick??null,
              discoveryMarker:observation?.marker??null,
              removed:observation?.removed??null,
              reappearances:observation?.reappearances??null
            };
          });
          const evidence={
            phase:currentPhase,
            observer:i,
            expectedPath:'/perfil/'+control,
            actualPath:new URL(page.url()).pathname,
            expectedDocument:documents[i],
            actualDocument:mountedDocumentNumbers.get(page),
            controlCardCount:await card(page,control).count(),
            controlCardHref:await card(page,control).first().getAttribute('href',{timeout:1000}).catch(()=>null),
            state
          };
          console.log('Discovery observer navigation failure '+JSON.stringify(evidence));
          writeFileSync(resolve(out,'discovery-observer-'+i+'-navigation-failure.json'),JSON.stringify(evidence,null,2));
        } catch (diagnosticError) {
          console.log('Discovery observer navigation evidence unavailable: '+diagnosticError.name);
        }
        throw error;
      }
      await page.getByRole('heading',{name:names.get(control),exact:true}).waitFor({state:'visible'});
      currentPhase=label+': restore discovery '+i;
      returnReads.set(page,new Map());
      await Promise.all([pageResponse(page,false),enterMountedRoute(page,page.getByRole('link',{name:'Voltar para os perfis',exact:true}),'/dashboard/explorar')]);
      await card(page,control).waitFor({state:'visible'});
      assert.equal(await card(page,target).count(),0,'Blocked card returned from stale cache');
      const observation=await page.evaluate(()=>window.__discoveryBlockCertification);
      assert.equal(observation?.marker,label,'Observer document replaced');
      assert.equal(observation?.removed,true,'Removal was not observed');
      assert.equal(observation?.reappearances,0,'Blocked card reappeared after removal');
      assert.equal(mountedDocumentNumbers.get(page),documents[i],'Discovery return replaced document');
      await screenshot(page,contexts[i]+'-revoked');
    }
    assert.equal(blockRequests,1,'Exactly one real block mutation');
    assert.equal(rateLimited,0,'Discovery block certification must not exhaust quota');
    assert.deepEqual(tabs.map(page=>mountedDocumentNumbers.get(page)),loginDocuments,'Discovery scenario replaced an authenticated document');
    currentPhase=label+': drain pending transport';
    const scenarioAttempts=()=>pendingAttempts.filter(row=>contexts.includes(row.context));
    await reconcilePendingTransportEvidence(row=>contexts.includes(row.context),15_000);
    const accounting=summarizePendingAttempts(scenarioAttempts());
    console.log('Discovery block pending read accounting '+JSON.stringify(accounting));
    console.log('Visited profile final owner read accounting '+JSON.stringify({
      initial:initialOwnerReads,final:ownerReadAccounting(),startsAtRevocation:ownerStartsAtRevocation,
      startsAfterRevocation:ownerAttempts.size-ownerStartsAtRevocation,
    }));
    assert.equal(ownerAttempts.size,ownerStartsAtRevocation,'Revoked visited profile must not start another target-owner read');
    assert.equal(accounting.rateLimited,0,'Discovery block pending friendship quota exhausted');
    assert.equal(accounting.unsettled,0,'Discovery block pending attempts require terminal transport evidence before closing contexts');
    assert.equal(accounting.httpFailures,0,'Discovery block pending friendship HTTP failure');
    assert.equal(rateLimited,0,'Discovery block certification must not exhaust quota during drain');
    const returnEvidence=returnReadEvidence();
    assert.equal(returnEvidence.length,2,'Both observer returns must be measured');
    for(const evidence of returnEvidence){
      assert.equal(evidence.started,1,'Exactly one canonical first-page transport per observer return');
      assert.equal(evidence.http200,1,'The coordinated Discovery return must receive HTTP 200');
      assert.equal(evidence.otherHttp,0,'No failed first-page response during Discovery return');
      assert.equal(evidence.withoutResponse,0,'No redundant or unfinished first-page transport');
    }
    pass('Discovery block revalidates two independent observers and preserves authorized profile without reload or stale cache');
  }finally{
    try{await reconcilePendingTransportEvidence(row=>contexts.includes(row.context),15_000);}
    finally{
      console.log('Discovery return read certification '+JSON.stringify(returnReadEvidence()));
      await Promise.allSettled(stopTracing.map(stop=>stop()));
      if(traces.length)writeFileSync(resolve(out,'discovery-initiators.json'),JSON.stringify(traces));
      const quotaReport={rateLimited,rejections:quotaEvidence,attempts:[...quotaAttempts.values()]};
      quotaReport.summary=discoveryReadSummary(quotaReport.attempts);
      console.log('R4.28 Discovery reads '+JSON.stringify(quotaReport.summary));
      writeFileSync(resolve(out,'discovery-quota-evidence.json'),JSON.stringify(quotaReport,null,2));
      if(rateLimited)console.log('Discovery quota accounting '+JSON.stringify(quotaReport));
      await Promise.all(tabs.map(page=>page.context().close()));
    }
  }
  // Reuse the independent control as viewer. The original pair's block
  // does not involve this identity. Both must be visible before the test.
  if(browserEngine==='chromium'&&!browserChannel&&!cssCandidate){
    const name='discovery-foreground';
    currentPhase=name;
    await certifyDiscoveryForeground({
      browserType, until, firstPage:isDiscoveryFirstPage, targetUid:target, controlUid:viewer,
      openPage:instance=>newPage(name,undefined,null,instance),
      login:async page=>{
        await page.goto(BASE+'/login?redirectTo='+encodeURIComponent('/dashboard/explorar'));
        await loginFromCurrentPage(page,control);
      },
      card:(page,kind)=>card(page,kind==='target'?target:viewer),
      block:async()=>{
        // The original observer stays hidden. An independent session sees the same block live.
        const liveName='discovery-incoming-visible';
        const live=await newPage(liveName);
        try{
          await live.goto(BASE+'/login?redirectTo='+encodeURIComponent('/dashboard/explorar'));
          await loginFromCurrentPage(live,control);
          const revoked=card(live,target), retained=card(live,viewer);
          await Promise.all([revoked.waitFor({state:'visible'}),retained.waitFor({state:'visible'})]);
          const mounted=await live.locator('app-public-profiles-list').elementHandle();
          assert.equal(await live.evaluate(()=>document.visibilityState),'visible');
          await signInWithEmailAndPassword(auth,email(target),password);
          const [response,mutation]=await Promise.all([
            live.waitForResponse(r=>isDiscoveryFirstPage(r.request())&&r.status()===200,{timeout:30000}),
            httpsCallable(functions,'blockUser')({targetUid:control}),
          ]);
          assert.equal(mutation.data.status,'blocked');
          assert.equal(mutation.data.changed,true);
          assert.equal((await db.doc('users/'+control+'/blocks/'+target).get()).exists,false);
          const items=(await response.json()).result.items;
          assert.ok(items.some(item=>item.uid===viewer));
          assert.ok(!items.some(item=>item.uid===target));
          await revoked.waitFor({state:'detached',timeout:30000});
          await retained.waitFor({state:'visible',timeout:30000});
          assert.equal(await revoked.count(),0);
          assert.equal(await live.evaluate(()=>document.visibilityState),'visible');
          assert.ok(await mounted.evaluate(node=>node.isConnected&&node===document.querySelector('app-public-profiles-list')));
          pass('Incoming block removes visible Discovery card without navigation and preserves control');
        }finally{
          try{await reconcilePendingTransportEvidence(row=>row.context===liveName,15000);}
          finally{await live.context().close();}
        }
      },
      drain:()=>reconcilePendingTransportEvidence(row=>row.context===name,15000),
      record:evidence=>{
        console.log('Discovery foreground evidence '+JSON.stringify(evidence));
        writeFileSync(resolve(out,'discovery-foreground.json'),JSON.stringify(evidence,null,2));
      },
    });
    pass('Discovery confirms incoming block and recovers on the same mounted tab');
  }
}

async function certifyFriendsPagination() {
  currentPhase='friends-pagination: seed';
  const owner=uid('pagination-owner'), other=uid('pagination-other'), acceptor=uid('pagination-acceptor');
  const context='friends-pagination';
  const peers=Array.from({length:27},(_,i)=>uid('pagination-peer-'+String(i).padStart(2,'0')));
  // Synthetic edges only in the isolated emulator; real Auth for both viewers.
  const tailPeer=peers[0];
  for(const viewer of [owner,other,acceptor,tailPeer]) {
    await adminAuth.createUser({uid:viewer,email:email(viewer),password,emailVerified:true});
    await until('pagination registration seed',()=>db.doc('users/'+viewer).get(),snap=>snap.exists);
  }
  await seedPublicMediaCompliance(db,[owner,other,acceptor,...peers]);
  const names=new Map([owner,other,...peers,acceptor].map((user,index)=>[user,'Browser Pagination '+String(index).padStart(2,'0')]));
  const batch=db.batch();
  for(const user of [owner,other,acceptor,...peers]) {
    const nickname=names.get(user);
    const profile={uid:user,nickname,nicknameNormalized:nickname.toLowerCase(),
      gender:'mulher',identityCode:'mulher',identityCatalogVersion:1,orientation:'bissexual',role:'free',
      municipio:'Rio de Janeiro',estado:'RJ',createdAt:new Date(),updatedAt:new Date()};
    batch.set(db.doc('users/'+user),{...profile,emailVerified:true,loginAllowed:true,accountLocked:false},{merge:true});
    batch.set(db.doc('public_profiles/'+user),profile);
  }
  const stamp=new AdminTimestamp(1700000000,123456000);
  for(const peer of peers) {
    batch.set(db.doc('users/'+owner+'/friends/'+peer),{accepted:true,friendUid:peer,since:stamp,lastInteractionAt:stamp});
    batch.set(db.doc('users/'+peer+'/friends/'+owner),{accepted:true,friendUid:owner,since:stamp,lastInteractionAt:stamp});
  }
  await batch.commit();
  const page=await newPage(context);
  const list=page.locator('app-friend-list-page');
  const cards=list.locator('.friend-cards-item');
  const end=list.getByRole('status').filter({hasText:'Você chegou ao fim.'});
  const expected=peers.slice().reverse().map(peer=>names.get(peer));
  const acceptContext='friends-pagination-acceptor';
  let acceptingPage;
  try {
    currentPhase='friends-pagination: 27 equal timestamps';
    await login(page,owner);
    await enterFriendsList(page);
    await list.waitFor({state:'visible'});
    await until('first friends page or completed pagination',()=>cards.count(),count=>count===24||count===27,30_000);
    await list.locator('.infinite-sentinel').scrollIntoViewIfNeeded();
    await until('all 27 friends across equal timestamp cursor',()=>cards.count(),count=>count===27,30_000);
    await end.waitFor({state:'visible'});
    const rendered=await cards.allTextContents();
    assert.equal(rendered.length,expected.length);
    for(const [index,name] of expected.entries()) {
      assert.ok(rendered[index].includes(name),'Canonical friend order at position '+index);
      assert.equal(rendered.filter(text=>text.includes(name)).length,1,'Friend appears exactly once');
    }
    pass('27 friends with identical timestamps, exact document order and no omissions or duplicates');
    currentPhase='friends-pagination: accept while remote list mounted';
    await page.evaluate(()=>{window.__friendsPaginationDocument=true;});
    await signInWithEmailAndPassword(auth,email(owner),password);
    const request=(await httpsCallable(functions,'sendFriendRequest')({targetUid:acceptor})).data;
    acceptingPage=await newPage(acceptContext);
    await login(acceptingPage,acceptor);
    await enterMountedRoute(acceptingPage,acceptingPage.locator('#app-sidebar a.universal-sidebar__link[href="/friends/requests"]'),'/friends/requests');
    const inbound=acceptingPage.locator('.request-card--inbound[aria-labelledby="request-inbound-'+request.requestId+'"]');
    await inbound.waitFor({state:'visible'});
    const begin=performance.now();
    await inbound.getByRole('button',{name:/Aceitar solicitação/}).click();
    await inbound.waitFor({state:'hidden',timeout:30_000});
    await cards.filter({hasText:names.get(acceptor)}).waitFor({state:'visible',timeout:30_000});
    await list.locator('.infinite-sentinel').scrollIntoViewIfNeeded();
    await until('all 28 friends after remote acceptance',()=>cards.count(),count=>count===28,30_000);
    await end.waitFor({state:'visible'});
    const after=await cards.allTextContents();
    for(const [index,name] of [names.get(acceptor),...expected].entries()) {
      assert.ok(after[index].includes(name),'Canonical friend order after acceptance at '+index);
      assert.equal(after.filter(value=>value.includes(name)).length,1,'Duplicate or missing friend after acceptance');
    }
    assert.equal(await page.evaluate(()=>window.__friendsPaginationDocument),true,'Remote observer reloaded');
    await acceptingPage.locator('#app-sidebar').getByRole('link',{name:'Ir para Hoje',exact:true}).click();
    await acceptingPage.waitForURL(url=>url.pathname==='/dashboard/principal');
    await acceptingPage.getByRole('link',{name:'Ver todas as conexões',exact:true}).click();
    await acceptingPage.waitForURL(url=>url.pathname==='/dashboard/friends/list');
    await acceptingPage.locator('.friend-cards-item').filter({hasText:names.get(owner)}).waitFor({state:'visible',timeout:30_000});
    assert.equal(await acceptingPage.locator('.friend-cards-item').count(),1,'Unexpected actor friendships');
    const pointReads=friendsPointReads.filter(row=>[context,acceptContext].includes(row.context)&&row.atMs>=begin).length;
    assert.equal(pointReads,0,'Redundant friends point read after acceptance');
    const ownerRows=sharedFriendsTrace.filter(row=>row.context===context);
    const ownerDoc=ownerRows.filter(row=>row.size===24&&row.resource==='listener'&&row.event==='open').at(-1).document;
    const ownerWatch=summarizeSharedFriendsWatch(ownerRows.filter(row=>row.document===ownerDoc),24);
    assert.equal(ownerWatch.listener.active,1);
    assert.equal(ownerWatch.listener.peak,1);
    const acceptanceEvidence={pointReads,remoteRendered:28,actorRendered:1,duplicates:0,missing:0,activeListeners:ownerWatch.listener.active,peakListeners:ownerWatch.listener.peak,remoteDocumentPreserved:true};
    console.log('Friends acceptance evidence '+JSON.stringify(acceptanceEvidence));
    writeFileSync(resolve(out,'friends-acceptance-evidence.json'),JSON.stringify(acceptanceEvidence,null,2));
    pass('UI acceptance updates bilateral friendship without redundant point read and repaginates mounted observer');

    currentPhase='friends-pagination: end and reestablish friendship';
    await acceptingPage.evaluate(()=>{window.__friendsEndDocument=true;});
    const endBegin=performance.now();
    await acceptingPage.getByRole('button',{name:'Desfazer conexão com '+names.get(owner),exact:true}).click();
    await acceptingPage.getByRole('button',{name:'Desfazer conexão',exact:true}).click();
    await until('ended bilateral edges',async()=>[
      (await db.doc('users/'+owner+'/friends/'+acceptor).get()).exists,
      (await db.doc('users/'+acceptor+'/friends/'+owner).get()).exists,
    ],edges=>edges.every(exists=>!exists),30_000);
    await acceptingPage.locator('.friend-cards-item').filter({hasText:names.get(owner)}).waitFor({state:'hidden',timeout:30_000});
    await cards.filter({hasText:names.get(acceptor)}).waitFor({state:'hidden',timeout:30_000});
    await list.locator('.infinite-sentinel').scrollIntoViewIfNeeded();
    await until('27 friends after end',()=>cards.count(),count=>count===27,30_000);
    await end.waitFor({state:'visible'});
    const remaining=await cards.allTextContents();
    for(const [index,name] of expected.entries()) {
      assert.ok(remaining[index].includes(name),'Canonical friend order after end at '+index);
      assert.equal(remaining.filter(value=>value.includes(name)).length,1,'Duplicate or missing friend after end');
    }
    assert.equal(await acceptingPage.locator('.friend-cards-item').count(),0,'Actor retained ended edge');
    const endPointReads=friendsPointReads.filter(row=>[context,acceptContext].includes(row.context)&&row.atMs>=endBegin).length;
    assert.equal(endPointReads,0,'Redundant friends point read after end');
    // Restore only through the authorized backend accept, never through a timer
    // or an old projection. Both independent browser lists remain mounted.
    await signInWithEmailAndPassword(auth,email(owner),password);
    const renewed=(await httpsCallable(functions,'sendFriendRequest')({targetUid:acceptor})).data;
    await signInWithEmailAndPassword(auth,email(acceptor),password);
    const restored=(await httpsCallable(functions,'acceptFriendRequest')({requestId:renewed.requestId})).data;
    assert.equal(restored.status,'accepted');
    await acceptingPage.locator('.friend-cards-item').filter({hasText:names.get(owner)}).waitFor({state:'visible',timeout:30_000});
    await cards.filter({hasText:names.get(acceptor)}).waitFor({state:'visible',timeout:30_000});
    await list.locator('.infinite-sentinel').scrollIntoViewIfNeeded();
    await until('28 friends after canonical reacceptance',()=>cards.count(),count=>count===28,30_000);
    await end.waitFor({state:'visible'});
    assert.equal(await page.evaluate(()=>window.__friendsPaginationDocument),true);
    assert.equal(await acceptingPage.evaluate(()=>window.__friendsEndDocument),true);
    assert.equal(await acceptingPage.locator('.friend-cards-item').count(),1);
    const finalPointReads=friendsPointReads.filter(row=>[context,acceptContext].includes(row.context)&&row.atMs>=endBegin).length;
    assert.equal(finalPointReads,0);
    const endEvidence={pointReads:endPointReads,remoteAfterEnd:27,actorAfterEnd:0,remoteAfterReaccept:28,actorAfterReaccept:1,pointReadsThroughReaccept:finalPointReads,documentsPreserved:true};
    console.log('Friends end evidence '+JSON.stringify(endEvidence));
    writeFileSync(resolve(out,'friends-end-evidence.json'),JSON.stringify(endEvidence,null,2));
    pass('UI end updates both mounted friend lists and canonical reacceptance restores new generation without point read');

    currentPhase='friends-pagination: bilateral invalidation outside first page';
    // The remote participant is deliberately beyond the 24-edge query:
    // its removal cannot cause a snapshot change in the owner's first page.
    const ownerRef=db.doc('users/'+owner);
    const peerRef=db.doc('users/'+tailPeer);
    const revisionOf=async ref=>(await ref.get()).data()?.friendshipMembershipRevision??0;
    const [ownerRevision,peerRevision]=await Promise.all([revisionOf(ownerRef),revisionOf(peerRef)]);
    const firstBefore=(await cards.allTextContents()).slice(0,24);
    const firstIdentityBefore=await cards.evaluateAll(elements=>elements.slice(0,24).map(element=>{
      const card=element.querySelector('article[aria-labelledby]');
      return card?.getAttribute('aria-labelledby')??null;
    }));
    assert.equal(new Set(firstIdentityBefore).size,24,'First page must have 24 unique stable identities');
    assert.ok(firstIdentityBefore.every(Boolean),'Missing first-page identity');
    // Track actual nodes, not only text: remounting resets per-card access observers.
    const firstNodes=await cards.evaluateAll(elements=>{
      window.__friendsTailFirstNodes=elements.slice(0,24);
      return window.__friendsTailFirstNodes.length;
    });
    assert.equal(firstNodes,24);
    const availableBefore=await cards.evaluateAll(elements=>elements.slice(0,24).map(element=>
      element.querySelector('.user-card__action--message')?.getAttribute('aria-disabled')==='false'));
    assert.ok(!firstBefore.some(value=>value.includes(names.get(tailPeer))));
    assert.equal(await cards.filter({hasText:names.get(tailPeer)}).count(),1);
    const opensBefore=sharedFriendsTrace.filter(row=>row.context===context&&row.document===ownerDoc&&
      row.size===24&&row.resource==='listener'&&row.event==='open').length;
    const tailStart=performance.now();
    await signInWithEmailAndPassword(auth,email(tailPeer),password);
    const tailResult=(await httpsCallable(functions,'endFriendship')({friendUid:owner})).data;
    assert.equal(tailResult.status,'ended');
    const [ownerAfter,peerAfter]=await Promise.all([revisionOf(ownerRef),revisionOf(peerRef)]);
    assert.equal(ownerAfter,ownerRevision+1);
    assert.equal(peerAfter,peerRevision+1);
    await cards.filter({hasText:names.get(tailPeer)}).waitFor({state:'hidden',timeout:30_000});
    await list.locator('.infinite-sentinel').scrollIntoViewIfNeeded();
    await until('all 27 remaining friends after tail-only end',()=>cards.count(),count=>count===27,30_000);
    await end.waitFor({state:'visible'});
    const tailRemaining=await cards.allTextContents();
    const expectedTail=[names.get(acceptor),...expected.filter(name=>name!==names.get(tailPeer))];
    const firstIdentityAfter=await cards.evaluateAll(elements=>elements.slice(0,24).map(element=>
      element.querySelector('article[aria-labelledby]')?.getAttribute('aria-labelledby')??null));
    assert.deepEqual(firstIdentityAfter,firstIdentityBefore,'First page unchanged: exact stable identity and order');
    const firstNodesPreserved=await cards.evaluateAll(elements=>
      window.__friendsTailFirstNodes?.length===24&&
      elements.slice(0,24).every((element,index)=>element===window.__friendsTailFirstNodes[index]));
    assert.equal(firstNodesPreserved,true,'First-page card nodes must not remount during tail recomposition');
    // Dynamic permission labels are not membership identities. Keep their
    // diagnostic comparison and require previously confirmed access to recover
    // for unaffected peers, without bypassing the application's fail-closed gate.
    await until('unaffected previously available chat actions converge',()=>cards.evaluateAll(elements=>
      elements.slice(0,24).map(element=>element.querySelector('.user-card__action--message')?.getAttribute('aria-disabled')==='false')),
      availability=>availableBefore.every((wasAvailable,index)=>!wasAvailable||availability[index]===true),30_000);
    console.log('Friends tail first-page presentation evidence '+JSON.stringify({
      exactTextPreserved:tailRemaining.slice(0,24).every((value,index)=>value===firstBefore[index]),
      firstNodesPreserved,previouslyAvailable:availableBefore.filter(Boolean).length
    }));
    await page.evaluate(()=>{delete window.__friendsTailFirstNodes;});
    for(const [index,name] of expectedTail.entries()) {
      assert.ok(tailRemaining[index].includes(name),'Canonical order after tail-only removal at '+index);
      assert.equal(tailRemaining.filter(value=>value.includes(name)).length,1);
    }
    const afterWatch=summarizeSharedFriendsWatch(sharedFriendsTrace.filter(row=>row.context===context&&row.document===ownerDoc),24);
    const opensAfter=sharedFriendsTrace.filter(row=>row.context===context&&row.document===ownerDoc&&
      row.size===24&&row.resource==='listener'&&row.event==='open').length;
    const tailPointReads=friendsPointReads.filter(row=>row.context===context&&row.atMs>=tailStart).length;
    assert.equal(tailPointReads,0);
    assert.equal(opensAfter,opensBefore,'Membership revision reopened physical first-page listener');
    assert.equal(afterWatch.listener.active,1);
    assert.equal(afterWatch.listener.peak,1);
    assert.equal(await page.evaluate(()=>window.__friendsPaginationDocument),true);
    const tailEvidence={remoteBefore:28,remoteAfter:27,removedOutsideFirstPage:true,
      firstPagePreserved:true,firstPageNodesPreserved:firstNodesPreserved,pointReads:tailPointReads,listenerReopens:opensAfter-opensBefore,
      activeListeners:afterWatch.listener.active,peakListeners:afterWatch.listener.peak,
      bilateralRevisionDelta:[ownerAfter-ownerRevision,peerAfter-peerRevision],
      duplicates:0,missing:0,documentPreserved:true};
    console.log('Friends tail evidence '+JSON.stringify(tailEvidence));
    writeFileSync(resolve(out,'friends-tail-evidence.json'),JSON.stringify(tailEvidence,null,2));
    pass('bilateral membership revision removes remote tail edge without restarting first-page listener');

    currentPhase='friends-pagination: different authenticated viewer';
    await logout(page);
    await login(page,other);
    // The dashboard shortcut only exists when the viewer has connections.
    // Use the permanent sidebar link for the intentionally empty account.
    await enterMountedRoute(page,page.locator('#app-sidebar a.universal-sidebar__link[href="/friends/list"]'),'/friends/list');
    await page.locator('app-friend-list-page').waitFor({state:'visible'});
    await list.waitFor({state:'visible'});
    await end.waitFor({state:'visible'});
    assert.equal(await cards.count(),0,'Old viewer cards leaked after identity change');
    pass('paginated friend list isolates independent authenticated viewer');
    console.log('Friends pagination evidence '+JSON.stringify({seeded:27,firstPageLimit:24,rendered:27,equalTimestamps:27,duplicates:0,missing:0,otherViewer:0}));
  } finally {
    try { await reconcilePendingTransportEvidence(row=>row.context===context||row.context===acceptContext,15_000); }
    finally { await Promise.all([page.context().close(),...(acceptingPage?[acceptingPage.context().close()]:[])]); }
  }
}

async function certifySpaLifecycle() {
  const [viewer,peerA,peerB,pendingPeer]=['j','k','l','m'].map(uid);
  const names=['Browser SPA Viewer','Browser SPA Alpha','Browser SPA Beta','Browser SPA Pending'];
  for(const [index,user] of [viewer,peerA,peerB,pendingPeer].entries()) {
    await adminAuth.createUser({uid:user,email:email(user),password,emailVerified:true});
    await until('SPA registration seed',()=>db.doc('users/'+user).get(),snap=>snap.exists);
    await seedPublicMediaCompliance(db,[user]);
    const profile={uid:user,nickname:names[index],nicknameNormalized:names[index].toLowerCase(),
      gender:'mulher',identityCode:'mulher',identityCatalogVersion:1,orientation:'bissexual',role:'free',
      municipio:'Rio de Janeiro',estado:'RJ',createdAt:new Date(),updatedAt:new Date()};
    await db.doc('users/'+user).set({...profile,emailVerified:true,loginAllowed:true,accountLocked:false},{merge:true});
    await db.doc('public_profiles/'+user).set(profile);
    await db.doc('preferences/'+user).set({notificationPreferences:{connections:false}},{merge:true});
  }
  // Real callable-created edges include ordering fields and bilateral projections.
  for(const peer of [peerA,peerB]) {
    await signInWithEmailAndPassword(auth,email(viewer),password);
    const request=(await httpsCallable(functions,'sendFriendRequest')({targetUid:peer})).data;
    await signInWithEmailAndPassword(auth,email(peer),password);
    const accepted=(await httpsCallable(functions,'acceptFriendRequest')({requestId:request.requestId})).data;
    assert.equal(accepted.status,'accepted');
  }
  const page=await newPage(spaContext);
  const attempts=()=>pendingAttempts.filter(row=>row.context===spaContext);
  const watchRows=()=>sharedFriendsTrace.filter(row=>row.context===spaContext);
  const watchDocument=()=>watchRows().filter(row=>row.size===24&&row.resource==='listener'&&row.event==='open').at(-1)?.document;
  const watchState=doc=>summarizeSharedFriendsWatch(watchRows().filter(row=>row.document===doc),24);
  const watchSample=async(label,expected,doc=watchDocument())=>{
    assert.ok(Number.isInteger(doc),'Missing shared friends listener trace: '+label);
    try {
      await until('shared friends '+label,()=>watchState(doc),state=>
        state.listener.active===(expected===0?0:1)&&state.consumer.active===expected&&
        (expected===0?state.hydration.active===0:true),20_000);
    } catch(error) {
      console.log('Shared friends watch mismatch '+JSON.stringify({
        label,document:doc,expectedConsumers:expected,...watchState(doc)
      }));
      throw error;
    }
    const state=watchState(doc);
    assert.equal(state.listener.peak,1,'Multiple shared friends listeners: '+label);
    assert.equal(state.hydration.peakPerSnapshot<=1,true,'Duplicate simultaneous hydration: '+label);
    assert.equal(state.unmatchedCloses,0,'Unmatched shared friends close: '+label);
    sharedFriendsSamples.push({label,document:doc,...state});
  };
  const origins=()=>pendingOrigins.filter(row=>row.context===spaContext);
  const documents=()=>origins().filter(row=>row.event==='document-request').length;
  const starts=(reason,direction,since=0)=>origins().filter(row=>row.event==='start'&&row.reason===reason&&(!direction||row.direction===direction)&&row.atMs>=since);
  const completed=(direction,since)=>attempts().some(row=>row.direction===direction&&row.httpStatus===200&&row.startMs>=since);
  const sessionReads=since=>until('SPA authenticated directional bootstrap',()=>completed('inbound',since)&&completed('outbound',since),Boolean);
  const side=name=>page.locator('#app-sidebar').getByRole('link',{name,exact:true});
  const activity=route=>page.locator('app-user-activity-hub a[href="'+route+'"]');
  const home=()=>side('Ir para Hoje');
  const requests=()=>activity('/friends/requests');
  const cards=()=>page.getByRole('link',{name:'Ver todas as conexões',exact:true});
  const marker='spa-document-'+id; // ephemeral browser-only test sentinel
  const sameDocument=async()=>assert.equal(await page.evaluate(()=>window.__chatSpaLifecycleDocument),marker,'SPA navigation replaced document');
  const mark=()=>page.evaluate(value=>{window.__chatSpaLifecycleDocument=value;},marker);
  async function stage(label,work,{internal=false}={}) {
    currentPhase='spa: '+label;
    const begin=performance.now(),beforeDocs=documents(),before=attempts().length;
    const originOffset=origins().length;
    let passed=false;
    try {
      await work(begin);
      if(internal) { await sameDocument(); assert.equal(documents(),beforeDocs,'Unexpected document navigation: '+label); }
      passed=true;
    } finally {
      spaSamples.push({phase:label,status:passed?'PASS':'FAIL',elapsedMs:elapsed(begin),documentRequests:documents()-beforeDocs,
        attemptsStarted:attempts().length-before,origins:origins().slice(originOffset).filter(row=>row.event!=='navigation'&&row.event!=='document-request').map(({event,direction,reason})=>({event,direction,reason}))});
    }
  }
  async function navigate(link,path,visible) {
    await link.click();
    await page.waitForURL(url=>url.pathname===path);
    if(visible) await visible.waitFor({state:'visible'});
  }
  async function toHome() { await navigate(home(),'/dashboard/principal',page.locator('.principal-page')); }
  async function toFriends() {
    // The dashboard renders an accessible connection-list anchor with role=listitem.
    await navigate(cards(),'/dashboard/friends/list',page.locator('app-friend-list-page'));
  }
  async function openProfile(peer,name) {
    const link=page.getByRole('link',{name:'Ver perfil adulto de '+name,exact:true});
    await navigate(link,'/perfil/'+peer,page.locator('#profile-heading'));
    await until('correct visited profile',()=>page.locator('#profile-heading').textContent(),value=>value?.trim()===name);
  }
  async function toRequests() {
    await navigate(requests(),'/friends/requests',page.getByRole('tab',{name:/Recebidas/}));
  }
  const pendingCard=page.locator('.request-card--outbound[aria-labelledby="request-outbound-'+viewer+'_'+pendingPeer+'"]');
  try {
    await stage('bootstrap',async begin=>{
      await login(page,viewer);
      await sessionReads(begin);
      await page.locator('#app-sidebar').waitFor({state:'visible'});
      await mark();
      if(new URL(page.url()).pathname!=='/dashboard/principal') await toHome();
      await page.locator('.principal-page').waitFor({state:'visible'});
      await until('initial shared friends watch',()=>watchDocument(),Number.isInteger,20_000);
      // The home feed has a legitimate second consumer (PrincipalFeedService).
      // It must share the session's single listener and release it on exit.
      await watchSample('bootstrap-home',2);
      const pointReads=friendsPointReads.filter(row=>row.context===spaContext&&row.atMs>=begin).length;
      const listener=watchState(watchDocument()).listener;
      const bootstrapEvidence={pointReads,activeListeners:listener.active,peakListeners:listener.peak};
      console.log('Friends bootstrap evidence '+JSON.stringify(bootstrapEvidence));
      writeFileSync(resolve(out,'friends-bootstrap-evidence.json'),JSON.stringify(bootstrapEvidence,null,2));
      assert.equal(pointReads,0,'Redundant friends point read during authenticated bootstrap');
    });
    await stage('home',async()=>{
      if(new URL(page.url()).pathname!=='/dashboard/principal') await toHome();
      await watchSample('home',2);
    },{internal:true});
    await stage('chat',async()=>{
      await navigate(side('Abrir mensagens diretas'),'/chat',page.locator('.chat-shell'));
      await watchSample('chat-after-home',1);
    },{internal:true});
    await stage('chat-to-home',async()=>{
      await toHome();
      await watchSample('chat-to-home',2);
    },{internal:true});
    await stage('friend-requests',async()=>{
      await toRequests();
      await watchSample('requests-after-home',1);
    },{internal:true});
    await stage('notifications',()=>navigate(activity('/notificacoes'),'/notificacoes',page.getByRole('heading',{name:'Notificações',exact:true})),{internal:true});
    await stage('communities',()=>navigate(side('Grupo coletivo persistente com membros, regras, mural, moderação e recursos de interação próprios.'),'/dashboard/comunidades',page.locator('app-community-discovery-page')),{internal:true});
    await stage('friends-list',async()=>{
      await toHome();await watchSample('home-before-friends',2);
      await toFriends();await watchSample('friends-list',2);
    },{internal:true});
    await stage('profile-alpha',async begin=>{
      await openProfile(peerA,names[1]);
      await until('profile alpha subscribes outbound',()=>origins().some(row=>row.atMs>=begin&&row.event==='subscribe'&&row.direction==='outbound'&&row.reason==='profile'),Boolean);
      await watchSample('profile-alpha',2);
    },{internal:true});
    await stage('close-alpha',async begin=>{
      await navigate(page.getByRole('link',{name:'Voltar para os perfis',exact:true}),'/dashboard/explorar',page.locator('.profiles-discovery-page'));
      await until('profile alpha subscription disposed',()=>origins().some(row=>row.atMs>=begin&&row.event==='unsubscribe'&&row.direction==='outbound'&&row.reason==='profile'),Boolean);
      await watchSample('close-alpha',1);
    },{internal:true});
    await stage('profile-beta',async begin=>{
      await toHome();await watchSample('home-before-beta',2);
      await toFriends();await watchSample('friends-list-before-beta',2);
      await openProfile(peerB,names[2]);
      await until('profile beta subscribes outbound',()=>origins().some(row=>row.atMs>=begin&&row.event==='subscribe'&&row.direction==='outbound'&&row.reason==='profile'),Boolean);
      await watchSample('profile-beta',2);
    },{internal:true});
    await stage('return-requests',async()=>{
      await navigate(page.getByRole('link',{name:'Voltar para os perfis',exact:true}),'/dashboard/explorar',page.locator('.profiles-discovery-page'));
      await toRequests();
      await page.getByRole('tab',{name:/Enviadas/}).click();
      await page.getByText('Nenhuma solicitação enviada',{exact:true}).waitFor({state:'visible'});
      await watchSample('return-requests',1);
    },{internal:true});
    // A healthy session retains its original subscriptions during route changes.
    const beforePoll=origins().filter(row=>row.event==='subscribe'&&(row.reason==='session'||row.reason==='session-retry'));
    spaSamples.push({phase:'session-subscription-audit',subscriptions:beforePoll.map(({direction,reason})=>({direction,reason}))});
    assert.equal(beforePoll.filter(row=>row.direction==='inbound').length,1,'Repeated inbound session subscription during SPA navigation');
    assert.equal(beforePoll.filter(row=>row.direction==='outbound').length,1,'Repeated outbound session subscription during SPA navigation');
    await stage('poll',async begin=>{
      // Real 60s clock; no fake time or change to production cadence.
      await until('both directional contingency polls',()=>starts('poll','inbound',begin).length>0&&starts('poll','outbound',begin).length>0,Boolean,205_000);
    },{internal:true});
    await stage('canonical-event',async begin=>{
      await signInWithEmailAndPassword(auth,email(viewer),password);
      const result=(await httpsCallable(functions,'sendFriendRequest')({targetUid:pendingPeer})).data;
      assert.equal(result.status,'pending');
      await pendingCard.waitFor({state:'visible',timeout:20_000});
      assert.ok(starts('canonical-event','outbound',begin).length>0,'Missing canonical outbound read');
      assert.equal(starts('canonical-event','inbound',begin).length,0,'Unrelated inbound canonical refresh');
    },{internal:true});
    await stage('deep-link',async begin=>{
      // Intentional full document, separate from SPA transitions.
      const prior=documents();
      await page.goto(BASE+'/friends/requests');
      await sessionReads(begin);
      await page.getByRole('tab',{name:/Enviadas/}).click();
      await pendingCard.waitFor({state:'visible'});
      assert.ok(documents()>prior,'Deep link must create a document');
      assert.notEqual(await page.evaluate(()=>window.__chatSpaLifecycleDocument),marker);
    });
    await stage('reload',async begin=>{
      const prior=documents();
      await page.reload();
      await sessionReads(begin);
      await page.getByRole('tab',{name:/Enviadas/}).click();
      await pendingCard.waitFor({state:'visible'});
      assert.ok(documents()>prior,'Reload must create a document');
    });
    await stage('logout',async()=>{
      const doc=watchDocument();
      await watchSample('before-logout',1,doc);
      await logout(page);
      await watchSample('logout',0,doc);
      await pendingCard.waitFor({state:'hidden'});
      const prior=attempts().length;
      await sleep(1_000);
      assert.equal(attempts().length,prior,'Pending callable started after logout');
    });
    await stage('identity-switch',async begin=>{
      // Login through the existing form, not a new document or SDK injection.
      await loginFromCurrentPage(page,peerA);
      await sessionReads(begin);
      if(new URL(page.url()).pathname!=='/dashboard/principal') await toHome();
      await toRequests();
      await page.getByRole('tab',{name:/Enviadas/}).click();
      await page.getByText('Nenhuma solicitação enviada',{exact:true}).waitFor({state:'visible'});
      assert.equal(await pendingCard.count(),0,'Prior identity request leaked into new session');
    });
    pass('controlled SPA lifecycle, profile consumers, real polling, deep links and identity switch');
    currentPhase='global navigation viewport certification';
    const navigationDocument=mountedDocumentNumbers.get(page);
    await certifyGlobalNavigation(page,out);
    assert.equal(mountedDocumentNumbers.get(page),navigationDocument,'Resize replaced authenticated document');
    pass('global navigation dynamic viewport and keyboard isolation');
  } finally { await page.context().close(); }
}

async function certifyResilience() {
  const [oldUser,newUser,target]=['n','o','p'].map(uid);
  for(const [index,user] of [oldUser,newUser,target].entries()) {
    await adminAuth.createUser({uid:user,email:email(user),password,emailVerified:true});
    await until('resilience registration seed',()=>db.doc('users/'+user).get(),snap=>snap.exists);
    await seedPublicMediaCompliance(db,[user]);
    const nickname='Browser Resilience '+index;
    const profile={uid:user,nickname,nicknameNormalized:nickname.toLowerCase(),gender:'mulher',
      identityCode:'mulher',identityCatalogVersion:1,orientation:'bissexual',role:'free',
      municipio:'Rio de Janeiro',estado:'RJ',createdAt:new Date(),updatedAt:new Date()};
    await db.doc('users/'+user).set({...profile,emailVerified:true,loginAllowed:true,accountLocked:false},{merge:true});
    await db.doc('public_profiles/'+user).set(profile);
    await db.doc('preferences/'+user).set({notificationPreferences:{connections:false}},{merge:true});
  }
  const page=await newPage(resilienceContext);
  const rows=()=>pendingAttempts.filter(row=>row.context===resilienceContext);
  const origins=()=>pendingOrigins.filter(row=>row.context===resilienceContext);
  const card=owner=>page.locator('.request-card--outbound[aria-labelledby="request-outbound-'+owner+'_'+target+'"]');
  const requests=async()=>{
    await page.locator('app-user-activity-hub a[href="/friends/requests"]').click();
    await page.waitForURL(url=>url.pathname==='/friends/requests');
    await page.getByRole('tab',{name:/Enviadas/}).click();
  };
  const bootstrap=since=>until('resilience directional bootstrap',()=>['inbound','outbound'].every(direction=>
    rows().some(row=>row.direction===direction&&row.startMs>=since&&row.httpStatus===200)),Boolean);
  let mode='pass', held=null, holdError=null, releaseHold, delivered=null, failed=null;
  const gate=new Promise(resolve=>{releaseHold=resolve;});
  // Real emulator response, held in transport only; no synthetic authorization.
  await page.route('**/getPendingFriendRequests',async route=>{
    const req=route.request(), url=new URL(req.url());
    if(url.hostname!=='127.0.0.1'||url.port!=='15001'||req.method()!=='POST'||
        req.postDataJSON()?.data?.direction!=='outbound') return route.fallback();
    if(mode==='hold') {
      mode='pass';
      try {
        const response=await route.fetch({timeout:20_000});
        assert.equal(response.status(),200);
        const body=await response.json();
        assert.ok((body.result??body.data)?.items?.some(item=>item.id===oldUser+'_'+target),'Real old pending request');
        held={at:performance.now(),attempt:requestStarts.get(req)};
        await gate;
        try { await route.fulfill({response}); delivered='fulfilled'; }
        catch { delivered='transport-canceled'; }
      } catch(error) {
        holdError=error;
        await route.abort().catch(()=>{});
      }
      return;
    }
    if(mode==='fail') {
      mode='pass';
      failed={at:performance.now(),attempt:requestStarts.get(req)};
      await route.abort('connectionreset');
      return;
    }
    return route.fallback();
  });
  try {
    currentPhase='resilience: old bootstrap';
    let begin=performance.now();
    await login(page,oldUser);
    await bootstrap(begin);
    await requests();
    await page.getByText('Nenhuma solicitação enviada',{exact:true}).waitFor({state:'visible'});
    currentPhase='resilience: hold old response';
    await signInWithEmailAndPassword(auth,email(oldUser),password);
    mode='hold';
    assert.equal((await httpsCallable(functions,'sendFriendRequest')({targetUid:target})).data.status,'pending');
    await until('real backend old response held',()=>{if(holdError) throw holdError; return held;},Boolean,30_000);
    assert.ok(held.attempt);
    assert.equal(await card(oldUser).count(),0);
    currentPhase='resilience: logout old';
    begin=performance.now();
    await logout(page);
    await until('old session disposed',()=>['inbound','outbound'].every(direction=>origins().some(row=>row.atMs>=begin&&row.event==='unsubscribe'&&row.reason==='session'&&row.direction===direction)),Boolean);
    currentPhase='resilience: new identity';
    begin=performance.now();
    await loginFromCurrentPage(page,newUser);
    await bootstrap(begin);
    await requests();
    await page.getByText('Nenhuma solicitação enviada',{exact:true}).waitFor({state:'visible'});
    currentPhase='resilience: release old response';
    const releaseAt=performance.now();
    releaseHold();
    await until('late transport release',()=>delivered,Boolean,20_000);
    await until('late transport terminal event',()=>held.attempt.httpStatus!==null||!!held.attempt.transportFailure,Boolean,20_000);
    await sleep(500);
    assert.equal(await card(oldUser).count(),0);
    await page.getByText('Nenhuma solicitação enviada',{exact:true}).waitFor({state:'visible'});
    resilienceSamples.late={backendStatus:200,heldMs:Math.round(releaseAt-held.at),release:delivered,
      browserStatus:held.attempt.httpStatus,transportFailure:held.attempt.transportFailure,oldCardVisible:false};
    currentPhase='resilience: transient outbound failure';
    await signInWithEmailAndPassword(auth,email(newUser),password);
    mode='fail';
    assert.equal((await httpsCallable(functions,'sendFriendRequest')({targetUid:target})).data.status,'pending');
    await until('controlled outbound transport failure',()=>failed?.attempt?.transportFailure,Boolean,20_000);
    assert.equal(await card(newUser).count(),0);
    currentPhase='resilience: recovery';
    await card(newUser).waitFor({state:'visible',timeout:85_000});
    assert.ok(rows().some(row=>row.direction==='outbound'&&row.startMs>failed.at&&row.httpStatus===200));
    assert.equal(await card(oldUser).count(),0);
    resilienceSamples.transient={transportFailure:failed.attempt.transportFailure,recoveredMs:elapsed(failed.at)};
    currentPhase='resilience: final logout';
    // The retry is a new subscription of the same operational session.
    // Match its actual direction and reason, not the original bootstrap label.
    const activeConsumers=()=>{
      const balances={};
      for(const row of origins()) {
        if(row.event!=='subscribe'&&row.event!=='unsubscribe') continue;
        const key=row.direction+':'+row.reason;
        balances[key]=(balances[key]??0)+(row.event==='subscribe'?1:-1);
        assert.ok(balances[key]>=0,'Unmatched consumer teardown: '+key);
      }
      return Object.fromEntries(Object.entries(balances).filter(([,count])=>count!==0));
    };
    const activeBefore=activeConsumers();
    assert.deepEqual(activeBefore,{'inbound:session':1,'outbound:session-retry':1},
      'Only the two expected new-session consumers may remain after recovery');
    begin=performance.now();
    await logout(page);
    await until('new session disposed',()=>{
      const closed=origins().filter(row=>row.atMs>=begin&&row.event==='unsubscribe');
      return Object.keys(activeConsumers()).length===0 &&
        Object.keys(activeBefore).every(key=>closed.filter(row=>row.direction+':'+row.reason===key).length===activeBefore[key]);
    },Boolean);
    resilienceSamples.teardown={activeBefore,activeAfter:activeConsumers(),events:origins()
      .filter(row=>row.atMs>=begin&&row.event==='unsubscribe').map(({direction,reason})=>({direction,reason}))};
    const before=rows().length, start=performance.now();
    await sleep(185_000);
    assert.equal(rows().length,before,'No callable after logout beyond maximum adaptive interval');
    assert.equal(origins().filter(row=>row.atMs>=start&&row.event==='start').length,0);
    assert.deepEqual(activeConsumers(),{},'No remaining consumers after anonymous observation');
    assert.equal(origins().filter(row=>row.atMs>=start&&row.event==='subscribe').length,0,'No orphan resubscriptions');
    resilienceSamples.anonymous={observedMs:elapsed(start),attemptsStarted:0,activeConsumers:activeConsumers()};
    pass('resilience real delayed backend response, transient failure recovery and final logout');
  } finally {
    releaseHold();
    await page.context().close();
  }
}

async function certifyAdaptivePolling() {
  const [viewer,target]=['q','r'].map(uid);
  for(const [index,user] of [viewer,target].entries()) {
    await adminAuth.createUser({uid:user,email:email(user),password,emailVerified:true});
    await until('adaptive registration seed',()=>db.doc('users/'+user).get(),snap=>snap.exists);
    await seedPublicMediaCompliance(db,[user]);
    const nickname='Browser Adaptive '+index;
    const profile={uid:user,nickname,nicknameNormalized:nickname.toLowerCase(),gender:'mulher',
      identityCode:'mulher',identityCatalogVersion:1,orientation:'bissexual',role:'free',
      municipio:'Rio de Janeiro',estado:'RJ',createdAt:new Date(),updatedAt:new Date()};
    await db.doc('users/'+user).set({...profile,emailVerified:true,loginAllowed:true,accountLocked:false},{merge:true});
    await db.doc('public_profiles/'+user).set(profile);
    await db.doc('preferences/'+user).set({notificationPreferences:{connections:false}},{merge:true});
  }
  const page=await newPage(adaptiveContext);
  const rows=()=>pendingAttempts.filter(row=>row.context===adaptiveContext);
  const origins=()=>pendingOrigins.filter(row=>row.context===adaptiveContext);
  const reads=since=>['inbound','outbound'].every(direction=>rows().some(row=>row.direction===direction&&row.startMs>=since&&row.httpStatus===200));
  const visible=state=>page.evaluate(value=>{
    Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>value});
    document.dispatchEvent(new Event('visibilitychange'));
  },state);
  const observe=async(label,duration,expected)=>{
    currentPhase='adaptive: '+label;
    const begin=performance.now(),before=rows().length;
    await sleep(duration);
    const actual=rows().length-before;
    adaptiveSamples[label]={observedMs:elapsed(begin),attempts:actual,expected};
    assert.equal(actual,expected,label+' callable count');
  };
  try {
    currentPhase='adaptive: bootstrap';
    await page.addInitScript(()=>Object.defineProperty(document,'visibilityState',{configurable:true,get:()=> 'visible'}));
    const start=performance.now();
    await login(page,viewer);
    await until('adaptive directional bootstrap',()=>reads(start),Boolean,30_000);
    await page.locator('app-user-activity-hub a[href="/friends/requests"]').click();
    await page.waitForURL(url=>url.pathname==='/friends/requests');
    await page.getByRole('tab',{name:/Enviadas/}).click();
    await page.getByText('Nenhuma solicitação enviada',{exact:true}).waitFor({state:'visible'});
    await observe('visible',65_000,0);
    await visible('hidden');
    await observe('hidden',65_000,0);
    currentPhase='adaptive: foreground';
    let begin=performance.now();
    await visible('visible');
    await until('adaptive foreground reconciliation',()=>reads(begin),Boolean,20_000);
    adaptiveSamples.foreground={convergenceMs:elapsed(begin)};
    await page.context().setOffline(true);
    await observe('offline',65_000,0);
    currentPhase='adaptive: reconnect';
    begin=performance.now();
    await page.context().setOffline(false);
    await until('adaptive reconnect reconciliation',()=>reads(begin),Boolean,30_000);
    adaptiveSamples.reconnect={convergenceMs:elapsed(begin)};
    await signInWithEmailAndPassword(auth,email(viewer),password);
    currentPhase='adaptive: canonical outbound';
    begin=performance.now();
    assert.equal((await httpsCallable(functions,'sendFriendRequest')({targetUid:target})).data.status,'pending');
    const card=page.locator('.request-card--outbound[aria-labelledby="request-outbound-'+viewer+'_'+target+'"]');
    await card.waitFor({state:'visible',timeout:20_000});
    const canonical=origins().filter(row=>row.atMs>=begin&&row.event==='start'&&row.reason==='canonical-event');
    assert.equal(canonical.filter(row=>row.direction==='outbound').length,1);
    assert.equal(canonical.filter(row=>row.direction==='inbound').length,0);
    adaptiveSamples.canonical={convergenceMs:elapsed(begin),outbound:1,inbound:0};
    currentPhase='adaptive: logout';
    await logout(page);
    await observe('anonymous',185_000,0);
    pass('adaptive polling healthy foreground, controlled hidden input, offline, recovery and directional invalidation');
  } finally {
    await page.context().setOffline(false).catch(()=>{});
    await page.context().close();
  }
}


async function certifyConcurrency() {
  const [viewer,target,independent]=['s','t','u'].map(uid);
  for(const [index,user] of [viewer,target,independent].entries()) {
    await adminAuth.createUser({uid:user,email:email(user),password,emailVerified:true});
    await until('concurrency registration seed',()=>db.doc('users/'+user).get(),snap=>snap.exists);
    await seedPublicMediaCompliance(db,[user]);
    const nickname='Browser Concurrent '+index;
    const profile={uid:user,nickname,nicknameNormalized:nickname.toLowerCase(),gender:'mulher',
      identityCode:'mulher',identityCatalogVersion:1,orientation:'bissexual',role:'free',
      municipio:'Rio de Janeiro',estado:'RJ',createdAt:new Date(),updatedAt:new Date()};
    await db.doc('users/'+user).set({...profile,emailVerified:true,loginAllowed:true,accountLocked:false},{merge:true});
    await db.doc('public_profiles/'+user).set(profile);
    await db.doc('preferences/'+user).set({notificationPreferences:{connections:false}},{merge:true});
  }

  const a=await newPage('concurrency-tab-a');
  const b=await newPage('concurrency-tab-b',undefined,a.context());
  const c=await newPage('concurrency-peer');
  const tabs=[a,b,c];
  const names=['concurrency-tab-a','concurrency-tab-b','concurrency-peer'];
  const rows=()=>pendingAttempts.filter(row=>concurrencyContexts.has(row.context));
  const origins=()=>pendingOrigins.filter(row=>concurrencyContexts.has(row.context));
  const resources=()=>pendingResources.filter(row=>concurrencyContexts.has(row.context));
  const side=(page,name)=>page.locator('#app-sidebar').getByRole('link',{name,exact:true});
  const activity=(page,path)=>page.locator('app-user-activity-hub a[href="'+path+'"]');
  const requestList=async page=>{
    if(new URL(page.url()).pathname!=='/friends/requests') {
      // Chat has no activity hub. The actual sidebar requests link works
      // across authenticated modules, including the profile destination.
      await page.locator('#app-sidebar a.universal-sidebar__link[href="/friends/requests"]').click();
      await page.waitForURL(url=>url.pathname==='/friends/requests');
    }
    await page.getByRole('tab',{name:/Enviadas/}).click();
  };
  const card=page=>page.locator('.request-card--outbound[aria-labelledby="request-outbound-'+viewer+'_'+target+'"]');
  const takeStage=async(label,work)=>{
    currentPhase='concurrency: '+label;
    const begin=performance.now(),before=rows().length;
    await work(begin);
    concurrencySamples.stages.push({phase:label,elapsedMs:elapsed(begin),attempts:rows().length-before});
  };
  const capture=async(label)=>{
    for(const [i,page] of tabs.entries()) {
      // CDP diagnostics are Chromium-only. Logical resource assertions below
      // remain mandatory on every engine; unavailable metrics are never zero.
      if(browserEngine!=='chromium') {
        concurrencySamples.resources.push({phase:label,context:names[i],metrics:null,metricsUnavailable:'chromium-cdp-only'});
        continue;
      }
      const session=await page.context().newCDPSession(page);
      try {
        await session.send('Performance.enable');
        const {metrics}=await session.send('Performance.getMetrics');
        const selected=Object.fromEntries(metrics.filter(m=>['JSHeapUsedSize','JSHeapTotalSize','Nodes','Documents','JSEventListeners','TaskDuration'].includes(m.name)).map(m=>[m.name,m.value]));
        concurrencySamples.resources.push({phase:label,context:names[i],metrics:selected});
      } finally {await session.detach();}
    }
  };
  const waitBootstrap=begin=>until('all three directional bootstraps',()=>names.every(context=>['inbound','outbound'].every(direction=>
    rows().some(row=>row.context===context&&row.direction===direction&&row.startMs>=begin&&row.httpStatus===200))),Boolean,85_000);
  let releaseHold;
  const gate=new Promise(resolve=>{releaseHold=resolve;});
  let held=null,holdError=null,mode='pass';
  await a.route('**/getPendingFriendRequests',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(mode!=='hold'||url.hostname!=='127.0.0.1'||url.port!=='15001'||req.method()!=='POST'||
        req.postDataJSON()?.data?.direction!=='outbound') return route.fallback();
    mode='pass';
    try {
      const response=await route.fetch({timeout:20_000});
      assert.equal(response.status(),200);
      const body=await response.json();
      assert.ok((body.result??body.data)?.items?.some(item=>item.id===viewer+'_'+target));
      held={attempt:requestStarts.get(req),at:performance.now()};
      await gate;
      await route.fulfill({response});
    } catch(error) {
      holdError=error;
      await route.abort().catch(()=>{});
    }
  });
  try {
    await takeStage('three tabs, two identities',async begin=>{
      await Promise.all([login(a,viewer),login(c,independent)]);
      // A second tab in the same browser context. Respect actual auth persistence:
      // if this environment uses tab-local auth, authenticate using the real form.
      await b.goto(BASE+'/friends/requests');
      await until('second tab route or login',()=>new URL(b.url()).pathname,path=>path==='/login'||path==='/friends/requests');
      if(new URL(b.url()).pathname==='/login') await loginFromCurrentPage(b,viewer);
      await waitBootstrap(begin);
      await Promise.all(tabs.map(requestList));
      await Promise.all(tabs.map(page=>page.getByText('Nenhuma solicitação enviada',{exact:true}).waitFor({state:'visible'})));
      await capture('bootstrap');
    });
    await takeStage('concurrent modules',async begin=>{
      await Promise.all([
        side(a,'Abrir mensagens diretas').click(),
        activity(b,'/notificacoes').click(),
        side(c,'Grupo coletivo persistente com membros, regras, mural, moderação e recursos de interação próprios.').click()
      ]);
      await Promise.all([a.locator('.chat-shell').waitFor(),b.getByRole('heading',{name:'Notificações',exact:true}).waitFor(),c.locator('app-community-discovery-page').waitFor()]);
      // A direct profile link is explicitly counted as a document load, not SPA.
      const profileStarted = performance.now();
      await b.goto(BASE+'/perfil/'+target);
      await b.locator('#profile-heading').waitFor();
      concurrencySamples.profileHeadingMs = elapsed(profileStarted);
      console.log('Concurrent profile heading (ms)', concurrencySamples.profileHeadingMs);
      await Promise.all(tabs.map(requestList));
      await until('profile document directional reads',()=>['inbound','outbound'].every(direction=>
        rows().some(row=>row.context===names[1]&&row.direction===direction&&row.startMs>=begin&&row.httpStatus===200)),Boolean,30_000);
      await Promise.all(tabs.map(page=>page.getByText('Nenhuma solicitação enviada',{exact:true}).waitFor({state:'visible'})));
      await capture('modules');
    });
    // No harness quota reservation: the application must coordinate admission.
    await takeStage('canonical burst with held old epoch',async begin=>{
      await signInWithEmailAndPassword(auth,email(viewer),password);
      mode='hold';
      const sent=(await httpsCallable(functions,'sendFriendRequest')({targetUid:target})).data;
      assert.equal(sent.status,'pending');
      await until('held actual first epoch',()=>{if(holdError)throw holdError;return held;},Boolean,85_000);
      assert.ok(held.attempt);
      await card(b).waitFor({state:'visible',timeout:85_000});
      concurrencySamples.convergences.push({event:'send',context:names[1],ms:elapsed(begin)});
      assert.equal(await card(c).count(),0);
      const cancelAt=performance.now();
      assert.equal((await httpsCallable(functions,'cancelFriendRequest')({requestId:sent.requestId})).data.status,'canceled');
      await Promise.all([
        (async()=>{
          await card(b).waitFor({state:'hidden',timeout:85_000});
          await until('new epoch HTTP on second tab',()=>rows().some(row=>row.context===names[1]&&row.direction==='outbound'&&row.startMs>=cancelAt&&row.httpStatus===200),Boolean,85_000);
          concurrencySamples.convergences.push({event:'cancel',context:names[1],ms:elapsed(cancelAt)});
        })(),
        (async()=>{
          await until('new epoch HTTP on held tab',()=>rows().some(row=>row.context===names[0]&&row.direction==='outbound'&&row.startMs>=cancelAt&&row.httpStatus===200),Boolean,85_000);
          await a.getByText('Nenhuma solicitação enviada',{exact:true}).waitFor({state:'visible',timeout:85_000});
          concurrencySamples.convergences.push({event:'cancel',context:names[0],ms:elapsed(cancelAt)});
        })()
      ]);
      releaseHold();
      await until('held epoch delivered',()=>{if(holdError)throw holdError;return held.attempt.httpStatus===200;},Boolean,20_000);
      await sleep(500);
      for(const page of tabs) assert.equal(await card(page).count(),0,'Stale or cross-identity request visible');
      const starts=origins().filter(row=>row.atMs>=begin&&row.event==='start'&&row.reason==='canonical-event');
      assert.equal(starts.filter(row=>row.context===names[0]&&row.direction==='outbound').length,2);
      assert.equal(starts.filter(row=>row.context===names[1]&&row.direction==='outbound').length,2);
      assert.equal(starts.filter(row=>row.direction==='inbound'||row.context===names[2]).length,0);
      concurrencySamples.held={durationMs:elapsed(held.at),httpStatus:held.attempt.httpStatus,obsoleteVisible:false};
    });
    await takeStage('simultaneous reconnect',async()=>{
      await Promise.all([setVerifiedOffline(a,true),setVerifiedOffline(c,true)]);
      await b.waitForFunction(()=>navigator.onLine===false,undefined,{timeout:10_000});
      await sleep(1_000);
      const begin=performance.now();
      await Promise.all([setVerifiedOffline(a,false),setVerifiedOffline(c,false)]);
      await b.waitForFunction(()=>navigator.onLine===true,undefined,{timeout:10_000});
      await waitBootstrap(begin);
      concurrencySamples.convergences.push({event:'reconnect-all',context:'all',ms:elapsed(begin)});
      await capture('reconnected');
    });
    // Verify the logical listener/clock balance per live document. Disposed
    // documents can disappear without a JS teardown event: do not infer one.
    for(const name of names) {
      const doc=Math.max(...resources().filter(row=>row.context===name).map(row=>row.document));
      assert.ok(Number.isFinite(doc),'Resource tracing unavailable: '+name);
      const balance={listener:0,inbound:0,outbound:0},peak={listener:0,inbound:0,outbound:0};
      for(const row of resources().filter(row=>row.context===name&&row.document===doc)) {
        balance[row.resource]+=row.event==='open'?1:-1;
        assert.ok(balance[row.resource]>=0,'Unmatched resource closure');
        peak[row.resource]=Math.max(peak[row.resource],balance[row.resource]);
      }
      assert.ok(Object.values(peak).every(value=>value<=1),'Multiple logical clocks/listeners per live document');
      concurrencySamples.resources.push({context:name,document:doc,balance,peak});
    }
    await takeStage('logout all contexts',async begin=>{
      await logout(a);
      // Shared local auth may already have signed B out; tab-local auth may not.
      await until('second tab authenticated or logged out',()=>new URL(b.url()).pathname,path=>path==='/login'||path==='/friends/requests',20_000);
      if(new URL(b.url()).pathname!=='/login'&&await b.locator('.account-menu__summary').isVisible()) {
        await logout(b).catch(async error=>{if(new URL(b.url()).pathname!=='/login')throw error;});
      }
      await logout(c);
      await Promise.all(tabs.map(page=>page.locator('#email').waitFor({state:'visible'})));
      await until('consumer teardown each tab',()=>names.every(context=>['inbound','outbound'].every(direction=>
        origins().some(row=>row.context===context&&row.direction===direction&&row.event==='unsubscribe'&&row.atMs>=begin))),Boolean,20_000);
      const before=rows().length;
      await sleep(185_000);
      assert.equal(rows().length,before,'Orphan concurrent polling after logout');
      concurrencySamples.anonymous={observedMs:185_000,attempts:0};
    });
    const quotaWaits=origins().filter(row=>row.event==='signal'&&row.reason==='quota-wait');
    concurrencySamples.admission={waitSignals:quotaWaits.length,contexts:quotaWaits.reduce((acc,row)=>{
      acc[row.context]=(acc[row.context]??0)+1;return acc;
    },{}),harnessBudgetWaits:0};
    const decisions=pendingAdmissionDecisions.filter(row=>concurrencyContexts.has(row.context));
    concurrencySamples.admission.decisions=decisions.reduce((acc,row)=>{
      acc[row.decision]=(acc[row.decision]??0)+1;return acc;
    },{});
    console.log('Concurrency admission decisions '+JSON.stringify(concurrencySamples.admission));
    assert.ok(quotaWaits.length>0,'Unpaced workload never exercised application admission');
    assert.equal(rows().filter(row=>row.httpStatus===429).length,0,'Concurrent workload exceeded unchanged read quota');
    pass('concurrent tabs and modules, directional burst, stale epoch discard, reconnect and teardown');
  } catch(error) {
    await Promise.allSettled(tabs.map((page,index)=>screenshot(page,names[index]+'-failure')));
    throw error;
  } finally {
    releaseHold();
    await Promise.allSettled([a.context().close(),c.context().close()]);
    const events=rows().flatMap(row=>{
      const terminal=row.responseMs??row.failureMs;
      return [{at:row.startMs,delta:1},...(terminal===null?[]:[{at:row.startMs+terminal,delta:-1}])];
    }).sort((a,b)=>a.at-b.at||b.delta-a.delta);
    let active=0,peak=0;
    for(const event of events){active+=event.delta;peak=Math.max(peak,active);}
    concurrencySamples.transport={peakObservedOpenAttempts:peak,unsettled:rows().filter(row=>row.httpStatus===null&&!row.transportFailure).length,
      httpLatency:sampleSummary(rows().filter(row=>row.responseMs!==null).map(row=>row.responseMs)),
      convergence:sampleSummary(concurrencySamples.convergences.map(row=>row.ms))};
  }
}

const seedLegacyMigration=(page,user)=>page.evaluate(async user=>{
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(user));
    const key=Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
    const now=Date.now(),snapshot=JSON.stringify({[key]:Array(10).fill(now)});
    localStorage.setItem('friendship.pending-read-admission.v1',snapshot);
    return {key,snapshot,now,expiresAt:now+65_000};
  },user);
const inspectLegacyMigration=(page,fixture)=>page.evaluate(async({key,snapshot,now})=>{
    const db=await new Promise((resolve,reject)=>{
      const req=indexedDB.open('friendship.pending-read-admission.v2',1);
      req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
      req.onblocked=()=>reject(new Error('Migration database blocked'));
    });
    try {
      const state=await new Promise((resolve,reject)=>{
        const tx=db.transaction('admission','readonly');
        const req=tx.objectStore('admission').get('ledger');
        req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
      });
      const imported=(state?.accounts?.[key]??[]).filter(entry=>entry.id.startsWith('00000000-0000-0000-0000-'));
      return {marked:state?.legacyImported===true,imported:imported.length,
        unique:new Set(imported.map(entry=>entry.id)).size,
        unchangedAnchors:imported.every(entry=>entry.anchor===now&&entry.settled===true),
        originalPreserved:localStorage.getItem('friendship.pending-read-admission.v1')===snapshot};
    }finally{db.close();}
  },fixture);
const expectedLegacyMigration={marked:true,imported:10,unique:10,unchangedAnchors:true,originalPreserved:true};

// Isolated migration workload; the preserved integrated load is unchanged.
async function certifyBrowserMigration() {
  const names=['migration-a','migration-b'];
  const a=await newPage(names[0]);
  const b=await newPage(names[1],undefined,a.context());
  const tabs=[a,b];
  const rows=()=>pendingAttempts.filter(row=>names.includes(row.context));
  const events=()=>pendingAdmission.filter(row=>names.includes(row.context));
  const wire=[];
  for(const [index,page] of tabs.entries()) page.on('request',request=>{
    const url=new URL(request.url());
    if(url.hostname==='127.0.0.1'&&url.port==='15001'&&
       url.pathname.split('/').at(-1)==='getPendingFriendRequests'&&request.method()==='POST') {
      wire.push({context:names[index],version:request.postDataJSON()?.data?.admissionVersion,at:Date.now()});
    }
  });
  try {
    currentPhase='migration: concurrent first admission';
    await Promise.all(tabs.map(page=>page.goto(BASE+'/login')));
    const fixture=await seedLegacyMigration(a,aUid);
    await loginFromCurrentPage(a,aUid);
    await b.goto(BASE+'/friends/requests');
    await until('second tab route or login',()=>new URL(b.url()).pathname,path=>path==='/login'||path==='/friends/requests');
    if(new URL(b.url()).pathname==='/login')await loginFromCurrentPage(b,aUid);
    await until('both tabs waiting on imported quota',()=>names.every(context=>
      events().some(row=>row.context===context&&row.event==='waiting')),Boolean,30_000);
    assert.ok(Date.now()<fixture.expiresAt,'Both tabs must wait before renewal');
    assert.equal(wire.length,0,'No HTTP permit before imported quota renewal');
    assert.deepEqual(await inspectLegacyMigration(a,fixture),expectedLegacyMigration);
    assert.deepEqual(await inspectLegacyMigration(b,fixture),expectedLegacyMigration);
    currentPhase='migration: reload while waiting';
    const previousDocument=mountedDocumentNumbers.get(b);
    await b.reload();
    if(new URL(b.url()).pathname==='/login')await loginFromCurrentPage(b,aUid);
    await until('new document waiting on same imported quota',()=>events().some(row=>
      row.context===names[1]&&row.document!==previousDocument&&row.event==='waiting'),Boolean,30_000);
    assert.ok(Date.now()<fixture.expiresAt,'Reload must remain inside imported quota window');
    assert.equal(wire.length,0,'Reload must not create quota');
    assert.deepEqual(await inspectLegacyMigration(b,fixture),expectedLegacyMigration);
    currentPhase='migration: reactive recovery';
    await until('both directional reads after migration',()=>names.every(context=>
      ['inbound','outbound'].every(direction=>rows().some(row=>row.context===context&&row.direction===direction&&row.httpStatus===200))),Boolean,85_000);
    assert.ok(wire.every(row=>row.version===2&&row.at>=fixture.expiresAt),'Only V2 may start after quota renewal');
    for(const page of tabs){
      if(new URL(page.url()).pathname!=='/friends/requests'){
        await page.locator('#app-sidebar a.universal-sidebar__link[href="/friends/requests"]').click();
        await page.waitForURL(url=>url.pathname==='/friends/requests');
      }
      await page.getByRole('tab',{name:/Recebidas/}).click();
    }
    await signInWithEmailAndPassword(auth,email(cUid),password);
    const sent=(await httpsCallable(functions,'sendFriendRequest')({targetUid:aUid})).data;
    assert.equal(sent.status,'pending');
    const card=page=>page.locator('.request-card--inbound[aria-labelledby="request-inbound-'+sent.requestId+'"]');
    await Promise.all(tabs.map(page=>card(page).waitFor({state:'visible',timeout:85_000})));
    assert.deepEqual(await inspectLegacyMigration(a,fixture),expectedLegacyMigration);
    assert.deepEqual(await inspectLegacyMigration(b,fixture),expectedLegacyMigration);
    await reconcilePendingTransportEvidence();
    const accounting=summarizePendingAttempts(rows());
    assert.equal(accounting.unsettled,0);
    assert.equal(accounting.httpFailures,0);
    // Record functional evidence even when the independent runtime gate fails.
    // The final migration-only gate still rejects every native error/pageerror.
    const result={status:'FUNCTIONAL_PASS',browserEngine,browserName,imported:10,uniqueImports:10,tabs:2,
      reloadPreserved:true,noEarlyTransport:true,canonicalEventBothTabs:true,admissionVersion:2,accounting};
    writeFileSync(resolve(out,'migration-result.json'),JSON.stringify(result,null,2));
    console.log('Browser migration evidence '+JSON.stringify(result));
    console.log('Functional checks passed: atomic migration before transport, concurrent tabs, reload and reactive recovery');
  }finally{await a.context().close();}
}

// Synthetic version fence only; recovery uses the real emulator and UI.
async function certifyCanonicalApplicationReload() {
  const name='migration-canonical-reload';
  const page=await newPage(name,{width:390,height:844});
  let fenced=true, rejected=0;
  await page.route('**/getPendingFriendRequests',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(!fenced||url.hostname!=='127.0.0.1'||url.port!=='15001'||request.method()!=='POST')return route.fallback();
    rejected++;
    await route.fulfill({status:400,contentType:'application/json',
      headers:{'access-control-allow-origin':BASE},
      body:JSON.stringify({error:{status:'FAILED_PRECONDITION',message:'Version upgrade required',
        details:{reason:'pending-read-admission-upgrade-required',minimumAdmissionVersion:2}}})});
  });
  try {
    currentPhase='migration: canonical application reload';
    await login(page,cUid);
    const dialog=page.getByRole('dialog',{name:'Atualização necessária',exact:true});
    await dialog.waitFor({state:'visible',timeout:60_000});
    assert.ok(rejected>0,'Version fence must reach the application');
    const previous=mountedDocumentNumbers.get(page);
    assert.ok(previous>0);
    await page.evaluate(()=>localStorage.setItem('certification-reload-marker','preserve'));
    await dialog.getByRole('button',{name:'Agora não',exact:true}).click();
    await dialog.waitFor({state:'hidden'});
    assert.equal(mountedDocumentNumbers.get(page),previous,'Cancellation must preserve document');
    // A fresh document receives the same fence; only the confirmed action
    // below is counted as the application-driven reload.
    await page.reload();
    await dialog.waitFor({state:'visible',timeout:60_000});
    const beforeConfirmation=mountedDocumentNumbers.get(page);
    assert.notEqual(beforeConfirmation,previous);
    fenced=false;
    await dialog.getByRole('button',{name:'Atualizar agora',exact:true}).click();
    await until('confirmed canonical reload',()=>mountedDocumentNumbers.get(page),n=>n>beforeConfirmation,30_000);
    await until('authenticated recovery after confirmed reload',()=>pendingAttempts.some(row=>
      row.context===name&&row.document>beforeConfirmation&&row.httpStatus===200),Boolean,85_000);
    assert.notEqual(new URL(page.url()).pathname,'/login');
    assert.equal(await page.evaluate(()=>localStorage.getItem('certification-reload-marker')),'preserve');
    assert.equal(mountedDocumentNumbers.get(page),beforeConfirmation+1,'Exactly one confirmed document replacement');
    await dialog.waitFor({state:'hidden'});
    const result={status:'FUNCTIONAL_PASS',rejected,cancelPreserved:true,confirmedReload:true,authenticatedRecovery:true,storagePreserved:true};
    writeFileSync(resolve(out,'canonical-reload-result.json'),JSON.stringify(result,null,2));
    console.log('Canonical reload evidence '+JSON.stringify(result));
  }finally{await page.context().close();}
}

// A separate authenticated document proves cancellation of an imported
// quota wait, not a directly seeded V2 ledger. No transport may outlive logout.
async function certifyMigrationCancellation() {
  const name='migration-cancellation';
  const page=await newPage(name);
  const events=()=>pendingAdmission.filter(row=>row.context===name);
  const rows=()=>pendingAttempts.filter(row=>row.context===name);
  const key=row=>row.document+':'+row.operation+':'+row.direction;
  try {
    currentPhase='migration: imported quota cancellation';
    await page.goto(BASE+'/login');
    const fixture=await seedLegacyMigration(page,bUid);
    await loginFromCurrentPage(page,bUid);
    await until('both directions waiting on imported quota',()=>['inbound','outbound'].every(direction=>
      events().some(row=>row.direction===direction&&row.event==='waiting')),Boolean,25_000);
    assert.deepEqual(await inspectLegacyMigration(page,fixture),expectedLegacyMigration);
    const waiting=[...new Set(events().filter(row=>row.event==='waiting').map(key))];
    assert.ok(waiting.length>=2);
    assert.equal(rows().length,0,'Imported quota must prevent transport');
    await logout(page);
    assert.ok(Date.now()<fixture.expiresAt,'Logout must occur before imported quota renewal');
    await until('all imported quota waits cancelled',()=>waiting.every(id=>
      events().some(row=>key(row)===id&&row.event==='cancelled')),Boolean,20_000);
    await sleep(Math.max(0,fixture.expiresAt-Date.now())+5_000);
    assert.equal(rows().length,0,'Old session started transport after logout and quota renewal');
    assert.ok(waiting.every(id=>!events().some(row=>key(row)===id&&row.event==='transport-started')));
    assert.deepEqual(await inspectLegacyMigration(page,fixture),expectedLegacyMigration);
    const result={status:'FUNCTIONAL_PASS',waiting:waiting.length,cancelled:waiting.length,
      transportAttempts:rows().length,observedPastRenewalMs:5_000,legacyPreserved:true};
    writeFileSync(resolve(out,'migration-cancellation-result.json'),JSON.stringify(result,null,2));
    console.log('Migration cancellation evidence '+JSON.stringify(result));
  }finally{await page.context().close();}
}

try {
  for (const user of [aUid,bUid,cUid]) {
    await adminAuth.createUser({uid:user,email:email(user),password,emailVerified:true});
    // Wait for the real registration trigger, then materialize a completed
    // synthetic account using the shared compliance fixture.
    await until('registration seed',()=>db.doc('users/'+user).get(),s=>s.exists);
  }
  await seedPublicMediaCompliance(db,[aUid,bUid,cUid]);
  for (const [user,nickname] of [[aUid,'Browser Pessoa A'],[bUid,'Browser Pessoa B'],[cUid,'Browser Pessoa C']]) {
    const profile = {uid:user, nickname, nicknameNormalized:nickname.toLowerCase(),
      gender:'mulher',identityCode:'mulher',identityCatalogVersion:1,orientation:'bissexual',
      role:'free',municipio:'Rio de Janeiro',estado:'RJ',createdAt:new Date(),updatedAt:new Date()};
    await db.doc('users/'+user).set({...profile,emailVerified:true,loginAllowed:true,accountLocked:false},{merge:true});
    await db.doc('public_profiles/'+user).set(profile);
  }
  await Promise.all([
    db.doc('users/'+aUid+'/friends/'+bUid).set({accepted:true,friendUid:bUid,since:new Date(),lastInteractionAt:new Date()}),
    db.doc('users/'+bUid+'/friends/'+aUid).set({accepted:true,friendUid:aUid,since:new Date(),lastInteractionAt:new Date()}),
  ]);
  await signInWithEmailAndPassword(auth,email(bUid),password);
  const chatId = (await httpsCallable(functions,'ensureDirectChat')({otherUserUid:aUid})).data.chatId;
  assert.ok(chatId);
  const notificationTitle='Browser Chat notification '+id;
  const notice = db.doc('notifications/browser-'+id);
  await notice.set({userId:aUid,type:'chat',title:notificationTitle,body:'Synthetic browser navigation',
    route:'/chat?openChatId='+encodeURIComponent(chatId),createdAt:new Date(),updatedAt:new Date(),readAt:null,read:false});
  server = spawn(process.execPath,['node_modules/@angular/cli/bin/ng.js','serve','--configuration=dev-emu-chat-certification','--host=127.0.0.1','--port=4200'],{stdio:['ignore','pipe','pipe']});
  server.stdout.pipe(log,{end:false});
  server.stderr.pipe(log,{end:false});
  await until('Angular HTTP',async()=>{
    if(server.exitCode!==null) throw new Error('Angular exited: '+server.exitCode);
    try {return (await fetch(BASE+'/login')).ok;} catch {return false;}
  },Boolean,180_000);
  if(p3EndpointFile){
    const endpoint=readFileSync(p3EndpointFile,'utf8').trim();
    const url=new URL(endpoint);
    assert.equal(url.protocol,'ws:');
    assert.equal(url.hostname,'127.0.0.1');
    assert.ok(url.port&&url.pathname.length>1&&!url.username&&!url.password);
    browser=await browserType.connect(endpoint,{timeout:30_000});
  }else{
    browser=await browserType.launch({headless:true,...(browserChannel?{channel:browserChannel}:{})});
  }
  writeFileSync(resolve(out,'browser-version.json'),JSON.stringify({
    browser:browserName,engine:browserEngine,version:browser.version(),platform:process.platform,runnerKind,
    cdpMetrics:browserEngine==='chromium'
  },null,2));
  if(browserEngine==='webkit'){
    const transportProbe=await certifyWebKitNavigationTransport(browser);
    writeFileSync(resolve(out,'browser-navigation-transport-ab.json'),JSON.stringify(transportProbe,null,2));
    console.log('WebKit navigation transport A/B '+JSON.stringify(transportProbe));
    nativeXhrObserverControl=await certifyNativeXhrObserver(browser);
    writeFileSync(resolve(out,'browser-native-xhr-observer-control.json'),JSON.stringify(nativeXhrObserverControl,null,2));
    console.log('Browser native XHR observer control '+JSON.stringify(nativeXhrObserverControl));
  }
  if (bootstrapCandidate) {
    bootstrapObserverControl = await verifyBootstrapObserverControl(browser, BASE, bootstrapCandidate);
    writeFileSync(resolve(out, 'bootstrap-observer-control.json'), JSON.stringify(bootstrapObserverControl, null, 2));
    console.log('Bootstrap observer control '+JSON.stringify(bootstrapObserverControl));
    assert.equal(bootstrapObserverControl.status, 'BOOTSTRAP_OBSERVER_CONTROL_PASSED');
  }
  if(process.env.CHAT_BROWSER_MIGRATION_ONLY==='true'){
    await certifyBrowserMigration();
    await certifyMigrationCancellation();
    // The native candidate must retain its independent non-intercepted transport contract.
    if(!nativeLoopbackCandidate)await certifyCanonicalApplicationReload();
    if(nativeLoopbackCandidate){
      assert.ok(migrationRoutePolicy.loopbackRequests>0,'Candidate must exercise real local traffic');
      assert.equal(migrationRoutePolicy.loopbackRouted,0,'Candidate must bypass the explicit loopback route handler');
    }
    // Do not downgrade the WebKit runtime gate or filter navigation errors.
    assert.equal(nativeRuntimeFailures.length,0,'Unhandled native runtime exceptions during migration');
    assert.equal(browserErrors.filter(e=>e.type==='pageerror').length,0,'Unhandled browser exceptions during migration');
    if(browserEngine==='webkit')assert.equal(nativeXhrObserverControl?.status,'CONTROL_PASSED','WebKit XHR observer positive control');
    pass('atomic migration, concurrent tabs, reload, reactive recovery and logout cancellation');
    writeFileSync(resolve(out,'result.json'),JSON.stringify({status:'PASS',browserEngine,browserName,phases},null,2));
  }else{
  const a = await newPage('a');
  const b = await newPage('b');
  await Promise.all([login(a,aUid),login(b,bUid)]);
  // A enters through the actual notification UI; B opens the canonical route.
  await enterNotifications(a);
  await a.getByRole('button',{name:'Abrir notificação: '+notificationTitle,exact:true}).click();
  await ready(a);
  await openChat(b,chatId);
  pass('independent real Angular login and notification deep link');
  const more = a.getByRole('button',{name:'Carregar mais conversas',exact:true});
  await more.waitFor({state:'visible'});
  assert.ok((await more.boundingBox()).height >= 44,'Load more minimum touch target');
  await composer(a).fill('Draft during pagination');
  await more.click();
  await more.waitFor({state:'hidden'});
  await ready(a);
  assert.equal(await composer(a).inputValue(),'Draft during pagination');
  await composer(a).fill('');
  pass('progressive inbox preserves selected conversation and draft');
  assert.ok((await notice.get()).data().readAt != null,'Notification mark-read callable');
  const first='Browser message A '+id;
  await composer(a).fill(first);
  await send(a).click();
  await message(a,first).waitFor({state:'visible'});
  await message(b,first).waitFor({state:'visible'});
  const second='Browser reply B '+id;
  await composer(b).fill(second);
  await composer(b).press('Enter');
  await message(a,second).waitFor({state:'visible'});
  await message(b,second).waitFor({state:'visible'});
  pass('bilateral send and receive through real composer');
  // Sequential bidirectional UI workload below the production sender quota.
  // The receiving context remains independently authenticated throughout.
  const burst = [];
  for (let i=0;i<8;i++) {
    const sender = i%2===0 ? a : b;
    const receiver = i%2===0 ? b : a;
    const content = 'Browser perf '+id+' '+i;
    const start = performance.now();
    await composer(sender).fill(content);
    if(i%2===0) await send(sender).click(); else await composer(sender).press('Enter');
    await Promise.all([message(sender,content).waitFor({state:'visible'}),
      message(receiver,content).waitFor({state:'visible'})]);
    const ms = elapsed(start);
    performanceSamples.roundTrips.push({index:i, direction:i%2===0?'A-B':'B-A',ms});
    withinBudget('send and receive '+i,ms);
    burst.push(content);
  }
  // Use the actual rendered thread, excluding inbox previews, and verify order
  // and uniqueness, not merely the presence of the last message.
  for (const page of [a,b]) {
    const rendered = (await page.locator('app-chat-message .thread-message__content').allTextContents())
      .map(content=>content.trim()).filter(content=>burst.includes(content));
    assert.deepEqual(rendered,burst,'Ordered unique rendered workload');
  }
  const receiptStart = performance.now();
  await until('all workload receipts confirmed by Firestore',async()=>{
    const snap = await db.collection('chats/'+chatId+'/messages').get();
    const rows = snap.docs.map(doc=>doc.data()).filter(row=>burst.includes(row.content));
    return rows.length===burst.length && new Set(rows.map(row=>row.content)).size===burst.length &&
      rows.every(row=>row.status==='read');
  },Boolean,PHASE_BUDGET_MS);
  performanceSamples.receiptConvergenceMs = elapsed(receiptStart);
  withinBudget('receipt convergence',performanceSamples.receiptConvergenceMs);
  pass('ordered bidirectional workload and canonical read receipts');
  await screenshot(a,'a-desktop');
  // Test revocation while both UI contexts remain mounted. The real callable
  // is invoked by B's separate authenticated control SDK, not an Admin write.
  const draft='Private draft '+id;
  await composer(a).fill(draft);
  await httpsCallable(functions,'blockUser')({targetUid:aUid});
  for (const page of [a,b]) {
    await message(page,first).waitFor({state:'hidden'});
    await message(page,second).waitFor({state:'hidden'});
    await until('revoked composer',async()=> (await composer(page).count())===0 ||
      (await composer(page).getAttribute('aria-readonly'))==='true',Boolean);
    assert.equal(await page.locator('.conversation-card').count(),0);
  }
  if(await composer(a).count()) await until('revoked draft cleared',()=>composer(a).inputValue(),v=>v==='');
  await screenshot(a,'a-revoked');
  pass('live bilateral revocation without refresh and draft isolation');
  await httpsCallable(functions,'unblockUser')({targetUid:aUid});
  for (const page of [a,b]) {
    await page.locator('.conversation-card').first().waitFor({state:'visible'});
    // Reopen through the real list if selection was cleared on revocation.
    await page.locator('.conversation-card').first().click();
    await ready(page);
    await message(page,first).waitFor({state:'visible'});
  }
  pass('live recovery and retained authorized history');
  await logout(a);
  await login(a,cUid);
  await enterNotifications(a);
  await a.getByRole('heading',{name:'Notificações',exact:true}).waitFor();
  assert.equal(await a.getByText(notificationTitle,{exact:true}).count(),0);
  await a.goto(BASE+'/chat?openChatId='+encodeURIComponent(chatId));
  await a.locator('.chat-shell').waitFor();
  await until('C cannot compose',async()=> (await composer(a).count())===0 ||
    (await composer(a).getAttribute('aria-readonly'))==='true',Boolean);
  assert.equal(await message(a,first).count(),0);
  assert.equal(await message(a,second).count(),0);
  assert.equal(await a.locator('.conversation-card').count(),0);
  await message(b,first).waitFor({state:'visible'});
  pass('A to C session isolation and independent B history');
  await logout(a);
  await login(a,aUid);
  await openChat(a,chatId);
  await message(a,first).waitFor({state:'visible'});
  assert.equal(await composer(a).inputValue(),'');
  pass('A return with canonical history and no stale draft');
  // Simulate transport interruption in B only; the sender remains online.
  const offlineMessage = 'Browser offline recovery '+id;
  await b.context().setOffline(true);
  try {
    await composer(a).fill(offlineMessage);
    await send(a).click();
    await message(a,offlineMessage).waitFor({state:'visible'});
    assert.equal(await message(b,offlineMessage).count(),0,'Offline peer received unexpected new DOM content');
  } finally {
    await b.context().setOffline(false);
  }
  const recoveryStart = performance.now();
  // No refresh, navigation or SDK sign-in is performed in B.
  await message(b,offlineMessage).waitFor({state:'visible'});
  performanceSamples.recoveryMs = elapsed(recoveryStart);
  withinBudget('offline recovery',performanceSamples.recoveryMs);
  assert.equal(await message(b,offlineMessage).count(),1);
  pass('independent network recovery without reload or duplicate message');
  // Only after the original unauthorized C scenario, grant a second synthetic
  // friendship to exercise actual in-app switching between distinct histories.
  await Promise.all([
    db.doc('users/'+aUid+'/friends/'+cUid).set({accepted:true,friendUid:cUid,since:new Date(),lastInteractionAt:new Date()}),
    db.doc('users/'+cUid+'/friends/'+aUid).set({accepted:true,friendUid:aUid,since:new Date(),lastInteractionAt:new Date()}),
  ]);
  await signInWithEmailAndPassword(auth,email(aUid),password);
  const secondChat = (await httpsCallable(functions,'ensureDirectChat')({otherUserUid:cUid})).data.chatId;
  assert.ok(secondChat && secondChat!==chatId);
  const secondMarker = 'Browser alternate history '+id;
  await httpsCallable(functions,'sendDirectMessage')({chatId:secondChat,content:secondMarker,
    clientRequestId:randomUUID()});
  const cardB = a.locator('.conversation-card').filter({hasText:'Browser Pessoa B'});
  const cardC = a.locator('.conversation-card').filter({hasText:'Browser Pessoa C'});
  await cardB.waitFor({state:'visible'});
  await cardC.waitFor({state:'visible'});
  for (let i=0;i<6;i++) {
    const alternate = i%2===0;
    const target = alternate ? cardC : cardB;
    const expected = alternate ? secondMarker : offlineMessage;
    const forbidden = alternate ? offlineMessage : secondMarker;
    // A deliberate pointer dwell must not obscure the primary conversation
    // action with the independently available public profile preview.
    if (i===0) {
      await target.hover();
      await sleep(500);
      assert.equal(await a.locator('.public-user-preview__header').filter({visible:true}).count(),0,
        'Conversation hover must not open an intercepting profile preview');
    }
    const start = performance.now();
    await target.click();
    await message(a,expected).waitFor({state:'visible'});
    await message(a,forbidden).waitFor({state:'hidden'});
    await until('selected conversation',()=>target.getAttribute('aria-pressed'),value=>value==='true');
    const ms = elapsed(start);
    performanceSamples.switches.push({index:i,ms});
    withinBudget('conversation switch '+i,ms);
    assert.equal(await message(a,expected).count(),1);
  }
  await message(b,offlineMessage).waitFor({state:'visible'});
  assert.equal(await message(b,secondMarker).count(),0,'Other account exposed alternate history');
  pass('six in-app conversation switches with isolated histories and independent peer');
  await a.setViewportSize({width:390,height:844});
  await screenshot(a,'a-mobile');
  const metrics=await a.evaluate(()=>{
    const input=document.querySelector('.chat-shell__composer-main textarea');
    const button=document.querySelector('.chat-shell__send');
    return {width:innerWidth,scrollWidth:document.documentElement.scrollWidth,
      composerName:input?.getAttribute('aria-label'),sendHeight:button?.getBoundingClientRect().height ?? 0};
  });
  assert.ok(metrics.composerName,'Composer accessible name');
  assert.ok(metrics.scrollWidth<=metrics.width+1,'Horizontal overflow');
  assert.ok(metrics.sendHeight>=44,'Send action minimum touch target');
  pass('mobile layout and accessible composer');

  // Keep all 4.3A measurements above unchanged. The following independent
  // workload intentionally exceeds the 60-document realtime window.
  // Separate principals preserve the real per-user quotas. The preceding
  // burst can exhaust chat discovery and pending-request read budgets.
  // No ledger reset, quota increase, mocked authorization or retry bypass.
  for (const user of [dUid,eUid]) {
    await adminAuth.createUser({uid:user,email:email(user),password,emailVerified:true});
    await until('history registration seed',()=>db.doc('users/'+user).get(),s=>s.exists);
  }
  // The registration seed is hidden/interaction-blocked. Complete compliance
  // before publishing: otherwise the real discovery trigger can delete the fixture.
  await seedPublicMediaCompliance(db,[dUid,eUid]);
  for (const [user,nickname] of [[dUid,'Browser Pessoa D'],[eUid,'Browser Pessoa E']]) {
    const profile = {uid:user,nickname,nicknameNormalized:nickname.toLowerCase(),
      gender:'mulher',identityCode:'mulher',identityCatalogVersion:1,orientation:'bissexual',
      role:'free',municipio:'Rio de Janeiro',estado:'RJ',createdAt:new Date(),updatedAt:new Date()};
    await db.doc('users/'+user).set({...profile,emailVerified:true,loginAllowed:true,accountLocked:false},{merge:true});
    await db.doc('public_profiles/'+user).set(profile);
  }
  // A complete connection must be generated by the canonical backend.
  // Ordered queries require lastInteractionAt; the initial synthetic edges include it.
  await signInWithEmailAndPassword(auth,email(dUid),password);
  // Exercise all four canonical mutation events, independently of notification
  // preferences. The private revision contains only a direction-specific counter.
  const readRevision = async () => {
    const [requester,target] = await Promise.all([db.doc('users/'+dUid).get(),db.doc('users/'+eUid).get()]);
    return [requester.get('pendingFriendRequestsOutboundRevision') ?? 0,
      target.get('pendingFriendRequestsInboundRevision') ?? 0,
      requester.get('pendingFriendRequestsInboundRevision') ?? 0,
      target.get('pendingFriendRequestsOutboundRevision') ?? 0];
  };
  const initialRevision = await readRevision();
  const expectRevision = async (delta) => assert.deepEqual(await readRevision(),
    initialRevision.map((value,index)=>index<2 ? value+delta : value),'Canonical directional revision');
  const canceled = (await httpsCallable(functions,'sendFriendRequest')({targetUid:eUid})).data;
  await expectRevision(1);
  assert.equal((await httpsCallable(functions,'cancelFriendRequest')({requestId:canceled.requestId})).data.status,'canceled');
  await expectRevision(2);
  const declined = (await httpsCallable(functions,'sendFriendRequest')({targetUid:eUid})).data;
  await expectRevision(3);
  await signInWithEmailAndPassword(auth,email(eUid),password);
  assert.equal((await httpsCallable(functions,'declineFriendRequest')({requestId:declined.requestId})).data.status,'declined');
  await expectRevision(4);
  await signInWithEmailAndPassword(auth,email(dUid),password);
  const request = (await httpsCallable(functions,'sendFriendRequest')({targetUid:eUid})).data;
  await expectRevision(5);
  assert.equal(request.status,'pending');
  assert.ok(request.requestId);
  await signInWithEmailAndPassword(auth,email(eUid),password);
  const accepted = (await httpsCallable(functions,'acceptFriendRequest')({requestId:request.requestId})).data;
  assert.equal(accepted.status,'accepted');
  await expectRevision(6);
  console.log('PASS canonical directional invalidation counters for send, cancel, decline and accept');
  assert.equal(accepted.requesterUid,dUid);
  assert.equal(accepted.targetUid,eUid);
  for (const [owner,peer] of [[dUid,eUid],[eUid,dUid]]) {
    const edge = await db.doc('users/'+owner+'/friends/'+peer).get();
    assert.equal(edge.get('friendUid'),peer);
    assert.ok(edge.get('lastInteractionAt')?.toMillis()>0,'Canonical ordered friendship edge');
    assert.equal(edge.get('source'),'accepted-request');
  }
  pass('canonical bilateral friendship created through authenticated request and acceptance');
  await signInWithEmailAndPassword(auth,email(dUid),password);
  const historyChat = (await httpsCallable(functions,'ensureDirectChat')({otherUserUid:eUid})).data.chatId;
  assert.ok(historyChat && historyChat!==chatId && historyChat!==secondChat);
  const historyMarker = 'Browser canonical history '+id;
  await httpsCallable(functions,'sendDirectMessage')({chatId:historyChat,content:historyMarker,
    clientRequestId:randomUUID()});
  const initialSecond = await db.collection('chats/'+historyChat+'/messages').get();
  assert.equal(initialSecond.size,1);
  const initialMessage = initialSecond.docs[0];
  assert.equal(initialMessage.get('content'),historyMarker);
  const initialMs = initialMessage.get('timestamp').toMillis();
  const seeded = await seedHistory(historyChat,'history',104,initialMs-120_000,eUid,dUid);
  const initialExpected = [...seeded,initialMessage.id];
  assert.deepEqual(await canonicalIds(historyChat),initialExpected);
  // Complete the synthetic fixture BEFORE starting browser D. The same
  // authenticated backend boundary used by the application must see E,
  // and the real reconciliation transaction must materialize the viewer's
  // bilateral projection. No admin grant, mocked response or quota reset.
  // Legacy missing-projection recovery is covered by the independent Media
  // and Rules suites; this scenario starts from an established connection.
  const authorizedProfile = (await httpsCallable(functions,'getPublicProfilesPage')({uids:[eUid]})).data;
  assert.ok(Array.isArray(authorizedProfile.items) &&
    authorizedProfile.items.some(item=>item.uid===eUid),'History fixture: backend must authorize connected public profile');
  historyFixtureChecks.publicProfileAuthorized = true;
  const reconciled = (await httpsCallable(functions,'reconcilePublicMediaAccess')({ownerUid:eUid})).data;
  assert.equal(reconciled.reconciled,true,'History fixture: canonical bilateral reconciliation');
  const projection = await db.doc('public_media_access/'+dUid+'/owners/'+eUid).get();
  assert.equal(projection.get('version'),1,'History fixture: canonical bilateral version');
  assert.equal(projection.get('ownerUid'),eUid,'History fixture: correct projection owner');
  assert.equal(projection.get('available'),true,'History fixture: backend-confirmed bilateral access');
  historyFixtureChecks.bilateralProjectionConfirmed = true;
  console.log('History fixture prerequisites '+JSON.stringify(historyFixtureChecks));
  const d = await newPage('d-history');
  await login(d,dUid);
  // Real connected-profile CTA (no direct navigation to Chat or mocked callable).
  await d.goto(BASE+'/perfil/'+encodeURIComponent(eUid));
  const profileChat = d.getByRole('button',{name:'Conversar com Browser Pessoa E',exact:true});
  await profileChat.waitFor({state:'visible'});
  const profileStart = performance.now();
  await profileChat.click();
  await ready(d);
  await expectThread(d,initialExpected.slice(-60),'initial bounded window');
  historySamples.profileEntryMs = elapsed(profileStart);
  historySamples.initialCount = (await threadIds(d)).length;
  withinBudget('profile entry',historySamples.profileEntryMs);
  assert.equal(await message(d,offlineMessage).count(),0);
  pass('connected profile opens authorized chat and bounded 60-message window');

  await composer(d).fill('Draft during history pagination');
  for(const size of [80,100,105]) {
    const ms = await loadHistoryPage(d,older(d),'older history '+size);
    await expectThread(d,initialExpected.slice(-size),'ordered history '+size);
    assert.equal(await composer(d).inputValue(),'Draft during history pagination');
    historySamples.pagination.push({count:size,ms});
  }
  await older(d).waitFor({state:'hidden'});
  pass('105 messages through three cursor pages including equal timestamps and no duplicates');

  // New canonical message through real UI while the complete historical
  // pages remain mounted. This must not evict or reorder the loaded history.
  const liveMarker = 'Browser paginated live '+id;
  const liveStart = performance.now();
  await composer(d).fill(liveMarker);
  await composer(d).press('Enter');
  await message(d,liveMarker).waitFor({state:'visible'});
  const beforeOffline = await canonicalIds(historyChat);
  assert.equal(beforeOffline.length,106);
  assert.deepEqual(beforeOffline.slice(0,-1),initialExpected);
  await expectThread(d,beforeOffline,'live update with loaded history');
  historySamples.liveArrivalMs = elapsed(liveStart);
  withinBudget('live update with history',historySamples.liveArrivalMs);
  pass('real-time send retains previously paginated history');

  // Reenter the thread with a clean window; then exceed the window while D
  // alone is offline. Fixture write is atomic and all rows are synthetic.
  await openChat(d,historyChat);
  await expectThread(d,beforeOffline.slice(-60),'pre-interruption bounded window');
  const newestBefore = await db.doc('chats/'+historyChat+'/messages/'+beforeOffline.at(-1)).get();
  const offlineBase = newestBefore.get('timestamp').toMillis()+1000;
  let missed;
  await d.context().setOffline(true);
  try {
    missed = await seedHistory(historyChat,'offline',75,offlineBase,eUid,dUid);
    historySamples.offlineAdded = missed.length;
    assert.equal((await threadIds(d)).some(key=>missed.includes(key)),false,
      'New remote fixture unexpectedly visible while offline');
  } finally {
    await d.context().setOffline(false);
  }
  const recoveryStart2 = performance.now();
  await until('latest offline message restored',()=>threadIds(d),ids=>ids.includes(missed.at(-1)));
  historySamples.offlineRecoveryMs = elapsed(recoveryStart2);
  withinBudget('bulk offline latest recovery',historySamples.offlineRecoveryMs);
  // A confirmed transport reset may intentionally clear the previous window.
  // Recover via the explicit gap action when present; otherwise the ordinary
  // historical cursor must expose the complete contiguous history.
  const completeHistory = [...beforeOffline,...missed];
  assert.deepEqual(await canonicalIds(historyChat),completeHistory);
  while(await gap(d).isVisible()) {
    assert.ok(historySamples.gapPages<10,'Unbounded gap recovery');
    await loadHistoryPage(d,gap(d),'gap recovery');
    historySamples.gapPages++;
  }
  while((await threadIds(d)).length<completeHistory.length) {
    assert.ok(historySamples.recoveryPages<12,'Unbounded history recovery');
    await loadHistoryPage(d,older(d),'post-reconnect older history');
    historySamples.recoveryPages++;
  }
  await expectThread(d,completeHistory,'complete 181-message history after reconnect');
  await gap(d).waitFor({state:'hidden'});
  historySamples.recoveredCount = (await threadIds(d)).length;
  pass('75 remote messages during offline interval and complete 181-message history after reconnect');
  await screenshot(d,'d-history-recovered');

  // Revoke access after history is fully materialized; no historical rows
  // may survive in the mounted UI, while B retains its unrelated conversation.
  const revokeStart = performance.now();
  await httpsCallable(functions,'blockUser')({targetUid:eUid});
  const privateIds = new Set(completeHistory);
  await until('bulk history revoked',()=>threadIds(d),ids=>ids.every(key=>!privateIds.has(key)));
  await d.locator('.conversation-card').filter({hasText:'Browser Pessoa E'}).waitFor({state:'hidden'});
  historySamples.revocationMs = elapsed(revokeStart);
  withinBudget('bulk history revocation',historySamples.revocationMs);
  await message(b,offlineMessage).waitFor({state:'visible'});
  assert.equal((await threadIds(b)).some(key=>privateIds.has(key)),false);
  pass('live revocation purges loaded history without affecting independent chat');
  assert.equal(nativeRuntimeFailures.length,0,'Native runtime exceptions or unhandled rejections');
  assert.equal(browserErrors.filter(e=>e.type==='pageerror').length,0,'Unhandled browser exceptions');
  if(browserEngine==='webkit')assert.equal(nativeXhrObserverControl?.status,'CONTROL_PASSED','WebKit XHR observer positive control');
  // Preserve the original request handles while the contexts are alive.
  // Closing first may lose both the response and the requestfailed event,
  // especially for a read started during the history reconnection.
  await reconcilePendingTransportEvidence(row=>originalContexts.has(row.context),15_000);
  const discovery = [...callableCounts.values()].filter(row=>row.endpoint==='listDirectChatCandidates');
  const discoveryTotal = discovery.reduce((sum,row)=>sum+row.total,0);
  const discovery429 = discovery.reduce((sum,row)=>sum+row.rateLimited,0);
  console.log('Discovery response comparison '+JSON.stringify({
    baseline:60, baseline429:1, actual:discoveryTotal, delta:discoveryTotal-60, rateLimited:discovery429
  }));
  assert.ok(discoveryTotal>0,'Discovery instrumentation captured no requests');
  assert.ok(discoveryTotal<60,'Discovery must improve on the 60-request certified baseline');
  assert.equal(discovery429,0,'Discovery must not exhaust quota in the certified workload');
  const pendingRequests = [...callableCounts.values()].filter(row=>row.endpoint==='getPendingFriendRequests');
  const pendingTotal = pendingRequests.reduce((sum,row)=>sum+row.total,0);
  const pending429 = pendingRequests.reduce((sum,row)=>sum+row.rateLimited,0);
  console.log('Pending friendship reads '+JSON.stringify({total:pendingTotal,rateLimited:pending429,contexts:pendingRequests}));
  assert.ok(pendingTotal>0,'Pending friendship instrumentation captured no requests');
  assert.equal(pending429,0,'Pending friendship reads must not exhaust quota in the certified workload');
  const originalWorkload={discovery:discoveryTotal,pending:pendingTotal};
  assert.equal(pendingRequests.reduce((sum,row)=>sum+row.failed,0),0,'Original pending workload HTTP failures');
  await Promise.all([a.context().close(),b.context().close(),d.context().close()]);
  await reconcilePendingTransportEvidence(row=>originalContexts.has(row.context));
  const originalAttempts=summarizePendingAttempts(pendingAttempts.filter(row=>originalContexts.has(row.context)));
  assert.ok(originalAttempts.started>=pendingTotal,'Attempt counting must include completed responses');
  console.log('Pending friendship original attempt accounting '+JSON.stringify(originalAttempts));
  await certifyFriendshipPair('cancel-decline',['f','g'],['send','cancel','send','decline']);
  await certifyFriendshipPair('offline-accept',['h','i'],['offline-send','accept']);
  await certifySpaLifecycle();
  await certifyResilience();
  await certifyAdaptivePolling();
  await certifyConcurrency();
  // Separate controlled precondition: never add pacing to the six preserved loads.
  // Use a disposable browser context and the real application ledger, not mocked HTTP.
  currentPhase='admission cancellation';
  {
    const page=await newPage(admissionCancellationContext);
    const owner=uid('s');
    const rows=()=>pendingAttempts.filter(row=>row.context===admissionCancellationContext);
    const events=()=>pendingAdmission.filter(row=>row.context===admissionCancellationContext);
    try {
      await page.goto(BASE+'/login');
      const expiresAt=await page.evaluate(async user=>{
        const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(user));
        const key=Array.from(new Uint8Array(bytes),value=>value.toString(16).padStart(2,'0')).join('');
        const now=Date.now();
        const db=await new Promise((resolve,reject)=>{
          const open=indexedDB.open('friendship.pending-read-admission.v2',1);
          open.onupgradeneeded=()=>open.result.createObjectStore('admission');
          open.onsuccess=()=>resolve(open.result);
          open.onerror=()=>reject(open.error);
          open.onblocked=()=>reject(new Error('Cancellation fixture database blocked'));
        });
        try {
          await new Promise((resolve,reject)=>{
            const tx=db.transaction('admission','readwrite');
            const store=tx.objectStore('admission');
            const get=store.get('ledger');
            get.onsuccess=()=>{
              const ledger=get.result??{version:2,accounts:{}};
              if(ledger.version!==2||Object.keys(ledger.accounts).length!==0){tx.abort();return;}
              ledger.accounts[key]=Array.from({length:10},()=>({
                id:crypto.randomUUID(),reservedAt:now,anchor:now,settled:true
              }));
              store.put(ledger,'ledger');
            };
            tx.oncomplete=()=>resolve();
            tx.onabort=()=>reject(tx.error??new Error('Cancellation fixture transaction aborted'));
            tx.onerror=()=>reject(tx.error);
          });
        } finally {db.close();}
        return now+65_000;
      },owner);
      await loginFromCurrentPage(page,owner);
      await until('actual waiting admission before logout',()=>events().some(row=>row.event==='waiting'),Boolean,20_000);
      const waiting=events().filter(row=>row.event==='waiting');
      const key=row=>row.document+':'+row.operation+':'+row.direction;
      const waitingKeys=[...new Set(waiting.map(key))];
      assert.ok(waitingKeys.length>0);
      assert.equal(rows().length,0,'Unexpected transport while quota is saturated');
      await logout(page);
      assert.ok(Date.now()<expiresAt,'Logout did not occur during the admission window');
      await until('each observed waiting operation cancelled',()=>waitingKeys.every(id=>events().some(row=>key(row)===id&&row.event==='cancelled')),Boolean,20_000);
      assert.ok(waitingKeys.every(id=>!events().some(row=>key(row)===id&&row.event==='transport-started')));
      await sleep(Math.max(0,expiresAt-Date.now())+5_000);
      assert.equal(rows().length,0,'Cancelled admission started transport after quota renewed');
      Object.assign(admissionCancellationSamples,{waitingOperations:waitingKeys.length,cancelledOperations:waitingKeys.length,transportAttempts:rows().length,observedPastRenewalMs:5_000,controlledLedger:true,admissionVersion:2});
      pass('logout cancels individually traced quota waits before transport and after renewal');
    } finally {
      await page.context().close();
    }
  }
  await certifyFriendsPagination();
  await certifyProfileBlockFromUi();
  await certifyDiscoveryBlockAcrossTabs();
  if (cssCandidate) {
    // Flush observer/console events from still-open documents before evaluating.
    await Promise.all(pages.filter(({page}) => !page.isClosed()).map(({page}) => page.evaluate(() => true)));
    const evidence = classifyGlyphEvidence(cssCandidate, cssObserved);
    writeFileSync(resolve(out, 'css-candidate-runtime.json'), JSON.stringify(evidence, null, 2));
    assert.ok(evidence.retainedObserved.length > 0, 'No actual vendor glyph observed');
    assert.deepEqual(evidence.removedObserved, [], 'Removed glyph classes encountered during real application scenarios');
    console.log('CSS candidate runtime coverage '+JSON.stringify({retained: evidence.retainedObserved.length, removed: evidence.removedObserved.length}));
    const bootstrapEvidence = summarizeBootstrapRuntime(bootstrapCandidate, cssObserved, cssObserverDocuments, bootstrapObserverControl);
    writeFileSync(resolve(out, 'bootstrap-candidate-runtime.json'), JSON.stringify(bootstrapEvidence, null, 2));
    assert.deepEqual(bootstrapEvidence.removedObserved, [], 'Removed Bootstrap utilities encountered during real application scenarios');
    assert.notEqual(bootstrapEvidence.status, 'BOOTSTRAP_RUNTIME_REJECTED', 'Bootstrap observer control or natural observation instrumentation failed');
    console.log('Bootstrap candidate runtime coverage '+JSON.stringify({status: bootstrapEvidence.status, observerDocuments: cssObserverDocuments, retained: bootstrapEvidence.retainedObserved.length, removed: bootstrapEvidence.removedObserved.length}));
  }
  assert.equal(nativeRuntimeFailures.length,0,'Native runtime exceptions or unhandled rejections including friendship');
  assert.equal(browserErrors.filter(e=>e.type==='pageerror').length,0,'Unhandled browser exceptions including friendship');
  for(const endpoint of ['getPendingFriendRequests','listDirectChatCandidates']) {
    const rows=[...callableCounts.values()].filter(row=>row.endpoint===endpoint);
    assert.equal(rows.reduce((sum,row)=>sum+row.rateLimited,0),0,'No HTTP 429 including reactive workload: '+endpoint);
  }
  assert.ok(pendingAdmissionVersions.length>0,'Admission implementation trace missing');
  assert.ok(pendingAdmissionVersions.every(row=>row.version===2),'Integrated certification must exercise V2');
  assert.ok(pendingOrigins.some(row=>row.event==='start'&&row.reason==='session'),'Session origin tracing unavailable');
  assert.ok(pendingOrigins.some(row=>row.event==='start'&&row.reason==='canonical-event'),'Canonical origin tracing unavailable');
  assert.equal(pendingOrigins.filter(row=>row.event==='start'&&row.reason==='post-mutation').length,0,'No redundant pending friendship transport after local mutation');
  await reconcilePendingTransportEvidence();
  const terminalAccounting=summarizePendingAttempts(pendingAttempts);
  if (terminalAccounting.unsettled !== 0) {
    writePendingUnsettledEvidence();
  }
  assert.equal(terminalAccounting.unsettled,0,'Every pending attempt requires terminal transport evidence');
  assert.equal(terminalAccounting.httpFailures,0,'No pending request HTTP failures');
  const fullAttempts=summarizePendingAttempts(pendingAttempts.filter(row=>row.context!=='friends-pagination'&&row.context!==resilienceContext&&row.context!==adaptiveContext&&!concurrencyContexts.has(row.context)));
  const adaptiveAttempts=summarizePendingAttempts(pendingAttempts.filter(row=>row.context===adaptiveContext));
  const concurrencyAttempts=summarizePendingAttempts(pendingAttempts.filter(row=>concurrencyContexts.has(row.context)));
  const resilienceAttempts=summarizePendingAttempts(pendingAttempts.filter(row=>row.context===resilienceContext));
  console.log('Resilience evidence '+JSON.stringify({attempts:resilienceAttempts,samples:resilienceSamples}));
  const complementaryAttempts=summarizePendingAttempts(pendingAttempts.filter(isComplementary));
  const spaAttempts=summarizePendingAttempts(pendingAttempts.filter(row=>row.context===spaContext));
  console.log('Pending friendship SPA accounting '+JSON.stringify({attempts:spaAttempts,stages:spaSamples}));
  console.log('Pending friendship complete attempt accounting '+JSON.stringify(fullAttempts));
  console.log('Friendship reactive measurements '+JSON.stringify({originalWorkload,originalAttempts,complementaryAttempts,fullAttempts,samples:friendshipSamples,
    online:sampleSummary(friendshipSamples.filter(row=>!row.reconnect).flatMap(row=>[row.senderMs,row.receiverMs])),
    reconnect:sampleSummary(friendshipSamples.filter(row=>row.reconnect).map(row=>row.receiverMs))}));
  writeFileSync(resolve(out,'result.json'),JSON.stringify({status:'PASS',browserEngine,browserName,browserVersion:browser.version(),phases,metrics,performanceSamples,historySamples,friendshipSamples,originalWorkload,originalAttempts,complementaryAttempts,spaAttempts,spaSamples,fullAttempts,resilienceAttempts,resilienceSamples,adaptiveAttempts,adaptiveSamples,concurrencyAttempts,concurrencySamples,terminalAccounting,admissionCancellationSamples,baselineComparison:baselineComparison(),
    performanceSummary:{budgetMs:PHASE_BUDGET_MS,sendReceive:sampleSummary(performanceSamples.roundTrips.map(row=>row.ms)),
      conversationSwitch:sampleSummary(performanceSamples.switches.map(row=>row.ms))}},null,2));
  }
} catch(error) {
  writeFileSync(resolve(out,'result.json'),JSON.stringify({status:'FAIL',browserEngine,browserName,browserVersion:browser?.version()??null,phases,performanceSamples,historySamples,baselineComparison:baselineComparison(),error:String(error)},null,2));
  for(const {name,page} of pages) await screenshot(page,name+'-failure').catch(()=>{});
  throw error;
} finally {
  await Promise.allSettled([...accountingTasks]);
  writeFileSync(resolve(out,'resilience-samples.json'),JSON.stringify(resilienceSamples,null,2));
  writeFileSync(resolve(out,'adaptive-polling-samples.json'),JSON.stringify(adaptiveSamples,null,2));
  writeFileSync(resolve(out,'concurrency-samples.json'),JSON.stringify(concurrencySamples,null,2));
  writeFileSync(resolve(out,'pending-resource-trace.json'),JSON.stringify(pendingResources,null,2));
  writeFileSync(resolve(out,'shared-friends-watch-trace.json'),JSON.stringify(sharedFriendsTrace,null,2));
  writeFileSync(resolve(out,'shared-friends-watch-samples.json'),JSON.stringify(sharedFriendsSamples,null,2));
  console.log('Shared friends watch samples '+JSON.stringify(sharedFriendsSamples));
  writeFileSync(resolve(out,'pending-admission-trace.json'),JSON.stringify(pendingAdmission,null,2));
  writeFileSync(resolve(out,'pending-admission-decisions.json'),JSON.stringify(pendingAdmissionDecisions,null,2));
  writeFileSync(resolve(out,'pending-admission-ledger.json'),JSON.stringify(pendingAdmissionLedger,null,2));
  writeFileSync(resolve(out,'pending-admission-versions.json'),JSON.stringify(pendingAdmissionVersions,null,2));
  console.log('Admission implementation evidence '+JSON.stringify({v1:pendingAdmissionVersions.filter(row=>row.version===1).length,v2:pendingAdmissionVersions.filter(row=>row.version===2).length}));
  writeFileSync(resolve(out,'admission-cancellation-samples.json'),JSON.stringify(admissionCancellationSamples,null,2));
  console.log('Admission cancellation evidence '+JSON.stringify(admissionCancellationSamples));
  writeFileSync(resolve(out,'pending-read-trace.json'),JSON.stringify(pendingReadTrace,null,2));
  writeFileSync(resolve(out,'pending-read-origins.json'),JSON.stringify(pendingOrigins,null,2));
  writeFileSync(resolve(out,'pending-read-attempts.json'),JSON.stringify(pendingAttempts,null,2));
  const finalAccounting={original:summarizePendingAttempts(pendingAttempts.filter(row=>originalContexts.has(row.context))),complementary:summarizePendingAttempts(pendingAttempts.filter(isComplementary)),spa:summarizePendingAttempts(pendingAttempts.filter(row=>row.context===spaContext)),resilience:summarizePendingAttempts(pendingAttempts.filter(row=>row.context===resilienceContext)),adaptive:summarizePendingAttempts(pendingAttempts.filter(row=>row.context===adaptiveContext)),legacyTotal:summarizePendingAttempts(pendingAttempts.filter(row=>row.context!=='friends-pagination'&&row.context!==resilienceContext&&row.context!==adaptiveContext&&!concurrencyContexts.has(row.context))),previousFour:summarizePendingAttempts(pendingAttempts.filter(row=>row.context!==adaptiveContext&&!concurrencyContexts.has(row.context))),previousFive:summarizePendingAttempts(pendingAttempts.filter(row=>!concurrencyContexts.has(row.context))),concurrency:summarizePendingAttempts(pendingAttempts.filter(row=>concurrencyContexts.has(row.context))),all:summarizePendingAttempts(pendingAttempts)};
  writeFileSync(resolve(out,'pending-read-accounting.json'),JSON.stringify(finalAccounting,null,2));
  console.log('Pending friendship final accounting '+JSON.stringify(finalAccounting));
  console.log('SPA lifecycle stage evidence '+JSON.stringify(spaSamples));
  console.log('Resilience stage evidence '+JSON.stringify(resilienceSamples));
  console.log('Adaptive polling stage evidence '+JSON.stringify(adaptiveSamples));
  console.log('Concurrency stage evidence '+JSON.stringify(concurrencySamples));
  console.log('Pending friendship origins '+JSON.stringify(pendingOrigins.filter(row=>row.event==='start').reduce((counts,row)=>{ const key=row.context+':'+row.direction+':'+row.reason; counts[key]=(counts[key]??0)+1; return counts; },{})));
  writeFileSync(resolve(out,'spa-lifecycle-samples.json'),JSON.stringify(spaSamples,null,2));
  writeFileSync(resolve(out,'friendship-reactive-samples.json'),JSON.stringify(friendshipSamples,null,2));
  writeFileSync(resolve(out,'browser-diagnostics.json'),JSON.stringify(browserErrors,null,2));
  if(process.env.CHAT_BROWSER_MIGRATION_ONLY==='true'){
    const pageErrorsByPhase=browserErrors.filter(row=>row.type==='pageerror').reduce((counts,row)=>{
      counts[row.phase]=(counts[row.phase]??0)+1;return counts;
    },{});
    const evidence={...migrationRoutePolicy,pageErrorsByPhase,
      pageErrors:browserErrors.filter(row=>row.type==='pageerror').length,
      nativeRuntimeFailures:nativeRuntimeFailures.length};
    writeFileSync(resolve(out,'migration-route-policy.json'),JSON.stringify(evidence,null,2));
    console.log('Migration route policy '+JSON.stringify(evidence));
  }
  const networkEvidence=correlateBrowserNetworkErrors(browserNetworkErrors,browserNetworkFailures);
  const networkLifecycle=summarizeBrowserNetworkLifecycle(browserNetworkErrors,[...browserNetworkRequests.values()]);
  const navigationProximity=summarizeBrowserNavigationProximity(browserNetworkErrors,pendingOrigins,[...browserNetworkRequests.values()]);
  writeFileSync(resolve(out,'browser-runtime-evidence.json'),JSON.stringify({nativeRuntimeFailures,networkEvidence,networkLifecycle,navigationProximity},null,2));
  console.log('Browser navigation proximity '+JSON.stringify({
    events:navigationProximity.length,
    within500Ms:navigationProximity.filter(row=>row.within500Ms).length,
    byEndpoint:navigationProximity.reduce((counts,row)=>{const endpoint=row.endpoint;
      counts[endpoint]=(counts[endpoint]??0)+1;return counts;},{}),
    endpointCandidates:navigationProximity.filter(row=>row.endpointCandidateCount>0).length,
    exactCandidates:navigationProximity.filter(row=>row.exactCandidateCount>0).length
  }));
  const classifications=classifyWebKitPageErrors({engine:browserEngine,errors:provenanceErrors,
    requests:[...browserNetworkRequests.values()],navigations:provenanceNavigations,nativeFailures:nativeRuntimeFailures});
  const classificationCounts=classifications.reduce((counts,row)=>{
    counts[row.classification]=(counts[row.classification]??0)+1;return counts;
  },{});
  writeFileSync(resolve(out,'browser-pageerror-provenance.json'),JSON.stringify({
    diagnosticOnly:true,strictPageerrorGate:true,counts:classificationCounts,classifications,
    navigations:provenanceNavigations
  },null,2));
  console.log('Browser pageerror provenance '+JSON.stringify({diagnosticOnly:true,counts:classificationCounts,total:classifications.length}));
  if(browserEngine==='webkit'){
    const transportEvidence=summarizeWebKitTransportKinds(provenanceErrors,[...browserNetworkRequests.values()]);
    writeFileSync(resolve(out,'browser-transport-kind-evidence.json'),JSON.stringify(transportEvidence,null,2));
    const unique=transportEvidence.errors.filter(row=>row.exactCandidateCount===1);
    const uniqueKinds=unique.reduce((counts,row)=>{
      const kind=Object.keys(row.exactKinds)[0];
      counts[kind]=(counts[kind]??0)+1;return counts;
    },{});
    console.log('Browser transport kind evidence '+JSON.stringify({
      diagnosticOnly:true,requestKinds:transportEvidence.requestKinds,errors:transportEvidence.errors.length,
      uniqueExactCandidates:unique.length,uniqueExactKinds:uniqueKinds,
      ambiguousExactCandidates:transportEvidence.errors.filter(row=>row.exactCandidateCount>1).length,
      withoutExactCandidate:transportEvidence.errors.filter(row=>row.exactCandidateCount===0).length
    }));
  }
  const xhrEvidence=summarizeNativeXhrEvidence(provenanceErrors,nativeXhrEvents,[...browserNetworkRequests.values()]);
  const signatures=xhrEvidence.reduce((counts,row)=>{
    const key=(row.signature?.nameKind??'other')+':'+(row.signature?.messageKind??'other');
    counts[key]=(counts[key]??0)+1;return counts;
  },{});
  writeFileSync(resolve(out,'browser-native-xhr-evidence.json'),JSON.stringify({
    diagnosticOnly:true,observedEvents:nativeXhrEvents.length,signatures,errors:xhrEvidence
  },null,2));
  console.log('Browser native XHR evidence '+JSON.stringify({diagnosticOnly:true,observedEvents:nativeXhrEvents.length,
    signatures,errors:xhrEvidence.length,exactCandidates:xhrEvidence.filter(row=>row.candidateCount===1).length,
    xhrErrorsCorroborated:xhrEvidence.filter(row=>row.xhrErrorCorroborated).length,
    withoutPlaywrightRequest:xhrEvidence.filter(row=>row.xhrErrorCorroborated&&row.candidates[0].observedNetworkRequests===0).length}));
  console.log('Browser runtime evidence '+JSON.stringify({nativeRuntimeFailures:nativeRuntimeFailures.length,
    networkErrors:networkEvidence.length,matched:networkEvidence.filter(row=>row.matched).length}));
  writeFileSync(resolve(out,'callable-counts.json'),JSON.stringify([...callableCounts.values()].sort((a,b)=>b.total-a.total),null,2));
  writeFileSync(resolve(out,'callable-transport-failures.json'),JSON.stringify([...callableTransportFailures.values()].sort((a,b)=>b.total-a.total),null,2));
  writeFileSync(resolve(out,'history-fixture-checks.json'),JSON.stringify(historyFixtureChecks,null,2));
  await browser?.close();
  if(server) server.kill('SIGTERM');
  log.end();
  await deleteApp(sdk);
  await deleteAdminApp(admin);
}
