// B2.2: isolated attribution of the actual locked Firebase SDK transport.
// Do not substitute this diagnostic for either strict application gate.
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installNativeXhrObservation } from './chat-integrated-browser-metrics.mjs';

assert.equal(process.env.CI,'true');
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:19099');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:18080');
assert.equal(process.env.GCLOUD_PROJECT??process.env.GCP_PROJECT,'demo-firebase-webchannel-probe');
const mode=process.argv[2];
assert.ok(['abrupt','drain-disable'].includes(mode));
const runner=resolve(process.env.CHAT_BROWSER_PLAYWRIGHT);
assert.equal(createRequire(runner)('./package.json').version,'1.56.1');
const {webkit}=await import(pathToFileURL(runner).href);
// An explicit pair is required for the separate native WPE experiment.
// The distributed Playwright browser and its existing strict probe remain the default.
const candidateExecutable=process.env.WEBKIT_P3_EXECUTABLE;
const candidateBundle=process.env.WEBKIT_P3_CLIENT_BUNDLE;
assert.equal(Boolean(candidateExecutable),Boolean(candidateBundle),'Incomplete native candidate configuration');
let clientSource;
if(candidateExecutable){
  assert.ok(isAbsolute(candidateExecutable)&&isAbsolute(candidateBundle),'Absolute candidate paths required');
  clientSource=await readFile(candidateBundle,'utf8');
}else{
  const require=createRequire(import.meta.url);
  const viteRequire=createRequire(require.resolve('vite/package.json'));
  const {build}=viteRequire('esbuild');
  const bundle=await build({entryPoints:['scripts/tests/firebase-webchannel-probe-client.mjs'],
    bundle:true,write:false,platform:'browser',format:'esm',target:'es2022'});
  clientSource=bundle.outputFiles[0].text;
}
assert.ok(clientSource.length>0,'Empty Firebase client bundle');
const directory=resolve('artifacts/webkit-sdk-transport');
await mkdir(directory,{recursive:true});
const evidence={mode,runnerKind:candidateExecutable?'preserved-native-wpe':'distributed-playwright',
  clientBundleSha256:createHash('sha256').update(clientSource).digest('hex'),passed:false,controls:null,network:[],xhr:[],timing:[],nativeErrors:[],pageErrors:[],blockedExternal:0};
