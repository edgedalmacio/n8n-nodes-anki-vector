const test=require('node:test'), assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {action,detector,watch}=require('../dist/nodes/Vector/shared/robot');
test('load all n8n exports',()=>{
 for(const [file,key] of [['nodes/Vector/Vector.node','Vector'],['nodes/Vector/VectorTrigger.node','VectorTrigger'],['nodes/Vector/VectorMemory.node','VectorMemory'],['credentials/VectorApi.credentials','VectorApi']])assert.ok(new (require('../dist/'+file)[key])());
});
test('events only on edges, debounce, face cooldown',()=>{
 const events=[],feed=detector((e,d)=>events.push([e,d?.active]));
 const robot={touch:{down:false},status:4096};
 for(let i=0;i<500;i++)feed({robot});
 feed({robot:{touch:{down:true},status:8}});
 feed({robot:{touch:{down:false},status:0}});
 for(const ts of [1,20,200]) feed({face:{},object:{tap:{}}},ts);
 assert.deepEqual(events,[['touch',true],['pickup',true],['dock',false],['touch',false],['pickup',false],['face',undefined],['tap',undefined],['tap',undefined]]);
});
function stub(){
 const stream=new EventEmitter(),log=[];
 stream.write=v=>{log.push(v);if(v.request)stream.emit('data',{granted:{}});};
 stream.end=()=>{};
 stream.cancel=()=>log.push('cancel');
 return {log,stream,BehaviorControl:()=>stream,EventStream:()=>stream,close:()=>log.push('closed'),
 BatteryState:(p,o,cb)=>cb(null,{level:2}),
 SayText:(p,o,cb)=>{log.push(p);cb(null,{state:4});},
 PlayAnimationTrigger:(p,o,cb)=>{log.push(p);cb(null,{result:1});}};
}
test('speech then stationary animation releases control',async()=>{
 const c=stub();await action(c,'both',{text:'hello',name:'ReactToGreeting'});
 assert.equal(c.log[2].ignoreBody,true);assert.equal(c.log[2].ignoreLift,true);
 assert.deepEqual(c.log.slice(-2),[{release:{}},'cancel']);
});
test('release after failure',async()=>{
 const c=stub();c.SayText=(p,o,cb)=>cb(Error('timeout'));
 await assert.rejects(action(c,'say',{text:'hi'}));assert.deepEqual(c.log.at(-2),{release:{}});
});
test('reconnect cancelled on close',()=>{
 const c=stub(),events=[],close=watch(c,e=>events.push(e));
 c.stream.emit('data',{event:{robot:{}}});c.stream.emit('error',Error());
 c.stream.emit('end');close();assert.deepEqual(events,['online','offline']);assert.equal(c.log.at(-1),'closed');
});
test('27 rapid strokes produce a single interaction and pending releases cancel on shutdown',async()=>{
 const events=[],f=require('../dist/nodes/Vector/shared/robot').strokes((k,d)=>events.push(d.active),15);
 for(let i=0;i<27;i++){f.send('touch',{active:true});f.send('touch',{active:false});}
 await new Promise(resolve=>setTimeout(resolve,30));
 assert.deepEqual(events,[true,false]);
 f.send('touch',{active:true});f.send('touch',{active:false});f.reset();
 await new Promise(resolve=>setTimeout(resolve,30));
 assert.deepEqual(events,[true,false,true]);
});
for(const op of ['clip','trigger'])test(op+' waits for control to settle and keeps wheels and lift stationary',async()=>{
 const c=stub(),t=Date.now();c.PlayAnimation=c.PlayAnimationTrigger;
 await action(c,op,{name:'Test'});
 assert.ok(Date.now()-t>=1500);
 assert.equal(c.log[1].ignoreBody,true);assert.equal(c.log[1].ignoreLift,true);
});
test('lost control during settling cancels playback',async()=>{
 const c=stub(),p=action(c,'trigger',{name:'Test'});
 setTimeout(()=>c.stream.emit('data',{lost:{}}),50);
 await assert.rejects(p,/Control lost/);assert.deepEqual(c.log[1],{release:{}});
});
const {recovery}=require('../dist/nodes/Vector/shared/recovery');
const rejected=Object.assign(Error('Unauthorized'),{code:16});
test('parallel rejections share one verified replacement',async()=>{
 let reads=0,checks=0;
 const get=recovery(async()=>{reads++;return 'fresh'});
 const a=get({guid:'old'},async()=>checks++),b=get({guid:'old'},async()=>checks++);
 const op=s=>s.run(async()=>{if(s.guid==='old')throw rejected;return s.guid});
 assert.deepEqual(await Promise.all([op(a),op(b)]),['fresh','fresh']);
 assert.equal(reads,1);assert.equal(checks,1);
});
test('offline does not refresh, invalid candidate discarded and notification limited',async()=>{
 let time=0,alerts=0,reads=0;
 const s=recovery(async()=>{reads++;return 'candidate'},()=>time)({guid:'old'},async()=>{throw Error('sensitive')});
 s.subscribe(()=>alerts++);
 await assert.rejects(s.run(()=>{throw Error('timeout')}),/timeout/);assert.equal(reads,0);
 const fail=()=>s.run(()=>{throw rejected});
 await assert.rejects(fail(),/authentication failed/);await assert.rejects(fail(),/authentication failed/);
 assert.equal(s.guid,'old');assert.equal(alerts,1);assert.equal(reads,1);
 time=900001;await assert.rejects(fail());assert.equal(alerts,2);
});
test('at most one retry and no duplicate speech',async()=>{
 const c=stub();let calls=0,spoken=0;
 c.vectorSession=recovery(async()=>'new')({guid:'old'},async()=>{});
 c.SayText=(p,o,cb)=>{spoken++;cb(null,{state:4})};
 c.PlayAnimationTrigger=(p,o,cb)=>{calls++;cb(rejected)};
 await assert.rejects(action(c,'both',{text:'hello',name:'test'}),/authentication failed/);
 assert.equal(calls,2);assert.equal(spoken,1);
});
test('stream rejection emits one alert without robot data',async()=>{
 const c=stub(),events=[];
 c.vectorSession=recovery(async()=>{throw Error('offline')})({guid:'old'},async()=>{});
 const close=watch(c,(...e)=>events.push(e));
 c.stream.emit('error',rejected);await new Promise(r=>setTimeout(r,20));close();
 assert.deepEqual(events,[['authFailure']]);
});
test('speech and animation RPCs share a 30-second deadline',async()=>{
 for(const op of ['clip','both']){
  const c=stub(),seen=[];
  for(const key of ['SayText','PlayAnimationTrigger','PlayAnimation']){
   c[key]=(body,options,cb)=>{
    const left=options.deadline-Date.now();
    const expected=30000;
    assert.ok(left<=expected && left>=expected-100,key);
    seen.push(key);
    cb(null,{state:4,result:1});
   };
  }
  await action(c,op,{name:'Test',text:'hello'});
  assert.deepEqual(seen,op==='clip'?['PlayAnimation']:['SayText','PlayAnimationTrigger']);
 }
});
