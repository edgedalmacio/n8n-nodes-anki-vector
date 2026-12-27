const test=require('node:test'),assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {connect,action,watch}=require('../dist/nodes/Vector/shared/robot');
const {settings}=require('../dist/nodes/Vector/shared/settings');
const {recovery,wireGuid}=require('../dist/nodes/Vector/shared/recovery');
const {Vector}=require('../dist/nodes/Vector/Vector.node');
const {VectorMemory}=require('../dist/nodes/Vector/VectorMemory.node');
const {summarize}=require('../dist/nodes/Vector/shared/topicMemory');
const probe=require('../dist/nodes/Vector/shared/dockProbe').dockProbe;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const rejected=Object.assign(Error('Unauthorized'),{code:16});
function robot(patch={}){
 const streams=[];
 return {streams,vectorSettings:settings({reconnectMinMs:100,strokeMs:20}),closed:0,
  EventStream(){const s=new EventEmitter();s.cancel=()=>{};streams.push(s);return s},
  BatteryState(p,o,cb){cb(null,{level:2})},close(){this.closed++},...patch};
}
const state=(s,down,status=0)=>s.emit('data',{event:{robot:{status,touch:{down}}}});
test('watchdog replaces the connection, ordinary errors keep it',async()=>{
 const next=robot(),first=robot({reopen:()=>next});
 first.vectorSettings.watchdogMs=150;
 const close=watch(first,()=>{});
 first.streams[0].emit('error',Error('drop'));await sleep(130);
 assert.equal(first.streams.length,2);assert.equal(first.closed,0);
 await sleep(400);
 assert.equal(first.streams.length,2);assert.equal(first.closed,1);assert.ok(next.streams.length>=1);
 close();assert.equal(next.closed,1);
});
test('changes during a disconnect are reported once back online',async()=>{
 const c=robot(),events=[],close=watch(c,(e,d)=>events.push(d?e+':'+d.active:e));
 state(c.streams[0],false);state(c.streams[0],true);c.streams[0].emit('error',Error('drop'));
 await sleep(150);state(c.streams[1],false,8);await sleep(50);close();
 assert.deepEqual(events,['online','touch:true','offline','online','pickup:true','touch:false']);
});
test('auth failure without recovery alerts once per outage',async()=>{
 const c=robot(),events=[],close=watch(c,e=>events.push(e));
 c.streams[0].emit('error',rejected);await sleep(150);c.streams[1].emit('error',rejected);close();
 assert.deepEqual(events,['authFailure']);
});
test('lookup problems retry sooner than confirmed rejection, without extra alerts',async()=>{
 let time=0,reads=0,alerts=0;
 const run=(load,validate)=>{const s=recovery(async()=>{reads++;return load()},()=>time)({guid:'old'},validate);s.subscribe(()=>alerts++);return ()=>s.run(async()=>{if(s.guid==='old')throw rejected;return s.guid})};
 let up=false;
 const blip=run(()=>{if(!up)throw Error('http://private');return 'new'},async()=>{});
 await assert.rejects(blip(),e=>/lookup failed/.test(e.message)&&/60 s/.test(e.message)&&!/private/.test(e.message));
 time=60001;await assert.rejects(blip());assert.equal(reads,2);assert.equal(alerts,1);
 up=true;time=120002;assert.equal(await blip(),'new');
 reads=0;const bad=run(()=>'bad',async()=>{throw rejected});
 await assert.rejects(bad(),/rejected the GUID/);time+=60001;await assert.rejects(bad());assert.equal(reads,1);
});
for(const how of [{lost:{}},rejected])test('control loss cancels speech and is never retried: '+(how.code||'lost'),async()=>{
 const s=new EventEmitter();let cancelled=0,spoken=0;
 s.cancel=s.end=()=>{};s.write=v=>{if(v.request)s.emit('data',{granted:{}})};
 const c={vectorSettings:settings({releaseMs:0}),BehaviorControl:()=>s,
  vectorSession:recovery(async()=>'new')({guid:'old'},async()=>{}),
  SayText(){spoken++;setTimeout(()=>s.emit(how.code?'error':'data',how),10);return {cancel(){cancelled++}}}};
 await assert.rejects(action(c,'say',{text:'x'}),/^Error: Control lost$/);
 assert.equal(cancelled,1);assert.equal(spoken,1);
});
test('missing GUID or certificate gives a clear error',()=>{
 const c={address:'192.0.2.1',name:'Vector-A',certificate:'x',guid:'g',wirePodUrl:'http://w'};
 for(const k of ['guid','certificate'])assert.throws(()=>connect({...c,[k]:undefined}),/Check Vector IP/);
});
test('item errors keep other results or carry the index',async()=>{
 const pem='-----BEGIN CERTIFICATE-----\nAA==\n-----END CERTIFICATE-----';
 const node=go=>({getCredentials:async()=>({address:'192.0.2.1',name:'Vector-A',guid:'g',certificate:pem}),
  getInputData:()=>[{json:{}},{json:{}}],getNode:()=>({name:'Vector',type:'vector',typeVersion:1,parameters:{}}),
  getNodeParameter:(k,i)=>{if(i)throw Error('second');return 'nope'},continueOnFail:()=>go});
 const [out]=await new Vector().execute.call(node(true));
 assert.deepEqual(out,[{json:{error:'Unsupported action'},pairedItem:{item:0}},{json:{error:'second'},pairedItem:{item:1}}]);
 await assert.rejects(new Vector().execute.call(node(false)),e=>e.context.itemIndex===0);
});
test('memory handles every item with one log read and ignores name case',async t=>{
 let logs=0;
 t.mock.method(globalThis,'fetch',async url=>{
  if(url.endsWith('get_active_bots'))return Response.json([{name:'vector-abcd',ip_address:'192.0.2.7',esn:'abc'}]);
  if(url.endsWith('get_sdk_info'))return Response.json({robots:[{esn:'abc',guid:'g'}]});
  logs++;return new Response('2026.01.01 00:00:03: LLM response for abc: rain');
 });
 const c={address:'192.0.2.7',name:'Vector-ABCD',wirePodUrl:'http://w'};
 assert.equal(await wireGuid(c),'g');
 const json={enabled:true,wasEnabled:true,cursor:'2026.01.01 00:00:01',checkedAt:Date.now()};
 const [out]=await new VectorMemory().execute.call({continueOnFail:()=>false,getNode:()=>({name:'Vector',type:'vector',typeVersion:1,parameters:{}}),getCredentials:async()=>c,getInputData:()=>[{json},{json:{}},{json:{enabled:true}}]});
 assert.deepEqual(out.map(o=>[o.json.status,o.json.latestTopic,o.json.baselineReset,o.pairedItem.item]),[['ok','weather',false,0],['paused','',false,1],['ok','',true,2]]);
 assert.equal(logs,1);
 assert.equal(summarize('','abc',{...json,checkedAt:0},Date.now()).baselineReset,true);
});
test('camera failure is explained',async()=>{
 const c=robot({BatteryState(p,o,cb){cb(null,{level:2,docked:true})},makeServerStreamRequest(){const s=new EventEmitter();s.cancel=()=>{};setImmediate(()=>s.emit('end'));return s}});
 assert.equal((await probe(c,true)).cameraError,'Incomplete sample');
 assert.ok(!('cameraError' in await probe(c,false)));
});
