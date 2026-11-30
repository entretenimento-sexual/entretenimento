import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { summarizeExplicitNavigationOutcome, installNativeXhrObservation, installNativeFetchObservation, summarizeNativeFetchEvidence, summarizeWebKitFetchNavigationEvidence, summarizeFetchInvocationLifecycle } from './chat-integrated-browser-metrics.mjs';
import { summarizePendingAttempts, recoverPendingAttempt, summarizeSharedFriendsWatch, resolveBrowserEngine, mountedDocumentReadsComplete, correlateBrowserNetworkErrors, resolveBrowserChannel, browserTransportFailureCategory, summarizeBrowserNetworkLifecycle, summarizeBrowserNavigationProximity, classifyWebKitPageErrors, describeWebKitErrorSignature, summarizeNativeXhrEvidence } from './chat-integrated-browser-metrics.mjs';

test('counts starts even when navigation aborts before HTTP response',()=>{
  const rows=[{httpStatus:200},{httpStatus:200},{httpStatus:null,transportFailure:'net::ERR_ABORTED'}];
  assert.deepEqual(summarizePendingAttempts(rows),{started:3,httpResponses:2,httpFailures:0,rateLimited:0,
    abortedBeforeResponse:1,otherFailureBeforeResponse:0,unsettled:0,transportFailureAfterResponse:0});
});
test('partitions attempts without double counting a response followed by abort',()=>{
  const result=summarizePendingAttempts([
    {httpStatus:429},{httpStatus:500},{httpStatus:200,transportFailure:'net::ERR_ABORTED'},
    {httpStatus:null,transportFailure:'net::ERR_ABORTED'},
    {httpStatus:null,transportFailure:'net::ERR_CONNECTION_RESET'},{httpStatus:null},
  ]);
  assert.equal(result.started,6);
  assert.equal(result.httpResponses,3);
  assert.equal(result.httpFailures,2);
  assert.equal(result.rateLimited,1);
  assert.equal(result.transportFailureAfterResponse,1);
  assert.equal(result.abortedBeforeResponse,1);
  assert.equal(result.otherFailureBeforeResponse,1);
  assert.equal(result.unsettled,1);
  assert.equal(result.started,result.httpResponses+result.abortedBeforeResponse+result.otherFailureBeforeResponse+result.unsettled);
});
test('empty workload is not mistaken for success or a completed call',()=>{
  const result=summarizePendingAttempts([]);
  assert.equal(result.started,0);
  assert.equal(result.httpResponses,0);
  assert.equal(result.unsettled,0);
});

const attempt=()=>({httpStatus:null,transportFailure:null});
const callbacks=(row,request)=>({
  onResponse: response=>{row.httpStatus=response.status();},
  onFailure: ()=>{row.transportFailure=request.failure().errorText;},
  timeoutMs:10,
});
test('recovers the exact request HTTP response',async()=>{
  const row=attempt();
  const request={failure:()=>null,response:async()=>({status:()=>200})};
  await recoverPendingAttempt(request,row,callbacks(row,request));
  assert.equal(summarizePendingAttempts([row]).httpResponses,1);
  assert.equal(summarizePendingAttempts([row]).unsettled,0);
});
test('recovers a confirmed request failure',async()=>{
  const row=attempt();
  const request={failure:()=>({errorText:'net::ERR_ABORTED'}),response:async()=>null};
  await recoverPendingAttempt(request,row,callbacks(row,request));
  assert.equal(summarizePendingAttempts([row]).abortedBeforeResponse,1);
});
test('context closure and rejected response do not manufacture evidence',async()=>{
  const row={...attempt(),contextClosedWithoutTerminalEvent:true};
  const request={failure:()=>null,response:async()=>{throw Error('context closed');}};
  await recoverPendingAttempt(request,row,callbacks(row,request));
  assert.equal(summarizePendingAttempts([row]).unsettled,1);
});
test('bounded wait preserves an unknown outcome',async()=>{
  const row=attempt();
  const request={failure:()=>null,response:()=>new Promise(()=>{})};
  await recoverPendingAttempt(request,row,callbacks(row,request));
  assert.equal(summarizePendingAttempts([row]).unsettled,1);
});
test('allows a live request to deliver delayed terminal evidence within the explicit budget',async()=>{
  const row=attempt();
  const request={failure:()=>null,response:()=>new Promise(resolve=>setTimeout(()=>resolve({status:()=>200}),20))};
  await recoverPendingAttempt(request,row,{...callbacks(row,request),timeoutMs:500});
  assert.equal(summarizePendingAttempts([row]).httpResponses,1);
  assert.equal(summarizePendingAttempts([row]).unsettled,0);
});
test('does not replace already-recorded terminal evidence',async()=>{
  const row={httpStatus:200,transportFailure:null};
  const request={failure:()=>{throw Error('must not query settled request');},response:()=>{throw Error('must not query settled request');}};
  await recoverPendingAttempt(request,row,callbacks(row,request));
  assert.equal(row.httpStatus,200);
});

