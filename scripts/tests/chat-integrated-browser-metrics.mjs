// Exact native cancellation codes independently observed in the loopback probe.
// They indicate cancellation, not whether the cancellation was intentional.
const nativeCancellationCodes = new Set(['net::ERR_ABORTED','NS_BINDING_ABORTED','Load request cancelled']);
export function isBrowserTransportCancellation(code) {
  return nativeCancellationCodes.has(code);
}

// Preserve known native codes without persisting arbitrary error text or URLs.
export function browserTransportFailureCategory(code) {
  if (!code) return null;
  return isBrowserTransportCancellation(code) ||
    (typeof code==='string' && /^net::ERR_[A-Z_]+$/.test(code)) ? code : 'other';
}

// Client-observed POST attempts, not Firestore operations or billed requests.
// A response followed by a transport error remains a single attempt.
export function summarizePendingAttempts(rows) {
  const counts={started:rows.length,httpResponses:0,httpFailures:0,rateLimited:0,
    abortedBeforeResponse:0,otherFailureBeforeResponse:0,unsettled:0,
    transportFailureAfterResponse:0};
  for(const row of rows) {
    if(Number.isInteger(row.httpStatus)) {
      counts.httpResponses++;
      if(row.httpStatus>=400) counts.httpFailures++;
      if(row.httpStatus===429) counts.rateLimited++;
      if(row.transportFailure) counts.transportFailureAfterResponse++;
    } else if(isBrowserTransportCancellation(row.transportFailure)) {
      counts.abortedBeforeResponse++;
    } else if(row.transportFailure) {
      counts.otherFailureBeforeResponse++;
    } else {
      counts.unsettled++;
    }
  }
  return counts;
}

// Read only terminal evidence associated with the original request handle.
// A missing event, closure or deadline does not imply a transport abort.
export async function recoverPendingAttempt(request,row,{onResponse,onFailure,timeoutMs=1500}) {
  if(Number.isInteger(row.httpStatus)||row.transportFailure) return;
  if(request.failure()?.errorText) { onFailure(); return; }
  let timer;
  try {
    const response=await Promise.race([
      Promise.resolve().then(()=>request.response()).catch(()=>null),
      new Promise(resolve=>{timer=setTimeout(()=>resolve(null),timeoutMs);}),
    ]);
    if(response&&!Number.isInteger(row.httpStatus)) onResponse(response);
    if(request.failure()?.errorText&&!row.transportFailure) onFailure();
  } finally { clearTimeout(timer); }
}

// Logical RxJS subscriptions only, not physical sockets or billed operations.
export function summarizeSharedFriendsWatch(rows,size) {
  const counter=()=>({opened:0,closed:0,active:0,peak:0});
  const result={listener:counter(),consumer:counter(),hydration:{...counter(),peakPerSnapshot:0},unmatchedCloses:0};
  const balances=new Map();
  for(const row of rows.filter(row=>row.size===size)) {
    const counter=result[row.resource];
    if(!counter) throw new Error('Unknown shared watch resource');
    const key=JSON.stringify([row.entry,row.resource,row.snapshot]);
    const prior=balances.get(key)??0;
    if(row.event==='open') {
      balances.set(key,prior+1);
      counter.opened++;counter.active++;counter.peak=Math.max(counter.peak,counter.active);
      if(row.resource==='hydration')counter.peakPerSnapshot=Math.max(counter.peakPerSnapshot,prior+1);
    } else if(row.event==='close') {
      if(prior===0)result.unmatchedCloses++;
      else {balances.set(key,prior-1);counter.closed++;counter.active--;}
    } else throw new Error('Unknown shared watch event');
  }
  return result;
}

// Omitted configuration preserves the existing Chromium certification.
// Explicit unknown or empty configuration must fail, never fall back silently.
export function resolveBrowserEngine(value = 'chromium') {
  if (!['chromium','firefox','webkit'].includes(value)) {
    throw new Error('Unsupported CHAT_BROWSER_ENGINE');
  }
  return value;
}

