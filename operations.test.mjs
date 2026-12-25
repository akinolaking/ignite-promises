import {createApp} from './server/app.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {neon,neonConfig} from '@neondatabase/serverless';
import {scopedNeon} from './db/scoped-neon.mjs';
import {createOperations} from './server/modules/operations/index.mjs';

const env={VERCEL_ENV:'production',DATABASE_URL:'postgresql://promises_runtime@database.invalid/staff_test',
  PROMISES_REQUIRE_TERMS:'true',PROMISES_SUPER_ADMINS:'user_admin',
  PROMISES_MINISTERS:JSON.stringify([{id:'user_minister',name:'Mary',ministry:'Church'},
    {id:'user_other',name:'James',ministry:'Second church'}])};
const alice='user_alice',bob='user_bob',staff='user_admin',minister='user_minister';
const consent={action:'consent',version:'2026-12-14.2',privacy:true,accepted:true,training:false};
const receive=({authorization,age})=>({userId:authorization,factorAge:age});
const fresh=()=>({action:'report',consent:true,requestId:randomUUID(),ref:'Matthew 6:9',
  model:'local',prayer:'Sample personal words for review.',reason:'alignment'});
function send(routes){
  return async function request(authorization,name,body,expected=200,age=5) {
    let status,result;
    await routes[name]({headers:{authorization,age,'content-type':'application/json'},body,
      method:body?'POST':'GET',params:new URLSearchParams()},{
      setHeader(){},status(n){status=n;return this},json(data){result=data}
    });
    assert.equal(status,expected,name+' '+JSON.stringify(result));return result;
  };
}

test('operations validates body fields and verified second factor before staff access', async()=>{
  const app=createOperations({connect:()=>assert.fail('unexpected connection'),authenticate:receive,env});
  const call=send(app.routes);
  for(const age of [null,-1,61,'1',NaN]){
    assert.equal((await call(staff,'cockpit',null,403,age)).code,'mfa_required');
    await call(minister,'ministry',null,403,age);
  }
  await call(alice,'ministry',null,403,61);
  await call(alice,'operations',{...consent,privacy:false},400);
  await call(alice,'operations',{...consent,training:'false'},400);
  await call(alice,'operations',{...consent,version:'old'},400);
  await call(alice,'operations',{...fresh(),consent:false},400);
  await call(alice,'operations',{...fresh(),journal:'unwanted'},400);
  await call(alice,'operations',{...fresh(),prayer:'x'.repeat(2001)},400);
  await call(alice,'operations',{...fresh(),reason:'__proto__'},400);
  await call(alice,'operations',{...fresh(),prayer:'A malformed surrogate \udaaa'},400);
  await call(alice,'operations',{...fresh(),ref:'Luke \u202e23'},400);
  await call(alice,'operations',{action:'care',minister,requestId:randomUUID(),consent:true,message:'A request'},400);
  await call(staff,'cockpit',{action:'grant',reviewer:staff},400);
  await call(alice,'cockpit',{action:'grant',reviewer:alice},403);
});

let PGlite;
try {({PGlite}=createRequire(new URL('./validation/native/package.json',import.meta.url))('@electric-sql/pglite'))}
catch (error){ if(error.code!=='MODULE_NOT_FOUND') throw error; }