test('counts shared logical resources and independent sequential hydrations',()=>{
  const row=(resource,event,snapshot=0,entry=1,size=24)=>({resource,event,snapshot,entry,size});
  const result=summarizeSharedFriendsWatch([
    row('consumer','open'),row('listener','open'),row('consumer','open'),
    row('hydration','open',1),row('hydration','close',1),row('hydration','open',1),row('hydration','close',1),
    row('consumer','close'),row('consumer','close'),row('listener','close'),row('listener','open',0,2,48)
  ],24);
  assert.equal(result.listener.peak,1);assert.equal(result.consumer.peak,2);
  assert.equal(result.hydration.opened,2);assert.equal(result.hydration.peakPerSnapshot,1);
  assert.equal(result.unmatchedCloses,0);assert.equal(result.listener.active,0);assert.equal(result.consumer.active,0);
});
test('exposes duplicate hydration, overlapping listeners and unmatched closes',()=>{
  const row=(resource,event,snapshot=0,entry=1)=>({resource,event,snapshot,entry,size:24});
  const result=summarizeSharedFriendsWatch([row('listener','open'),row('listener','open',0,2),
    row('hydration','open',1),row('hydration','open',1),row('consumer','close')],24);
  assert.equal(result.listener.peak,2);assert.equal(result.hydration.peakPerSnapshot,2);assert.equal(result.unmatchedCloses,1);
});

test('selects supported browser engines without changing the Chromium default',()=>{
  assert.equal(resolveBrowserEngine(),'chromium');
  for(const engine of ['chromium','firefox','webkit']) assert.equal(resolveBrowserEngine(engine),engine);
});
test('rejects explicit unsupported browser configuration instead of silently using Chromium',()=>{
  for(const engine of ['',null,'edge','safari','Chromium',' chromium ']) assert.throws(()=>resolveBrowserEngine(engine),/Unsupported CHAT_BROWSER_ENGINE/);
});

test('requires both directions in each actual mounted document independent of navigation ordinal',()=>{
  const mounted=[{context:'sender',document:3},{context:'receiver',document:4}];
  const rows=mounted.flatMap(row=>['inbound','outbound'].map(direction=>({...row,route:'friends',direction,httpStatus:200})));
  assert.equal(mountedDocumentReadsComplete(rows,mounted),true);
  assert.equal(mountedDocumentReadsComplete(rows.map(row=>({...row,document:2})),mounted),false);
  assert.equal(mountedDocumentReadsComplete(rows.slice(0,-1),mounted),false);
  assert.equal(mountedDocumentReadsComplete(rows.map(row=>({...row,route:'login'})),mounted),false);
  assert.equal(mountedDocumentReadsComplete(rows.map(row=>({...row,httpStatus:429})),mounted),false);
  assert.equal(mountedDocumentReadsComplete([],[]),false);
});
test('correlates only exact local URL and context without serializing session query strings',()=>{
  const error={name:'a',phase:'navigation',document:2,atMs:1000,url:'http://127.0.0.1:18080/listen?SID=secret',endpoint:'http://127.0.0.1:18080/listen'};
  const failure={...error,document:1,atMs:1010};
  const [match]=correlateBrowserNetworkErrors([error],[failure]);
  assert.equal(match.matched,true);
  assert.equal(match.failureDocument,1);
  assert.equal(JSON.stringify(match).includes('secret'),false);
  assert.equal(correlateBrowserNetworkErrors([error],[{...failure,url:failure.url+'2'}])[0].matched,false);
  assert.equal(correlateBrowserNetworkErrors([error],[{...failure,name:'b'}])[0].matched,false);
  assert.equal(correlateBrowserNetworkErrors([error],[{...failure,atMs:4000}])[0].matched,false);
});

