// Standalone diagnostic based on the mechanism reported in Playwright #43120.
// No Firebase, application, authentication, CORS policy or request interception.
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

assert.equal(process.env.CI,'true');
assert.equal(process.env.GITHUB_ACTIONS,'true');
const runner=resolve(process.env.CHAT_BROWSER_PLAYWRIGHT);
const version=createRequire(runner)('./package.json').version;
assert.equal(version,process.env.WEBKIT_COMPARISON_VERSION);
assert.ok(['1.56.1','1.65.1'].includes(version));
const {webkit}=await import(pathToFileURL(runner).href);
const aliases=['alpha','beta','gamma'];
const paths=aliases.map(alias=>'/api/'+alias);
const dir=resolve('artifacts/webkit-document-provenance');
await mkdir(dir,{recursive:true});
const result={playwright:version,browser:null,valid:false,outcome:'invalid',cells:[]};
const ledger=[];
let holdReplacement=false, releaseReplacement, signalReplacement;
const server=http.createServer((req,res)=>{
  const path=new URL(req.url,'http://fixture.invalid').pathname;
  const index=paths.indexOf(path);
  const alias=index>=0?aliases[index]:path==='/initial'?'initial':path==='/replacement'?'replacement':'unknown';
  const row={alias,method:req.method,finished:false,status:null};
  ledger.push(row);
  res.on('finish',()=>{row.finished=true;row.status=res.statusCode;});
  req.resume();
  const respond=()=>{
    if(res.destroyed||res.writableEnded)return;
    res.setHeader('Cache-Control','no-store');
    if(index>=0&&req.method==='POST'){
      res.setHeader('Content-Type','application/json');res.end('{"ok":true}');
    }else if(alias==='initial'||alias==='replacement'){
      res.setHeader('Content-Type','text/html; charset=utf-8');
      res.end('<!doctype html><html lang="en"><title>'+alias+'</title><body>'+alias+'</body></html>');
    }else{res.statusCode=404;res.end();}
  };
  if(alias==='replacement'&&holdReplacement){
    releaseReplacement=respond;
    signalReplacement();
  }else respond();
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const origin='http://127.0.0.1:'+server.address().port;
async function bounded(promise,label,ms=12_000){
  let timer;
  try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label+' timeout')),ms);})]);}
  finally{clearTimeout(timer);}
}
let browser;
try{
  browser=await webkit.launch({headless:true});
  result.browser=browser.version();
  for(const kind of ['control','replacement']){
    const context=await browser.newContext({serviceWorkers:'block'});
    const page=await context.newPage();
    const cell={kind,nativeErrors:[],pageErrors:[],externalRequests:0,requests:[],server:[]};
    result.cells.push(cell);
    let navigation;
    try{
      // Observe only; no routes, no console interception and no event suppression.
      page.on('request',request=>{if(new URL(request.url()).origin!==origin)cell.externalRequests++;});
      await page.exposeBinding('reportNative',(source,kind)=>{
        if(source.frame===page.mainFrame())cell.nativeErrors.push(kind);
      });
      await page.addInitScript(()=>{
        const report=kind=>{void globalThis.reportNative(kind).catch(()=>{});};
        addEventListener('error',event=>{if(event instanceof ErrorEvent)report('error');},true);
        addEventListener('unhandledrejection',()=>report('unhandledrejection'));
      });
      page.on('pageerror',error=>{
        // Match only exact fixture endpoints. Unknown diagnostics remain unknown.
        const msg=String(error.message);
        const alias=aliases.find(a=>[origin+'/api/'+a,origin.slice('http:/'.length)+'/api/'+a]
          .some(url=>msg.endsWith(url+' due to access control checks.')||msg.endsWith(url+' due to access control checks')));
        cell.pageErrors.push({alias:alias??null,accessControl:!!alias});
      });
      await page.goto(origin+'/initial');
      const handle=await page.evaluateHandle(paths=>{
        const identity=crypto.randomUUID();
        const initialOrigin=location.origin;
        return {identity,async observe(){
          const requests=await Promise.all(paths.map((path,index)=>new Promise(done=>{
            const xhr=new XMLHttpRequest();
            const row={index,returned:false,threw:false,terminal:null,status:null,loadend:false};
            for(const event of ['load','error','abort','timeout'])xhr.addEventListener(event,()=>{row.terminal=event;});
            xhr.addEventListener('loadend',()=>{row.loadend=true;row.status=xhr.status;done(row);});
            xhr.open('POST',path);
            xhr.timeout=5000;
            try{xhr.send('{}');row.returned=true;}
            catch{row.threw=true;done(row);}
          })));
          return {identity,sameOrigin:location.origin===initialOrigin,requests};
        }};
      },paths);
      const identity=await handle.evaluate(value=>value.identity);
      const offset=ledger.length;
      if(kind==='replacement'){
        holdReplacement=true;
        const received=new Promise(ok=>{signalReplacement=ok;});
        navigation=page.goto(origin+'/replacement',{timeout:30_000}).then(response=>({status:response?.status()}),()=>({status:null}));
        await bounded(received,'replacement ingress');
        assert.equal(ledger.slice(offset).filter(row=>row.alias==='replacement').length,1);
        assert.equal(ledger.slice(offset).find(row=>row.alias==='replacement').finished,false);
        cell.replacementHeld=true;
      }
      let observed;
      try{observed=await bounded(handle.evaluate(value=>value.observe()),'old document observation');}
      finally{releaseReplacement?.();}
      cell.identityMatches=observed.identity===identity&&observed.sameOrigin;
      cell.requests=observed.requests.map(({index,...row})=>({alias:aliases[index],...row}));
      if(navigation){
        assert.equal((await navigation).status,200);
        assert.equal(await page.title(),'replacement');
        cell.replacementCompleted=true;
      }
      await page.waitForTimeout(600);
      cell.server=ledger.slice(offset).map(row=>({...row}));
      assert.equal(cell.externalRequests,0);
      assert.equal(cell.identityMatches,true);
      assert.equal(cell.requests.length,3);
      assert.ok(cell.requests.every(row=>row.returned&&!row.threw&&row.loadend));
      if(kind==='control'){
        assert.ok(cell.requests.every(row=>row.terminal==='load'&&row.status===200));
        assert.deepEqual(cell.nativeErrors,[]);
        assert.deepEqual(cell.pageErrors,[]);
        assert.ok(aliases.every(a=>cell.server.filter(row=>row.alias===a&&row.method==='POST'&&row.finished&&row.status===200).length===1));
      }
    }finally{
      releaseReplacement?.();releaseReplacement=undefined;holdReplacement=false;
      if(navigation)await navigation;
      await context.close();
    }
    console.log('WebKit document provenance cell '+JSON.stringify(cell));
  }
  const nav=result.cells[1];
  const matched=aliases.every(a=>nav.pageErrors.filter(row=>row.alias===a&&row.accessControl).length===1);
  const reproduced=nav.replacementHeld&&nav.replacementCompleted&&nav.nativeErrors.length===0&&
    nav.requests.every(row=>row.terminal==='error'&&row.status===0)&&
    nav.pageErrors.length===3&&matched&&!nav.server.some(row=>aliases.includes(row.alias));
  result.valid=true;
  result.outcome=reproduced?'mechanism-reproduced':'target-not-reproduced';
  console.log('WebKit document provenance result '+JSON.stringify({playwright:version,browser:result.browser,valid:result.valid,outcome:result.outcome}));
  // A valid diagnostic outcome is not a pass of the application runtime gate.
}catch(error){
  result.errorKind=error.name;console.error(error);process.exitCode=1;
}finally{
  releaseReplacement?.();
  await browser?.close();
  server.closeAllConnections();
  await new Promise(ok=>server.close(ok));
  await writeFile(resolve(dir,'provenance.json'),JSON.stringify(result,null,2));
}