test('scoped operational data and audit survive pooled requests',{skip:!PGlite&&'Run npm ci --prefix validation/native'}, async t=>{
 const db=new PGlite(),previous=neonConfig.fetchFunction;
 t.after(async()=>{neonConfig.fetchFunction=previous;await db.close()});
 for(const name of ['schema','live','production','live-audio','operations','operations'])
   await db.exec(await readFile(new URL('./db/'+name+'.sql',import.meta.url),'utf8'));
 const parsers=Object.fromEntries([16,20,23,25,114,1184,3802].map(id=>[id,x=>x]));
 neonConfig.fetchFunction=async(_,{body})=>{
   const {queries}=JSON.parse(body);
   try{return Response.json(await db.transaction(async tx=>{
     const results=[];
     for(const {query,params} of queries)results.push(await tx.query(query,params,{rowMode:'array',parsers}));
     return {results};
   }));}catch({message,code}){t.diagnostic(message);return Response.json({message,code},{status:400})}
 };
 const raw=neon(env.DATABASE_URL);
 const connect=ctx=>scopedNeon(raw,ctx,env);
 const ops=createOperations({connect,authenticate:receive,env});
 const call=send(ops.routes);
 await db.exec(`
   INSERT INTO promises_live_sessions(code,owner_id,request_key,title)
     VALUES ('N3L773','user_ourHost','secret-room-key','Evening worship');
   INSERT INTO promises_live_sessions(code,owner_id,request_key,title,starts_at)
     VALUES ('ACHE78','user_scheduledHost','future-room-key','Later worship',now()+interval '10 minutes');
   INSERT INTO promises_entries(owner_id,day,ref,mood_id,context)
    SELECT 'user_a'||n,current_date,'John 1:1','example',jsonb_build_object('source','On-device AI draft','prayer','journal do not display')
    FROM generate_series(1,5) n;
   INSERT INTO promises_entries(owner_id,day,ref,mood_id,context)
    VALUES ('user_b1',current_date,'Luke 12:2','example','{"source":"Guided prayer"}');
   INSERT INTO promises_live_audio(code,listener_limit) VALUES ('N3L773',5);
   INSERT INTO promises_live_seats(code,token_hash,connected) VALUES ('N3L773',repeat('a',64),true);
   INSERT INTO promises_live_visits(code,token_hash,waiting,blocked) VALUES
     ('N3L773',repeat('b',64),true,false),('N3L773',repeat('c',64),false,false),('N3L773',repeat('d',64),false,true);
   INSERT INTO promises_live_reports(code,token_hash,reason) VALUES ('N3L773',repeat('b',64),'sound');
   SET ROLE promises_runtime;`);
 await call(alice,'cockpit',null,403);
 await call(alice,'ministry',null,403);
 const auth=body=>call(alice,'operations',body);
 const home=await auth();
 assert.equal(home.consent,null);
 assert.deepEqual(home.workspaces,[]);
 assert.deepEqual((await call(staff,'operations')).workspaces,[]);
 assert.deepEqual((await call(minister,'operations')).workspaces,['ministry']);
 assert.equal(home.ministers.length,2);
 assert.ok(!JSON.stringify(home).includes(minister));
 await call(alice,'operations',fresh(),403);
 await auth(consent);
 await auth({...consent,training:true});
 assert.equal((await auth()).consent.training,true);
 assert.equal((await call(bob,'operations')).consent,null);
 const care={action:'care',adult:true,minister:home.ministers[0].key,consent:true,message:'Personal note.',requestId:randomUUID()};
 const receipt=await auth(care);
 assert.deepEqual(await auth(care),receipt);
 const id=receipt.id;
 assert.equal((await call('user_other','ministry')).cases.length,0);
 assert.equal((await call(minister,'ministry')).cases[0].message,null);
 await call('user_other','ministry',{action:'accept',id},409);
 await call(minister,'ministry',{action:'accept',id});
 assert.equal((await call(minister,'ministry')).cases[0].message,care.message);
 await call(minister,'ministry',{action:'reply',id,reply:'We can pray together.'});
 assert.equal((await auth()).requests[0].reply,'We can pray together.');
 await call(bob,'operations',{action:'withdraw',id},409);
 await auth({action:'withdraw',id});
 await call(minister,'ministry',{action:'close',id},409);
 assert.deepEqual((await call(minister,'ministry')).cases,[]);
 const report=fresh();
 const result=await auth(report);
 assert.deepEqual(await auth(report),result);
 const before=await call(staff,'cockpit');
 assert.equal(before.metrics.members,1);
 assert.equal(before.metrics.rooms,1);
 assert.equal(before.trends.consents,1);
 assert.deepEqual(before.trends.drafts,{'On-device AI draft':5});
 assert.deepEqual(before.trends.readings,{'John 1:1':5});
 assert.doesNotMatch(JSON.stringify(before),/journal do not display|Luke 12:2|Later worship/);
 assert.equal(before.rooms[0].quality.samples,0);
 assert.equal(before.rooms[0].title,'Evening worship');
 assert.deepEqual(before.rooms[0].audience,{admitted:1,waiting:1});
 assert.equal(before.liveReports[0].reason,'sound');
 assert.equal(before.liveReports[0].handle,before.rooms[0].handle);
 const reviewLive={action:'reviewLive',id:before.liveReports[0].id};
 await call(staff,'cockpit',reviewLive);
 await call(staff,'cockpit',reviewLive,409);
 assert.deepEqual(before.rooms[0].audio,{connected:1,limit:5});
 assert.doesNotMatch(JSON.stringify(before),/N3L773|user_ourHost|secret-room-key/);
 const stop={action:'stop',handle:before.rooms[0].handle,reason:'safety'};
 await call(alice,'cockpit',stop,403);
 await call(staff,'cockpit',{...stop,reason:'unknown'},400);
 assert.deepEqual(await call(staff,'cockpit',stop),{stopped:true});
 await call(staff,'cockpit',stop,409);
 assert.equal(before.metrics.reports,1);
 assert.ok(!JSON.stringify(before).includes(care.message));
 assert.ok(!JSON.stringify(before).includes(report.prayer));
 await call(staff,'cockpit',{action:'grant',reviewer:bob},400);
 const invitation=await call(staff,'cockpit',{action:'invite',scope:'reviewer',user:bob,name:'Bob',verified:true,checked:false});
 assert.equal((await call(bob,'cockpit')).role,'invited');
 await call(bob,'cockpit',{action:'acceptInvite',induction:true,id:invitation.id});
 assert.equal((await call(bob,'cockpit')).cases[0].payload.prayer,report.prayer);
 assert.deepEqual((await call(bob,'operations')).workspaces,[],'Report review is separate from independent review');
 await call(bob,'cockpit',{action:'flag',id:result.id});
 await call(bob,'cockpit',{action:'resolve',outcome:'reviewed',id:result.id});
 assert.equal((await call(staff,'cockpit')).metrics.reports,0);
 await call(staff,'cockpit',{action:'offboard',id:invitation.id});
 await call(bob,'cockpit',null,403);
 const after=await call(staff,'cockpit');
 assert.ok(after.audit.some(x=>x.event==='reports.resolved'));
 assert.equal(after.metrics.rooms,0);
 assert.equal(after.audit.filter(x=>x.event==='room.stopped').length,1);
 assert.ok(after.audit.some(x=>x.event==='staff.revoked'));
 assert.ok(!JSON.stringify(after).includes(report.prayer));
 // Temporary assignments require fresh MFA and a separate acknowledgement per person.
 const invite=(user,scope,name,extra={})=>({action:'invite',user,name,scope,verified:true,checked:true,...extra});
 const ana='user_newMinister',careLead='user_safeguarding',technician='user_technician';
 const admin=payload=>call(staff,'cockpit',payload);
 const appointee=invite(ana,'minister','Ana',{ministry:'Chapel'});
 await call(staff,'cockpit',{...appointee,checked:false},400);
 await call(staff,'cockpit',{...appointee,verified:false},400);
 const role=await admin(appointee);
 await call(staff,'cockpit',appointee,409);
 const accept={action:'acceptInvite',induction:true,id:role.id};
 assert.equal((await call(ana,'ministry')).invitation.name,'Ana');
 assert.deepEqual((await call(ana,'operations')).workspaces,[]);
 assert.equal((await auth()).ministers.length,2);
 await call(ana,'ministry',accept,403,61);
 await call(bob,'cockpit',accept,409);
 await call(ana,'ministry',accept);
 assert.deepEqual((await call(ana,'operations')).workspaces,['ministry']);
 await call(ana,'cockpit',accept,409);
 await call(ana,'cockpit',null,403);
 const directory=(await auth()).ministers;
 assert.equal(directory.length,3);
 assert.ok(!JSON.stringify(directory).includes(ana));

 const original=await auth({...care,requestId:randomUUID()});
 await call(minister,'ministry',{action:'accept',id:original.id});
 const replace={...care,action:'reroute',requestId:randomUUID(),message:'New message for Ana.',
   minister:directory.find(m=>m.name==='Ana').key,id:original.id};
 await call(alice,'operations',{...replace,consent:false},400);
 await call(alice,'operations',{...replace,minister:care.minister},409);
 const routed=await auth(replace);
 assert.deepEqual(await auth(replace),routed);
 assert.notEqual(routed.id,original.id);
 assert.equal((await call(minister,'ministry')).cases.length,0);
 assert.equal((await call(ana,'ministry')).cases[0].message,null);
 await call(ana,'ministry',{action:'accept',id:routed.id});
 assert.equal((await call(ana,'ministry')).cases[0].message,replace.message);
 await call(ana,'ministry',{action:'escalate',id:routed.id});
 const safeguarding=await admin(invite(careLead,'safeguarding','Sue'));
 await call(careLead,'cockpit',{action:'acceptInvite',induction:true,id:safeguarding.id});
 assert.deepEqual((await call(careLead,'operations')).workspaces,['safeguarding']);
 const limitedCare={action:'staffQueue',scope:'safeguarding'};
 const limitedTech={action:'staffQueue',scope:'technical'};
 for(const wrong of [alice,minister,staff])await call(wrong,'cockpit',limitedCare,403);
 await call(careLead,'cockpit',limitedCare,403,61);
 await call(careLead,'cockpit',limitedTech,403);
 await call(careLead,'cockpit',{...limitedCare,user:alice},400);
 const flagged=await call(careLead,'cockpit');
 assert.deepEqual(await call(careLead,'cockpit',limitedCare),flagged);
 assert.equal(flagged.alerts[0].id,routed.id);
 assert.deepEqual(Object.keys(flagged).sort(),['alerts','role']);
 assert.doesNotMatch(JSON.stringify(flagged),/Ana|message|alice|user_/);
 await call(careLead,'cockpit',{action:'claimAlert',id:routed.id});
 await call(staff,'cockpit',{action:'claimAlert',id:routed.id},409);
 const prompt={action:'promptHandover',id:routed.id};
 await call(staff,'cockpit',prompt,409);
 assert.equal((await auth()).requests.find(x=>x.id===routed.id).needsHandover,false);
 await call(careLead,'cockpit',prompt);
 await call(careLead,'cockpit',prompt,409);
 assert.equal((await auth()).requests.find(x=>x.id===routed.id).needsHandover,true);
 assert.equal((await call(bob,'operations')).requests.length,0);
 await call(careLead,'cockpit',{action:'incident',category:'audio',priority:'standard'},403);
 await auth({action:'withdraw',id:routed.id});
 assert.deepEqual((await call(careLead,'cockpit')).alerts,[]);

 // A new case starts only after the member confirms adult eligibility and
 // the intended recipient. Children, refused consent or injected options fail closed.
 const m=payload=>call(minister,'ministry',payload);
 const next={...care,requestId:randomUUID(),language:'Yoruba',window:'Evening'};
 await call(alice,'operations',{...next,adult:false},400);
 await call(alice,'operations',{...next,adult:undefined},400);
 await call(alice,'operations',{...next,language:'unknown'},400);
 const nextId=(await auth(next)).id;
 assert.equal((await m()).cases[0].language,null);
 await m({action:'accept',id:nextId});
 assert.equal((await m()).cases[0].language,'Yoruba');
 assert.equal((await m()).cases[0].window,'Evening');
 await m({action:'reply',id:nextId,reply:'First response.'});
 const follow={action:'followup',id:nextId,requestId:randomUUID(),consent:true,adult:true,
    minister:care.minister,message:'A short follow-up.'};
 await call(bob,'operations',follow,403);
 await call(alice,'operations',{...follow,minister:home.ministers[1].key},409);
 await call(alice,'operations',{...follow,adult:false},400);
 assert.deepEqual(await auth(follow),{id:nextId});
 assert.deepEqual(await auth(follow),{id:nextId});
 await call(alice,'operations',{...follow,message:'Different content.'},409);
 const assigned=(await m()).cases[0];
 assert.equal(assigned.message,follow.message);
 assert.equal(assigned.turns.length,1);
 assert.equal(assigned.turns[0].reply,'First response.');
 await m({action:'reply',id:nextId,reply:'Selected evidence.'});
 const raise={action:'concern',id:nextId,consent:true,evidence:true,reason:'pressure'};
 await call(bob,'operations',raise,409);
 await call(alice,'operations',{...raise,evidence:'true'},400);
 await auth(raise);
 await auth(raise);
 assert.equal((await m()).cases.some(c=>c.id===nextId),false);
 await call(minister,'ministry',{action:'close',id:nextId},409);
 await call(staff,'cockpit',{action:'claimAlert',id:nextId},409);
 assert.equal((await admin()).alerts.some(a=>a.id===nextId),false);
 const duty=body=>call(careLead,'cockpit',body);
 let attention=(await duty()).alerts.find(r=>r.id===nextId);
 assert.equal(attention.concern,'pressure');
 assert.equal(attention.evidence,null);
 assert.doesNotMatch(JSON.stringify(await duty()),/First response|Selected evidence|A short follow-up|Mary|user_alice/);
 await call(careLead,'cockpit',{action:'resolveConcern',id:nextId},409);
 await duty({action:'claimAlert',id:nextId});
 attention=(await duty()).alerts.find(r=>r.id===nextId);
 assert.equal(attention.evidence,'Selected evidence.');
 assert.doesNotMatch(JSON.stringify(await duty()),/First response|A short follow-up|user_minister/);
 assert.doesNotMatch(JSON.stringify(await admin()),/Selected evidence|A short follow-up/);
 await duty({action:'resolveConcern',id:nextId});
 assert.equal((await duty()).alerts.length,0);
 assert.equal((await auth()).requests.find(r=>r.id===nextId).reviewed,true);
 await auth({action:'withdraw',id:nextId});
 assert.equal((await duty()).alerts.length,0);
 const conflict=(await auth({...care,requestId:randomUUID()})).id;
 await m({action:'returnCase',id:conflict});
 assert.equal((await auth()).requests.find(c=>c.id===conflict).needsHandover,true);
 assert.equal((await m()).cases.length,0);
 await call(minister,'ministry',{action:'accept',id:conflict},409);
 await auth({action:'withdraw',id:conflict});

 // A second opinion cannot be reviewed by the original reviewer, even after
 // a new assignment, or initiated by any member other than the report owner.
 const second={action:'appeal',id:result.id,consent:true};
 await call(bob,'operations',second,409);
 await auth(second);
 await call(alice,'operations',second,409);
 const reappoint=await admin(invite(bob,'reviewer','Bob'));
 await call(bob,'cockpit',{action:'acceptInvite',id:reappoint.id},400);
 await call(bob,'cockpit',{action:'acceptInvite',id:reappoint.id,induction:true},403,6);
 await call(bob,'cockpit',{action:'acceptInvite',id:reappoint.id,induction:true});
 assert.deepEqual((await call(bob,'cockpit')).cases,[]);
 const closeAppeal={action:'resolve',id:result.id,outcome:'reviewed'};
 await call(bob,'cockpit',closeAppeal,409);
 await admin({action:'offboard',id:reappoint.id});
 await call(staff,'cockpit',invite('user_independent','reviewer','Rae',{days:999}),400);
 const independent=await admin(invite('user_independent','reviewer','Rae',{days:1}));
 assert.ok(new Date(independent.expires)-Date.now()<=86410000);
 const check=body=>call('user_independent','cockpit',body);
 await check({action:'acceptInvite',id:independent.id,induction:true});
 const item=(await check()).cases[0];
 assert.equal(item.appeal,true);
 assert.equal(item.payload.decisionBy,undefined);
 assert.equal(item.payload.appealed,undefined);
 await check(closeAppeal);
 assert.equal((await auth()).requests.find(r=>r.id===result.id).mayAppeal,false);
 await admin({action:'offboard',id:independent.id});
 assert.equal((await admin()).trends.activity.length,7);
 assert.ok((await admin()).audit.some(x=>x.event==='staff.denied'));

 const apply={action:'apply',name:'Peter',ministry:'Grace',training:true,conduct:true,proof:'letter'};
 const candidate='user_peter';
 const applicant=body=>call(candidate,'ministry',body);
 await call(candidate,'ministry',apply,403);
 await call(candidate,'operations',consent);
 await call(candidate,'ministry',{...apply,conduct:false},400);
 await call(candidate,'ministry',{...apply,ministry:'www.sensitive.test'},400);
 const requested=await applicant(apply);
 await call(candidate,'ministry',apply,409);
 assert.equal((await applicant({action:'application'})).application.id,requested.id);
 assert.equal((await admin()).applications[0].id,requested.id);
 await call(alice,'ministry',{action:'cancelApplication',id:requested.id},409);
 await admin({action:'returnApplication',reason:'training',id:requested.id});
 assert.equal((await applicant({action:'application'})).application.correction,'training');
 await applicant({action:'cancelApplication',id:requested.id});
 const renewed=await applicant(apply);
 const approved=invite(candidate,'minister',apply.name,{ministry:apply.ministry,application:renewed.id});
 await call(staff,'cockpit',{...approved,application:undefined},409);
 await call(staff,'cockpit',{...approved,name:'Imposter'},409);
 const verified=await admin(approved);
 assert.deepEqual((await admin()).applications,[]);
 assert.ok(!(await auth()).ministers.some(m=>m.name==='Peter'));
 await applicant({action:'acceptInvite',id:verified.id,induction:true});
 assert.ok((await auth()).ministers.some(m=>m.name==='Peter'));
 await admin({action:'offboard',id:verified.id});
 assert.ok(!(await auth()).ministers.some(m=>m.name==='Peter'));

 const submit={action:'submitResource',title:'Learning to pray',content:'Start with the words of Jesus.'};
 await call(ana,'ministry',{...submit,content:'https://untrusted.test'},400);
 const material=await call(ana,'ministry',submit);
 assert.equal((await auth()).resources.length,0);
 assert.equal((await call(ana,'ministry')).resources[0].status,'pending');
 const review={action:'reviewResource',id:material.id,status:'published',rights:true,accessible:true};
 await call(careLead,'cockpit',review,403);
 await call(staff,'cockpit',{...review,rights:false},400);
 await call(staff,'cockpit',{...review,accessible:false},400);
 await admin(review);
 assert.equal((await auth()).resources[0].content,submit.content);
 await admin({action:'reviewResource',id:material.id,status:'retired'});
 assert.equal((await auth()).resources.length,0);
 await admin({action:'offboard',id:role.id});
 assert.deepEqual((await call(ana,'operations')).workspaces,[]);
 await call(ana,'ministry',null,403);
 assert.equal((await auth()).ministers.length,2);

 // Only allowlisted request metadata is retained, never the request body.
 const technical=await admin(invite(technician,'technical','Tim'));
 const tech=payload=>call(technician,'cockpit',payload);
 assert.deepEqual((await call(technician,'operations')).workspaces,[]);
 await tech({action:'acceptInvite',induction:true,id:technical.id});
 assert.deepEqual((await call(technician,'operations')).workspaces,['technical']);
 const request={requestId:randomUUID(),route:'live',method:'POST',status:503,elapsedMs:123.6};
 await ops.recordRequest(request);await ops.recordRequest(request);
 await ops.recordRequest({...request,requestId:'sensitive',method:'PRIVATE_METHOD_VALUE',route:'/user_alice?request=secret',status:429});
 assert.equal(await ops.recordRequest({...request,status:0}),false);
 await call(technician,'cockpit',limitedCare,403);
 const support=await tech();
 assert.deepEqual(await tech(limitedTech),support);
 assert.deepEqual(Object.keys(support).sort(),['events','health','incidents','role']);
 assert.equal(support.events.length,2);
 assert.equal(support.events.find(e=>e.route==='live').ms,124);
 assert.equal(support.health.find(e=>e.route==='live').failures,1);
 assert.equal(support.health.find(e=>e.route==='unknown').throttled,1);
 assert.doesNotMatch(JSON.stringify(support),/sensitive|alice|secret|PRIVATE_METHOD_VALUE/i);
 const trace=support.events.find(e=>e.route==='live').id;
 await call(technician,'cockpit',{action:'incident',category:'audio',priority:'urgent',trace:randomUUID()},409);
 const issue=await tech({action:'incident',category:'audio',priority:'urgent',trace});
 assert.equal((await tech()).incidents[0].trace,trace);
 await call(technician,'cockpit',{action:'resolveIncident',id:issue.id,resolution:'recovered'},409);
 await tech({action:'claimIncident',id:issue.id});
 assert.equal((await tech()).incidents[0].mine,true);
 await tech({action:'resolveIncident',id:issue.id,resolution:'recovered'});
 assert.deepEqual((await tech()).incidents,[]);
 const http=createApp({connect,hasDatabase:()=>true,env,clerk:{
   verify:async()=>({userId:alice,user:{}}),billingEnabled:()=>false
 }});
 const member=async(url,body,expected=200)=>{
   let status,payload;
   await http({url,method:body?'POST':'GET',headers:{'content-type':'application/json'},body},{
     setHeader(){},status(n){status=n;return this},json(value){payload=value}
   });
   assert.equal(status,expected,JSON.stringify(payload));return payload;
 };
 const checkAccess=async enabled=>{
   const result=await member('/v1/me?access=1');
   assert.equal(result.proEnabled,enabled);
   assert.equal(result.adFree,!enabled);
   assert.equal(result.access,enabled?'free':'included');
   assert.equal((await member('/v1/me')).journalLimit,enabled?140:2000);
   if(!enabled)for(const body of [{provider:'stripe'},{provider:'paystack'},{action:'playIntent'}])
     assert.equal((await member('/v1/billing/checkout',body,409)).code,'checkout_disabled');
 };
 await checkAccess(false);
 const pro={action:'control',provider:'pro',enabled:true};
 assert.equal(await ops.proEnabled(),false);
 await call(technician,'cockpit',pro,403);
 await call(alice,'cockpit',pro,403);
 await call(staff,'cockpit',pro,403,6);
 await call(staff,'cockpit',{...pro,enabled:'true'},400);
 assert.deepEqual(await admin(pro),{provider:'pro',enabled:true});
 assert.equal(await ops.proEnabled(),true);
 await checkAccess(true);
 await call(staff,'cockpit',pro,409);
 await admin({...pro,enabled:false});
 await checkAccess(false);
 assert.equal(await ops.proEnabled(),false);
 assert.deepEqual((await admin()).audit.filter(x=>x.subject==='pro').map(x=>x.event).sort(),['provider.enabled','provider.paused']);
 const disable={action:'control',provider:'music',enabled:false};
 await call(technician,'cockpit',disable,403);
 await call(staff,'cockpit',{...disable,provider:'unknown'},400);
 await call(staff,'cockpit',{...disable,key:'synthetic-provider-secret'},400);
 assert.equal((await call(staff,'cockpit',disable,403,6)).code,'mfa_required');
 assert.deepEqual(await ops.mediaPolicy(),{music:true,scripture:true,generated:true});
 assert.deepEqual(await admin(disable),{provider:'music',enabled:false});
 assert.equal((await ops.mediaPolicy()).music,false);
 assert.deepEqual(await admin({...disable,enabled:true}),{provider:'music',enabled:true});
 const restored=await admin();
 const musicAudit=restored.audit.filter(row=>row.subject==='music');
 assert.deepEqual(musicAudit.map(({actor,role,event})=>({actor,role,event})).sort((a,b)=>a.event.localeCompare(b.event)),[
  {actor:staff,role:'admin',event:'provider.enabled'},
  {actor:staff,role:'admin',event:'provider.paused'}
 ]);
 assert.doesNotMatch(JSON.stringify(restored),/synthetic-provider-secret/);
 const declined=await admin(invite(bob,'reviewer','Bob'));
 await call(bob,'cockpit',{action:'declineInvite',id:declined.id});
 await call(bob,'cockpit',{action:'acceptInvite',induction:true,id:declined.id},409);
 const unaccepted=await admin(invite(bob,'reviewer','Bob'));
 await db.exec("RESET ROLE; UPDATE promises_assignments SET expires_at=now()-interval '1 minute' WHERE user_id IN ('user_bob','user_safeguarding'); SET ROLE promises_runtime;");
 await call(bob,'cockpit',{action:'acceptInvite',induction:true,id:unaccepted.id},409);
 await call(careLead,'cockpit',null,403);
 assert.deepEqual((await call(careLead,'operations')).workspaces,[],'Expired assignments are not shown');
 await admin({action:'offboard',id:technical.id});
 assert.deepEqual((await call(technician,'operations')).workspaces,[]);
 await call(technician,'cockpit',null,403);
 for(const table of ['promises_ministry_applications','promises_assignments','promises_resources','promises_controls','promises_requests','promises_incidents','promises_cases','promises_ops_summary','promises_consents','promises_ops_audit'])
   assert.equal((await db.query('SELECT * FROM '+table)).rows.length,0);
 await db.exec('RESET ROLE');
 assert.equal((await db.query('SELECT count(*)::int AS n FROM promises_live_audio')).rows[0].n,0);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM promises_live_seats')).rows[0].n,0);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM promises_consent_records')).rows[0].n,3);
 assert.deepEqual((await db.query('SELECT turns FROM promises_cases WHERE id=$1',[nextId])).rows,[{turns:[]}]);
 assert.deepEqual((await db.query('SELECT payload,reply FROM promises_cases WHERE id=$1',[id])).rows,[{payload:{},reply:null}]);
});

