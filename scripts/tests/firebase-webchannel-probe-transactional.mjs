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
const server=http.createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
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