// Both authenticated directions must belong to each actual mounted document.
export function mountedDocumentReadsComplete(attempts, mountedDocuments) {
  return mountedDocuments.length>0 && mountedDocuments.every(({context,document})=>
    Number.isInteger(document)&&document>0&&['inbound','outbound'].every(direction=>
      attempts.some(row=>row.context===context&&row.document===document&&row.route==='friends'&&
        row.direction===direction&&row.httpStatus===200)));
}

// Diagnostic only. Match exact URLs in memory; never persist query strings.
// A match is not permission to remove a pageerror from the strict gate.
export function correlateBrowserNetworkErrors(errors, failures) {
  return errors.map(({url,...error})=>{
    const match=failures.filter(row=>row.name===error.name&&row.url===url&&
      Math.abs(row.atMs-error.atMs)<=2000)
      .sort((a,b)=>Math.abs(a.atMs-error.atMs)-Math.abs(b.atMs-error.atMs))[0];
    return {...error,matched:!!match,...(match?{failurePhase:match.phase,
      failureDocument:match.document,deltaMs:Math.round(match.atMs-error.atMs)}:{})};
  });
}

// Installed Chrome/Edge channels share the Chromium engine, not its bundled binary.
export function resolveBrowserChannel(engine, value = '') {
  if (value === '') return undefined;
  if (engine !== 'chromium' || !['chrome','msedge'].includes(value)) {
    throw new Error('Unsupported CHAT_BROWSER_CHANNEL for engine');
  }
  return value;
}

// Diagnostic only: link exact local URL and principal context to observed
// transport intervals. Raw URLs are never returned or serialized.
export function summarizeBrowserNetworkLifecycle(errors, requests) {
  return errors.map(({url,...error})=>{
    const candidates=requests.filter(row=>row.name===error.name&&row.url===url&&
      row.startMs<=error.atMs+2000&&(row.endMs==null||row.endMs>=error.atMs-2000));
    return {...error,candidates:candidates.map(row=>({
      method:row.method,document:row.document,phase:row.phase,
      status:row.status??null,terminal:row.terminal??null,
      startDeltaMs:Math.round(row.startMs-error.atMs),
      endDeltaMs:row.endMs==null?null:Math.round(row.endMs-error.atMs)
    }))};
  });
}

// Diagnostic only. A nearby navigation or endpoint-level transport is not
// an exact request match, and must never downgrade a pageerror.
export function summarizeBrowserNavigationProximity(errors, origins, requests) {
  const navigations=origins.filter(row=>row.event==='document-request');
  return errors.map(error=>{
    const prior=navigations.filter(row=>row.context===error.name&&row.atMs<=error.atMs)
      .sort((a,b)=>b.atMs-a.atMs)[0];
    const delta=prior?error.atMs-prior.atMs:null;
    const candidates=requests.filter(row=>row.name===error.name&&
      row.endpoint===error.endpoint&&row.startMs<=error.atMs+2000&&
      (row.endMs==null||row.endMs>=error.atMs-2000));
    return {name:error.name,phase:error.phase,document:error.document,endpoint:error.endpoint,
      priorNavigationDeltaMs:delta===null?null:Math.round(delta),
      priorNavigationRoute:prior?.route??null,
      within500Ms:delta!==null&&delta<=500,
      endpointCandidateCount:candidates.length,
      exactCandidateCount:candidates.filter(row=>row.url===error.url).length,
      endpointCandidates:candidates.slice(0,20).map(row=>({
        method:row.method,document:row.document,status:row.status??null,terminal:row.terminal??null,
        failureCategory:row.failureCategory??null,
        startDeltaMs:Math.round(row.startMs-error.atMs),
        endDeltaMs:row.endMs==null?null:Math.round(row.endMs-error.atMs)
      }))};
  });
}