import { JSDOM } from 'jsdom';
import { openSupport,clearSupport } from './web/operations.mjs';
import { mountMinistry } from './web/operations-ministry.mjs';

function page(t,html,url='https://promises.test'){
  const browser=new JSDOM(html,{url,pretendToBeVisual:true});
  for(const [key,value] of Object.entries({window:browser.window,document:browser.window.document,confirm:()=>true})){
    const previous=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>previous?Object.defineProperty(globalThis,key,previous):delete globalThis[key]);
  }
  t.after(()=>{clearSupport();browser.window.close()});
  return label=>[...document.querySelectorAll('button')].find(x=>x.textContent===label)?.click();
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('first-use notices require both acknowledgements, training stays optional and account changes clear drafts',async t=>{
  const click=page(t,'<main></main>');
  const home={version:consent.version,consent:null,ministers:[],requests:[]};
  let post;
  const api=async(path,method,payload)=>{assert.equal(path,'/api/operations');if(method==='POST')post=payload;return home};
  await openSupport({api,required:true,section:'consent'});
  assert.ok(document.querySelector('dialog[open]'));
  const [terms,privacy,training]=document.querySelectorAll('[type=checkbox]');
  assert.equal(training.checked,false);
  terms.click();click('Continue');assert.equal(post,undefined);
  privacy.click();click('Continue');await tick();
  assert.deepEqual(post,consent);assert.equal(document.querySelector('dialog'),null);
  const deferred=Promise.withResolvers();
  const older=openSupport({api:()=>deferred.promise,section:'care'});
  clearSupport();deferred.resolve(home);await older;
  assert.equal(document.querySelector('dialog'),null);
  await openSupport({api:async()=>({...home,consent}),required:true,section:'consent'});
  assert.equal(document.querySelector('dialog'),null);
  await openSupport({api:async()=>{throw Error()},required:true,section:'consent'});
  assert.equal(document.querySelector('dialog'),null);
});

