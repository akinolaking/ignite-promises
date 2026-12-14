// Exercise the same ranker, pinned q8 vectors and pooling as the app.
// Run with the optional training dependencies. No user data is read.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { suggest, fallback } from '../engine.mjs';
import assert from 'node:assert/strict';

const {holdout}=JSON.parse(readFileSync(new URL('./examples.json',import.meta.url),'utf8'));
const test=Object.entries(holdout).flatMap(([id,items])=>items.map(text=>[id,text]));
const hits={local:[0,0,0],combined:[0,0,0]};
let vectors;
for(const [i,[expected,text]] of test.entries()){
  const result=await suggest(text,{embed:async ([query,...anchors])=>{
    if(!vectors){
      const input=JSON.stringify([...anchors,...test.map(row=>row[1])]);
      const run=fileURLToPath(new URL('embed.mjs',import.meta.url));
      vectors=JSON.parse(execFileSync(process.execPath,[run],{input,maxBuffer:8*1024*1024})).vectors;
    }
    return [vectors[anchors.length+i],...vectors.slice(0,anchors.length)];
  }});
  assert.ok(['model','support'].includes(result.source));
  for(const [name,values] of Object.entries({local:fallback(text),combined:result})){
    const ids=values.options.map(m=>m.id);
    assert.ok(ids.length <= 4 && new Set(ids).size === ids.length);
    if(ids[0]===expected)hits[name][0]++;
    if(ids.slice(0,3).includes(expected))hits[name][1]++;
    if(ids.includes(expected))hits[name][2]++;
  }
}
console.log({syntheticExamples:test.length,metrics:['first choice','among three (historical comparison)','among four'],hits});