test('accepts only installed Chromium channels and rejects incompatible engines',()=>{
  assert.equal(resolveBrowserChannel('chromium'),undefined);
  assert.equal(resolveBrowserChannel('firefox',''),undefined);
  for(const channel of ['chrome','msedge']) assert.equal(resolveBrowserChannel('chromium',channel),channel);
  for(const [engine,channel] of [['firefox','chrome'],['webkit','msedge'],['chromium','edge'],['chromium',null]]) {
    assert.throws(()=>resolveBrowserChannel(engine,channel),/Unsupported CHAT_BROWSER_CHANNEL/);
  }
});

test('preserves exact observed cancellation codes across all three engines',()=>{
  const codes=['net::ERR_ABORTED','NS_BINDING_ABORTED','Load request cancelled'];
  for(const code of codes) assert.equal(browserTransportFailureCategory(code),code);
  const counts=summarizePendingAttempts(codes.map(transportFailure=>({httpStatus:null,transportFailure})));
  assert.equal(counts.abortedBeforeResponse,3);
  assert.equal(counts.otherFailureBeforeResponse,0);
});
test('does not infer cancellation from an unknown error or classify a response twice',()=>{
  const codes=['net::ERR_CONNECTION_RESET','NS_ERROR_FAILURE','Load failed','Load request cancelled: extra','https://example.test/?secret'];
  const rows=codes.map(code=>({httpStatus:null,transportFailure:browserTransportFailureCategory(code)}));
  assert.equal(rows[0].transportFailure,'net::ERR_CONNECTION_RESET');
  assert.ok(rows.slice(1).every(row=>row.transportFailure==='other'));
  assert.equal(browserTransportFailureCategory(null),null);
  const counts=summarizePendingAttempts([...rows,{httpStatus:200,transportFailure:'NS_BINDING_ABORTED'},{httpStatus:null}]);
  assert.equal(counts.abortedBeforeResponse,0);
  assert.equal(counts.otherFailureBeforeResponse,5);
  assert.equal(counts.transportFailureAfterResponse,1);
  assert.equal(counts.unsettled,1);
});

test('links active and recently completed exact transport intervals without leaking URLs',()=>{
  const url='http://127.0.0.1:18080/listen?SID=private';
  const error={name:'a',url,atMs:5000,phase:'live',document:2};
  const row={name:'a',url,startMs:100,method:'GET',document:2,phase:'mount',status:200};
  const requests=[row,{...row,endMs:4500,terminal:'finished'},
    {...row,endMs:1000,terminal:'failed'},{...row,name:'b'},{...row,url:url+'2'}];
  const [result]=summarizeBrowserNetworkLifecycle([error],requests);
  assert.equal(result.candidates.length,2);
  assert.equal(result.candidates[0].status,200);
  assert.equal(result.candidates[1].terminal,'finished');
  assert.equal(JSON.stringify(result).includes('private'),false);
});

