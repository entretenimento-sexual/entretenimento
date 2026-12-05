// Candidate-only remote Playwright server; all actual test assertions live in the canonical runner.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const [mode,endpointFile,stopFile]=process.argv.slice(2);
assert.ok(['serve','verify'].includes(mode));
assert.ok(isAbsolute(endpointFile));
const runner=resolve(process.env.CHAT_BROWSER_PLAYWRIGHT);
assert.equal(createRequire(runner)('./package.json').version,'1.56.1');
const {webkit}=await import(pathToFileURL(runner).href);
function checkEndpoint(endpoint){
  const url=new URL(endpoint);
  assert.equal(url.protocol,'ws:');
  assert.equal(url.hostname,'127.0.0.1');
  assert.ok(url.port&&url.pathname.length>1&&!url.username&&!url.password);
}
if(mode==='serve'){
  const executablePath=process.env.WEBKIT_P3_EXECUTABLE;
  assert.ok(isAbsolute(executablePath)&&existsSync(executablePath));
  assert.ok(isAbsolute(stopFile)&&!existsSync(stopFile)&&!existsSync(endpointFile));
  const server=await webkit.launchServer({executablePath,headless:true,host:'127.0.0.1',port:0});
  let stopping=false,closed=false;
  server.on('close',()=>{closed=true;});
  try{
    const endpoint=server.wsEndpoint();
    checkEndpoint(endpoint);
    writeFileSync(endpointFile,endpoint,{mode:0o600,flag:'wx'});
    console.log('native_wpe_server_ready');
    while(!existsSync(stopFile)&&!closed) await sleep(250);
    stopping=existsSync(stopFile);
    assert.ok(stopping&&!closed,'Native browser server exited before requested shutdown');
  }finally{
    if(!closed) await server.close();
  }
}else{
  const endpoint=readFileSync(endpointFile,'utf8').trim();
  checkEndpoint(endpoint);
  // Independent calibration proves host loopback, screenshot and pageerror delivery
  // over the exact remote protocol. Never filter errors in the real test.
  const server=createServer((req,res)=>{
    res.setHeader('Content-Type','text/html');
    res.end('<!doctype html><title>Native WPE remote control</title>');
  });
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
  let browser;
  try{
    browser=await webkit.connect(endpoint,{timeout:30_000});
    const context=await browser.newContext({serviceWorkers:'block',viewport:{width:128,height:96}});
    try{
      const page=await context.newPage();
      const origin='http://127.0.0.1:'+server.address().port;
      const response=await page.goto(origin);
      assert.equal(response.status(),200);
      assert.equal(await page.title(),'Native WPE remote control');
      const image=await page.screenshot({type:'png',timeout:15_000});
      assert.equal(image.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
      const native=[];
      await page.exposeBinding('reportP3Control',(_source,kind)=>native.push(kind));
      await page.evaluate(()=>addEventListener('error',()=>{void globalThis.reportP3Control('error');}));
      const error=page.waitForEvent('pageerror',{timeout:10_000});
      await page.evaluate(()=>setTimeout(()=>{throw new Error('P3_REMOTE_CONTROL');},0));
      assert.match((await error).message,/P3_REMOTE_CONTROL/);
      for(let i=0;i<40&&!native.length;i++) await sleep(100);
      assert.deepEqual(native,['error']);
      console.log('native_wpe_remote_controls=success');
    }finally{await context.close();}
  }finally{
    await browser?.close();
    server.closeAllConnections();
    await new Promise(ok=>server.close(ok));
  }
}
