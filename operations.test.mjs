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
const consent={action:'consent',version:'2026-12-14',privacy:true,accepted:true,training:false};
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
  await call(alice,'ministry',null,403);
  await call(alice,'operations',{...consent,privacy:false},400);
  await call(alice,'operations',{...consent,training:'false'},400);
  await call(alice,'operations',{...consent,version:'old'},400);
  await call(alice,'operations',{...fresh(),consent:false},400);
  await call(alice,'operations',{...fresh(),journal:'unwanted'},400);
  await call(alice,'operations',{...fresh(),prayer:'x'.repeat(2001)},400);
  await call(alice,'operations',{...fresh(),reason:'__proto__'},400);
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
   INSERT INTO promises_live_audio(code,listener_limit) VALUES ('N3L773',5);
   INSERT INTO promises_live_seats(code,token_hash,connected) VALUES ('N3L773',repeat('a',64),true);
   SET ROLE promises_runtime;`);
 await call(alice,'cockpit',null,403);
 const auth=body=>call(alice,'operations',body);
 const home=await auth();
 assert.equal(home.consent,null);
 assert.equal(home.ministers.length,2);
 assert.ok(!JSON.stringify(home).includes(minister));
 await call(alice,'operations',fresh(),403);
 await auth(consent);
 await auth({...consent,training:true});
 assert.equal((await auth()).consent.training,true);
 assert.equal((await call(bob,'operations')).consent,null);
 const care={action:'care',minister:home.ministers[0].key,consent:true,message:'Personal note.',requestId:randomUUID()};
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
 assert.equal(before.rooms[0].title,'Evening worship');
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
 await call(staff,'cockpit',{action:'grant',reviewer:bob});
 assert.equal((await call(bob,'cockpit')).cases[0].payload.prayer,report.prayer);
 await call(bob,'cockpit',{action:'flag',id:result.id});
 await call(bob,'cockpit',{action:'resolve',id:result.id});
 assert.equal((await call(staff,'cockpit')).metrics.reports,0);
 await call(staff,'cockpit',{action:'revoke',reviewer:bob});
 await call(bob,'cockpit',null,403);
 const after=await call(staff,'cockpit');
 assert.ok(after.audit.some(x=>x.event==='reports.resolved'));
 assert.equal(after.metrics.rooms,0);
 assert.equal(after.audit.filter(x=>x.event==='room.stopped').length,1);
 assert.ok(after.audit.some(x=>x.event==='reviewer.revoked'));
 assert.ok(!JSON.stringify(after).includes(report.prayer));
 for(const table of ['promises_cases','promises_ops_summary','promises_consents','promises_ops_audit'])
   assert.equal((await db.query('SELECT * FROM '+table)).rows.length,0);
 await db.exec('RESET ROLE');
 assert.equal((await db.query('SELECT count(*)::int AS n FROM promises_live_audio')).rows[0].n,0);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM promises_live_seats')).rows[0].n,0);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM promises_consent_records')).rows[0].n,2);
 assert.deepEqual((await db.query('SELECT payload,reply FROM promises_cases WHERE id=$1',[id])).rows,[{payload:{},reply:null}]);
});

import { JSDOM } from 'jsdom';
import { openSupport,clearSupport } from './web/operations.mjs';
import { mountMinistry } from './web/operations-ministry.mjs';

function page(t,html){
  const browser=new JSDOM(html,{url:'https://promises.test',pretendToBeVisual:true});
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
  const api=async()=>({cases:[{id:randomUUID(),status:'accepted',createdAt:new Date(),message:injection}]});
  mountMinistry({api,account:{userId:minister}});click('Check for requests');await tick();
  assert.ok(document.querySelector('#ministry').textContent.includes(injection));
  assert.equal(document.querySelector('img'),null);
  mountMinistry({api,account:{}});
  assert.ok(!document.body.textContent.includes(injection));
});

test('Cockpit renders verified counts, requires a reason to end a stream and clears staff data on sign-out',async t=>{
  const click=page(t,await readFile(new URL('./Cockpit.html',import.meta.url),'utf8'));
  const {window,document}=globalThis;
  let change,stop;
  const handle='a'.repeat(64),now=new Date().toISOString();
  window.Clerk={
    user:{id:staff},session:{id:'signed-in',getToken:async()=>'signed-in-token'},
    async load(){},addListener(fn){change=fn;return ()=>{}}
  };
  t.mock.method(document.head,'appendChild',script=>{queueMicrotask(()=>script.onload());return script});
  t.mock.method(globalThis,'fetch',async(input,options)=>{
    const {pathname}=new URL(input,window.location.origin);
    if(pathname==='/api/config')return Response.json({clerkPublishableKey:'pk_test_'+btoa('testing.clerk.accounts.dev$')});
    assert.equal(options.headers.Authorization,'Bearer signed-in-token');
    assert.equal(options.cache,'no-store');
    if(pathname==='/api/me')return Response.json({adFree:false,sync:true,history:[{reflection:'Keep this out of staff screens'}]});
    assert.equal(pathname,'/api/cockpit');
    if(options.method==='POST'){stop=JSON.parse(options.body);return Response.json({stopped:true})}
    return Response.json({role:'admin',metrics:{members:7,entries:4,rooms:stop?0:1,reports:2,observed:now},
      audit:[],staff:[],rooms:stop?[]:[{handle,host:'anonymous',title:'<script>hello</script>',started:now,audio:{connected:3,limit:5}}]});
  });
  await import('./web/operations-cockpit.mjs');
  await tick();
  t.after(()=>window.dispatchEvent(new window.Event('pagehide')));
  assert.equal(document.getElementById('members').textContent,'7');
  assert.equal(document.querySelector('#streams script'),null);
  assert.ok(!document.body.textContent.includes('Keep this out of staff screens'));
  click('End session');assert.equal(stop,undefined);
  const reason=document.querySelector('select');
  reason.value='rights';reason.dispatchEvent(new window.Event('change'));
  click('End session');await tick();
  assert.deepEqual(stop,{action:'stop',handle,reason:'rights'});
  assert.equal(document.getElementById('rooms').textContent,'0');
  await change({user:null,session:null});
  assert.equal(document.getElementById('workspace').textContent,'');
});
