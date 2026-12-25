import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {neon,neonConfig} from '@neondatabase/serverless';
import {scopedNeon} from './db/scoped-neon.mjs';
import {createOperations} from './server/modules/operations/index.mjs';
import {operationsService} from './server/modules/operations/service.mjs';
import {router} from './server/shared/http.mjs';

const admin='user_admin',staff='user_safe',first='user_first',second='user_second';
const liaison={name:'Safeguarding team',email:'team@example.invalid'};
const members=[{id:first,name:'Reviewer A',verified:true},{id:second,name:'Reviewer B',verified:true}];
const env={DATABASE_URL:'postgresql://promises_runtime@database.invalid/reviews',VERCEL_ENV:'production',
  PROMISES_SUPER_ADMINS:admin,PROMISES_REVIEWERS:'user_reports',
  PROMISES_INDEPENDENT_REVIEWS:'true',PROMISES_INDEPENDENT_REVIEWERS:JSON.stringify(members),
  PROMISES_REVIEW_LIAISON:JSON.stringify(liaison)};
function setup(connect,config=env){
  const ops=createOperations({connect,env:config,authenticate:async({authorization,age})=>({userId:authorization,factorAge:age})});
  const send=router([ops.routes],{env:config,connect});
  return async(user,body,status=200,query='',age=1)=>{
    let data,code;
    await send({method:body?'POST':'GET',url:'/v1/reviews'+query,body,
      headers:{'content-type':'application/json',authorization:user,age}},
      {setHeader(){},status(n){code=n;return this},json(v){data=v}});
    assert.equal(code,status,JSON.stringify({user,body,data}));return data;
  };
}
test('independent review fails closed on missing attestation, conflicting roles and wrong scope',async()=>{
  const noDB=()=>{throw Error('No database access');};
  for(const override of [{PROMISES_INDEPENDENT_REVIEWS:'false'},{PROMISES_REVIEW_LIAISON:'{}'},
    {PROMISES_INDEPENDENT_REVIEWERS:JSON.stringify([{...members[0],verified:false}])},
    {PROMISES_REVIEWERS:first},{PROMISES_SUPER_ADMINS:first}]){
    await setup(noDB,{...env,...override})(first,null,404);
  }
  const call=setup(noDB);
  assert.equal((await call(first,null,403,'',61)).code,'mfa_required');
  assert.equal((await call(admin,{action:'assign'},403,'',6)).code,'mfa_required');
  await call(admin,null,403);
  await call(first,null,403,'?scope=staff');
  await call(admin,null,400,'?scope=staff&scope=staff');
  await call(first,{action:'start',id:randomUUID(),message:'private'},400);
  await call(admin,{action:'assign',id:randomUUID(),reviewer:first,reason:'private note'},400);
  await call(admin,{action:'assign'},400,'?scope=staff');
});
test('member navigation names only its verified workspace and never grants access from a hint',async()=>{
  const store={
    home:async()=>({consent:null,requests:[],resources:[]}),
    ministers:async()=>[],
    assignment:async()=>null,
    reviewer:async()=>false
  };
  const app=operationsService(store,env);
  const current=async(userId=first)=>app.account({userId});
  const home=await current();
  assert.deepEqual(home.workspaces,['reviewer']);
  assert.doesNotMatch(JSON.stringify(home),/user_|Reviewer A|Reviewer B|team@example|liaison/);
  await assert.rejects(app.reviews({userId:first},null),error=>error.code==='mfa_required');
  for(const actor of ['user_member','user_reports',admin])assert.deepEqual((await current(actor)).workspaces,[]);
  store.reviewer=async()=>true;
  assert.deepEqual((await current()).workspaces,[],'Delegated report reviewers cannot open independent reviews');
  store.reviewer=async()=>false;
  store.assignment=async()=>({scope:'reviewer',accepted:true});
  assert.deepEqual((await current()).workspaces,[],'A cockpit grant conflicts with independent review');
  store.assignment=async()=>({scope:'technical',accepted:null});
  assert.deepEqual((await current()).workspaces,[],'Pending assignments are not workspaces');
  store.assignment=async()=>({scope:'invented',accepted:true});
  assert.deepEqual((await current()).workspaces,[]);
  store.assignment=async()=>{throw Error('Unavailable');};
  const unavailable=await current();
  assert.equal(unavailable.workspaces,undefined);
  assert.equal(unavailable.ministryInvitation,undefined);
  assert.equal(unavailable.version,home.version);
  const disabled=operationsService({...store,assignment:async()=>null},{...env,PROMISES_INDEPENDENT_REVIEWS:'false'});
  assert.deepEqual((await disabled.account({userId:first})).workspaces,[]);
});

