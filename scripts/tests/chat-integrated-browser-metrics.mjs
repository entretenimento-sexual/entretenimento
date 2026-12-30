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

// Observe the same aggregate at the decision boundary, not two independent
// document snapshots. A new read can begin after either document has settled.
// The caller still asserts rate limits and HTTP failures on the final snapshot.
export async function settlePendingAttemptAccounting({
  readAttempts,reconcile,until,label,timeoutMs,quietMs=0,now=()=>performance.now(),
}) {
  let lastCount=-1, stableSince;
  return until(label,async()=>{
    await reconcile();
    const rows=readAttempts();
    const accounting=summarizePendingAttempts(rows);
    // Attempts are append-only. Even a new already-completed request resets the window.
    if (rows.length!==lastCount || accounting.unsettled) stableSince=undefined;
    lastCount=rows.length;
    if (!accounting.unsettled) stableSince ??= now();
    return accounting;
  },accounting=>accounting.unsettled===0 && now()-stableSince>=quietMs,timeoutMs);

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
  const token=crypto.randomUUID();
  let sequence=0;
  const report=(row,event,status=null)=>{
    try{
      void window.__chatCertificationReportXhr({...row,event,status,wallMs:Date.now()}).catch(()=>{});
    }catch{/* observation must not affect XHR */}
  };
  prototype.open=function(...args){
    const output=Reflect.apply(originalOpen,this,args);
    tracked.delete(this);
    // Avoid coercing arbitrary objects twice.
    if(typeof args[0]!=='string'||typeof args[1]!=='string')return output;
    try{
      const url=new URL(args[1],location.href);
      if(url.hostname==='127.0.0.1'&&['18080','15001'].includes(url.port)&&
        ['GET','POST','OPTIONS'].includes(args[0].toUpperCase()))
        tracked.set(this,{token,method:args[0].toUpperCase(),url:url.href});
    }catch{/* unsupported URL */}
    return output;
  };
  prototype.send=function(...args){
    const metadata=tracked.get(this);
    if(!metadata)return Reflect.apply(originalSend,this,args);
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
}

// R4.28. Synthetic scenario only. Equality is local to this run. Never
// export the lookup table, profile IDs, payloads or persistent fingerprints.
export function discoveryBatchLabeler() {
  const labels = new Map();
  return uids => {
    if (!Array.isArray(uids) || !uids.length || uids.some(id => typeof id !== 'string' || !id.trim())) return null;
    const key = JSON.stringify([...new Set(uids.map(id => id.trim()))].sort());
    if (!labels.has(key)) labels.set(key, labels.size + 1);
    return labels.get(key);
  };
}

export function discoveryReadSummary(attempts) {
  const reads = attempts.filter(a => a.operation === 'getPublicProfilesPage')
    .sort((a,b) => a.startedMs - b.startedMs);
  const contexts = new Map();
  const owners = new Map();
  let peakCost = 0, cost = 0, left = 0;
  for (const [i, read] of reads.entries()) {
    cost += read.estimatedCost ?? 0;
    while (left < i && read.startedMs - reads[left].startedMs >= 60000) {
      cost -= reads[left++].estimatedCost ?? 0;
    }
    peakCost = Math.max(peakCost, cost);
    if (!contexts.has(read.context)) contexts.set(read.context, {
      reads: 0, hydration: 0, repeated: 0, overlapping: 0, batches: new Map(),
    });
    const stats = contexts.get(read.context);
    stats.reads++;
    if (read.modality !== 'uid-hydration') continue;
    stats.hydration++;
    if (read.batch == null) continue;
    if (!owners.has(read.batch)) owners.set(read.batch, new Set());
    owners.get(read.batch).add(read.context);
    const key = JSON.stringify([read.document, read.batch]);
    const end = stats.batches.get(key);
    if (end !== undefined) {
      stats.repeated++;
      if (end > read.startedMs) stats.overlapping++;
    }
    stats.batches.set(key, Math.max(end ?? 0, read.settledMs ?? Infinity));
  }
  return {
    reads: reads.length, peakEstimatedCost60s: peakCost,
    unknownCosts: reads.filter(read => read.estimatedCost == null).length,
    sharedBatches: [...owners.values()].filter(set => set.size > 1).length,
    contexts: Object.fromEntries([...contexts].map(([context, stats]) => [context, {
      reads: stats.reads, hydration: stats.hydration,
      repeated: stats.repeated, overlapping: stats.overlapping,
    }])),
  };
}

// R4.29: generated development modules carry esbuild source comments.
// Only return source paths present in the checkout. Never emit stack frames.
export function discoveryModuleIndex(source, allowed) {
  const markers = [];
  for (const [line, code] of source.split('\n').entries()) {
    const match = /^\s*\/\/ (\S+\.[cm]?[jt]s)\s*$/.exec(code);
    if (match) markers.push([line, allowed.has(match[1]) ? match[1] : null]);
  }
  return line => markers.findLast(([start]) => start <= line)?.[1] ?? null;
}
