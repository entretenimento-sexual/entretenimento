import {test} from 'node:test';
import assert from 'node:assert/strict';
import {classifyNativeSafari} from './safari-native-provenance-metrics.mjs';
const fixture=()=>({originalToken:'document-1',controller:{distinctWindows:true,signal:true,triggered:true,failure:null,native:[]},observed:{token:'document-1',replacementSignal:true,native:[],rows:['alpha','beta','gamma'].map(alias=>({alias,sendMs:200,returned:true,threw:false,loadend:true,terminal:'error',status:0}))},replacement:{receivedMs:100,releaseMs:500,finished:true},ingress:[]});
test('exact failed XHR mechanism',()=>assert.equal(classifyNativeSafari(fixture()).outcome,'native-xhr-failure-reproduced'));
test('successful requests require all three server completions',()=>{
 const f=fixture();f.observed.rows.forEach(r=>{r.terminal='load';r.status=200;});f.ingress=f.observed.rows.map(r=>({path:'/api/'+r.alias,method:'POST',finished:true,status:200}));
 assert.equal(classifyNativeSafari(f).outcome,'successful-xhr-during-replacement');f.ingress.pop();assert.equal(classifyNativeSafari(f).valid,false);
});
for(const [name,mutate] of [
 ['no ingress signal',f=>f.observed.replacementSignal=false],
 ['controller missing',f=>delete f.controller],
 ['same window',f=>f.controller.distinctWindows=false],
 ['controller signal absent',f=>f.controller.signal=false],
 ['controller trigger absent',f=>f.controller.triggered=false],
 ['controller error',f=>f.controller.native.push('error')],
 ['controller failure',f=>f.controller.failure='original-document-unavailable'],
 ['wrong document',f=>f.observed.token='other'],
 ['early send',f=>f.observed.rows[0].sendMs=99],
 ['late send',f=>f.observed.rows[0].sendMs=500],
 ['duplicate endpoint',f=>f.observed.rows[1].alias='alpha'],
 ['missing terminal',f=>f.observed.rows[0].loadend=false],
 ['native error',f=>f.observed.native.push('error')],
 ['missing server completion',f=>f.replacement.finished=false],
 ['synchronous throw',f=>f.observed.rows[0].threw=true],
 ['mixed terminal',f=>f.observed.rows[0].terminal='abort'],
 ['unexpected ingress',f=>f.ingress.push({path:'/api/alpha'})]
])test('rejects '+name,()=>{const f=fixture();mutate(f);assert.equal(classifyNativeSafari(f).valid,false);});
