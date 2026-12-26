import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync,readdirSync} from 'node:fs';
import * as calendar from './modules/today/index.mjs';
import {todayService,checkDay,reflectionWords} from './server/modules/today/service.mjs';
const uid='user_Member',adminId='user_Admin',id='00000000-0000-4000-8000-000000000001',alt='00000000-0000-4000-8000-000000000002';
const now=()=>new Date('2027-01-05T12:00:00Z');
const config={env:{PROMISES_SUPER_ADMINS:adminId},calendar,now};
const day={topic:'Faith',title:'Faithful',reference:'Psalm 23:1 (ASV)',scripture:'Jehovah is my shepherd; I shall not want.',excerpt:'Try one small step.',prayer:'Lord, guide me.'};
test('Friday reset and London DST, with no forward release',()=>{
 assert.equal(calendar.londonDay(new Date('2027-07-01T23:00:00Z')),'2027-07-02');
 assert.equal(calendar.friday('2027-01-07'),'2027-01-01');
 assert.equal(calendar.friday('2027-01-08'),'2027-01-08');
 assert.deepEqual(calendar.week('2027-01-05').map(s=>s.locked),[false,false,false,false,false,true,true]);
 assert.equal(calendar.validDay('2027-02-30'),false);
});
test('follow is a stable weighting rather than an exclusive filter',()=>{
 const items=[{id,contributorId:id,isDefault:true},{id:alt,contributorId:alt,isDefault:false}];
 assert.equal(calendar.chooseDaily(items,new Set(),0).id,id);
 assert.equal(Array.from({length:100},(_,h)=>calendar.chooseDaily(items,new Set([alt]),h)).filter(x=>x.id===alt).length,60);
 assert.equal(Array.from({length:100},(_,h)=>calendar.chooseDaily(items,new Set([id]),h)).filter(x=>x.id===id).length,60);
 assert.equal(calendar.chooseDaily([],new Set(),0),null);
});
test('legacy 250-character preview and 84 complete distinct long editorial reflections',()=>{
 assert.throws(()=>checkDay({...day,excerpt:'x'.repeat(251)}),{status:400});
 assert.equal(reflectionWords(checkDay({...day,reflection:Array(250).fill('word').join(' ')}).reflection),250);
 assert.equal(checkDay(day).reflection,undefined);
 assert.throws(()=>checkDay({...day,reflection:Array(251).fill('word').join(' ')}),{status:400});
 assert.throws(()=>checkDay({...day,reflection:'x'.repeat(4501)}),{status:400});
 assert.throws(()=>checkDay({...day,sourceUrl:'https://example.com/watch?v=rb4drmLtgaA'}),{status:400});
 const files=readdirSync(new URL('./content/today/',import.meta.url)).filter(x=>/^\d\d\.json$/.test(x));
 assert.equal(files.length,12);
 const days=files.flatMap(f=>{const item=JSON.parse(readFileSync(new URL('./content/today/'+f,import.meta.url)));assert.equal(item.days.length,7);return item.days.map(checkDay)});
 assert.equal(days.length,84);assert.equal(new Set(days.map(d=>d.title)).size,84);
 assert.equal(new Set(days.map(d=>d.excerpt)).size,84);
 assert.equal(new Set(days.map(d=>d.reflection)).size,84);
 assert.ok(days.every(d=>reflectionWords(d.reflection)>=150&&reflectionWords(d.reflection)<=250));
 assert.ok(days.every(d=>!!d.sourceUrl&&!!d.sourceNote&&d.excerpt.length<=250));
});
test('future card is never returned, including a malicious candidate from storage',async()=>{
 let assignments=[];
 const cards=[{id,day:'2027-01-05',contributorId:id,isDefault:true},{id:alt,day:'2027-01-06',contributorId:alt,isDefault:true}];
 const store={feed:async()=>({candidates:cards,followed:[],assigned:[],contributors:[],saved:[]}),assign:async(_,chosen)=>{assignments=chosen},delivered:async()=>assignments};
 const svc=todayService(store,config),result=await svc.feed({userId:uid});
 assert.equal(result.slots.find(x=>x.day==='2027-01-05').card.id,id);
 assert.equal(result.slots.find(x=>x.day==='2027-01-06').card,null);
 assert.deepEqual(assignments.map(x=>x.id),[id]);
 assert.equal((await svc.feed(null)).slots.find(x=>x.day==='2027-01-06').card,null);
});
test('pre-consent read does not create member delivery records',async()=>{
 const svc=todayService({feed:async()=>({candidates:[],followed:[],assigned:[],contributors:[],saved:[]}),assign:async()=>assert.fail('unexpected assignment')},{...config,requireConsent:async()=>{throw Object.assign(Error(),{code:'consent_required'})}});
 assert.equal((await svc.feed({userId:uid})).slots.length,7);
});
test('editorial rejects stale MFA, non-admin publish, non-Friday schedule, and missing rights',async()=>{
 const store={profile:async()=>({id}),editorial:async()=>({role:'admin'}),publish:async()=>true};
 const svc=todayService(store,config),publish={action:'publish',id,start:'2027-01-08',isDefault:true,rights:true,reviewed:true};
 await assert.rejects(svc.editorial({userId:adminId,factorAge:6},publish),{status:403,code:'mfa_required'});
 await assert.rejects(svc.editorial({userId:uid,factorAge:0},publish),{status:403});
 for(const value of [{...publish,rights:false},{...publish,start:'2027-01-09'}])await assert.rejects(svc.editorial({userId:adminId,factorAge:0},value),{status:400});
 assert.equal((await svc.editorial({userId:adminId,factorAge:0},publish)).role,'admin');
});
test('no cross-contributor submissions, incomplete series, or unverified claim',async()=>{
 const svc=todayService({profile:async()=>({id}),submit:async()=>assert.fail('no cross-write')},config);
 const p={userId:uid,factorAge:0};
 await assert.rejects(svc.editorial(p,{action:'submit',contributorId:alt,title:'Series',days:Array(7).fill(day)}),{status:403});
 await assert.rejects(svc.editorial(p,{action:'submit',contributorId:id,title:'Series',days:[day]}),{status:400});
 await assert.rejects(svc.editorial(p,{action:'claim'}),{status:409});
});
test('all 84 scripture texts match the reviewed ASV verse list and all Fridays are consecutive',()=>{
 const records=JSON.parse(readFileSync(new URL('./content/today/calendar.json',import.meta.url)));
 const verses=new Map(readFileSync(new URL('./content/today/scriptures.tsv',import.meta.url),'utf8').trim().split(/\r?\n/).map(row=>row.split('|')));
 assert.equal(records.length,12);
 const excerpts=new Set();
 for(const [i,{file,title,proposedFriday}] of records.entries()){
  assert.equal(proposedFriday,calendar.shiftDay('2026-12-25',7*i));
  const week=JSON.parse(readFileSync(new URL('./content/today/'+file,import.meta.url)));
  assert.equal(week.title,title);
  assert.equal(week.days.length,7);
  for(const d of week.days){
   assert.match(d.reference,/ \(ASV\)$/);
   assert.equal(d.scripture,verses.get(d.reference.replace(/ \(ASV\)$/,'')),d.reference);
   excerpts.add(d.excerpt);
  }
 }
 assert.equal(excerpts.size,84);
});
