const test=require('node:test'),assert=require('node:assert/strict');
const {Vector}=require('../dist/nodes/Vector/Vector.node');
const run=data=>new Vector().methods.credentialTest.vectorApiTest.call({},{id:'1',name:'t',type:'vectorApi',data});
test('credential test reports bad input without exposing the GUID',async()=>{
 const result=await run({address:'not-an-ip',name:'Vector-A',certificate:'x',guid:'secret-guid'});
 assert.equal(result.status,'Error');assert.match(result.message,/Check Vector IP/);assert.ok(!result.message.includes('secret-guid'));
});
test('the node declares its credential test, and operation values are unique across resources',()=>{
 const v=new Vector();assert.ok(v.methods.credentialTest[v.description.credentials[0].testedBy]);
 const values=v.description.properties.filter(p=>p.name==='operation').flatMap(p=>p.options.map(o=>o.value));
 assert.equal(values.length,10);assert.equal(new Set(values).size,10);
});
const {checkCredential}=require('../dist/nodes/Vector/shared/credentialTest');
const {LookupError}=require('../dist/nodes/Vector/shared/recovery');
test('credential test covers the robot, the WirePod address and an outdated GUID',async()=>{
 const denied=Object.assign(new Error('bad guid'),{code:16});
 const robot=async c=>{if(c.guid!=='current')throw denied};
 const base={address:'192.0.2.10',name:'Vector-A',certificate:'x',guid:'current'},pod={...base,wirePodUrl:'http://192.0.2.20:8080'},old={...pod,guid:'old'};
 const found=async()=>'current',never=async()=>assert.fail('WirePod must not be contacted');
 const is=async(result,status,text)=>{const r=await result;assert.equal(r.status,status,r.message);assert.match(r.message,text)};
 await is(checkCredential(base,robot,never),'OK',/^Connected to Vector$/);
 await is(checkCredential({...base,guid:'old'},robot,never),'Error',/rejected the GUID/);
 await is(checkCredential(pod,robot,found),'OK',/and WirePod/);
 await is(checkCredential(old,robot,found),'OK',/current GUID from WirePod/);
 await is(checkCredential({...old,autoRecover:false},robot,found),'Error',/Recovery is off/);
 await is(checkCredential(old,robot,async()=>'stale'),'Error',/rejected both/);
 await is(checkCredential(pod,robot,async()=>{throw new LookupError('WirePod is unavailable')}),'Error',/WirePod is unavailable/);
 const hidden=await checkCredential(pod,robot,async()=>{throw new Error('secret-host.internal')});
 assert.equal(hidden.status,'Error');assert.ok(!hidden.message.includes('secret-host'));
});
test('the credential carries the same test, for custom folder installs',()=>{
 const {VectorApi}=require('../dist/credentials/VectorApi.credentials');
 assert.equal(new VectorApi().test,new Vector().methods.credentialTest.vectorApiTest);
});
