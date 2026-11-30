import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.CI,'true');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:19099');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:18080');
assert.equal(process.env.GCLOUD_PROJECT??process.env.GCP_PROJECT,'demo-firebase-webchannel-probe');
const engine=process.argv[2];
assert.ok(['chromium','firefox','webkit'].includes(engine));
const require=createRequire(import.meta.url);
// Vite's locked esbuild dependency, resolved from its installation.
const viteRequire=createRequire(require.resolve('vite/package.json'));
const {build}=viteRequire('esbuild');
const bundle=await build({entryPoints:['scripts/tests/firebase-webchannel-probe-client.mjs'],
  bundle:true,write:false,platform:'browser',format:'esm',target:'es2022'});
const payload=bundle.outputFiles[0].text;
const html='<!doctype html><html lang="en"><meta charset="utf-8"><title>Firebase probe</title><script type="module" src="/client.js"></script></html>';
const blank='<!doctype html><html lang="en"><meta charset="utf-8"><title>Replacement</title></html>';
let proxyRequests=0, deniedControlHits=0;
const callablePath='/demo-firebase-webchannel-probe/us-central1/probeControlledRead';
const callableLedger=[];
const callableHeld=new Map();
const callableKinds=new Set(['held-success','held-error','blocked','independent','fresh']);
const releaseCallable=kind=>{
  const release=callableHeld.get(kind);
  if(!release)return false;
  callableHeld.delete(kind);
  release();
  return true;
};
async function waitCallableIngress(kind,offset){
  const deadline=performance.now()+10000;
  while(!callableLedger.slice(offset).some(row=>row.kind===kind)){
    if(performance.now()>=deadline)throw Error('Callable ingress timeout');
    await new Promise(resolve=>setTimeout(resolve,25));
  }
}
const firestoreChannel=path=>/^\/google\.firestore\.v1\.Firestore\/(Listen|Write)\/channel$/.test(path);
const server=http.createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(path===callablePath){
    // Minimal callable protocol, not a production Function or authorization test.
    // Only bounded synthetic aliases and status are retained. Never log tokens or bodies.
    if(req.method!=='POST'||!req.headers.authorization?.startsWith('Bearer ')){
      res.writeHead(403,{'Content-Type':'application/json'});
      return res.end(JSON.stringify({error:{status:'PERMISSION_DENIED',message:'fixture denied'}}));
    }
    let body='',tooLarge=false;
    req.on('data',chunk=>{
      if(tooLarge)return;
      body+=chunk;
      if(body.length>1024){tooLarge=true;body='';}
    });
    req.on('end',()=>{
      let kind;
      try{kind=tooLarge?null:JSON.parse(body).data.kind;}catch{/* invalid fixture */}
      body='';
      if(!callableKinds.has(kind)||callableHeld.has(kind)){
        res.writeHead(400,{'Content-Type':'application/json'});
        return res.end(JSON.stringify({error:{status:'INVALID_ARGUMENT',message:'fixture input'}}));
      }
      const row={kind,status:null,finished:false};
      callableLedger.push(row);
      res.on('finish',()=>{row.finished=true;});
      const respond=()=>{
        row.status=kind==='held-error'?500:200;
        if(res.destroyed||res.writableEnded)return;
        res.writeHead(row.status,{'Content-Type':'application/json'});
        res.end(JSON.stringify(kind==='held-error'?
          {error:{status:'INTERNAL',message:'fixture failure'}}:{data:{kind}}));
      };
      if(kind==='held-success'||kind==='held-error')callableHeld.set(kind,respond);
      else respond();
    });
    return;
  }
  if(path==='/__probe-denied'){
    deniedControlHits++;
    res.writeHead(403);return res.end();
  }
  if(firestoreChannel(path)){
    // Fixed upstream and channel allowlist; stream WebChannel without
    // buffering, credentials logging or arbitrary destination selection.
    proxyRequests++;
    const headers={...req.headers,host:'127.0.0.1:18080'};
    delete headers.connection;
    const upstream=http.request({hostname:'127.0.0.1',port:18080,
      method:req.method,path:req.url,headers},reply=>{
      if(res.destroyed){reply.destroy();return;}
      const responseHeaders={...reply.headers};
      delete responseHeaders.connection;
      res.writeHead(reply.statusCode??502,responseHeaders);
      reply.on('error',()=>res.destroy());
      reply.pipe(res);
    });
    upstream.on('error',()=>{
      if(res.destroyed)return;
      if(!res.headersSent)res.writeHead(502);
      res.end();
    });
    req.on('aborted',()=>upstream.destroy());
    res.on('close',()=>{if(!res.writableEnded)upstream.destroy();});
    req.pipe(upstream);
    return;
  }
  if(path==='/client.js'){res.setHeader('Content-Type','text/javascript');return res.end(payload);}
  res.setHeader('Content-Type','text/html');
  res.end(path==='/next'?blank:html);
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const origin='http://127.0.0.1:'+server.address().port;
const allowed=new Set([origin,'http://127.0.0.1:19099','http://127.0.0.1:18080']);
const endpoint=url=>{
  const u=new URL(url);
  if(![origin,'http://127.0.0.1:18080'].includes(u.origin)||!firestoreChannel(u.pathname))return null;
  if(u.pathname.endsWith('/Listen/channel'))return 'Listen';
  if(u.pathname.endsWith('/Write/channel'))return 'Write';
  return null;
};
const failure=reason=>['Load request cancelled','net::ERR_ABORTED','NS_BINDING_ABORTED'].includes(reason)
  ?reason:'other';
