// B2.1: calibrate the exact observer used by the integrated browser gate.
// No Firebase, production endpoint, application change or pageerror exemption.
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { installNativeXhrObservation } from './chat-integrated-browser-metrics.mjs';

assert.equal(process.env.CI,'true');
assert.equal(process.env.GITHUB_ACTIONS,'true');
const runner=resolve(process.env.CHAT_BROWSER_PLAYWRIGHT);
const version=createRequire(runner)('./package.json').version;
assert.equal(version,process.env.WEBKIT_COMPARISON_VERSION);
assert.ok(['1.56.1','1.65.1'].includes(version));
const {webkit}=await import(pathToFileURL(runner).href);
const directory=resolve('artifacts/webkit-xhr-observer-calibration');
await mkdir(directory,{recursive:true});
const evidence={playwright:version,passed:false,events:[],ingress:{success:0,abort:0,fetch:0},pageErrors:0,blockedExternal:0};
const html=http.createServer((req,res)=>{
  res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});
  res.end('<!doctype html><html lang="en"><title>XHR calibration</title><body>XHR calibration</body></html>');
});
let origin;
const transport=http.createServer((req,res)=>{
  const kind=req.url?.slice(1);
  if(req.method!=='GET'||!Object.hasOwn(evidence.ingress,kind)||req.headers.origin!==origin){
    res.writeHead(404);res.end();return;
  }
  evidence.ingress[kind]++;
  res.setHeader('Access-Control-Allow-Origin',origin);
  res.setHeader('Cache-Control','no-store');
  // The abort control remains pending until the browser actually aborts it.
  if(kind==='abort')return;
  res.writeHead(200,{'Content-Type':'text/plain'});res.end('ok');
});
const listen=(server,port)=>new Promise((ok,fail)=>{
  server.once('error',fail);server.listen(port,'127.0.0.1',ok);
});
const close=async server=>{
  if(!server.listening)return;
  server.closeAllConnections();
  await new Promise(ok=>server.close(ok));
};
const waitFor=async (predicate,label)=>{
  const deadline=Date.now()+10_000;
  while(!predicate()){
    assert.ok(Date.now()<deadline,label);
    await new Promise(ok=>setTimeout(ok,25));
  }
};
let browser;
try{
  await listen(html,0);
  origin='http://127.0.0.1:'+html.address().port;
  await listen(transport,18080);
  const target='http://127.0.0.1:18080';
  browser=await webkit.launch({headless:true});
  evidence.browserVersion=browser.version();
  const context=await browser.newContext({serviceWorkers:'block'});
  try{
    await context.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin===origin||(url.origin===target&&['/success','/abort','/fetch'].includes(url.pathname)&&!url.search))return route.continue();
      evidence.blockedExternal++;return route.abort();
    });
    const page=await context.newPage();
    const tokens=new Set();
    await page.exposeBinding('__chatCertificationReportXhr',(source,row)=>{
      if(source.frame!==page.mainFrame()||!row||typeof row.token!=='string'||
        !Number.isInteger(row.sequence)||!Number.isFinite(row.wallMs)||row.method!=='GET'||
        !['send','load','error','abort','timeout','loadend','throw'].includes(row.event))return;
      const url=new URL(row.url);
      if(url.origin!==target||!['/success','/abort'].includes(url.pathname)||url.search)return;
      tokens.add(row.token);
      evidence.events.push({sequence:row.sequence,kind:url.pathname.slice(1),event:row.event,status:row.status});
    });
    await page.addInitScript(installNativeXhrObservation);
    page.on('pageerror',()=>evidence.pageErrors++);
    await page.goto(origin);
    const success=await page.evaluate(url=>new Promise((ok,fail)=>{
      const xhr=new XMLHttpRequest();
      xhr.open('GET',url);
      xhr.addEventListener('load',()=>ok(xhr.status),{once:true});
      xhr.addEventListener('error',()=>fail(new Error('XHR success control failed')),{once:true});
      xhr.send();
    }),target+'/success');
    assert.equal(success,200);
    await waitFor(()=>evidence.events.some(row=>row.kind==='success'&&row.event==='loadend'),'XHR success observation missing');
    await page.evaluate(url=>{
      const xhr=new XMLHttpRequest();
      globalThis.calibrationAbortXhr=xhr;
      xhr.open('GET',url);xhr.send();
    },target+'/abort');
    await waitFor(()=>evidence.ingress.abort===1,'Abort control did not reach server');
    await page.evaluate(()=>globalThis.calibrationAbortXhr.abort());
    await waitFor(()=>evidence.events.some(row=>row.kind==='abort'&&row.event==='loadend'),'XHR abort observation missing');
    const beforeFetch=evidence.events.length;
    assert.equal(await page.evaluate(url=>fetch(url).then(r=>r.status),target+'/fetch'),200);
    await page.waitForTimeout(300);
    assert.equal(evidence.events.length,beforeFetch,'Fetch was incorrectly attributed to XHR');
    assert.deepEqual(evidence.ingress,{success:1,abort:1,fetch:1});
    assert.equal(tokens.size,1,'Unexpected document identity');
    assert.deepEqual(evidence.events.map(({sequence,kind,event,status})=>[sequence,kind,event,status]),[
      [1,'success','send',null],[1,'success','load',null],[1,'success','loadend',200],
      [2,'abort','send',null],[2,'abort','abort',null],[2,'abort','loadend',0],
    ]);
    assert.equal(evidence.pageErrors,0);
    assert.equal(evidence.blockedExternal,0);
    evidence.passed=true;
  }finally{await context.close();}
}catch(error){evidence.errorKind=error.name;console.error(error);process.exitCode=1;}
finally{
  await browser?.close();
  await Promise.all([close(html),close(transport)]);
  await writeFile(resolve(directory,'calibration.json'),JSON.stringify(evidence,null,2));
  console.log('WebKit XHR observer calibration '+JSON.stringify(evidence));
}