let PGlite;
try{({PGlite}=createRequire(new URL('./validation/native/package.json',import.meta.url))('@electric-sql/pglite'));}
catch(error){if(error.code!=='MODULE_NOT_FOUND')throw error;}
test('assigned care stays scoped across pooled requests, handoff, withdrawal and role changes',{skip:!PGlite},async t=>{
  const db=new PGlite(),previous=neonConfig.fetchFunction;
  t.after(async()=>{neonConfig.fetchFunction=previous;await db.close();});
  await db.exec('CREATE ROLE migration_owner CREATEROLE NOLOGIN; ALTER SCHEMA public OWNER TO migration_owner; SET ROLE migration_owner;');
  for(const name of ['schema','live','production','journal','billing','live-audio','operations','operations','partners','transport','today','staff-mfa','privacy'])
    await db.exec(await readFile(new URL('./db/'+name+'.sql',import.meta.url),'utf8'));
  await db.exec('RESET ROLE');
  const parsers=Object.fromEntries([16,20,23,25,114,1184,3802].map(id=>[id,x=>x]));
  neonConfig.fetchFunction=async(_,{body})=>{
    const {queries}=JSON.parse(body);
    try{return Response.json(await db.transaction(async tx=>{
      await tx.exec('SET LOCAL ROLE promises_runtime');
      const results=[];
      for(const {query,params} of queries)results.push(await tx.query(query,params,{rowMode:'array',parsers}));
      return {results};
    }));}catch(e){t.diagnostic(e.message);throw e;}
  };
  const raw=neon(env.DATABASE_URL),call=setup(ctx=>scopedNeon(raw,ctx,env));
  await db.exec(`
    INSERT INTO promises_assignments(user_id,scope,display_name,verified,safeguarding_checked,approved_by,accepted_at,induction_at)
      VALUES ('user_safe','safeguarding','Staff',true,true,'user_admin',now(),now());
    INSERT INTO promises_consents(owner_id,version) VALUES ('user_first','2026-12-14.2'),('user_second','2026-12-14.2');
  `);
  const create=async(owner='user_member',escalate=true)=>{
    const {rows:[{id}]}=await db.query(`INSERT INTO promises_cases(owner_id,request_id,kind,recipient,payload)
      VALUES($1,gen_random_uuid(),'care','user_minister','{"message":"private words"}') RETURNING id`,[owner]);
    if(escalate)await db.query("INSERT INTO promises_escalations(case_id,handled_by,handled_at) VALUES($1,'user_safe',now())",[id]);
    return id;
  };
  const queue=async actor=>call(actor,null,200,'?scope=staff');
  const {reviewers:[a,b]}=await queue(staff);
  assert.match(a.key,/^[a-f0-9]{32}$/);
  const id=await create(),other=await create();
  const assign=(id,item=a)=>({action:'assign',id,reviewer:item.key,reason:'conduct'});
  const start={action:'start',id};
  const result=(id,outcome)=>({action:'outcome',id,outcome});
  await call('user_reports',null,403);
  await call('user_member',null,403);
  await call('user_member',null,403,'?scope=staff');
  await call(first,assign(id),403);
  await call(staff,assign(await create(first)),409);
  await call(staff,assign(await create(staff)),409);
  await call(staff,assign(await create('user_member',false)),409);
  await call(staff,assign(id));await call(admin,assign(other,b));
  await call(staff,assign(id,b),409);
  const inbox=await call(first,null);
  assert.equal(inbox.role,'independent');assert.deepEqual(inbox.reviewers,[]);
  assert.deepEqual(inbox.cases.map(r=>r.id),[id]);
  assert.deepEqual(inbox.cases[0].liaison,liaison);
  assert.doesNotMatch(JSON.stringify(inbox),/user_|private words|evidence|recipient|reply/);
  await call(admin,start,403);await call(second,start,409);
  await call(first,result(id,'resolved'),409);
  await call(first,start);await call(first,start,409);
  await call(first,result(id,'something'),400);
  await call(first,result(id,'intervention'));
  await call(first,result(id,'resolved'),409);
  const [item]=(await call(first,null)).cases;
  assert.equal(item.level,3);
  assert.deepEqual(item.timeline.map(s=>s.status),['assigned','in_review','intervention']);
  assert.ok(item.timeline.every(s=>Number.isFinite(Date.parse(s.at))));
  assert.equal((await db.query('SELECT handled_by FROM promises_escalations WHERE case_id=$1',[id])).rows[0].handled_by,null);
  assert.equal((await queue(staff)).cases.find(r=>r.id===id).status,'intervention');
  await call(second,{action:'start',id:other});await call(second,result(other,'resolved'));
  assert.equal((await call(second,null)).cases[0].status,'resolved');
  await db.query("UPDATE promises_cases SET status='withdrawn',payload='{}' WHERE id=$1",[id]);
  assert.deepEqual((await call(first,null)).cases,[]);
  assert.equal((await db.query('SELECT FROM promises_independent_reviews WHERE case_id=$1',[id])).rows.length,0);
  const concern=await create();
  await db.query(`UPDATE promises_cases SET status='closed',payload='{"concern":"pressure","evidence":true}',reply='Never sent to independent'
    WHERE id=$1`,[concern]);
  await call(staff,assign(concern),409);
  await call(staff,{...assign(concern),reason:'pressure'});
  assert.doesNotMatch(JSON.stringify(await call(first,null)),/Never sent|evidence|recipient|reply/);
  await call(first,{action:'start',id:concern});
  await call(first,result(concern,'not_resolved'));
  assert.equal((await call(first,null)).cases[0].level,3);
  await db.query('UPDATE promises_escalations SET reviewed_at=now() WHERE case_id=$1',[concern]);
  assert.deepEqual((await call(first,null)).cases,[]);
  const conflict=await create();
  await db.query("UPDATE promises_cases SET recipient='user_first' WHERE id=$1",[conflict]);
  await call(staff,assign(conflict),409);
  await db.exec("INSERT INTO promises_reviewers VALUES ('user_second','user_admin',now()+interval '1 hour')");
  await call(second,null,403);
  await db.exec("UPDATE promises_assignments SET expires_at=now()-interval '1 minute' WHERE user_id='user_safe'");
  await call(staff,null,403,'?scope=staff');
  await db.exec("SET ROLE promises_runtime");
  await assert.rejects(db.query('SELECT * FROM promises_independent_reviews'),/permission denied/);
  assert.deepEqual((await db.query('SELECT * FROM promises_review_list()')).rows,[]);
});
