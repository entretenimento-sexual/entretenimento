// Isolated observer calibration; intentional errors never enter application gates.
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

assert.equal(process.env.CI,'true');
assert.equal(process.env.GITHUB_ACTIONS,'true');
const runner=resolve(process.env.CHAT_BROWSER_PLAYWRIGHT);
const require=createRequire(runner);
const packageVersion=require('./package.json').version;
assert.ok(['1.56.1','1.65.1','1.66.1'].includes(packageVersion));
assert.equal(packageVersion,process.env.WEBKIT_COMPARISON_VERSION);
const {webkit}=await import(pathToFileURL(runner).href);
const directory=resolve('artifacts/firebase-webchannel-probe');
await mkdir(directory,{recursive:true});
const result={playwright:packageVersion,engine:'webkit',browserVersion:null,cases:[],failed:false};
const server=http.createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.end('<!doctype html><html lang="en"><title>Runtime controls</title><body>Runtime controls</body></html>');
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const origin='http://127.0.0.1:'+server.address().port;
let browser;
try {
  browser=await webkit.launch({headless:true});
  result.browserVersion=browser.version();
  console.log('WebKit runtime control toolchain '+JSON.stringify({playwright:packageVersion,browser:result.browserVersion}));
  for(const kind of ['clean','error','unhandledrejection']){
    const context=await browser.newContext({serviceWorkers:'block'});
    const row={kind,pageErrors:[],nativeErrors:[],blockedExternal:0};
    result.cases.push(row);
    try{
      await context.route('**/*',route=>{
        if(new URL(route.request().url()).origin!==origin){row.blockedExternal++;return route.abort();}
        return route.continue();
      });
      const page=await context.newPage();
      await page.exposeBinding('reportRuntimeControl',(source,eventKind)=>{
        if(source.frame===page.mainFrame()&&['error','unhandledrejection'].includes(eventKind))row.nativeErrors.push(eventKind);
      });
      await page.addInitScript(()=>{
        const report=kind=>{void globalThis.reportRuntimeControl(kind).catch(()=>{});};
        addEventListener('error',event=>{if(event instanceof ErrorEvent)report('error');},true);
        addEventListener('unhandledrejection',()=>report('unhandledrejection'));
      });
      page.on('pageerror',error=>row.pageErrors.push(String(error.message).includes('intentional-runtime-control')?'intentional':'unexpected'));
      await page.goto(origin);
      if(kind==='error')await page.evaluate(()=>{setTimeout(()=>{throw new Error('intentional-runtime-control');},0);});
      if(kind==='unhandledrejection')await page.evaluate(()=>{setTimeout(()=>{void Promise.reject(new Error('intentional-runtime-control'));},0);});
      if(kind!=='clean'){
        const deadline=Date.now()+10_000;
        while(Date.now()<deadline&&(row.nativeErrors.length===0||row.pageErrors.length===0))await new Promise(ok=>setTimeout(ok,50));
      }
      // Observe delayed duplicate/unknown events as well.
      await page.waitForTimeout(600);
      assert.equal(row.blockedExternal,0);
      assert.deepEqual(row.nativeErrors,kind==='clean'?[]:[kind]);
      assert.deepEqual(row.pageErrors,kind==='clean'?[]:['intentional']);
      row.passed=true;
    }finally{await context.close();}
    console.log('WebKit runtime control '+JSON.stringify(row));
  }
  assert.equal(result.cases.length,3);
}catch(error){result.failed=true;result.errorKind=error.name;console.error(error);process.exitCode=1;}
finally{
  await browser?.close();
  server.closeAllConnections();
  await new Promise(ok=>server.close(ok));
  await writeFile(resolve(directory,'runtime-controls.json'),JSON.stringify(result,null,2));
}
