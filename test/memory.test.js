const assert=require('node:assert/strict'),{summarize}=require('../dist/nodes/Vector/shared/topicMemory');
const a="2026.12.19 12:00:00: Intent matched: intent_weather, transcribed text: 'rain at my place', device: abc";
const b='2026.12.19 12:00:01: LLM response for abc: Sunny in Exampletown';
let m={enabled:true,retentionDays:7},n=1800000000000;
function tick(s){m={...m,...summarize(s,'abc',m,n++)};return JSON.parse(m.summaries);}
assert.equal(tick(a).length,0);
assert.equal(tick(a+'\n'+b).length,1);
assert.equal(tick(a+'\n'+b).length,1);
assert(!JSON.stringify(m).includes('Exampletown'));
assert.equal(tick(b+'\n'+b.replace('abc','xyz')).length,1);
assert.equal(tick(b+'\n'+b.replace('Sunny','bank music')).length,1);
assert.equal(tick(b+'\n'+b.replace('Sunny','bank music')+'\n'+b.replace('Sunny','movie')).length,2);
m.clearHistory=true;assert.equal(tick(b).length,0);
m.clearHistory=false;m.summaries=JSON.stringify([{at:n-8*86400000,topic:'music',source:'reply'}]);assert.equal(tick(b).length,0);
m.enabled=false;assert.equal(tick(b).length,0);
console.log('Baseline, deduplication, privacy, reset and expiry passed');
const {VectorMemory}=require('../dist/nodes/Vector/VectorMemory.node');
(async()=>{
 const result=await new VectorMemory().execute.call({getInputData:()=>[{json:{...m,enabled:false}}]});
 assert(Array.isArray(result)&&Array.isArray(result[0]));
 assert.equal(result[0][0].json.status,'paused');
 assert.equal(result[0][0].json.summaries,'[]');
 console.log('n8n output and pause passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