const server=http.createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.url==='/client.js'){
    res.setHeader('Content-Type','text/javascript');res.end(clientSource);return;
  }
  if(req.url!=='/'&&req.url!=='/next'){res.writeHead(404);res.end();return;}
  res.setHeader('Content-Type','text/html');
  res.end(req.url==='/next'
    ?'<!doctype html><title>Replacement</title>'
    :'<!doctype html><title>Firebase transport</title><script type="module" src="/client.js"></script>');
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const origin='http://127.0.0.1:'+server.address().port;
const allowed=new Set([origin,'http://127.0.0.1:19099','http://127.0.0.1:18080']);
const channel=value=>{
  const url=new URL(value);
  if(url.origin!=='http://127.0.0.1:18080')return null;
  const match=/^\/google\.firestore\.v1\.Firestore\/(Listen|Write)\/channel$/.exec(url.pathname);
  return match?.[1]??null;
};
const safeType=value=>['xhr','fetch','xmlhttprequest','other'].includes(value)?value:'other';
const handles=new Map();
let browser,context;
try{
  browser=await webkit.launch({headless:true,...(candidateExecutable?{executablePath:candidateExecutable}:{})});
  evidence.browserVersion=browser.version();
  context=await browser.newContext({serviceWorkers:'block'});
  await context.route('**/*',route=>{
    if(!allowed.has(new URL(route.request().url()).origin)){
      evidence.blockedExternal++;return route.abort();
    }
    return route.continue();
  });
  const page=await context.newPage();
  page.setDefaultTimeout(30_000);
  await page.exposeBinding('__chatCertificationReportXhr',(source,row)=>{
    if(source.frame!==page.mainFrame()||!row||typeof row.url!=='string'||
      !Number.isInteger(row.sequence)||!['send','load','error','abort','timeout','loadend','throw'].includes(row.event))return;
    const rpc=channel(row.url);
    if(rpc)evidence.xhr.push({rpc,sequence:row.sequence,event:row.event,status:Number.isInteger(row.status)?row.status:null});
  });
  await page.addInitScript(installNativeXhrObservation);
  await page.exposeBinding('reportSdkRuntime',(source,kind)=>{
    if(source.frame===page.mainFrame()&&['error','unhandledrejection'].includes(kind))evidence.nativeErrors.push(kind);
  });
  await page.addInitScript(()=>{
    const report=kind=>{void globalThis.reportSdkRuntime(kind).catch(()=>{});};
    addEventListener('error',event=>{if(event instanceof ErrorEvent)report('error');},true);
    addEventListener('unhandledrejection',()=>report('unhandledrejection'));
  });
  page.on('pageerror',error=>{
    const message=String(error.message);
    evidence.pageErrors.push({channel:message.includes('/Listen/channel')?'Listen':message.includes('/Write/channel')?'Write':'other',
      accessControl:/due to access control checks/i.test(message)});
  });
  page.on('request',request=>{
    const rpc=channel(request.url());
    if(!rpc)return;
    const row={rpc,method:request.method(),type:safeType(request.resourceType()),status:null,terminal:null};
    handles.set(request,row);evidence.network.push(row);
  });
  page.on('response',response=>{const row=handles.get(response.request());if(row)row.status=response.status();});
  page.on('requestfinished',request=>{const row=handles.get(request);if(row)row.terminal='finished';});
  page.on('requestfailed',request=>{const row=handles.get(request);if(row)row.terminal='failed';});
  await page.goto(origin+'/');
  await page.waitForFunction(()=>globalThis.probeState?.ready&&globalThis.probeState.serverSnapshot);
  evidence.controls=await page.evaluate(()=>({...globalThis.probeState}));
  assert.equal(evidence.controls.denied,true,'Real authorization negative control failed');
  assert.equal(evidence.controls.serverValue,0,'Real server read control failed');
  assert.deepEqual(evidence.controls.sdkErrors,[]);
  assert.ok(evidence.network.some(row=>row.rpc==='Listen'&&row.status===200),'No real Listen response observed');
  const write=page.waitForRequest(request=>channel(request.url())==='Write'&&request.method()==='POST');
  await Promise.all([write,page.evaluate(()=>{globalThis.startProbeWrite();})]);
  if(mode==='drain-disable'){
    await page.evaluate(()=>globalThis.drainProbe());
    await page.waitForFunction(()=>globalThis.probeState.writeAck);
    await page.evaluate(()=>globalThis.pauseProbe());
  }
  evidence.beforeNavigation=await page.evaluate(()=>({...globalThis.probeState}));
  if(mode==='drain-disable'){
    assert.equal(evidence.beforeNavigation.writeAck,true);
    assert.equal(evidence.beforeNavigation.networkPaused,true);
    assert.deepEqual(evidence.beforeNavigation.sdkErrors,[]);
  }
  // Only bounded types and endpoint categories leave the old document.
  // No Fetch wrapping, promise handlers, URLs, query strings or tokens in evidence.
  evidence.timing=await page.evaluate(()=>performance.getEntriesByType('resource').flatMap(entry=>{
    const url=new URL(entry.name);
    if(url.origin!=='http://127.0.0.1:18080')return [];
    const match=/^\/google\.firestore\.v1\.Firestore\/(Listen|Write)\/channel$/.exec(url.pathname);
    return match?[{rpc:match[1],type:['fetch','xmlhttprequest','other'].includes(entry.initiatorType)?entry.initiatorType:'other'}]:[];
  }));
  evidence.activeBeforeNavigation=evidence.network.filter(row=>row.terminal===null).map(({rpc,type})=>({rpc,type}));
  await page.goto(origin+'/next');
  assert.equal(new URL(page.url()).pathname,'/next');
  await page.waitForTimeout(600);
  assert.equal(evidence.blockedExternal,0);
  assert.deepEqual(evidence.nativeErrors,[],'Native execution errors');
  assert.deepEqual(evidence.pageErrors,[],'Strict pageerror gate; no exemptions');
  evidence.passed=true;
}catch(error){
  evidence.errorKind=error.name;console.error(error.name+': SDK transport diagnostic failed');process.exitCode=1;
}finally{
  await context?.close();
  await browser?.close();
  server.closeAllConnections();
  await new Promise(ok=>server.close(ok));
  await writeFile(resolve(directory,'evidence.json'),JSON.stringify(evidence,null,2));
  console.log('SDK transport attribution '+JSON.stringify({mode,runnerKind:evidence.runnerKind,clientBundleSha256:evidence.clientBundleSha256,passed:evidence.passed,
    browserVersion:evidence.browserVersion,network:evidence.network.reduce((counts,row)=>{
      const key=row.rpc+':'+row.type;counts[key]=(counts[key]??0)+1;return counts;
    },{}),xhr:evidence.xhr.length,timing:evidence.timing,activeBeforeNavigation:evidence.activeBeforeNavigation,
    nativeErrors:evidence.nativeErrors.length,pageErrors:evidence.pageErrors.length,blockedExternal:evidence.blockedExternal}));
}
