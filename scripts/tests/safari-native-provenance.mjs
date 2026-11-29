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
// The controller is a separate same-origin window. It must reach the original
// document while the server holds the replacement, not the new document.
const originalDocument=document;
window.probeIdentity=()=>({token:state.token,original:window.document===originalDocument});
window.triggerFromController=expected=>{
 if(state.token!==expected||window.document!==originalDocument||state.rows.length!==0)
   throw Error('original document unavailable');
 state.replacementSignal=true;save();window.probe();
 return {token:state.token,original:true,started:state.rows.length};
};
</script></body></html>`;
const controllerSource=`<!doctype html><html lang="en"><meta charset="utf-8"><title>controller</title><body>
<button id="open" type="button">Open experimental window</button><script>
const status={ready:false,received:false,triggered:false,native:[],failure:null};
window.controllerStatus=status;
addEventListener('error',e=>{if(e instanceof ErrorEvent)status.native.push('error');});
addEventListener('unhandledrejection',()=>status.native.push('unhandledrejection'));
let child,expected;
const signal=new EventSource('/replacement-signal');
signal.addEventListener('ready',()=>{status.ready=true;});
document.querySelector('#open').addEventListener('click',()=>{
 child=window.open('/initial','native-safari-experiment');
 if(!child)status.failure='window-open-blocked';
});
window.childIdentity=()=>{
 try{return child?.probeIdentity?.()??null;}catch{return null;}
};
window.startReplacement=token=>{
 const identity=window.childIdentity();
 if(!status.ready||!identity?.original||identity.token!==token)throw Error('controller not ready');
 expected=token;
 child.location.assign('/replacement');
 return true;
};
signal.addEventListener('replacement-held',()=>{
 status.received=true;
 try{
   const result=child.triggerFromController(expected);
   status.triggered=result.original===true&&result.token===expected&&result.started===3;
   if(!status.triggered)status.failure='trigger-not-confirmed';
 }catch{status.failure='original-document-unavailable';}
 signal.close();
});
</script></body></html>`;
let replacement=null, signalResponse=null;
const server=http.createServer((req,res)=>{
 const path=new URL(req.url,'http://fixture.invalid').pathname;
 const row={path,method:req.method,receivedMs:Date.now(),finished:false};
 evidence.server.push(row);res.on('finish',()=>{row.finished=true;row.status=res.statusCode;});
 req.resume();res.setHeader('Cache-Control','no-store');
 if(path==='/initial'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(pageSource);}
 else if(path==='/controller'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(controllerSource);}
 else if(path==='/replacement-signal'){
  res.setHeader('Content-Type','text/event-stream');res.setHeader('Connection','keep-alive');
  signalResponse=res;res.write('event: ready\ndata: ready\n\n');
  res.on('close',()=>{if(signalResponse===res)signalResponse=null;});
 }else if(path==='/replacement'){
  replacement=row;res.setHeader('Content-Type','text/html; charset=utf-8');
  if(signalResponse&&!signalResponse.destroyed)signalResponse.write('event: replacement-held\ndata: held\n\n');
  setTimeout(()=>{row.releaseMs=Date.now();res.end('<!doctype html><html lang="en"><title>replacement</title><body>replacement</body></html>');},7000);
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
 // The signal recipient now remains mounted throughout replacement.
 await command('POST',sessionPath+'/url',{url:origin+'/controller'});
 const controllerHandle=await command('GET',sessionPath+'/window');
 const beforeHandles=await command('GET',sessionPath+'/window/handles');
 const openButton=await command('POST',sessionPath+'/element',{using:'css selector',value:'#open'});
 const elementId=openButton['element-6066-11e4-a52e-4f735466cecf'];
 assert.ok(elementId,'Controller button missing');
 await command('POST',sessionPath+'/element/'+encodeURIComponent(elementId)+'/click',{});
 const handles=await poll(()=>command('GET',sessionPath+'/window/handles'),value=>value.filter(h=>!beforeHandles.includes(h)).length===1);
 const childHandle=handles.find(h=>!beforeHandles.includes(h));
 assert.notEqual(childHandle,controllerHandle);
 await command('POST',sessionPath+'/window',{handle:controllerHandle});
 const initial=await poll(()=>execute('return window.childIdentity()'),value=>value?.original===true&&typeof value.token==='string');
 await poll(()=>execute('return window.controllerStatus'),value=>value.ready===true&&value.failure===null);
 const offset=evidence.server.length;
 // Schedule only the navigation; request sends depend on actual ingress signal.
 await execute('setTimeout(()=>window.startReplacement('+JSON.stringify(initial.token)+'),0);return true');
 const controller=await poll(()=>execute('return window.controllerStatus'),value=>value.received||value.failure!==null);
 evidence.controller={distinctWindows:true,signal:controller.received,triggered:controller.triggered,
   failure:controller.failure,native:controller.native};
 await command('POST',sessionPath+'/window',{handle:childHandle});
 await poll(()=>command('GET',sessionPath+'/title'),title=>title==='replacement');
 const observed=await read();assert.equal(observed.token,initial.token,'Original-document identity lost');
 await command('POST',sessionPath+'/window',{handle:controllerHandle});
 const finalController=await execute('return window.controllerStatus');
 evidence.controller={distinctWindows:true,signal:finalController.received,triggered:finalController.triggered,
   failure:finalController.failure,native:finalController.native};

 assert.ok(replacement?.finished&&Number.isFinite(replacement.releaseMs),'Replacement response not observed');
 const ingress=evidence.server.slice(offset).filter(r=>r.path.startsWith('/api/'));
 const classification=classifyNativeSafari({originalToken:initial.token,observed,replacement,ingress,controller:evidence.controller});
 evidence.replacement={native:observed.native,rows:observed.rows,signal:observed.replacementSignal,
  ordered:classification.ordered,complete:classification.complete,ingress:ingress.length};
 evidence.valid=classification.valid;evidence.outcome=classification.outcome;
 if(!evidence.valid)process.exitCode=1;
 console.log('Safari native provenance '+JSON.stringify({browser:evidence.browser,valid:evidence.valid,outcome:evidence.outcome,controller:evidence.controller,ordered:classification.ordered,complete:classification.complete,requests:observed.rows.length,ingress:ingress.length}));
}catch(error){evidence.errorKind=error.name;console.error(error);process.exitCode=1;}
finally{
 if(session&&driver){try{await fetch('http://127.0.0.1:'+driver.spawnargs.at(-1)+'/session/'+encodeURIComponent(session),{method:'DELETE',signal:AbortSignal.timeout(5000)});}catch{}}
 signalResponse?.end();driver?.kill('SIGTERM');server.closeAllConnections();if(server.listening)await new Promise(ok=>server.close(ok));
 await writeFile(resolve(output,'provenance.json'),JSON.stringify(evidence,null,2));
}