test('reports only prior same-page document requests and separates endpoint from exact matches',()=>{
  const endpoint='http://127.0.0.1:18080/listen';
  const error={name:'a',phase:'navigation',document:2,atMs:5000,endpoint,url:endpoint+'?SID=private'};
  const origins=[{context:'a',event:'document-request',atMs:4700,route:'login'},
    {context:'b',event:'document-request',atMs:4999,route:'login'},
    {context:'a',event:'navigation',atMs:4990,route:'chat'},
    {context:'a',event:'document-request',atMs:5001,route:'chat'}];
  const row={name:'a',endpoint,url:endpoint+'?SID=other',startMs:4500,endMs:4950,
    document:1,method:'GET',terminal:'failed',failureCategory:'Load request cancelled'};
  const [result]=summarizeBrowserNavigationProximity([error],origins,[row,
    {...row,url:error.url,status:200},{...row,name:'b'},{...row,endMs:1000}]);
  assert.equal(result.priorNavigationDeltaMs,300);
  assert.equal(result.priorNavigationRoute,'login');
  assert.equal(result.within500Ms,true);
  assert.equal(result.endpointCandidateCount,2);
  assert.equal(result.exactCandidateCount,1);
  assert.equal(JSON.stringify(result).includes('SID='),false);
  assert.equal(JSON.stringify(result).includes('private'),false);
});
test('does not infer navigation evidence from a future or unrelated document',()=>{
  const [row]=summarizeBrowserNavigationProximity([{name:'a',atMs:1000,endpoint:'local'}],
    [{context:'a',event:'document-request',atMs:1001},{context:'b',event:'document-request',atMs:999}],[]);
  assert.equal(row.priorNavigationDeltaMs,null);
  assert.equal(row.within500Ms,false);
  assert.equal(row.endpointCandidateCount,0);
});

// Classifier is evidence only; it never controls the strict pageerror gate.
const provenanceFixture=()=>{
  const endpoint='http://127.0.0.1:18080/google.firestore.v1.Firestore/Listen/channel';
  const url=endpoint+'?SID=private';
  const error={id:1,name:'tab',document:2,phase:'reload',atMs:1100,offlineBarrier:false,exactSignature:true,url,endpoint};
  const request={name:'tab',document:2,url,startMs:700,endMs:1120,status:null,terminal:'failed',failureCategory:'Load request cancelled'};
  const navigation={name:'tab',from:2,to:3,startMs:1000,commitMs:1200,ambiguous:false};
  return {engine:'webkit',errors:[error],requests:[request],navigations:[navigation],nativeFailures:[]};
};
test('corroborates only an exact individual cancellation within a completed document replacement',()=>{
  const result=classifyWebKitPageErrors(provenanceFixture());
  assert.deepEqual(result,[{id:1,name:'tab',document:2,phase:'reload',classification:'corroborated-navigation-cancellation'}]);
  assert.ok(!JSON.stringify(result).includes('private'));
});
for(const [name,change,expected] of [
  ['other engine',f=>f.engine='firefox','other-engine'],
  ['offline',f=>f.errors[0].offlineBarrier=true,'offline-or-unknown'],
  ['missing offline evidence',f=>delete f.errors[0].offlineBarrier,'offline-or-unknown'],
  ['generic message',f=>f.errors[0].exactSignature=false,'unsupported-signature'],
  ['callable',f=>f.errors[0].endpoint='http://127.0.0.1:15001/demo/us-central1/getPendingFriendRequests','unsupported-signature'],
  ['missing document',f=>f.errors[0].document=0,'unknown-document'],
  ['native exception',f=>f.nativeFailures.push({kind:'error'}),'native-runtime-failure'],
  ['native rejection',f=>f.nativeFailures.push({kind:'unhandledrejection'}),'native-runtime-failure'],
  ['uncommitted navigation',f=>f.navigations[0].commitMs=null,'unproven-document-replacement'],
  ['SPA navigation without replacement',f=>f.navigations=[],'unproven-document-replacement'],
  ['ambiguous navigation',f=>f.navigations[0].ambiguous=true,'unproven-document-replacement'],
  ['after new document',f=>f.errors[0].atMs=1250,'unproven-document-replacement'],
  ['unrelated tab',f=>f.requests[0].name='other','unproven-exact-transport'],
  ['unrelated document',f=>f.requests[0].document=3,'unproven-exact-transport'],
  ['same endpoint different query',f=>f.requests[0].url+='2','unproven-exact-transport'],
  ['missing request event',f=>f.requests=[],'unproven-exact-transport'],
  ['ambiguous request',f=>f.requests.push({...f.requests[0]}),'unproven-exact-transport'],
  ['HTTP failure',f=>f.requests[0].status=403,'unproven-cancellation'],
  ['unknown transport failure',f=>f.requests[0].failureCategory='other','unproven-cancellation'],
  ['successful transport',f=>f.requests[0].terminal='finished','unproven-cancellation'],
  ['duplicate diagnostic',f=>f.errors.push({...f.errors[0],id:2}),'ambiguous-diagnostic']
]){
  test('provenance rejects '+name,()=>{
    const fixture=provenanceFixture();change(fixture);
    assert.equal(classifyWebKitPageErrors(fixture)[0].classification,expected);
  });
}