const out={engine,cases:[]};
const dir=resolve('artifacts/firebase-webchannel-probe');
await mkdir(dir,{recursive:true});
let browser;
try {
  const types=await import(pathToFileURL(resolve(process.env.CHAT_BROWSER_PLAYWRIGHT)).href);
  browser=await types[engine].launch({headless:true});
  out.version=browser.version();
  const actions=['graceful','abrupt','unsubscribe-only','drain-only','terminate-only','unsubscribe-drain','drain-disable','drain-disable-resume','same-document','drain-pagehide'];
  const controlledOnly=process.env.CONTROLLED_DOCUMENT_PROBE==='1';
  const cases=controlledOnly?['default','forced'].flatMap(polling=>
    ['cross-origin','same-origin'].flatMap(topology=>
      ['controlled-prepare','controlled-restore','controlled-two-tabs','controlled-callable'].map(action=>({polling,action,topology,routing:'deny-only'})))):
    ['default','forced'].flatMap(polling=>[
    ...actions.map(action=>({polling,action,topology:'cross-origin',routing:'intercept-all'})),
    ...['graceful','abrupt'].map(action=>({polling,action,topology:'same-origin',routing:'intercept-all'})),
    ...['cross-origin','same-origin'].flatMap(topology=>
      ['graceful','abrupt'].map(action=>({polling,action,topology,routing:'deny-only'})))
  ]);
  for(const {polling,action,topology,routing} of cases){
    const context=await browser.newContext({serviceWorkers:'block'});
    const result={polling,action,topology,routing,network:[],pageErrors:[],nativeErrors:[],blockedExternal:0,blockedRequests:[],
      allowedIntercepted:0,deniedControlBlocked:0};
    const proxyStart=proxyRequests, deniedStart=deniedControlHits;
    out.cases.push(result);
    const deniedControl=url=>url.origin===origin&&url.pathname==='/__probe-denied';
    const forbidden=url=>deniedControl(url)||!allowed.has(url.origin)||
      (topology==='same-origin'&&url.origin==='http://127.0.0.1:18080')||
      (topology==='cross-origin'&&url.origin===origin&&firestoreChannel(url.pathname));
    // In deny-only mode local allowed traffic is never routed through
    // route.continue(). All forbidden origins remain intercepted and blocked.
    await context.route(routing==='deny-only'?forbidden:'**/*',route=>{
      const request=route.request(),url=new URL(request.url());
      if(deniedControl(url)){
        result.deniedControlBlocked++;
        return route.abort();
      }
      if(forbidden(url)){
        result.blockedExternal++;
        // Keep unknown origin identifiers runner-local and non-reversible in
        // the artifact; disclose only known public service hostnames.
        const known=['www.gstatic.com','apis.google.com','accounts.google.com','www.googleapis.com',
          'identitytoolkit.googleapis.com','securetoken.googleapis.com','firestore.googleapis.com'];
        result.blockedRequests.push({scheme:url.protocol,host:known.includes(url.hostname)
          ?url.hostname:'other',originDigest:createHash('sha256').update(url.origin).digest('hex').slice(0,16),
          resourceType:request.resourceType()});
        return route.abort();
      }
      result.allowedIntercepted++;
      return route.continue();
    });
    const page=await context.newPage();
    const twoTabs=action==='controlled-two-tabs';
    const callableCase=action==='controlled-callable';
    const callableStart=callableLedger.length;
    const fixture=twoTabs?randomUUID():null;
    let peer=null;
    const handles=new Map();
    const time=()=>Math.round(performance.now());
    try{
      await context.exposeBinding('probeRuntimeError',(_,kind)=>{
        if(['error','unhandledrejection'].includes(kind))result.nativeErrors.push({kind,atMs:time()});
      });
      await context.addInitScript(()=>{
        const report=kind=>{void globalThis.probeRuntimeError(kind).catch(()=>{});};
        addEventListener('error',e=>{if(e instanceof ErrorEvent)report('error');},true);
        addEventListener('unhandledrejection',()=>report('unhandledrejection'));
      });
      const observePageError=error=>{
        // Never serialize raw URLs, tokens, request bodies or user identifiers.
        const m=String(error.message);
        result.pageErrors.push({atMs:time(),channel:m.includes('/Listen/channel')?'Listen':
          m.includes('/Write/channel')?'Write':'other',
          accessControl:/due to access control checks/i.test(m)});
      };
      page.on('pageerror',observePageError);
      page.on('request',r=>{const channel=endpoint(r.url());if(channel){
        const row={channel,method:r.method(),startMs:time(),status:null,terminal:null};
        handles.set(r,row);result.network.push(row);
      }});
      page.on('response',r=>{const row=handles.get(r.request());if(row)row.status=r.status();});
      page.on('requestfinished',r=>{const row=handles.get(r);if(row){row.terminal='finished';row.endMs=time();}});
      page.on('requestfailed',r=>{const row=handles.get(r);if(row){
        row.terminal='failed';row.endMs=time();row.failure=failure(r.failure()?.errorText);
      }});
      const fixtureUrl=origin+'/?polling='+polling+'&topology='+topology+
        (twoTabs?'&sharedFixture='+fixture:'');
      await page.goto(fixtureUrl);
      await page.waitForFunction(()=>globalThis.probeState?.ready&&globalThis.probeState.serverSnapshot,
        null,{timeout:30_000});
      result.controls=await page.evaluate(()=>({...globalThis.probeState}));
      assert.equal(result.controls.denied,true);
      assert.deepEqual(result.controls.sdkErrors,[]);
      // A deliberately forbidden local path tests routing enforcement without
      // making a real external request. It must never reach the HTTP server.
      const denied=await page.evaluate(()=>fetch('/__probe-denied').then(()=>false,()=>true));
      assert.equal(denied,true,'Denied control unexpectedly returned a response');
      assert.equal(result.deniedControlBlocked,1);
      assert.equal(deniedControlHits,deniedStart);
      assert.ok(result.network.some(row=>row.channel==='Listen'),'Listen transport not observed');
      if(twoTabs){
        peer=await context.newPage();
        peer.on('pageerror',observePageError);
        await peer.goto(fixtureUrl+'&peer=1');
        await peer.waitForFunction(()=>globalThis.probeState?.ready&&globalThis.probeState.serverSnapshot,
          null,{timeout:30_000});
        const peerState=await peer.evaluate(()=>({...globalThis.probeState}));
        assert.equal(peerState.denied,true);
        assert.deepEqual(peerState.sdkErrors,[]);
        assert.equal(peerState.serverValue,0);
      }
      const write=page.waitForRequest(r=>endpoint(r.url())==='Write'&&r.method()==='POST',{timeout:15_000});
      await Promise.all([write,page.evaluate(()=>{globalThis.startProbeWrite();})]);
      if(callableCase){
        await page.evaluate(()=>{
          globalThis.startControlledCallable('held-success');
          globalThis.startControlledCallable('held-error');
        });
        await Promise.all([waitCallableIngress('held-success',callableStart),waitCallableIngress('held-error',callableStart)]);
        assert.equal(callableHeld.size,2);
      }
      if(action==='controlled-prepare'||action==='controlled-restore'||twoTabs||callableCase){
        const firstPreparation=await page.evaluate(()=>globalThis.prepareControlledProbe());
        assert.deepEqual(firstPreparation,{result:'prepared',stateAtAttempt:'draining',admissionAtAttempt:false,accepted:false});
        result.controlledDrainAdmission=[firstPreparation];
        await page.waitForFunction(()=>globalThis.probeState.writeAck,null,{timeout:15_000});
        assert.equal(await page.evaluate(()=>globalThis.controlledProbeWrite(99)),false);
        assert.equal(await page.evaluate(()=>globalThis.probeState.controlledAdmission),false);
        if(callableCase){
          // No new managed call is admitted while Firestore is suspended.
          await page.evaluate(()=>globalThis.startControlledCallable('blocked'));
          assert.equal(await page.evaluate(()=>globalThis.probeState.callable.denied),1);
          // The actual Functions SDK remains independently able to reach the server.
          assert.equal(await page.evaluate(()=>globalThis.probeIndependentCallable()),'independent');
          await page.evaluate(()=>globalThis.revokeControlledCallables());
          assert.deepEqual((await page.evaluate(()=>globalThis.probeState.callable.completed)).sort(),['blocked','held-error','held-success']);
          assert.equal(callableHeld.size,2,'Revocation is not physical abort');
          assert.equal(releaseCallable('held-success'),true);
          assert.equal(releaseCallable('held-error'),true);
          await page.waitForFunction(()=>globalThis.probeState.callable.settled.length===3,null,{timeout:15000});
          const revoked=await page.evaluate(()=>globalThis.probeState.callable);
          assert.deepEqual(revoked.delivered,[]);
          assert.deepEqual(revoked.errors,[]);
          assert.equal(revoked.settled.find(row=>row.kind==='held-error')?.outcome,'rejected');
          assert.equal(revoked.settled.find(row=>row.kind==='held-success')?.outcome,'fulfilled');
          assert.equal(await page.evaluate(()=>globalThis.restoreControlledProbe()),true);
          await page.evaluate(()=>globalThis.startControlledCallable('fresh'));
          await page.waitForFunction(()=>globalThis.probeState.callable.delivered.includes('fresh'),null,{timeout:15000});
          const fresh=await page.evaluate(()=>globalThis.probeState.callable);
          assert.deepEqual(fresh.delivered,['fresh']);
          assert.deepEqual(fresh.errors,[]);
          assert.deepEqual(fresh.started.sort(),['fresh','held-error','held-success','independent']);
          const serverRows=callableLedger.slice(callableStart);
          assert.deepEqual(serverRows.map(row=>row.kind).sort(),['fresh','held-error','held-success','independent']);
          assert.ok(serverRows.every(row=>row.finished&&row.status===(row.kind==='held-error'?500:200)));
          const secondPreparation=await page.evaluate(()=>globalThis.prepareControlledProbe());
          assert.deepEqual(secondPreparation,{result:'prepared',stateAtAttempt:'draining',admissionAtAttempt:false,accepted:false});
          result.controlledDrainAdmission.push(secondPreparation);
          assert.equal(await page.evaluate(()=>globalThis.controlledProbeWrite(99)),false);
          result.callableEvidence={client:fresh,server:serverRows.map(row=>({...row}))};
        }else if(twoTabs){
          // The independently authenticated tab must continue to receive
          // updates and commit writes while the first document is suspended.
          await peer.waitForFunction(()=>globalThis.probeState.serverValue===1,null,{timeout:15_000});
          assert.equal(await peer.evaluate(()=>globalThis.controlledProbeWrite(3)),true);
          await peer.waitForFunction(()=>globalThis.probeState.serverValue===3,null,{timeout:15_000});
          assert.equal(await peer.evaluate(()=>globalThis.readControlledServerValue()),3);
          assert.equal(await peer.evaluate(()=>globalThis.probeState.controlledAdmission),true);
          assert.equal(await page.evaluate(()=>globalThis.probeState.controlledAdmission),false);
          assert.equal(await page.evaluate(()=>globalThis.restoreControlledProbe()),true);
          await page.waitForFunction(()=>globalThis.probeState.serverValue===3,null,{timeout:15_000});
          assert.equal(await page.evaluate(()=>globalThis.readControlledServerValue()),3);
          const secondPreparation=await page.evaluate(()=>globalThis.prepareControlledProbe());
          assert.deepEqual(secondPreparation,{result:'prepared',stateAtAttempt:'draining',admissionAtAttempt:false,accepted:false});
          result.controlledDrainAdmission.push(secondPreparation);
          assert.equal(await page.evaluate(()=>globalThis.controlledProbeWrite(99)),false);
          result.peerWriteWhileSuspended=true;
          result.originalListenerRecovered=true;
        }else if(action==='controlled-restore'){
          assert.equal(await page.evaluate(()=>globalThis.restoreControlledProbe()),true);
          // A server-only read before the next accepted write detects a
          // denied write that was inadvertently queued for replay.
          result.controlledServerValueAfterResume=await page.evaluate(()=>globalThis.readControlledServerValue());
          assert.equal(result.controlledServerValueAfterResume,1);
          assert.equal(await page.evaluate(()=>globalThis.controlledProbeWrite(2)),true);
          await page.waitForFunction(()=>globalThis.probeState.serverValue===2,null,{timeout:15_000});
          result.controlledRestored=await page.evaluate(()=>({...globalThis.probeState}));
          assert.equal(result.controlledRestored.controlledAcceptedWrites,1);
          assert.equal(result.controlledRestored.controlledAdmission,true);
          const secondPreparation=await page.evaluate(()=>globalThis.prepareControlledProbe());
          assert.deepEqual(secondPreparation,{result:'prepared',stateAtAttempt:'draining',admissionAtAttempt:false,accepted:false});
          result.controlledDrainAdmission.push(secondPreparation);
          assert.equal(await page.evaluate(()=>globalThis.controlledProbeWrite(99)),false);
        }
        result.controlled=true;
      } else if(action==='graceful'){
        await page.evaluate(()=>globalThis.stopProbe());
        await page.waitForFunction(()=>globalThis.probeState.cleanup&&globalThis.probeState.writeAck);
      } else if(action==='unsubscribe-only'){
        await page.evaluate(()=>globalThis.unsubscribeProbe());
      } else if(action==='drain-only'){
        await page.evaluate(()=>globalThis.drainProbe());
        await page.waitForFunction(()=>globalThis.probeState.writeAck);
      } else if(action==='terminate-only'){
        // Diagnostic only: termination with a pending fixture write may lose it.
        await page.evaluate(()=>globalThis.terminateProbe());
      } else if(action==='unsubscribe-drain'){
        await page.evaluate(()=>globalThis.unsubscribeAndDrainProbe());
        await page.waitForFunction(()=>globalThis.probeState.writeAck);
      } else if(action==='same-document'){
        // The original SDK instance and listener must survive a client-side
        // history change. Do not pause before this navigation control.
        await page.evaluate(()=>history.pushState(null,'','/same-document'));
        assert.equal(new URL(page.url()).pathname,'/same-document');
        await page.waitForFunction(()=>globalThis.probeState.writeAck&&globalThis.probeState.serverValue===1,null,{timeout:15_000});
        result.sameDocument=await page.evaluate(()=>({...globalThis.probeState}));
        assert.equal(result.sameDocument.networkPaused,false);
        assert.deepEqual(result.sameDocument.sdkErrors,[]);
        assert.equal(result.pageErrors.length,0,'Same-document navigation page errors');
        assert.equal(result.nativeErrors.length,0,'Same-document navigation runtime errors');
        // Separate the client-side control from the final document disposal.
        await page.evaluate(()=>globalThis.pauseProbe());
      } else if(action==='drain-pagehide'){
        await page.evaluate(()=>globalThis.drainProbe());
        await page.waitForFunction(()=>globalThis.probeState.writeAck,null,{timeout:15_000});
        await page.evaluate(()=>globalThis.armPagehideProbe());
        assert.equal(await page.evaluate(()=>globalThis.probeState.networkPaused),false);
        // No explicit pause or promise wait before the real pagehide event.
      } else if(action==='drain-disable'||action==='drain-disable-resume'){
        // Never suspend with an unacknowledged fixture write in these cases.
        await page.evaluate(()=>globalThis.drainProbe());
        await page.waitForFunction(()=>globalThis.probeState.writeAck,null,{timeout:15_000});
        await page.evaluate(()=>globalThis.pauseProbe());
        assert.equal(await page.evaluate(()=>globalThis.probeState.networkPaused),true);
        if(action==='drain-disable-resume'){
          await page.evaluate(()=>globalThis.resumeProbe());
          await page.waitForFunction(()=>globalThis.probeState.serverValue===2,null,{timeout:15_000});
          const resumed=await page.evaluate(()=>({...globalThis.probeState}));
          assert.equal(resumed.networkResumed,true);
          assert.equal(resumed.networkPaused,false);
          assert.equal(resumed.resumeValue,2);
          assert.deepEqual(resumed.sdkErrors,[]);
          // Test another suspension before the same full document navigation.
          await page.evaluate(()=>globalThis.pauseProbe());
        }
      }
      result.beforeNavigation=await page.evaluate(()=>({...globalThis.probeState}));
      if(action==='drain-disable'||action==='drain-disable-resume'){
        assert.equal(result.beforeNavigation.networkPaused,true);
        assert.equal(result.beforeNavigation.writeAck,true);
        assert.deepEqual(result.beforeNavigation.sdkErrors,[]);
      }
      if(controlledOnly){
        assert.equal(result.beforeNavigation.networkPaused,true);
        assert.equal(result.beforeNavigation.controlledAdmission,false);
        assert.equal(result.beforeNavigation.writeAck,true);
        assert.equal(result.beforeNavigation.controlledRejectedWrites,(action==='controlled-restore'||twoTabs||callableCase)?4:2);
        assert.equal(result.beforeNavigation.controlledAcceptedWrites,action==='controlled-restore'?1:0);
        assert.deepEqual(result.beforeNavigation.sdkErrors,[]);
        assert.equal(result.beforeNavigation.controlledStates.at(-1),'prepared');
      }
      result.activeBeforeNavigation=result.network.filter(row=>row.terminal===null).map(row=>row.channel);
      result.navigationMs=time();
      await page.goto(origin+'/next');
      assert.equal(new URL(page.url()).pathname,'/next');
      await page.waitForTimeout(600);
      if(twoTabs){
        assert.equal(await peer.evaluate(()=>globalThis.controlledProbeWrite(4)),true);
        await peer.waitForFunction(()=>globalThis.probeState.serverValue===4,null,{timeout:15_000});
        assert.equal(await peer.evaluate(()=>globalThis.readControlledServerValue()),4);
        result.peerWriteAfterReplacement=true;
        const peerPreparation=await peer.evaluate(()=>globalThis.prepareControlledProbe());
        assert.deepEqual(peerPreparation,{result:'prepared',stateAtAttempt:'draining',admissionAtAttempt:false,accepted:false});
        assert.deepEqual(await peer.evaluate(()=>globalThis.probeState.sdkErrors),[]);
        // Dispose the peer through its own controlled preparation, not an abrupt close.
        await peer.goto(origin+'/next');
        await peer.waitForTimeout(600);
      }
      if(action==='drain-pagehide'){
        result.pagehideState=await page.evaluate(()=>sessionStorage.getItem('fixture-pagehide-state'));
        assert.ok(['started','completed'].includes(result.pagehideState),'Pagehide suspension was not invoked or rejected');
      }
    }catch(error){
      result.failed=true;
      // Only a bounded error class; no potentially credential-bearing message.
      result.errorKind=error?.name??'Error';
    }finally{
      for(const kind of [...callableHeld.keys()])releaseCallable(kind);
      await context.close();
      result.proxyRequests=proxyRequests-proxyStart;
      if(deniedControlHits!==deniedStart||result.deniedControlBlocked!==1||
        (routing==='deny-only'?result.allowedIntercepted!==0:result.allowedIntercepted===0)){
        result.failed=true;
        result.errorKind='RoutingControlMismatch';
      }
      if(topology==='same-origin'?result.proxyRequests===0:result.proxyRequests!==0){
        result.failed=true;
        result.errorKind='ProxyTopologyMismatch';
      }
    }
    console.log('Firebase webchannel case '+JSON.stringify({
      polling,action,topology,routing,proxyRequests:result.proxyRequests,failed:!!result.failed,blockedExternal:result.blockedExternal,
      allowedIntercepted:result.allowedIntercepted,deniedControlBlocked:result.deniedControlBlocked,
      activeBeforeNavigation:result.activeBeforeNavigation??[],
      writeAckBeforeNavigation:result.beforeNavigation?.writeAck??null,
      pagehideState:result.pagehideState??null,
      sameDocumentValue:result.sameDocument?.serverValue??null,
      networkPaused:result.beforeNavigation?.networkPaused??null,
      networkResumed:result.beforeNavigation?.networkResumed??null,
      resumeValue:result.beforeNavigation?.resumeValue??null,
      serverValue:result.beforeNavigation?.serverValue??null,
      controlled:result.controlled??false,controlledAdmission:result.beforeNavigation?.controlledAdmission??null,
      controlledRejectedWrites:result.beforeNavigation?.controlledRejectedWrites??null,
      controlledAcceptedWrites:result.beforeNavigation?.controlledAcceptedWrites??null,
      controlledStates:result.beforeNavigation?.controlledStates??[],
      controlledDrainAdmission:result.controlledDrainAdmission??[],
      controlledServerValueAfterResume:result.controlledServerValueAfterResume??null,
      peerWriteWhileSuspended:result.peerWriteWhileSuspended??null,
      originalListenerRecovered:result.originalListenerRecovered??null,
      peerWriteAfterReplacement:result.peerWriteAfterReplacement??null,
      callableEvidence:result.callableEvidence??null,
      blockedRequests:result.blockedRequests,pageErrors:result.pageErrors.length,nativeErrors:result.nativeErrors.length
    }));
  }
  assert.equal(out.cases.length,controlledOnly?16:32);
  if(controlledOnly)assert.ok(out.cases.filter(c=>c.action==='controlled-callable').every(c=>c.callableEvidence),'Callable controls failed');
  if(controlledOnly)assert.ok(out.cases.filter(c=>c.action==='controlled-two-tabs').every(c=>
    c.peerWriteWhileSuspended&&c.originalListenerRecovered&&c.peerWriteAfterReplacement),'Two-tab controls failed');
  if(controlledOnly)assert.ok(out.cases.every(c=>c.controlled===true),'Controlled consumer was not exercised');
  assert.ok(out.cases.every(c=>!c.failed&&c.blockedExternal===0),'Probe controls failed');
  assert.ok(out.cases.every(c=>c.pageErrors.length===0&&c.nativeErrors.length===0),
    'Observed runtime error; inspect diagnostic evidence');
}catch(error){out.failed=true;console.error(error.name+': Firebase webchannel probe failed');process.exitCode=1;}
finally{
  await browser?.close();
  server.closeAllConnections();
  await new Promise(ok=>server.close(ok));
  await writeFile(resolve(dir,(process.env.CONTROLLED_DOCUMENT_PROBE==='1'?'controlled-':'')+engine+'.json'),JSON.stringify(out,null,2));
}