test('report and minister views treat submitted messages as text and remove them on logout',async t=>{
  const click=page(t,'<details open><summary>Inbox</summary><div id="ministry"></div></details>');
  const injection='<img src=x onerror=alert(1)>';
  const sent=[];
  await openSupport({section:'report',api:async(...args)=>{sent.push(args);return {id:randomUUID()}},
    ref:'Luke 11:1',model:'local',prayer:injection});
  assert.equal(document.querySelector('img'),null);
  click('Send report');assert.equal(sent.length,0);
  document.querySelector('input').click();click('Send report');await tick();
  assert.equal(sent[0][2].prayer,injection);assert.equal(sent[0][2].consent,true);
  clearSupport();
  const assignedId=randomUUID();
  const api=async()=>({cases:[{id:assignedId,status:'accepted',createdAt:new Date(),message:injection}]});
  mountMinistry({api,account:{userId:minister}});click('Check for requests');await tick();
  assert.ok(document.querySelector('#ministry').textContent.includes(injection));
  document.querySelector('#ministry article textarea').value='Unsent sample';
  click('Refresh');await tick();
  assert.equal(document.querySelector('#ministry article textarea').value,'Unsent sample');
  assert.equal(document.querySelector('img'),null);
  mountMinistry({api,account:{}});
  assert.ok(!document.body.textContent.includes(injection));
});