test('records exact signature dimensions without retaining unknown error names or raw URLs',()=>{
  const raw='/127.0.0.1:18080/listen?SID=secret';
  assert.deepEqual(describeWebKitErrorSignature({name:'XMLHttpRequest cannot load http',
    message:raw+' due to access control checks.',stack:'secret'},raw),
    {nameKind:'XMLHttpRequest cannot load http',messageKind:'bare-url',stackPresent:true});
  assert.deepEqual(describeWebKitErrorSignature({name:'private',message:'unexpected'},raw),
    {nameKind:'other',messageKind:'other',stackPresent:false});
});
const xhrFixture=()=>{
  const endpoint='http://127.0.0.1:18080/google.firestore.v1.Firestore/Listen/channel';
  const url=endpoint+'?SID=secret';
  const error={id:1,name:'tab',document:2,url,endpoint,wallMs:1100};
  const send={name:'tab',document:2,url,token:'private-token',sequence:1,method:'POST',event:'send',wallMs:1080,atMs:1000};
  return {errors:[error],events:[send,{...send,event:'error',wallMs:1100},{...send,event:'loadend',status:0,wallMs:1101}],requests:[]};
};
test('observes exact XHR status zero without claiming server non-ingress',()=>{
  const f=xhrFixture();const [row]=summarizeNativeXhrEvidence(f.errors,f.events,f.requests);
  assert.equal(row.xhrErrorCorroborated,true);assert.equal(row.candidates[0].observedNetworkRequests,0);
  assert.ok(!JSON.stringify(row).includes('secret'));assert.ok(!JSON.stringify(row).includes('private-token'));
});
for(const [name,mutate] of [
  ['missing terminal',f=>f.events.pop()],
  ['status 200',f=>f.events[2].status=200],
  ['unrelated document',f=>f.events[0].document=3],
  ['different exact URL',f=>f.events[0].url+='x'],
  ['ambiguous send',f=>f.events.push({...f.events[0],sequence:2})],
  ['wrong event',f=>f.events[1].event='abort'],
  ['different native document token',f=>f.events[2].token='other'],
  ['outside time window',f=>f.events[0].wallMs=2000]
]){
  test('native XHR evidence rejects '+name,()=>{
    const f=xhrFixture();mutate(f);
    assert.equal(summarizeNativeXhrEvidence(f.errors,f.events,f.requests)[0].xhrErrorCorroborated,false);
  });
}


