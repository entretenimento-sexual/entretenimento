import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { resolve } from 'node:path';
import { classifyNativeSafari } from './safari-native-provenance-metrics.mjs';

// Disposable same-origin experiment. No application, Firebase, Playwright,
// credentials or external URLs. Native Safari via W3C WebDriver only.
const output=resolve('artifacts/safari-native-provenance');
await mkdir(output,{recursive:true});
const evidence={valid:false,outcome:'invalid',controls:null,control:null,replacement:null,server:[]};
const aliases=['alpha','beta','gamma'];
const pageSource=`<!doctype html><html lang="en"><meta charset="utf-8"><title>initial</title><body>Native Safari probe<script>
const key='native-safari-probe';
const state={token:crypto.randomUUID(),native:[],rows:[],replacementSignal:false};
const save=()=>sessionStorage.setItem(key,JSON.stringify(state));
save();
addEventListener('error',e=>{if(e instanceof ErrorEvent){state.native.push('error');save();}});
addEventListener('unhandledrejection',()=>{state.native.push('unhandledrejection');save();});
window.probe=()=>{
 for(const alias of ['alpha','beta','gamma']){
  const row={alias,sendMs:Date.now(),returned:false,threw:false,terminal:null,status:null,loadend:false};
  state.rows.push(row);save();
  const xhr=new XMLHttpRequest();
  xhr.open('POST','/api/'+alias);
  xhr.timeout=2000;
  for(const event of ['load','error','abort','timeout'])xhr.addEventListener(event,()=>{row.terminal=event;save();});
  xhr.addEventListener('loadend',()=>{row.status=xhr.status;row.loadend=true;save();});
  try{xhr.send('{}');row.returned=true;save();}catch(e){row.threw=true;save();}
 }
};
// Open the signal channel before navigating; do not schedule an arbitrary delay
// as a substitute for evidence that the server received the replacement request.
let signal;
window.prepareReplacement=()=>{
 signal=new EventSource('/replacement-signal');
 signal.addEventListener('ready',()=>{window.signalReady=true;});
 signal.addEventListener('replacement-held',()=>{
  signal.close();state.replacementSignal=true;save();window.probe();
 });
};
window.replace=()=>{if(!window.signalReady)throw Error('signal not ready');location.assign('/replacement');};
</script></body></html>`;
let replacement=null, signalResponse=null;
const server=http.createServer((req,res)=>{
 const path=new URL(req.url,'http://fixture.invalid').pathname;
 const row={path,method:req.method,receivedMs:Date.now(),finished:false};
 evidence.server.push(row);res.on('finish',()=>{row.finished=true;row.status=res.statusCode;});
 req.resume();res.setHeader('Cache-Control','no-store');
 if(path==='/initial'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(pageSource);}
 else if(path==='/replacement-signal'){
  res.setHeader('Content-Type','text/event-stream');res.setHeader('Connection','keep-alive');
  signalResponse=res;res.write('event: ready\ndata: ready\n\n');
  res.on('close',()=>{if(signalResponse===res)signalResponse=null;});
 }else if(path==='/replacement'){
  replacement=row;res.setHeader('Content-Type','text/html; charset=utf-8');
  if(signalResponse&&!signalResponse.destroyed)signalResponse.write('event: replacement-held\ndata: held\n\n');
  setTimeout(()=>{row.releaseMs=Date.now();res.end('<!doctype html><html lang="en"><title>replacement</title><body>replacement</body></html>');},3500);
 }else if(aliases.some(a=>path==='/api/'+a)&&req.method==='POST'){
  res.setHeader('Content-Type','application/json');res.end('{"ok":true}');
 }else{res.statusCode=404;res.end();}
});
let driver,session;
try{
 assert.equal(process.platform,'darwin','Native Safari requires macOS');
 assert.equal(process.env.GITHUB_ACTIONS,'true','Disposable CI only');
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
 const origin='http://127.0.0.1:'+server.address().port;
 const portServer=http.createServer();await new Promise(ok=>portServer.listen(0,'127.0.0.1',ok));
 const port=portServer.address().port;await new Promise(ok=>portServer.close(ok));
 const driverOrigin='http://127.0.0.1:'+port;
 driver=spawn('/usr/bin/safaridriver',['-p',String(port)],{stdio:'inherit'});
 let driverError;driver.on('error',error=>{driverError=error;});
 async function command(method,path,body){
  const response=await fetch(driverOrigin+path,{method,headers:{'Content-Type':'application/json'},
   ...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(25_000)});
  const reply=await response.json();
  if(!response.ok||reply.value?.error)throw Error('WebDriver '+(reply.value?.error??response.status));
  return reply.value;
 }
 let ready=false;
 for(let i=0;i<30;i++){if(driverError)throw driverError;try{ready=(await command('GET','/status')).ready===true;}catch{}if(ready)break;await delay(300);}
 assert.ok(ready,'SafariDriver not ready');
 const created=await command('POST','/session',{capabilities:{alwaysMatch:{browserName:'safari',pageLoadStrategy:'normal'}}});
 session=created.sessionId;assert.ok(session);assert.equal(created.capabilities.browserName.toLowerCase(),'safari');
 evidence.browser={name:'safari',version:created.capabilities.browserVersion,platform:created.capabilities.platformName};
 const sessionPath='/session/'+encodeURIComponent(session);
 const execute=script=>command('POST',sessionPath+'/execute/sync',{script,args:[]});
 const navigate=()=>command('POST',sessionPath+'/url',{url:origin+'/initial'});
 const read=()=>execute("return JSON.parse(sessionStorage.getItem('native-safari-probe'))");
 async function poll(fn,predicate){for(let i=0;i<40;i++){const value=await fn();if(predicate(value))return value;await delay(200);}throw Error('observation deadline');}
 await navigate();
 // Prove that native runtime observers see real exceptions and rejections.
 await execute("setTimeout(()=>{throw Error('intentional control')},0);setTimeout(()=>Promise.reject(Error('intentional control')),0);return true");
 const positive=await poll(read,v=>v.native.includes('error')&&v.native.includes('unhandledrejection'));
 evidence.controls={error:positive.native.includes('error'),unhandledrejection:positive.native.includes('unhandledrejection')};
 await navigate();const controlStart=evidence.server.length;
 await execute('window.probe();return true');
 const control=await poll(read,v=>v.rows.length===3&&v.rows.every(r=>r.loadend));
 evidence.control={native:control.native,rows:control.rows};
 assert.deepEqual(control.native,[]);assert.ok(control.rows.every(r=>r.returned&&!r.threw&&r.terminal==='load'&&r.status===200));
 assert.ok(aliases.every(a=>evidence.server.slice(controlStart).filter(r=>r.path==='/api/'+a&&r.finished&&r.status===200).length===1));
 await navigate();const initial=await read();const offset=evidence.server.length;
 await execute('window.prepareReplacement();return true');
 await poll(()=>execute('return window.signalReady===true'),value=>value===true);
 await execute('setTimeout(window.replace,0);return true');
 await poll(()=>command('GET',sessionPath+'/title'),title=>title==='replacement');
 const observed=await read();assert.equal(observed.token,initial.token,'Original-document identity lost');
 assert.ok(replacement?.finished&&Number.isFinite(replacement.releaseMs),'Replacement response not observed');
 const ingress=evidence.server.slice(offset).filter(r=>r.path.startsWith('/api/'));
 const classification=classifyNativeSafari({originalToken:initial.token,observed,replacement,ingress});
 evidence.replacement={native:observed.native,rows:observed.rows,signal:observed.replacementSignal,
  ordered:classification.ordered,complete:classification.complete,ingress:ingress.length};
 evidence.valid=classification.valid;evidence.outcome=classification.outcome;
 if(!evidence.valid)process.exitCode=1;
 console.log('Safari native provenance '+JSON.stringify({browser:evidence.browser,valid:evidence.valid,outcome:evidence.outcome}));
}catch(error){evidence.errorKind=error.name;console.error(error);process.exitCode=1;}
finally{
 if(session&&driver){try{await fetch('http://127.0.0.1:'+driver.spawnargs.at(-1)+'/session/'+encodeURIComponent(session),{method:'DELETE',signal:AbortSignal.timeout(5000)});}catch{}}
 signalResponse?.end();driver?.kill('SIGTERM');server.closeAllConnections();if(server.listening)await new Promise(ok=>server.close(ok));
 await writeFile(resolve(output,'provenance.json'),JSON.stringify(evidence,null,2));
}