test('member rerouting requires a new consent and excludes the previous recipient',async t=>{
  const click=page(t,'<main></main>');
  const prior=randomUUID();
  const replacements=[];
  const api=async(_,method,data)=>{
    if(method==='POST'){replacements.push(data);return {id:randomUUID()}}
    return {ministers:[{name:'A',ministry:'Chapel',key:'a'},{name:'B',ministry:'Church',key:'b'}],
      resources:[{title:'A reading',content:'<img src=x>'}],
      requests:[{kind:'care',status:'accepted',minister:'A',recipientKey:'a',id:prior,createdAt:new Date()}]};
  };
  await openSupport({section:'care',api});
  assert.ok(document.querySelector('dialog').textContent.includes('<img src=x>'));
  assert.equal(document.querySelector('img'),null);
  click('Choose another minister');click('I’m 18 or older');
  assert.equal(document.querySelectorAll('select')[0].options.length,1);
  assert.equal(document.querySelector('select').value,'b');
  assert.equal(document.querySelector('textarea').value,'');
  document.querySelector('textarea').value='Please pray with me.';click('Review message');
  click('Send request');await tick();
  assert.equal(replacements.length,0);
  document.querySelector('input[type=checkbox]').click();click('Send request');await tick();
  assert.equal(replacements[0].id,prior);
  assert.equal(replacements[0].minister,'b');
  assert.equal(replacements[0].action,'reroute');
  assert.equal(replacements[0].consent,true);
});