test('XHR observer reports installation and send independently when binding is absent',()=>{
  class FakeXhr extends EventTarget {
    open(){return 'opened';}
    send(){return 'sent';}
  }
  const markers=[];
  runInNewContext(`(${installNativeXhrObservation.toString()})()`,{
    XMLHttpRequest:FakeXhr,crypto:{getRandomValues:bytes=>bytes.fill(7)},
    location:{href:'http://127.0.0.1:4200/'},URL,window:{},
    console:{debug:message=>markers.push(message)}
  });
  const xhr=new FakeXhr();
  assert.equal(xhr.open('POST','http://127.0.0.1:18080/test?private=redacted'),'opened');
  assert.equal(xhr.send('{}'),'sent');
  assert.deepEqual(markers,[
    '[ChatCertification] native-xhr installed',
    '[ChatCertification] native-xhr open-called',
    '[ChatCertification] native-xhr eligible-open',
    '[ChatCertification] native-xhr send-called',
    '[ChatCertification] native-xhr eligible-send',
    '[ChatCertification] native-xhr report-send',
    '[ChatCertification] native-xhr binding-missing'
  ]);
});

test('XHR observer reports token failure without changing native methods',()=>{
  class FakeXhr {
    open(){}
    send(){}
  }
  const originalOpen=FakeXhr.prototype.open, originalSend=FakeXhr.prototype.send;
  const markers=[];
  runInNewContext(`(${installNativeXhrObservation.toString()})()`,{
    XMLHttpRequest:FakeXhr,crypto:{},console:{debug:message=>markers.push(message)}
  });
  assert.equal(FakeXhr.prototype.open,originalOpen);
  assert.equal(FakeXhr.prototype.send,originalSend);
  assert.deepEqual(markers,['[ChatCertification] native-xhr token-unavailable']);
});


test('Fetch observer distinguishes Firestore transports and preserves native return and arguments',()=>{
  const markers=[],calls=[];
  const promise=Promise.resolve('native-response');
  const original=function(...args){calls.push({receiver:this,args});return promise;};
  const context={fetch:original,URL,location:{href:'http://127.0.0.1:4200/'},console:{debug:message=>markers.push(message)}};
  runInNewContext(`(${installNativeFetchObservation.toString()})()`,context);
  const receiver={};
  const init={method:'POST'};
  const url='http://127.0.0.1:18080/google.firestore.v1.Firestore/Listen/channel?SID=private';
  assert.equal(context.fetch.call(receiver,url,init),promise);
  assert.equal(calls[0].receiver,receiver);
  assert.equal(calls[0].args[0],url);
  assert.equal(calls[0].args[1],init);
  assert.equal(context.fetch(new URL('http://127.0.0.1:18080/google.firestore.v1.Firestore/Write/channel')),promise);
  assert.deepEqual(markers,['[ChatCertification] native-fetch installed','[ChatCertification] native-fetch called',
    '[ChatCertification] native-fetch firestore-listen','[ChatCertification] native-fetch called',
    '[ChatCertification] native-fetch firestore-write']);
  assert.ok(!JSON.stringify(markers).includes('private'));
});

test('Fetch observer does not coerce unsupported input or suppress native errors',()=>{
  const markers=[];
  const error=new Error('native rejection');
  const input={toString(){throw Error('must not coerce');}};
  const context={fetch:arg=>{assert.equal(arg,input);throw error;},URL,
    location:{href:'http://127.0.0.1:4200/'},console:{debug:message=>markers.push(message)}};
  runInNewContext(`(${installNativeFetchObservation.toString()})()`,context);
  assert.throws(()=>context.fetch(input),err=>err===error);
  assert.deepEqual(markers,['[ChatCertification] native-fetch installed','[ChatCertification] native-fetch called',
    '[ChatCertification] native-fetch unsupported-input']);
});


