const test=require('node:test'),assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {settings,defaults}=require('../dist/nodes/Vector/shared/settings');
const {VectorApi}=require('../dist/credentials/VectorApi.credentials');
const {action,watch,detector}=require('../dist/nodes/Vector/shared/robot');
const {VectorMemory}=require('../dist/nodes/Vector/VectorMemory.node');
const {wireGuid,recovery}=require('../dist/nodes/Vector/shared/recovery');
const probe=require('../dist/nodes/Vector/shared/dockProbe').dockProbe;
test('credential editor and runtime defaults agree',()=>{
 const fields=Object.fromEntries(new VectorApi().properties.map(x=>[x.name,x.default]));
 assert.deepEqual(Object.keys(fields).filter(k=>/timeout/i.test(k)),['timeoutSeconds']);
 assert.deepEqual(settings(fields),defaults);
 assert.equal(defaults.rpcTimeoutMs,30000);
 assert.equal(defaults.cameraTimeoutMs,5500);
 assert.equal(defaults.dockTimeoutMs,4000);
 assert.equal(fields.address,'');assert.equal(fields.wirePodUrl,'');
 assert.equal(settings({advanced:false,timeoutSeconds:45}).animationTimeoutMs,45000);
 assert.equal(settings({advanced:true,timeoutSeconds:'45',port:'8443'}).port,8443);
 for(const patch of [{port:0},{port:65536},{timeoutSeconds:'oops'},{timeoutSeconds:0},{timeoutSeconds:3601},{timeoutSeconds:1.5},{reconnectMaxMs:500},{faceMs:-1},{wirePodUrl:'ftp://host'},{wirePodUrl:'https://secret@host'}])assert.throws(()=>settings(patch));
});
test('per-robot deadlines cover a longer animation after speech',async()=>{
 const cfg=settings({timeoutSeconds:75,releaseMs:0});
 const stream=new EventEmitter(),limits=[];
 stream.write=x=>{if(x.request)stream.emit('data',{granted:true})};
 stream.end=stream.cancel=()=>{};
 const client={vectorSettings:cfg,
  BehaviorControl(o){limits.push(o.deadline-Date.now());return stream},
  SayText(p,o,cb){limits.push(o.deadline-Date.now());cb(null,{state:4})},
  PlayAnimationTrigger(p,o,cb){limits.push(o.deadline-Date.now());cb(null,{result:1})}};
 await action(client,'both',{text:'test',name:'demo'});
 assert.deepEqual(limits.map(x=>Math.round(x/1000)),[158,75,75]);
});
test('dock and camera respect the shared timeout without WirePod',async()=>{
 const cfg=settings({timeoutSeconds:3});let camera=0;
 const client={vectorSettings:cfg,BatteryState(p,o,cb){assert.equal(Math.round((o.deadline-Date.now())/100),30);cb(null,{level:2,docked:true,charging:false})},
 makeServerStreamRequest(a,b,c,d,o){camera++;assert.equal(Math.round((o.deadline-Date.now())/100),30);
 const s=new EventEmitter();s.cancel=()=>{};setImmediate(()=>s.emit('end'));return s}};
 assert.equal((await probe(client,false)).docked,true);assert.equal(camera,0);
 assert.equal((await probe(client,true)).brightness,null);assert.equal(camera,1);
});
test('custom event cooldowns and reconnect delay',async t=>{
 const events=[];const cfg=settings({faceMs:30,tapMs:10,reconnectMinMs:200,reconnectMaxMs:300});
 const feed=detector(k=>events.push(k),cfg);
 for(const time of [0,10,30])feed({face:{},object:{tap:{}}},time);
 assert.deepEqual(events,['face','tap','tap','face','tap']);
 t.mock.timers.enable({apis:['setTimeout']});
 let starts=0;
 const close=watch({vectorSettings:cfg,EventStream(){starts++;const s=new EventEmitter();s.cancel=()=>{};return s},
 BatteryState(p,o,cb){cb(null,{level:3})},close(){}},()=>{});
 t.mock.timers.tick(30000);t.mock.timers.tick(199);assert.equal(starts,1);
 t.mock.timers.tick(1);assert.equal(starts,2);close();
});
test('WirePod lookup and memory respect selected robot, base path and redirect policy',async t=>{
 const c={address:'192.0.2.7',name:'Vector-ABCD',wirePodUrl:'https://wirepod.example:8443/base/'};
 const bots=[{name:'Vector-Other',ip_address:'192.0.2.8',esn:'other'},{ip_address:c.address,name:c.name,esn:'abc'}];
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  assert(url.startsWith('https://wirepod.example:8443/base/'));assert.equal(opts.redirect,'error');assert(opts.signal);
  if(url.endsWith('/get_active_bots'))return Response.json(bots);
  if(url.endsWith('/get_sdk_info'))return Response.json({robots:[{esn:'other',guid:'wrong'},{esn:'ABC',guid:'selected'}]});
  assert(url.endsWith('/api/get_logs'));
  return new Response("2026.01.01 00:00:02: LLM response for other: music\n2026.01.01 00:00:03: LLM response for abc: rain");
 });
 assert.equal(await wireGuid(c),'selected');
 const run=()=>new VectorMemory().execute.call({continueOnFail:()=>false,getNode:()=>({name:'Vector',type:'vector',typeVersion:1,parameters:{}}),getCredentials:async()=>c,getInputData:()=>[{json:{enabled:true,wasEnabled:true,cursor:'2026.01.01 00:00:01',checkedAt:Date.now()-5000}}]});
 const result=(await run())[0][0].json;
 assert.equal(result.latestTopic,'weather');assert.equal(JSON.parse(result.summaries).length,1);
 c.memoryGapMs=1000;assert.equal((await run())[0][0].json.summaries,'[]');
 bots.push(bots[1]);await assert.rejects(wireGuid(c));assert.equal((await run())[0][0].json.status,'unavailable');
 c.wirePodUrl='';await assert.rejects(run(),/WirePod Base URL/);
});
test('recovery cooldown and cache isolation follow the credential',async()=>{
 let now=1,loads=0;
 const get=recovery(async()=>{loads++;throw Error('test')},()=>now);
 const c={guid:'old',recoveryCooldownMs:2500,wirePodUrl:'http://one'};
 const a=get(c),b=get({...c,wirePodUrl:'http://two'});
 await assert.rejects(a.refresh('old'));await assert.rejects(a.refresh('old'));assert.equal(loads,1);
 await assert.rejects(b.refresh('old'));assert.equal(loads,2);
 now+=2500;await assert.rejects(a.refresh('old'));assert.equal(loads,3);
});
test('registered files and both icons exist, and nothing needs installing',()=>{
 const fs=require('node:fs'),path=require('node:path'),pkg=require('../package.json');
 assert.deepEqual(pkg.files,['dist','!dist/tsconfig.tsbuildinfo']);assert.equal(pkg.dependencies,undefined);
 for(const file of [...pkg.n8n.nodes,...pkg.n8n.credentials]){
  const full=path.join(__dirname,'..',file),Type=require(full)[path.basename(file).split('.')[0]];
  const instance=new Type();
  for(const icon of Object.values((instance.description??instance).icon))assert.ok(fs.existsSync(path.join(path.dirname(full),icon.replace('file:',''))),icon);
 }
 assert.match(fs.readFileSync(path.join(__dirname,'../dist/THIRD-PARTY-NOTICES.txt'),'utf8'),/@grpc\/grpc-js[\s\S]*jpeg-js/);
});