test('minister acknowledges invitation and can send plain teaching for approval',async t=>{
  const click=page(t,'<details open><summary>Inbox</summary><div id="ministry"></div></details>');
  const id=randomUUID(),posts=[];
  const api=async(_,method,data)=>{
    if(method==='POST'){posts.push(data);return {}}
    return posts.length?{cases:[],resources:[]}:{invitation:{id,name:'Ana',ministry:'Chapel',expires:new Date()}};
  };
  mountMinistry({api,account:{userId:minister}});click('Check for requests');await tick();
  click('Accept invitation');await tick();assert.equal(posts.length,0);
  document.querySelector('#ministry input[type=checkbox]').click();click('Accept invitation');await tick();
  assert.deepEqual(posts,[{action:'acceptInvite',induction:true,id}]);
  const title=document.querySelector('#ministry input'),content=document.querySelector('#ministry textarea');
  title.value='Teaching';content.value='Join https://example.org';
  click('Submit for review');await tick();
  assert.equal(posts.length,1);
  content.value='Read Luke 11 together.';click('Submit for review');await tick();
  assert.deepEqual(posts[1],{action:'submitResource',title:'Teaching',content:'Read Luke 11 together.'});
  mountMinistry({api,account:{}});
});

test('Cockpit renders verified counts, requires a reason to end a stream and clears staff data on sign-out',async t=>{
  const click=page(t,await readFile(new URL('./Cockpit.html',import.meta.url),'utf8'),'https://cockpit.mypromises.xyz/');
  const {window,document}=globalThis;
  let change,stop;
  const handle='a'.repeat(64),now=new Date().toISOString();
  window.Clerk={
    user:{id:staff},session:{id:'signed-in',getToken:async()=>'signed-in-token'},
    async load(){},addListener(fn){change=fn;return ()=>{}}
  };
  t.mock.method(document.head,'appendChild',script=>{queueMicrotask(()=>script.onload());return script});
  t.mock.method(globalThis,'fetch',async(input,options)=>{
    const request=new URL(input,window.location.origin);
    assert.equal(request.origin,'https://api.mypromises.xyz');
    assert.match(request.pathname,/^\/v1\//);
    const pathname=request.pathname.replace(/^\/v1\//,'/api/');
    if(pathname==='/api/config')return Response.json({clerkPublishableKey:'pk_test_'+btoa('testing.clerk.accounts.dev$')});
    assert.equal(options.headers.Authorization,'Bearer signed-in-token');
    assert.equal(options.cache,'no-store');
    if(pathname==='/api/me')return Response.json({adFree:false,sync:true,history:[{reflection:'Keep this out of staff screens'}]});
    assert.equal(pathname,'/api/cockpit');
    if(options.method==='POST'){stop=JSON.parse(options.body);return Response.json({stopped:true})}
    return Response.json({role:'admin',metrics:{members:7,entries:4,rooms:stop?0:1,reports:2,observed:now},
      events:[{at:now,id:randomUUID(),route:'live',method:'POST',status:503,ms:300}],
      resources:[{id:randomUUID(),title:'<svg>',content:'<script>unsafe</script>',submitted:now,status:'pending'}],
      controls:[{provider:'generated',enabled:true,changed:now}],audit:[],staff:[],rooms:stop?[]:[{handle,host:'anonymous',title:'<script>hello</script>',started:now,audio:{connected:3,limit:5}}]});
  });
  await import('./web/operations-cockpit.mjs');
  await tick();
  t.after(()=>window.dispatchEvent(new window.Event('pagehide')));
  assert.equal(document.getElementById('members').textContent,'7');
  assert.equal(document.querySelector('#console-link').href,'https://console.mypromises.xyz/');
  assert.equal(document.querySelector('.brand').href,'https://app.mypromises.xyz/');
  assert.equal(document.querySelector('#streams script'),null);
  assert.ok(!document.body.textContent.includes('Keep this out of staff screens'));
  click('End session');assert.equal(stop,undefined);
  const reason=document.querySelector('select');
  reason.value='rights';reason.dispatchEvent(new window.Event('change'));
  click('End session');await tick();
  assert.deepEqual(stop,{action:'stop',handle,reason:'rights'});
  assert.equal(document.getElementById('rooms').textContent,'0');
  assert.equal(document.querySelector('#resources script'),null);
  assert.ok(document.querySelector('#events').textContent.includes('POST live · 503'));
  click('Pause AI prayer drafting');await tick();
  assert.deepEqual(stop,{action:'control',provider:'generated',enabled:false});
  const fields=document.querySelector('#invite').elements;
  fields.user.value='user_assigned';fields.displayName.value='Ana';
  fields.scope.value='minister';fields.scope.dispatchEvent(new window.Event('input',{bubbles:true}));
  assert.equal(fields.checked.required,true);
  fields.ministry.value='Church';fields.verified.click();click('Create invitation');await tick();
  assert.equal(stop.action,'control');
  fields.checked.click();click('Create invitation');await tick();
  assert.deepEqual(stop,{action:'invite',scope:'minister',days:30,user:'user_assigned',name:'Ana',ministry:'Church',verified:true,checked:true});
  assert.equal(document.querySelector('#feedback').textContent,'Invitation created.');
  fields.user.value='user_next';fields.scope.value='minister';fields.scope.dispatchEvent(new window.Event('input',{bubbles:true}));
  click('Clear form');
  assert.equal(fields.user.value,'');
  assert.equal(fields.checked.required,false);
  assert.equal(document.getElementById('organisation').hidden,true);
  await change({user:null,session:null});
  assert.equal(document.getElementById('workspace').textContent,'');
});

test('the care modal protects an unsent message, waits for save and restores focus to its opener',async t=>{
  const click=page(t,'<button id="start">Ask for support</button>');
  const start=document.getElementById('start');start.focus();
  const pending=Promise.withResolvers();
  const api=async(_,method)=>method==='POST'?pending.promise:{ministers:[{name:'Ana',ministry:'Chapel',key:'a'}],requests:[]};
  await openSupport({section:'care',api});
  click('Talk with a minister');click('I’m 18 or older');
  window.confirm=()=>false;
  document.querySelector('textarea').value='Sample message';
  click('Back');
  assert.equal(document.querySelector('textarea').value,'Sample message');
  click('Review message');document.querySelector('input').click();click('Send request');await tick();
  click('Close');
  assert.equal(document.querySelector('dialog').getAttribute('aria-busy'),'true');
  pending.resolve({id:randomUUID()});await tick();
  click('Close');
  assert.equal(document.querySelector('dialog'),null);
  assert.equal(document.activeElement,start);
});

test('a current-policy gate lets a member silently stop partner sharing without accepting new notices',async t=>{
  const click=page(t,'<main></main>');
  const calls=[];
  const api=async(path,method,data)=>{
    if(method==='POST'){calls.push([path,data]);return {quiet:true}}
    return {version:consent.version,consent:{version:'previous',training:true}};
  };
  await openSupport({api,section:'consent',required:true});
  assert.match(document.querySelector('dialog').textContent,/2026-12-14\.2/);
  window.confirm=()=>false;click('Stop partner sharing');assert.equal(calls.length,0);
  window.confirm=()=>true;click('Stop partner sharing');await tick();
  assert.deepEqual(calls,[['/api/partners',{action:'quiet'}]]);
  assert.ok(document.querySelector('dialog').textContent.includes('Partner sharing stopped'));
  assert.equal(document.querySelector('input[type=checkbox]').checked,false);
});

test('private prayer and a trusted-adult route cannot send a ministry message',async t=>{
  const click=page(t,'<main/>');
  let writes=0;
  const api=async(_,method)=>{
    if(method==='POST')writes++;
    return {ministers:[{key:'test',name:'Mary',ministry:'Chapel'}],requests:[]};
  };
  await openSupport({section:'care',api});
  click('Talk with a minister');
  assert.equal(document.querySelector('textarea'),null);
  click('I’m younger or unsure');
  assert.equal(document.querySelector('select'),null);
  assert.match(document.querySelector('dialog').textContent,/trusted adult/);
  click('Back to prayer');click('Close');
  assert.equal(writes,0);
});

test('a concern shares the selected reason only unless the member explicitly includes a reply',async t=>{
  const click=page(t,'<main/>');
  const writes=[],id=randomUUID();
  const api=async(_,method,data)=>{
    if(method==='POST'){writes.push(data);return {id}}
    return {ministers:[],requests:[{kind:'care',id,status:'responded',reply:'Sample reply',createdAt:new Date()}]};
  };
  await openSupport({section:'care',api});
  click('Raise a concern');
  const [evidence,agree]=document.querySelectorAll('input[type=checkbox]');
  assert.equal(evidence.checked,false);
  agree.click();evidence.click();
  assert.equal(agree.checked,false);
  evidence.click();agree.click();click('Stop contact and report');await tick();
  assert.deepEqual(writes,[{action:'concern',id,reason:'boundaries',evidence:false,consent:true}]);
});
