import test from 'node:test';
import assert from 'node:assert/strict';
import {faithService,validateResource} from './server/modules/faith/service.mjs';
import {finishFaithPrayer} from './mobile/faithPractice.mjs';
import {emptyRhythms} from './mobile/spiritualRhythms.mjs';
import {contract} from './scripts/contracts.mjs';
const id='a3d5df35-7418-4176-ac95-072b3317cfb5';
const own={userId:'user_Contributor',factorAge:0};const admin={userId:'user_Admin',factorAge:0};
const resource={kind:'study',title:'Living in grace',summary:'Faith study',body:'Original teaching',topic:'Faith',references:['John 3:16'],rightsConfirmed:true};
test('faith content rights, metadata and source validations',()=>{
 assert.equal(validateResource(resource).body,'Original teaching');
 for(const patch of [{rightsConfirmed:false},{kind:'book'},{sourceUrl:'javascript:alert(1)'},{cover:'https://other.example/cover.png'},{body:'x'.repeat(3001)},{references:Array(9).fill('John 3:16')}]){
  assert.throws(()=>validateResource({...resource,...patch}));
 }
 assert.equal(validateResource({...resource,kind:'book',sourceTitle:'Original title',sourceAuthor:'Author',sourceUrl:'https://example.org/book'}).kind,'book');
});
test('authorization uses explicit grant, MFA, consent and independent editor actions',async()=>{
 const calls=[],profile={id};
 const store={profile:async p=>p.userId===own.userId?profile:null,feed:async()=>({items:[],bookmarks:[],followed:[]}),editorial:async()=>({}),write:async(...args)=>{calls.push(['write',...args]);return true},grant:async()=>true,review:async()=>true,feature:async()=>true,member:async()=>true};
 const svc=faithService(store,{env:{PROMISES_SUPER_ADMINS:admin.userId},requireConsent:async uid=>calls.push(['consent',uid])});
 await assert.rejects(svc.editorial({...own,factorAge:100}),e=>e.code==='mfa_required');
 await assert.rejects(svc.editorial({...own,userId:'user_Other'}),e=>e.code==='staff_required');
 await assert.rejects(svc.editorial(own,{action:'publish',id,rights:true,reviewed:true}),e=>e.code==='staff_required');
 await assert.rejects(svc.editorial(admin,{action:'publish',id,rights:false,reviewed:true}));
 await svc.editorial(own,{action:'submit',resource});
 assert.equal(calls[0][2],false);assert.equal(calls[0][3],id);
 await svc.member(own,{action:'save',id});assert.deepEqual(calls[1],['consent',own.userId]);
 await svc.member(own,{action:'unsave',id});assert.equal(calls.length,2);
 await assert.rejects(svc.member(null,{action:'save',id}),e=>e.status===401);
});
test('finish prayer records existing rhythm and privately persists note only once',()=>{
 const data=emptyRhythms(),input={id:'faith-prayer-1',prayer:'Thank you Jesus.',note:'Remember grace.',day:'2026-12-26',title:'My prayer',save:true};
 const result=finishFaithPrayer(data,input);
 assert.equal(result.activity[0].kind,'Prayer');
 assert.equal(result.prayers[0].body,input.prayer);
 assert.equal(result.prayers[0].updates[0].text,input.note);
 assert.deepEqual(finishFaithPrayer(result,input),result);
 assert.equal(finishFaithPrayer(data,{...input,save:false}).prayers.length,0);
 assert.throws(()=>finishFaithPrayer(data,{...input,note:'x'.repeat(401)}));
});
test('versioned route contracts include member and editorial faith paths',()=>{
 const schema=contract();
 for(const name of ['faith','faithEditorial'])assert.ok(schema.paths['/v1/'+name].post.requestBody);
});
