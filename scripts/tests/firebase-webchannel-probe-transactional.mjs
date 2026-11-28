import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import { mkdir,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

assert.equal(process.env.CI,'true');
assert.equal(process.env.GITHUB_ACTIONS,'true');
const engine=process.argv[2];
assert.ok(['chromium','firefox','webkit'].includes(engine));
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const bundle=await build({
  entryPoints:['src/app/core/services/interactions/friendship/repo/pending-read-transactional-ledger.ts'],
  bundle:true,write:false,platform:'browser',format:'esm',target:'es2022'
});
// Exercise the two actual adapters in different documents, not a simulated
// localStorage implementation. This is a diagnostic of the cutover hazard.
const mixedBundle=await build({
  stdin:{contents:`
    import { firstValueFrom } from 'rxjs';
    import { PendingReadAdmission } from './src/app/core/services/interactions/friendship/repo/pending-read-admission';
    import { PendingReadAdmissionV2 } from './src/app/core/services/interactions/friendship/repo/pending-read-admission-v2';
    export async function inspectAdmission(version, uid) {
      const adapter=version===1?new PendingReadAdmission(document):new PendingReadAdmissionV2(document);
      const decisions=[];
      await firstValueFrom(adapter.wait$(uid,()=>true,()=>{},decision=>decisions.push(decision)));
      return decisions;
    }`,resolveDir:process.cwd(),sourcefile:'mixed-admission-probe.ts',loader:'ts'},
  bundle:true,write:false,platform:'browser',format:'esm',target:'es2022'
});
const server=http.createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.url==='/mixed.js'){
    res.setHeader('Content-Type','text/javascript');
    return res.end(mixedBundle.outputFiles[0].text);
  }
  if(req.url==='/ledger.js'){
    res.setHeader('Content-Type','text/javascript');
    return res.end(bundle.outputFiles[0].text);
  }
  res.setHeader('Content-Type','text/html');
  res.end('<!doctype html><html lang="en"><title>Transactional admission probe</title></html>');
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const origin='http://127.0.0.1:'+server.address().port;
const dir=resolve('artifacts/firebase-webchannel-probe');
await mkdir(dir,{recursive:true});
const out={engine,cases:[],blockedExternal:0,pageErrors:0};
let browser;
try{
  const types=await import(pathToFileURL(resolve(process.env.CHAT_BROWSER_PLAYWRIGHT)).href);
  browser=await types[engine].launch({headless:true});
  for(const reload of [false,true]){
    const shared=await browser.newContext({serviceWorkers:'block'});
    const independent=await browser.newContext({serviceWorkers:'block'});
    try{
      for(const ctx of [shared,independent])await ctx.route('**/*',route=>{
        if(new URL(route.request().url()).origin!==origin){
          out.blockedExternal++;return route.abort();
        }
        return route.continue();
      });
      const [a,b,c]=await Promise.all([shared.newPage(),shared.newPage(),independent.newPage()]);
      for(const page of [a,b,c])page.on('pageerror',()=>out.pageErrors++);
      await Promise.all([a,b,c].map(page=>page.goto(origin)));
      for(let round=0;round<12;round++){
        const key=round.toString(16).padStart(64,'0');
        const now=1_000_000;
        const reserve=(page,count,time=now)=>page.evaluate(async({key,count,time})=>{
          const {PendingReadTransactionalLedger}=await import('/ledger.js');
          const ledger=new PendingReadTransactionalLedger(indexedDB,()=>time);
          return Promise.all(Array.from({length:count},()=>ledger.reserve(key,crypto.randomUUID())));
        },{key,count,time});
        const seed=await reserve(a,4);
        if(reload)await b.reload();
        const [left,right,isolated]=await Promise.all([reserve(a,8),reserve(b,8),reserve(c,1)]);
        const accepted=[...seed,...left,...right].filter(v=>v.mode==='reserved');
        const ordinals=accepted.map(v=>v.evidence.burst).sort((x,y)=>x-y);
        assert.deepEqual(ordinals,[0,1,2,3,4,5,6,7,8,9]);
        assert.equal(isolated[0].evidence.live,0);
        assert.equal(isolated[0].mode,'reserved');
        const [deniedA,deniedB]=await Promise.all([reserve(a,1),reserve(b,1)]);
        assert.ok([deniedA[0],deniedB[0]].every(r=>r.mode==='waiting'&&r.evidence.burst===10));
        // Settle a committed permit from the other document and verify
        // idempotence, cancellation and response-anchored renewal.
        await b.evaluate(async({key,id,now})=>{
          const {PendingReadTransactionalLedger}=await import('/ledger.js');
          await new PendingReadTransactionalLedger(indexedDB,()=>now+10_000).settleSuccess(key,id);
          await new PendingReadTransactionalLedger(indexedDB,()=>now+30_000).settleSuccess(key,id);
        },{key,id:accepted[0].id,now});
        assert.equal((await reserve(a,1,now+74_999))[0].mode,'waiting');
        const aborted=await b.evaluate(async({key,now})=>{
          const {PendingReadTransactionalLedger}=await import('/ledger.js');
          const ctrl=new AbortController();ctrl.abort();
          try{await new PendingReadTransactionalLedger(indexedDB,()=>now+75_000)
            .reserve(key,crypto.randomUUID(),ctrl.signal);return false;}
          catch(e){return e.name==='AbortError';}
        },{key,now});
        assert.equal(aborted,true);
        assert.equal((await reserve(b,1,now+75_000))[0].mode,'reserved');
        assert.equal((await reserve(a,1,now+75_000))[0].mode,'waiting');
        out.cases.push({reload,round,accepted:accepted.length,ordinals,settlement:true,cancellation:true});
      }
    }finally{await Promise.allSettled([shared.close(),independent.close()]);}
  }
  assert.equal(out.cases.length,24);
  // A successful diagnostic is NOT a safe migration. Old documents cannot
  // see the V2 IndexedDB ledger. No request is sent to a backend in this test.
  out.mixedVersion=[];
  for(const reload of [false,true]){
    const shared=await browser.newContext({serviceWorkers:'block'});
    try{
      await shared.route('**/*',route=>{
        if(new URL(route.request().url()).origin!==origin){
          out.blockedExternal++;return route.abort();
        }
        return route.continue();
      });
      const [oldPage,newPage]=await Promise.all([shared.newPage(),shared.newPage()]);
      for(const page of [oldPage,newPage])page.on('pageerror',()=>out.pageErrors++);
      await Promise.all([oldPage,newPage].map(page=>page.goto(origin)));
      const uid='fixture-mixed-version';
      const reserve=async(page,version)=>page.evaluate(async({uid,version})=>{
        const {inspectAdmission}=await import('/mixed.js');
        const results=[];
        for(let i=0;i<10;i++)results.push(await inspectAdmission(version,uid));
        return results;
      },{uid,version});
      const old=await reserve(oldPage,1);
      assert.ok(old.every(decisions=>decisions.length===1&&decisions[0]==='reserved'),'V1 control did not reserve');
      if(reload)await newPage.reload();
      const fresh=await reserve(newPage,2);
      assert.ok(fresh.every(decisions=>decisions.length===1&&decisions[0]==='reserved'),'V2 control did not reserve');
      const row={reload,v1Reserved:old.length,v2Reserved:fresh.length,
        combinedReserved:old.length+fresh.length,burstLimit:10,
        safeCoexistence:old.length+fresh.length<=10,backendRequests:0};
      out.mixedVersion.push(row);
      console.log('Mixed version admission diagnostic '+JSON.stringify(row));
      assert.equal(row.combinedReserved,20,'Expected independent ledger diagnostic changed');
      // Both fixture producers are now idle. Import the existing V1 snapshot
      // exactly once, concurrently, without deleting the original records.
      const snapshot=await oldPage.evaluate(()=>localStorage.getItem('friendship.pending-read-admission.v1'));
      assert.ok(snapshot);
      const importFrom=page=>page.evaluate(async snapshot=>{
        const {PendingReadTransactionalLedger}=await import('/ledger.js');
        return new PendingReadTransactionalLedger(indexedDB).importLegacySnapshot(snapshot);
      },snapshot);
      const imports=await Promise.all([importFrom(oldPage),importFrom(newPage)]);
      assert.equal(imports.filter(x=>x.mode==='imported'&&x.reservations===10).length,1);
      assert.equal(imports.filter(x=>x.mode==='already-imported').length,1);
      assert.equal(await oldPage.evaluate(()=>localStorage.getItem('friendship.pending-read-admission.v1')),snapshot);
      const imported=await newPage.evaluate(async uid=>{
        const {PendingReadTransactionalLedger}=await import('/ledger.js');
        const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(uid));
        const key=Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
        return new PendingReadTransactionalLedger(indexedDB).reserve(key,crypto.randomUUID());
      },uid);
      assert.equal(imported.mode,'waiting');
      assert.equal(imported.evidence.live,20);
      row.importedReservations=10;
      row.retainedReservations=imported.evidence.live;
      row.idempotentImport=true;
      console.log('Legacy reservation import diagnostic '+JSON.stringify({
        reload,importedReservations:row.importedReservations,retainedReservations:row.retainedReservations,
        idempotentImport:row.idempotentImport,backendRequests:0
      }));
    }finally{await shared.close();}
  }
  assert.equal(out.mixedVersion.length,2);
  assert.equal(out.blockedExternal,0);
  assert.equal(out.pageErrors,0);
}catch(error){out.failed=true;out.errorKind=error.name;process.exitCode=1;}
finally{
  await browser?.close();
  server.closeAllConnections();
  await new Promise(ok=>server.close(ok));
  console.log('Actual transactional admission '+JSON.stringify({engine,passed:out.cases.length,
    failed:!!out.failed,blockedExternal:out.blockedExternal,pageErrors:out.pageErrors}));
  await writeFile(resolve(dir,'actual-transactional-'+engine+'.json'),JSON.stringify(out,null,2));
}
