// Isolated Fetch experiment: same-origin and explicitly permitted cross-origin
// traffic, with a stable document control and a held document replacement.
// No Firebase, application, authentication, interception or gate exemptions.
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
const dir=resolve('artifacts/webkit-fetch-provenance');
await mkdir(dir,{recursive:true});
const result={playwright:version,browser:null,valid:false,outcome:'invalid',cells:[]};
const ledger=[];
let holdReplacement=false, releaseReplacement, signalReplacement;
let origin;
const handleRequest=(req,res)=>{
  const path=new URL(req.url,'http://fixture.invalid').pathname;
  const index=paths.indexOf(path);
  const alias=index>=0?aliases[index]:path==='/initial'?'initial':path==='/replacement'?'replacement':'unknown';
  const row={alias,method:req.method,finished:false,status:null};
  if(req.headers.origin===origin)res.setHeader('Access-Control-Allow-Origin',origin);
  ledger.push(row);
  res.on('finish',()=>{row.finished=true;row.status=res.statusCode;});
  req.resume();
  const respond=()=>{
    if(res.destroyed||res.writableEnded)return;
    res.setHeader('Cache-Control','no-store');
    if(index>=0&&req.method===(index===0?'GET':'POST')){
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
};
const server=http.createServer(handleRequest);
const crossServer=http.createServer(handleRequest);
const listen=target=>new Promise((ok,fail)=>{target.once('error',fail);target.listen(0,'127.0.0.1',ok);});
await listen(server);
origin='http://127.0.0.1:'+server.address().port;
await listen(crossServer);
const crossOrigin='http://127.0.0.1:'+crossServer.address().port;
async function bounded(promise,label,ms=12_000){
  let timer;
  try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label+' timeout')),ms);})]);}
  finally{clearTimeout(timer);}
}
let browser;
try{
  browser=await webkit.launch({headless:true});
  result.browser=browser.version();
  for(const transportOrigin of [origin,crossOrigin])for(const kind of ['control','replacement']){
    const context=await browser.newContext({serviceWorkers:'block'});
    const page=await context.newPage();
    const cell={kind,topology:transportOrigin===origin?'same-origin':'cross-origin',nativeErrors:[],pageErrors:[],externalRequests:0,requests:[],server:[]};
    result.cells.push(cell);
    let navigation;
    try{
      // Observe only; no routes, no console interception and no event suppression.
      page.on('request',request=>{if(![origin,transportOrigin].includes(new URL(request.url()).origin))cell.externalRequests++;});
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
        const alias=aliases.find(a=>[transportOrigin+'/api/'+a,transportOrigin.slice('http:/'.length)+'/api/'+a]
          .some(url=>msg.endsWith(url+' due to access control checks.')||msg.endsWith(url+' due to access control checks')));
        cell.pageErrors.push({alias:alias??null,accessControl:!!alias});
      });
      await page.goto(origin+'/initial');
      const handle=await page.evaluateHandle(paths=>{
        const identity=crypto.randomUUID();
        const initialOrigin=location.origin;
        return {identity,async observe(){
          const requests=await Promise.all(paths.map(async(path,index)=>{
            const row={index,returned:false,threw:false,terminal:null,status:null,settled:false};
            let pending;
            try{
              pending=fetch(path,index===0?{method:'GET'}:{method:'POST',body:'{}'});
              row.returned=true;
            }catch{row.threw=true;return row;}
            try{
              const response=await pending;
              row.status=response.status;
              await response.text();
              row.terminal='fulfilled';
            }catch(error){row.terminal='rejected';row.errorKind=['TypeError','AbortError','NetworkError'].includes(error?.name)?error.name:'other';}
            row.settled=true;
            return row;
          }));
          return {identity,sameOrigin:location.origin===initialOrigin,requests};
        }};
      },paths.map(path=>transportOrigin+path));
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
      assert.ok(cell.requests.every(row=>row.returned&&!row.threw&&row.settled));
      if(kind==='control'){
        assert.ok(cell.requests.every(row=>row.terminal==='fulfilled'&&row.status===200));
        assert.deepEqual(cell.nativeErrors,[]);
        assert.deepEqual(cell.pageErrors,[]);
        assert.ok(aliases.every((a,index)=>cell.server.filter(row=>row.alias===a&&row.method===(index===0?'GET':'POST')&&row.finished&&row.status===200).length===1));
      }
    }finally{
      releaseReplacement?.();releaseReplacement=undefined;holdReplacement=false;
      if(navigation)await navigation;
      await context.close();
    }
    console.log('WebKit Fetch provenance cell '+JSON.stringify(cell));
  }
  result.outcomes=result.cells.filter(cell=>cell.kind==='replacement').map(nav=>{
    const matched=aliases.every(a=>nav.pageErrors.filter(row=>row.alias===a&&row.accessControl).length===1);
    const reproduced=nav.replacementHeld&&nav.replacementCompleted&&nav.nativeErrors.length===0&&
      nav.requests.every(row=>row.terminal==='rejected'&&row.status===null)&&
      nav.pageErrors.length===3&&matched&&!nav.server.some(row=>aliases.includes(row.alias));
    return {topology:nav.topology,outcome:reproduced?'mechanism-reproduced':'target-not-reproduced'};
  });
  result.valid=true;
  result.outcome=result.outcomes.some(row=>row.outcome==='mechanism-reproduced')?'mechanism-reproduced':'target-not-reproduced';
  console.log('WebKit Fetch provenance result '+JSON.stringify({playwright:version,browser:result.browser,valid:result.valid,outcome:result.outcome,outcomes:result.outcomes}));
  // A valid diagnostic outcome is not a pass of the application runtime gate.
}catch(error){
  result.errorKind=error.name;console.error(error);process.exitCode=1;
}finally{
  releaseReplacement?.();
  await browser?.close();
  server.closeAllConnections();
  crossServer.closeAllConnections();
  await Promise.all([server,crossServer].map(target=>new Promise(ok=>target.close(ok))));
  await writeFile(resolve(dir,'provenance.json'),JSON.stringify(result,null,2));
}
