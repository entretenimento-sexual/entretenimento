// Diagnostic-only until validated against real Angular stats.json.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

function sizeInterval(value) {
  const m=value.trim().match(/^(\d+(?:\.\d+)?)\s+(bytes|kB|MB|GB)$/);
  if(!m) throw new Error('Unsupported Angular size: '+value);
  const scale={bytes:1,kB:1000,MB:1e6,GB:1e9}[m[2]];
  const decimals=(m[1].split('.')[1]??'').length;
  const midpoint=Number(m[1])*scale;
  return {midpoint, tolerance:m[2]==='bytes'?0:scale/(2*10**decimals)};
}

function parseInitialTable(log) {
  const lines=log.replace(/\x1b\[[0-9;]*m/g,'').split(/\r?\n/)
    .map(line=>line.replace(/^\d{4}-\d\d-\d\dT\S+\s+/,'').trim());
  const starts=lines.map((line,i)=>/^Initial chunk files\s*\|.*Raw size.*Estimated transfer size/.test(line)?i:-1).filter(i=>i>=0);
  if(starts.length!==1) throw new Error('Expected exactly one production initial chunk table; found '+starts.length);
  const rows=[]; const names=new Set(); let total=null;
  for(const line of lines.slice(starts[0]+1)){
    if(!line) continue;
    const fields=line.split('|').map(s=>s.trim());
    if(fields.length!==4) throw new Error('Incomplete initial chunk table');
    if(fields[0]===''&&fields[1]==='Initial total'){
      total={raw:sizeInterval(fields[2]),transfer:sizeInterval(fields[3])};
      break;
    }
    const [file,name,raw,transfer]=fields;
    if(!/^[\w.-]+\.(?:js|css)$/.test(file)||names.has(file)) throw new Error('Invalid or duplicate initial file: '+file);
    names.add(file);
    rows.push({file,name,raw:sizeInterval(raw),transfer:sizeInterval(transfer)});
  }
  if(!total||!rows.length) throw new Error('Missing initial total or chunks');
  return {rows,total};
}

function outputBasename(path){return path.replace(/\\/g,'/').split('/').at(-1);}

function reconcileInitialBundle(table,stats){
  if(!stats?.outputs||Array.isArray(stats.outputs)||typeof stats.outputs!=='object') throw new Error('Invalid esbuild stats outputs');
  const outputs=new Map();
  for(const [path,info] of Object.entries(stats.outputs)){
    const name=outputBasename(path);
    if(!/\.(?:js|css)$/.test(name)) continue;
    if(outputs.has(name)) throw new Error('Ambiguous stats output: '+name);
    if(!Number.isSafeInteger(info?.bytes)||info.bytes<0) throw new Error('Invalid raw output bytes: '+name);
    outputs.set(name,info);
  }
  const initial=new Set(), queue=[];
  for(const prefix of ['main','polyfills','styles']){
    const ext=prefix==='styles'?'css':'js';
    const matches=[...outputs.keys()].filter(name=>new RegExp('^'+prefix+'(?:-[\\w]+)?\\.'+ext+'$').test(name));
    if(matches.length!==1) throw new Error('Expected unique '+prefix+' initial output');
    queue.push(matches[0]);
  }
  while(queue.length){
    const name=queue.pop();
    if(initial.has(name)) continue;
    initial.add(name);
    const info=outputs.get(name);
    if(!info) throw new Error('Missing static output: '+name);
    if(!Array.isArray(info.imports)) throw new Error('Missing stats imports: '+name);
    for(const ref of info.imports){
      if(ref.external||ref.kind==='dynamic-import'||!/\.(?:js|css)$/.test(ref.path??'')) continue;
      queue.push(outputBasename(ref.path));
    }
    if(info.cssBundle) queue.push(outputBasename(info.cssBundle));
  }
  const listed=new Set(table.rows.map(row=>row.file));
  const missing=[...initial].filter(name=>!listed.has(name));
  const unexpected=[...listed].filter(name=>!initial.has(name));
  if(missing.length||unexpected.length) throw new Error('Initial graph mismatch: missing='+missing.join(',')+' unexpected='+unexpected.join(','));
  let rawBytes=0;const contributions=new Map();
  for(const row of table.rows){
    const info=outputs.get(row.file);
    if(Math.abs(info.bytes-row.raw.midpoint)>row.raw.tolerance+1e-6) throw new Error('Raw size mismatch: '+row.file);
    rawBytes+=info.bytes;
    for(const [input,entry] of Object.entries(info.inputs??{})){
      if(!Number.isSafeInteger(entry?.bytesInOutput)||entry.bytesInOutput<0) throw new Error('Invalid contribution: '+input);
      contributions.set(input,(contributions.get(input)??0)+entry.bytesInOutput);
    }
  }
  if(Math.abs(rawBytes-table.total.raw.midpoint)>table.total.raw.tolerance+1e-6) throw new Error('Initial total raw bytes mismatch');
  return {status:'RECONCILED',initialFiles:table.rows.length,javascriptFiles:table.rows.filter(row=>row.file.endsWith('.js')).length,cssFiles:table.rows.filter(row=>row.file.endsWith('.css')).length,rawBytes,estimatedTransferBytesRounded:table.total.transfer.midpoint,topInputs:[...contributions].sort((a,b)=>b[1]-a[1]).slice(0,30).map(([input,bytesInOutput])=>({input,bytesInOutput}))};
}

export { parseInitialTable, reconcileInitialBundle };
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const [logPath,statsPath]=process.argv.slice(2);
  if(!logPath||!statsPath) throw new Error('Usage: node reconcile-initial-bundle.mjs <angular-build.log> <stats.json>');
  console.log(JSON.stringify(reconcileInitialBundle(parseInitialTable(readFileSync(logPath,'utf8')),JSON.parse(readFileSync(statsPath,'utf8'))),null,2));
}
