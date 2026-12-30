const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs');
const action=new (require('../dist/nodes/Vector/Vector.node').Vector)().description;
const trigger=new (require('../dist/nodes/Vector/VectorTrigger.node').VectorTrigger)().description;
const files=fs.readdirSync('examples').filter(f=>f.endsWith('.json')).sort();
assert.equal(files.length,3);
for(const file of files)test(file,()=>{
 const w=JSON.parse(fs.readFileSync('examples/'+file));
 assert.equal(w.active,false);
 assert.ok(fs.readFileSync('README.md','utf8').includes('examples/'+file));
 for(const [i,n] of w.nodes.entries()){
  assert.ok(!n.credentials);
  if(i)assert.equal(w.connections[w.nodes[i-1].name].main[0][0].node,n.name);
  if(n.type==='n8n-nodes-anki-vector.'+action.name){
   assert.ok(action.properties.some(p=>p.name==='operation'&&p.displayOptions.show.resource.includes(n.parameters.resource)&&p.options.some(o=>o.value===n.parameters.operation)));
   assert.ok(n.parameters.operation==='say'?n.parameters.text:n.parameters.trigger);
  }else if(n.type==='n8n-nodes-anki-vector.'+trigger.name){
   assert.deepEqual(n.parameters.events,['touch']);
  }else if(n.type==='n8n-nodes-base.code'){
   const run=new Function('$input',n.parameters.jsCode);
   const item=active=>({json:{event:'touch',active}});
   for(const active of [true,false])assert.deepEqual(run({all:()=>[item(active)]}),active?[]:[item(false)]);
  }else assert.equal(n.type,'n8n-nodes-base.manualTrigger');
 }
});