test('Fetch observer reports exact local invocation without attaching handlers to native Promise',()=>{
  const rows=[];
  const promise=Promise.resolve('response');
  const context={fetch:()=>promise,URL,location:{href:'http://127.0.0.1:4200/'},
    __chatCertificationReportFetch:row=>{rows.push(row);return Promise.resolve();},
    console:{debug:()=>{}}};
  runInNewContext(`(${installNativeFetchObservation.toString()})()`,context);
  const url='http://127.0.0.1:18080/google.firestore.v1.Firestore/Listen/channel?SID=secret';
  assert.equal(context.fetch(url),promise);
  assert.equal(context.fetch('https://example.invalid/'),promise);
  assert.equal(rows.length,1);
  assert.equal(rows[0].url,url);
  assert.equal(rows[0].sequence,1);
  assert.ok(Number.isFinite(rows[0].wallMs));
});

test('Fetch evidence requires one exact prior invocation in the same document and does not expose its URL',()=>{
  const endpoint='http://127.0.0.1:18080/google.firestore.v1.Firestore/Listen/channel';
  const url=endpoint+'?SID=secret';
  const error={id:1,name:'tab',document:2,url,endpoint,wallMs:1500};
  const call={name:'tab',document:2,url,sequence:1,wallMs:1450};
  const [row]=summarizeNativeFetchEvidence([error],[call]);
  assert.equal(row.uniqueInvocationCandidate,true);
  assert.equal(row.candidateCount,1);
  assert.ok(!JSON.stringify(row).includes('secret'));
  for(const variant of [{...call,document:1},{...call,url:url+'x'},
    {...call,wallMs:1501},{...call,wallMs:999},{...call,name:'other'}]){
    assert.equal(summarizeNativeFetchEvidence([error],[variant])[0].candidateCount,0);
  }
  assert.equal(summarizeNativeFetchEvidence([error],[call,{...call,sequence:2}])[0].uniqueInvocationCandidate,false);
  assert.equal(summarizeNativeFetchEvidence([error,{...error,id:2}],[call])[0].uniqueInvocationCandidate,false);
  assert.equal(summarizeNativeFetchEvidence([{...error,url:null}],[call])[0].candidateCount,0);
});

test('Fetch navigation evidence stays diagnostic and distinguishes completed, missing and ambiguous transitions',()=>{
  const endpoint='http://127.0.0.1:18080/google.firestore.v1.Firestore/Listen/channel';
  const error={id:1,name:'a',document:2,atMs:200,url:endpoint+'?secret=hidden',endpoint};
  const fetch=[{id:1,candidateCount:1,uniqueInvocationCandidate:true}];
  const transition={name:'a',from:2,to:3,startMs:100,commitMs:250,ambiguous:false};
  const request={name:'a',document:2,url:error.url,startMs:90,endMs:201,status:null,terminal:'failed',failureCategory:'Load request cancelled'};
  const summarize=(nav,req=request)=>summarizeWebKitFetchNavigationEvidence([error],fetch,nav,[req])[0];
  assert.deepEqual(summarize([transition]),{id:1,endpointKind:'firestore-listen',fetchMatch:'unique',navigation:'bounded-replacement',transport:'observed-cancellation'});
  assert.equal(summarize([]).navigation,'no-recent-outgoing-transition');
  assert.equal(summarize([{...transition,to:null,commitMs:null}]).navigation,'ambiguous-or-incomplete');
  assert.equal(summarize([transition,transition]).navigation,'ambiguous-or-incomplete');
  assert.equal(summarize([{...transition,from:1}]).navigation,'no-recent-outgoing-transition');
  assert.equal(summarize([transition],{...request,document:3}).transport,'none');
  assert.equal(summarize([transition],{...request,status:200}).transport,'other-terminal');
  assert.equal(JSON.stringify(summarize([transition])).includes('secret'),false);
  assert.equal(JSON.stringify(summarize([transition])).includes(endpoint),false);
});


