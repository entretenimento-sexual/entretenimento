// No missing observation can be interpreted as a successful diagnostic.
export function classifyNativeSafari({originalToken, observed, replacement, ingress, controller}) {
  const aliases=['alpha','beta','gamma'];
  const rows=observed?.rows??[];
  const controllerValid=controller?.distinctWindows===true&&controller.signal===true&&controller.triggered===true&&
    controller.failure===null&&Array.isArray(controller.native)&&controller.native.length===0;
  const ordered=controllerValid&&!!replacement?.finished&&Number.isFinite(replacement.receivedMs)&&
    Number.isFinite(replacement.releaseMs)&&replacement.receivedMs<replacement.releaseMs&&
    observed?.token===originalToken&&observed?.replacementSignal===true&&
    rows.length===3&&aliases.every(alias=>rows.filter(row=>row.alias===alias).length===1)&&
    rows.every(row=>Number.isFinite(row.sendMs)&&row.sendMs>=replacement.receivedMs&&row.sendMs<replacement.releaseMs);
  const complete=ordered&&rows.every(row=>row.returned===true&&row.threw===false&&row.loadend===true);
  if(!complete||!Array.isArray(observed?.native)||observed.native.length!==0)
    return {valid:false,outcome:'inconclusive',ordered,complete};
  if(rows.every(row=>row.terminal==='error'&&row.status===0)&&ingress.length===0)
    return {valid:true,outcome:'native-xhr-failure-reproduced',ordered,complete};
  if(rows.every(row=>row.terminal==='load'&&row.status===200)&&ingress.length===3&&
    aliases.every(alias=>ingress.filter(row=>row.path==='/api/'+alias&&row.method==='POST'&&row.finished===true&&row.status===200).length===1))
    return {valid:true,outcome:'successful-xhr-during-replacement',ordered,complete};
  return {valid:false,outcome:'inconclusive-mixed-transport',ordered,complete};
}