// Diagnostic classification only. A browser cancellation is corroborated,
// not proof of server non-ingress or permission to waive a runtime gate.
export function classifyWebKitPageErrors({engine,errors,requests,navigations,nativeFailures}) {
  const firestoreEndpoint=/^http:\/\/127\.0\.0\.1:18080\/google\.firestore\.v1\.Firestore\/(Listen|Write)\/channel$/;
  const classify=error=>{
    if(engine!=='webkit')return 'other-engine';
    if(error.offlineBarrier!==false)return 'offline-or-unknown';
    if(!error.exactSignature||!firestoreEndpoint.test(error.endpoint??''))return 'unsupported-signature';
    if(!Number.isInteger(error.document)||error.document<1||!Number.isFinite(error.atMs))return 'unknown-document';
    // Independent DOM exceptions anywhere in the run block attribution.
    if(nativeFailures.length)return 'native-runtime-failure';
    const transitions=navigations.filter(n=>n.name===error.name&&n.from===error.document&&
      n.to===n.from+1&&n.ambiguous===false&&Number.isFinite(n.startMs)&&Number.isFinite(n.commitMs)&&
      n.startMs<=error.atMs&&error.atMs<=n.commitMs&&error.atMs-n.startMs<=500);
    if(transitions.length!==1)return 'unproven-document-replacement';
    const navigation=transitions[0];
    const matches=requests.filter(row=>row.name===error.name&&row.document===error.document&&row.url===error.url&&
      row.startMs<=error.atMs&&Number.isFinite(row.endMs)&&row.endMs>=navigation.startMs&&
      Math.abs(row.endMs-error.atMs)<=500);
    if(matches.length!==1)return 'unproven-exact-transport';
    const row=matches[0];
    if(row.status!==null||row.terminal!=='failed'||row.failureCategory!=='Load request cancelled')
      return 'unproven-cancellation';
    // Do not let one request account for several diagnostic events.
    const related=errors.filter(other=>other.name===error.name&&other.document===error.document&&
      other.url===error.url&&Math.abs(other.atMs-row.endMs)<=500);
    if(related.length!==1)return 'ambiguous-diagnostic';
    return 'corroborated-navigation-cancellation';
  };
  return errors.map(error=>({id:error.id,name:error.name,document:error.document,phase:error.phase,
    classification:classify(error)}));
}

// Keep original diagnostic dimensions without retaining arbitrary names,
// stack traces, URLs or query strings. This is not a gate exemption.
export function describeWebKitErrorSignature(error,raw){
  const name=String(error.name??'');
  const message=String(error.message??'');
  const nameKind=['Error','XMLHttpRequest cannot load http','FetchAPI cannot load http',
    'XMLHttpRequest cannot load','NetworkError','TypeError'].includes(name)?name:'other';
  const suffix=' due to access control checks.';
  const messageKind=raw&&message===raw+suffix?'bare-url':
    raw&&message==='XMLHttpRequest cannot load '+raw+suffix?'xhr-full':
    raw&&message==='FetchAPI cannot load '+raw+suffix?'fetch-full':'other';
  return {nameKind,messageKind,stackPresent:typeof error.stack==='string'&&error.stack.length>0};
}

// Evidence only: XHR events are observed independently of Playwright's
// network events. A missing event is never proof of server non-ingress.
export function summarizeNativeXhrEvidence(errors,events,requests){
  return errors.map(error=>{
    const matches=events.filter(row=>row.name===error.name&&row.document===error.document&&
      row.url===error.url&&row.event==='send'&&Number.isFinite(row.wallMs)&&
      Math.abs(row.wallMs-error.wallMs)<=500);
    const candidates=matches.map(send=>{
      const related=events.filter(row=>row.name===send.name&&row.token===send.token&&row.sequence===send.sequence);
      const terminals=related.filter(row=>['error','abort','timeout','load','throw'].includes(row.event));
      const ends=related.filter(row=>row.event==='loadend');
      const observed=requests.filter(row=>row.name===send.name&&row.document===send.document&&row.url===send.url&&
        row.startMs>=send.atMs-500&&row.startMs<=send.atMs+500);
      return {sequence:send.sequence,document:send.document,method:send.method,
        sendDeltaMs:send.wallMs-error.wallMs,terminal:terminals.length===1?terminals[0].event:null,
        status:ends.length===1?ends[0].status:null,terminalCount:terminals.length,loadendCount:ends.length,
        observedNetworkRequests:observed.length};
    });
    const corroborated=candidates.length===1&&candidates[0].terminal==='error'&&
      candidates[0].status===0&&candidates[0].terminalCount===1&&candidates[0].loadendCount===1;
    return {id:error.id,name:error.name,document:error.document,signature:error.signature??null,
      endpoint:error.endpoint??null,candidateCount:candidates.length,candidates,
      xhrErrorCorroborated:corroborated};
  });
}