test('Fetch observes pagehide and pageshow without blocking native calls or treating hidden as exit',()=>{
  const events=new Map(),rows=[];
  const promise=Promise.resolve('native');
  const doc={visibilityState:'visible'};
  const context={fetch:()=>promise,URL,location:{href:'http://127.0.0.1:4200/'},document:doc,
    addEventListener:(name,handler)=>events.set(name,handler),
    __chatCertificationReportFetch:row=>{rows.push(row);return Promise.resolve();},console:{debug:()=>{}}};
  runInNewContext(`(${installNativeFetchObservation.toString()})()`,context);
  const url='http://127.0.0.1:18080/test';
  assert.equal(context.fetch(url),promise);
  doc.visibilityState='hidden';
  assert.equal(context.fetch(url),promise);
  events.get('pagehide')({persisted:true});
  assert.equal(context.fetch(url),promise);
  events.get('pageshow')({persisted:true});
  doc.visibilityState='visible';
  assert.equal(context.fetch(url),promise);
  assert.deepEqual(rows.map(row=>[row.lifecycle,row.visibility]),[
    ['active','visible'],['active','hidden'],['pagehidden','hidden'],['active','visible']]);
  assert.deepEqual([...events.keys()],['pagehide','pageshow']);
});

test('Fetch lifecycle evidence requires unique attribution and exposes no URL or arbitrary state',()=>{
  const endpoint='http://127.0.0.1:18080/test';
  const error={id:1,name:'tab',document:2,url:endpoint+'?secret=private',endpoint,wallMs:1500};
  const call={name:'tab',document:2,url:error.url,sequence:1,wallMs:1450,lifecycle:'pagehidden',visibility:'hidden'};
  const summary=(errors,calls)=>summarizeFetchInvocationLifecycle(summarizeNativeFetchEvidence(errors,calls));
  assert.deepEqual(summary([error],[call]),[{id:1,lifecycle:'pagehidden',visibility:'hidden'}]);
  assert.deepEqual(summary([error],[call,{...call,sequence:2}]),[{id:1,lifecycle:'unknown',visibility:'unknown'}]);
  assert.deepEqual(summary([error],[{...call,lifecycle:'private',visibility:'private'}]),[{id:1,lifecycle:'unknown',visibility:'unknown'}]);
  assert.deepEqual(summary([error],[{...call,document:3}]),[{id:1,lifecycle:'unknown',visibility:'unknown'}]);
  assert.ok(!JSON.stringify(summary([error],[call])).includes('private'));
});

test('explicit navigation rejection retains HTTP and frame evidence independently',()=>{
  const row={outcome:'rejected',failure:'webkit-internal',requests:[{target:true,status:200,terminal:'finished'},
    {target:false,status:302,terminal:'finished'}],targetFrameEvents:1,domContentLoadedEvents:0,loadEvents:0,
    beforeDocument:3,afterDocument:3};
  assert.deepEqual(summarizeExplicitNavigationOutcome(row),{outcome:'rejected',failure:'webkit-internal',
    targetRequests:1,targetResponses:1,targetHttpFailures:0,targetFinished:1,targetFailed:0,otherDocumentRequests:1,
    targetFrameObserved:true,domContentLoadedObserved:false,loadObserved:false,documentAdvanced:false});
});
test('explicit navigation evidence does not infer request completion or serialize private input',()=>{
  const row={outcome:'rejected',failure:'https://private.example',requests:[],targetFrameEvents:0,
    domContentLoadedEvents:0,loadEvents:0,beforeDocument:1,afterDocument:1,url:'secret'};
  const summary=summarizeExplicitNavigationOutcome(row);
  assert.equal(summary.failure,'other');
  assert.equal(summary.targetRequests,0);
  assert.equal(summary.documentAdvanced,false);
  assert.equal(JSON.stringify(summary).includes('secret'),false);
  assert.equal(JSON.stringify(summary).includes('private'),false);
  const loaded=summarizeExplicitNavigationOutcome({...row,outcome:'resolved',requests:[{target:true,status:200,terminal:'finished'}],
    targetFrameEvents:1,domContentLoadedEvents:1,loadEvents:1,afterDocument:2});
  assert.equal(loaded.documentAdvanced,true);
  assert.equal(loaded.loadObserved,true);
  assert.equal(loaded.targetFinished,1);
});