// Passed to addInitScript as a self-contained function, only in disposable
// WebKit CI. Observe XHR without changing requests, payloads or outcomes.
export function installNativeXhrObservation(){
  const prototype=XMLHttpRequest.prototype;
  const originalOpen=prototype.open, originalSend=prototype.send;
  const tracked=new WeakMap();
  // Independent, bounded diagnostic vocabulary; never emit request URLs,
  // identifiers, payloads or exception messages through the console.
  const diagnostic=event=>{
    try{console.debug('[ChatCertification] native-xhr '+event);}catch{/* diagnostic only */}
  };
  let token;
  try{
    const generator=globalThis.crypto;
    token=typeof generator.randomUUID==='function'
      ? generator.randomUUID()
      : Array.from(generator.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
  }catch{
    diagnostic('token-unavailable');
    return;
  }
  let sequence=0;
  const report=(row,event,status=null)=>{
    diagnostic('report-'+event);
    try{
      const binding=window.__chatCertificationReportXhr;
      if(typeof binding!=='function'){diagnostic('binding-missing');return;}
      void binding({...row,event,status,wallMs:Date.now()}).catch(()=>diagnostic('binding-rejected'));
    }catch{diagnostic('binding-threw');/* observation must not affect XHR */}
  };
  prototype.open=function(...args){
    diagnostic('open-called');
    const output=Reflect.apply(originalOpen,this,args);
    tracked.delete(this);
    // Avoid coercing arbitrary objects twice.
    if(typeof args[0]!=='string'||typeof args[1]!=='string'){diagnostic('unsupported-open-arguments');return output;}
    try{
      const url=new URL(args[1],location.href);
      if(url.hostname==='127.0.0.1'&&['18080','15001'].includes(url.port)&&
        ['GET','POST','OPTIONS'].includes(args[0].toUpperCase()))
        {tracked.set(this,{token,method:args[0].toUpperCase(),url:url.href});diagnostic('eligible-open');}
    }catch{/* unsupported URL */}
    return output;
  };
  prototype.send=function(...args){
    diagnostic('send-called');
    const metadata=tracked.get(this);
    if(!metadata)return Reflect.apply(originalSend,this,args);
    diagnostic('eligible-send');
    const row={...metadata,sequence:++sequence};
    const listeners=['load','error','abort','timeout'].map(event=>[event,()=>report(row,event)]);
    const cleanup=()=>{for(const [event,listener] of listeners)this.removeEventListener(event,listener);this.removeEventListener('loadend',finish);};
    const finish=()=>{report(row,'loadend',this.status);cleanup();};
    for(const [event,listener] of listeners)this.addEventListener(event,listener,{once:true});
    this.addEventListener('loadend',finish,{once:true});
    report(row,'send');
    try{return Reflect.apply(originalSend,this,args);}
    catch(error){report(row,'throw');cleanup();throw error;}
  };
  diagnostic('installed');
}


// Observe Fetch invocation independently of XHR. No Promise handlers, body
// reads, additional requests or changes to the returned native Promise.
export function installNativeFetchObservation(){
  const diagnostic=event=>{
    try{console.debug('[ChatCertification] native-fetch '+event);}catch{/* diagnostic only */}
  };
  const originalFetch=globalThis.fetch;
  if(typeof originalFetch!=='function'){diagnostic('unavailable');return;}
  let sequence=0;
  // Observe page lifecycle without unload listeners or altering Fetch.
  let lifecycle='unknown';
  if(typeof globalThis.addEventListener==='function'&&typeof document!=='undefined'){
    lifecycle='active';
    globalThis.addEventListener('pagehide',()=>{lifecycle='pagehidden';},true);
    globalThis.addEventListener('pageshow',()=>{lifecycle='active';},true);
  }
  const report=url=>{
    try{
      const binding=globalThis.__chatCertificationReportFetch;
      if(typeof binding!=='function')return;
      const visibility=typeof document!=='undefined'&&['visible','hidden'].includes(document.visibilityState)
        ?document.visibilityState:'unknown';
      void binding({url:url.href,sequence:++sequence,wallMs:Date.now(),lifecycle,visibility}).catch(()=>diagnostic('binding-rejected'));
    }catch{diagnostic('binding-threw');}
  };
  try{
    globalThis.fetch=function(...args){
      diagnostic('called');
      try{
        const input=args[0];
        const raw=typeof input==='string'?input:
          input instanceof URL?input.href:
          typeof Request==='function'&&input instanceof Request?input.url:null;
        if(raw===null)diagnostic('unsupported-input');
        else{
          const url=new URL(raw,location.href);
          const local=url.hostname==='127.0.0.1'&&url.protocol==='http:';
          if(local&&url.port==='18080'){
            const path=url.pathname;
            if(path==='/google.firestore.v1.Firestore/Listen/channel')diagnostic('firestore-listen');
            else if(path==='/google.firestore.v1.Firestore/Write/channel')diagnostic('firestore-write');
            else diagnostic('firestore-other');
          }else if(local&&url.port==='15001')diagnostic('functions');
          else diagnostic('other-origin');
          if(local&&['18080','15001'].includes(url.port))report(url);
        }
      }catch{diagnostic('inspection-failed');}
      return Reflect.apply(originalFetch,this,args);
    };
    diagnostic('installed');
  }catch{diagnostic('installation-failed');}
}


// Diagnostic only: exact URL, runner-observed document and a bounded
// timing window. No claim about Fetch settlement, causation or server ingress.
// Raw URLs and query strings never leave runner-local memory here.
export function summarizeNativeFetchEvidence(errors,calls){
  return errors.map(error=>{
    const eligible=typeof error.url==='string'&&error.url.length>0&&
      Number.isInteger(error.document)&&error.document>=1&&Number.isFinite(error.wallMs);
    const matches=eligible?calls.filter(call=>call.name===error.name&&call.document===error.document&&
      call.url===error.url&&Number.isFinite(call.wallMs)&&
      error.wallMs-call.wallMs>=0&&error.wallMs-call.wallMs<=500):[];
    const unique=matches.length===1&&errors.filter(other=>other.name===error.name&&
      other.document===error.document&&other.url===error.url&&Number.isFinite(other.wallMs)&&
      other.wallMs-matches[0].wallMs>=0&&other.wallMs-matches[0].wallMs<=500).length===1;
    return {id:error.id,name:error.name,document:error.document,phase:error.phase,
      endpoint:error.endpoint??null,signature:error.signature??null,
      candidateCount:matches.length,uniqueInvocationCandidate:unique,
      candidates:matches.map(call=>({sequence:call.sequence,deltaMs:error.wallMs-call.wallMs,
        lifecycle:['active','pagehidden'].includes(call.lifecycle)?call.lifecycle:'unknown',
        visibility:['visible','hidden'].includes(call.visibility)?call.visibility:'unknown'}))};
  });
}

 
// Diagnostic only: join independent runner evidence without treating temporal
// proximity or Fetch invocation as proof of cancellation or server non-ingress.
export function summarizeWebKitFetchNavigationEvidence(errors, fetchEvidence, navigations, requests) {
  const endpointKind = endpoint => {
    if (endpoint === 'http://127.0.0.1:18080/google.firestore.v1.Firestore/Listen/channel') return 'firestore-listen';
    if (endpoint === 'http://127.0.0.1:18080/google.firestore.v1.Firestore/Write/channel') return 'firestore-write';
    if (typeof endpoint === 'string' && /^http:\/\/127\.0\.0\.1:15001\/[^/?#]+\/us-central1\/[A-Za-z0-9_]+$/.test(endpoint)) return 'functions';
    return 'other';
  };
  return errors.map(error => {
    const knownDocument=Number.isInteger(error.document)&&error.document>=1&&Number.isFinite(error.atMs);
    const transitions=knownDocument?navigations.filter(n=>n.name===error.name&&n.from===error.document&&
      Number.isFinite(n.startMs)&&n.startMs<=error.atMs&&error.atMs-n.startMs<=500):[];
    const complete=transitions.filter(n=>n.ambiguous===false&&n.to===n.from+1&&
      Number.isFinite(n.commitMs)&&error.atMs<=n.commitMs);
    const fetchRows=fetchEvidence.filter(row=>row.id===error.id);
    const fetchMatch=fetchRows.length!==1?'unknown':
      fetchRows[0].uniqueInvocationCandidate===true?'unique':
      fetchRows[0].candidateCount>0?'ambiguous':'none';
    const matches=knownDocument&&typeof error.url==='string'&&error.url.length>0?requests.filter(row=>
      row.name===error.name&&row.document===error.document&&row.url===error.url&&
      Number.isFinite(row.startMs)&&row.startMs<=error.atMs&&Number.isFinite(row.endMs)&&
      Math.abs(row.endMs-error.atMs)<=500):[];
    return {id:error.id,endpointKind:endpointKind(error.endpoint),fetchMatch,
      navigation:!knownDocument?'unknown-document':transitions.length===0?'no-recent-outgoing-transition':
        transitions.length===1&&complete.length===1?'bounded-replacement':'ambiguous-or-incomplete',
      transport:matches.length===0?'none':matches.length!==1?'ambiguous':
        matches[0].status===null&&matches[0].terminal==='failed'&&matches[0].failureCategory==='Load request cancelled'
          ?'observed-cancellation':'other-terminal'};
  });
}

// Diagnostic only: visibility hidden is not exit; pagehide is not cancellation.
export function summarizeFetchInvocationLifecycle(rows){
  return rows.map(row=>{
    const candidate=row.uniqueInvocationCandidate===true&&row.candidateCount===1&&row.candidates?.length===1
      ?row.candidates[0]:null;
    const lifecycle=['active','pagehidden'].includes(candidate?.lifecycle)?candidate.lifecycle:'unknown';
    const visibility=['visible','hidden'].includes(candidate?.visibility)?candidate.visibility:'unknown';
    return {id:row.id,lifecycle,visibility};
  });
}

// Runner observations only: a main-frame event is not proof of document load,
// and a missing request event is not proof that no network request was made.
export function summarizeExplicitNavigationOutcome(attempt){
  const requests=Array.isArray(attempt.requests)?attempt.requests:[];
  const target=requests.filter(row=>row.target===true);
  return {
    outcome:['resolved','rejected','pending'].includes(attempt.outcome)?attempt.outcome:'unknown',
    failure:attempt.failure==='webkit-internal'?'webkit-internal':attempt.failure==='timeout'?'timeout':
      attempt.outcome==='rejected'?'other':null,
    targetRequests:target.length,
    targetResponses:target.filter(row=>Number.isInteger(row.status)).length,
    targetHttpFailures:target.filter(row=>Number.isInteger(row.status)&&row.status>=400).length,
    targetFinished:target.filter(row=>row.terminal==='finished').length,
    targetFailed:target.filter(row=>row.terminal==='failed').length,
    otherDocumentRequests:requests.length-target.length,
    targetFrameObserved:attempt.targetFrameEvents>0,
    domContentLoadedObserved:attempt.domContentLoadedEvents>0,
    loadObserved:attempt.loadEvents>0,
    documentAdvanced:Number.isInteger(attempt.beforeDocument)&&Number.isInteger(attempt.afterDocument)&&
      attempt.afterDocument>attempt.beforeDocument,
  };
}
