import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {neon,neonConfig} from '@neondatabase/serverless';
import {scopedNeon} from '../../db/scoped-neon.mjs';
import {previewSQL} from '../../scripts/preview-db.mjs';
import {todayRepository} from '../../server/modules/today/repository.mjs';
import {todayService} from '../../server/modules/today/service.mjs';
import {privacyRepository,staffMfaRepository} from '../../server/modules/identity/repository.mjs';
import {todayRoutes} from '../../server/modules/today/routes.mjs';
import {revisionRows,todayReflectionSQL} from '../../scripts/today-reflection-revisions.mjs';
import * as calendar from '../../modules/today/index.mjs';
const {PGlite}=createRequire(new URL('../native/package.json',import.meta.url))('@electric-sql/pglite');
const admin={userId:'user_Admin',factorAge:0},author={userId:'user_Author',verifiedEmail:'author@example.test',factorAge:0},other={userId:'user_Second',verifiedEmail:'second@example.test',factorAge:0};
const readers=Array.from({length:6},(_,i)=>({userId:'user_Reader'+i}));
async function fixture(t){
 const db=new PGlite(),prior=neonConfig.fetchFunction;
 t.after(async()=>{neonConfig.fetchFunction=prior;await db.close()});
 await db.exec(await previewSQL());
 const env={VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'feature/promises-edge-checkin',NEON_PROJECT_ID:'rough-queen-87958143',DATABASE_URL:'postgresql://owner@local.invalid/test',PROMISES_SUPER_ADMINS:'user_Admin',PROMISES_TODAY_V2:'true'};
 const parsers=Object.fromEntries([16,20,23,25,114,1184,3802].map(id=>[id,x=>x]));
 neonConfig.fetchFunction=async(_,{body})=>{
  const {queries}=JSON.parse(body);
  return Response.json(await db.transaction(async tx=>{
   const results=[];for(const {query,params} of queries)results.push(await tx.query(query,params,{rowMode:'array',parsers}));
   return {results};
  }));
 };
 const raw=neon(env.DATABASE_URL),connect=ctx=>scopedNeon(raw,ctx,env);
 const store=todayRepository(connect,{enabled:true}),svc=todayService(store,{env,calendar});
 const routes=todayRoutes(svc,{authenticate:async headers=>headers.principal||null,authenticateEditorial:async headers=>headers.principal});
 async function request(name,principal,body,query=''){
  let status,payload;await routes[name]({method:body?'POST':'GET',body,headers:{principal,'content-type':'application/json'},params:new URLSearchParams(query)},{setHeader(){},status(code){status=code;return this},json(value){payload=value;return this}});
  return {status,payload};
 }
 return {db,svc,env,connect,request};
}
async function editor(svc,p){
 const x=await svc.editorial(admin,{action:'invite',email:p.verifiedEmail,name:p.userId,ministry:'Test'});
 const id=x.contributors.find(c=>c.name===p.userId).id;
 await svc.editorial(p,{action:'claim'});return id;
}
test('Today feedback: actual restricted SQL and HTTP route, private votes, small-sample suppression, editorial revision CAS and immutable saved snapshots',async t=>{
 const {db,svc,request,connect}=await fixture(t);
 const authorId=await editor(svc,author),otherId=await editor(svc,other);
 // An unused contributor invitation must be eligible only until revoked.
 const pending={userId:'user_Pending',verifiedEmail:'pending@example.test',factorAge:0};
 const invited=await svc.editorial(admin,{action:'invite',email:pending.verifiedEmail,name:'Pending synthetic author',ministry:'Test'});
 const pendingId=invited.contributors.find(c=>c.name==='Pending synthetic author').id;
 const mfa=staffMfaRepository(connect);
 assert.equal(await mfa.eligible(pending.userId,pending.verifiedEmail),true);
 assert.equal((await svc.editorial(pending)).invited,true);
 await assert.rejects(svc.editorial(pending,{action:'revoke',id:pendingId}),{status:403});
 await svc.editorial(admin,{action:'revoke',id:pendingId});
 await svc.editorial(admin,{action:'revoke',id:pendingId}); // idempotent
 assert.equal(await mfa.eligible(pending.userId,pending.verifiedEmail),false);
 assert.equal((await svc.editorial(pending)).invited,false);
 await assert.rejects(svc.editorial(pending,{action:'claim'}),{status:409});
 assert.equal((await db.query("SELECT count(*)::int AS n FROM promises_edge.promises_today_audit WHERE subject=$1 AND event='revoke'",[pendingId])).rows[0].n,1);
 const series=JSON.parse(await readFile('content/today/01.json','utf8'));
 const draft=await svc.editorial(author,{action:'submit',contributorId:authorId,...series}),seriesId=draft.series[0].id;
 await svc.editorial(admin,{action:'publish',id:seriesId,start:calendar.friday(calendar.londonDay()),isDefault:true,reviewed:true,rights:true});
 const otherDraft=await svc.editorial(other,{action:'submit',contributorId:otherId,...series});
 const start=calendar.friday(calendar.londonDay());
 await svc.editorial(admin,{action:'publish',id:otherDraft.series[0].id,start,isDefault:false,reviewed:true,rights:true});
 const first=(await svc.feed(null)).slots[0].card,id=first.id;
 assert.equal(first.reflection,series.days[0].reflection);
 assert.deepEqual((await request('today',null,null,'scope=public')).payload.votes,[]);
 assert.equal((await request('today',null,{action:'voteUp',id})).status,401);
 assert.equal((await request('today',readers[5],{action:'voteUp',id})).status,409,'undelivered card');
 for(const reader of readers.slice(0,5)){
  const feed=await svc.feed(reader);assert.equal(feed.slots[0].card.id,id);
 }
 const [a,b,c,d,e]=readers;
 await svc.member(a,{action:'save',id});
 assert.deepEqual((await request('today',a,{action:'voteUp',id})).payload.votes,[{id,direction:'up'}]);
 assert.deepEqual((await request('today',a,{action:'voteUp',id})).payload.votes,[{id,direction:'up'}]);
 assert.deepEqual((await request('today',a,{action:'voteDown',id})).payload.votes,[{id,direction:'down'}]);
 assert.deepEqual((await request('today',b)).payload.votes,[]);
 const authorScore=editorial=>(editorial.insights||[]).find(x=>x.cardId===id);
 assert.deepEqual(authorScore(await svc.editorial(author)),{cardId:id,seriesId,position:0,up:null,down:null});
 for(const reader of [b,c,d,e])await svc.member(reader,{action:'voteUp',id});
 assert.deepEqual(authorScore(await svc.editorial(author)),{cardId:id,seriesId,position:0,up:4,down:1});
 assert.deepEqual(authorScore(await svc.editorial(admin)),{cardId:id,seriesId,position:0,up:4,down:1});
 assert.equal(authorScore(await svc.editorial(other)),undefined);
 const sql=connect({userId:other.userId});
 const [,[...rawRows]]=await sql.transaction([sql`SELECT set_config('app.today_role','editor',true)`,sql`SELECT * FROM public.promises_today_votes`]);
 assert.deepEqual(rawRows,[]);
 const exported=await request('today',a,null,'scope=votes');assert.deepEqual(exported,{status:200,payload:{votes:[{id,direction:'down'}],next:null}});
 assert.deepEqual((await request('today',b,null,'scope=votes')).payload.votes,[{id,direction:'up'}]);
 assert.equal((await request('today',null,null,'scope=votes')).status,401);
 const revise={action:'revise',id,expectedReflection:first.reflection,reflection:'A fresh reviewed reflection.',reviewed:true,rights:true};
 assert.equal((await request('todayEditorial',author,revise)).status,403);
 assert.equal((await request('todayEditorial',{...admin,factorAge:6},revise)).status,403);
 assert.equal((await request('todayEditorial',admin,revise)).status,200);
 assert.equal((await request('todayEditorial',admin,revise)).status,200,'acknowledged retry');
 assert.equal((await request('todayEditorial',admin,{...revise,reflection:'A conflicting update.'})).status,409);
 const updated=await svc.feed(a);
 assert.equal(updated.slots[0].card.id,id);assert.equal(updated.slots[0].card.reflection,revise.reflection);
 assert.equal(updated.slots[0].card.excerpt,first.excerpt);assert.equal(updated.saved[0].reflection,first.reflection);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM promises_edge.promises_today_revisions')).rows[0].n,1);
 assert.equal((await request('today',a,{action:'clearVote',id})).status,200);
 assert.deepEqual((await request('today',a)).payload.votes,[]);
 assert.equal(authorScore(await svc.editorial(author)).up,null);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM promises_edge.promises_today_votes')).rows[0].n,4);
 const privacy=privacyRepository(connect),proof='a'.repeat(64);
 assert.equal(await privacy.request(e.userId,proof),'issued');
 assert.equal(await privacy.confirm(e.userId,proof),'erased');
 assert.equal((await db.query('SELECT count(*)::int AS n FROM promises_edge.promises_today_votes')).rows[0].n,3);
 await assert.rejects(db.query("INSERT INTO promises_edge.promises_today_votes(owner_id,card_id,direction) VALUES($1,$2,'up')",[e.userId,id]),/Account unavailable/);
 await svc.editorial(admin,{action:'retire',id:seriesId});
 assert.equal((await request('today',b,{action:'voteDown',id})).status,409);
 assert.equal((await request('today',b,{action:'clearVote',id})).status,200);
 assert.equal((await svc.feed(a)).saved[0].reflection,first.reflection);
});

test('84-card production-shaped content revision: idempotent, rejects mismatched original and preserves every existing ID, assignment and saved snapshot',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 // Run actual schema via preview replacement; owner-only revision body is
 // deliberately separate from the production command's identity guard.
 await db.exec(await previewSQL());
 const rows=await revisionRows();
 const ids=new Map(),cardIds=[];
 for(const r of rows){
  if(!ids.has(r.contributor)){
   const {rows:[{id}]}=await db.query('INSERT INTO promises_edge.promises_today_contributors(name,ministry,active) VALUES($1,$2,true) RETURNING id',[r.contributor,'Test']);ids.set(r.contributor,id);
  }
  if(!ids.has(r.start)){
   const {rows:[{id}]}=await db.query("INSERT INTO promises_edge.promises_today_series(contributor_id,title,status,start_date,is_default) VALUES($1,$2,'published',$3,true) RETURNING id",[ids.get(r.contributor),r.series,r.start]);ids.set(r.start,id);
  }
  const {rows:[{id}]}=await db.query('INSERT INTO promises_edge.promises_today_days(series_id,position,content) VALUES($1,$2,$3::jsonb) RETURNING id',[ids.get(r.start),r.position,JSON.stringify(r.original)]);cardIds.push(id);
 }
 const first=cardIds[0];
 await db.query('INSERT INTO promises_edge.promises_today_deliveries(owner_id,day,card_id) VALUES($1,$2,$3)',['user_Saved',rows[0].start,first]);
 await db.query('INSERT INTO promises_edge.promises_today_saves(owner_id,card_id,snapshot) VALUES($1,$2,$3::jsonb)',['user_Saved',first,JSON.stringify(rows[0].original)]);
 const revision=(await todayReflectionSQL()).replaceAll('public.promises_','promises_edge.promises_');
 await db.query("UPDATE promises_edge.promises_today_days SET content=content||jsonb_build_object('title','unexpected') WHERE id=$1",[first]);
 await assert.rejects(db.transaction(tx=>tx.exec(revision)),/Today calendar differs/);
 assert.equal((await db.query("SELECT count(*)::int AS n FROM promises_edge.promises_today_days WHERE content ? 'reflection'")).rows[0].n,0);
 await db.query('UPDATE promises_edge.promises_today_days SET content=$1::jsonb WHERE id=$2',[JSON.stringify(rows[0].original),first]);
 await db.transaction(tx=>tx.exec(revision));
 await db.transaction(tx=>tx.exec(revision));
 assert.equal((await db.query("SELECT count(*)::int AS n FROM promises_edge.promises_today_revisions")).rows[0].n,84);
 const updated=(await db.query('SELECT id,content FROM promises_edge.promises_today_days')).rows;
 for(const [i,id] of cardIds.entries())assert.deepEqual(updated.find(x=>x.id===id).content,{...rows[i].original,reflection:rows[i].reflection});
 assert.equal((await db.query('SELECT card_id FROM promises_edge.promises_today_deliveries')).rows[0].card_id,first);
 assert.deepEqual((await db.query('SELECT snapshot FROM promises_edge.promises_today_saves')).rows[0].snapshot,rows[0].original);
});

test('staff recovery inventory executes exact populated restricted preview SQL, aliases invite_id and excludes unrelated identities',async t=>{
 const {db,connect}=await fixture(t);
 const {createRecoveryInventory}=await import('../../scripts/build23-hosted-staff.mjs');
 const mk=(role,suffix,userId)=>{
  const marker='00000000-0000-4000-8000-00000000000'+suffix,email='b23-'+role+'-'+marker+'+clerk_test@example.com';
  return {email,role,user:{id:userId,emailAddresses:[{id:'idn_fixture'+suffix,emailAddress:email,verification:{status:'verified'}}],primaryEmailAddressId:'idn_fixture'+suffix,privateMetadata:{promisesBuild23StaffFixture:role+':'+marker},twoFactorEnabled:false}};
 };
 const a=mk('admin','1','user_Admin'),c=mk('contributor','2','user_Contributor'),r=mk('minister','3','user_Minister'),o=mk('contributor','4','user_Unrelated');
 const contributor='00000000-0000-4000-8000-000000000011',other='00000000-0000-4000-8000-000000000012',orphan='00000000-0000-4000-8000-000000000013',series='00000000-0000-4000-8000-000000000014',assignment='00000000-0000-4000-8000-000000000015';
 await db.query("INSERT INTO promises_edge.promises_today_contributors(id,name,ministry,active) VALUES($1,'Synthetic fixture','Synthetic QA',true),($2,'Unrelated','Other',true),($3,'QA Contributor 00000000-0000-4000-8000-000000000013','Synthetic QA',false)",[contributor,other,orphan]);
 const orphanEmail='b23-contributor-00000000-0000-4000-8000-000000000013+clerk_test@example.com';
 await db.query('INSERT INTO promises_edge.promises_today_access(id,email,owner_id) VALUES($1,$2,$3),($4,$5,$6),($7,$8,NULL)',[contributor,c.email,c.user.id,other,o.email,o.user.id,orphan,orphanEmail]);
 await db.query("INSERT INTO promises_edge.promises_today_series(id,contributor_id,title,status,start_date,is_default) VALUES($1,$2,'Synthetic fixture series','published',$3,false)",[series,contributor,calendar.friday(calendar.londonDay())]);
 await db.query('INSERT INTO promises_edge.promises_faith_author_grants(contributor_id) VALUES($1),($2)',[contributor,other]);
 await db.query("INSERT INTO promises_edge.promises_assignments(user_id,invite_id,scope,display_name,ministry,verified,safeguarding_checked,approved_by) VALUES($1,$2,'minister','Fixture','Synthetic church',true,true,$3)",[r.user.id,assignment,a.user.id]);
 const inventory=createRecoveryInventory(connect),diagnostics=[];
 const log=(label,status)=>diagnostics.push({label,status});
 assert.deepEqual(await inventory.contributorInventory(a,c,log),{contributors:[{id:contributor,ownerId:c.user.id,active:true,granted:true,series:[series]}],assignments:[]});
 assert.deepEqual(await inventory.contributorInventory(a,r,log),{contributors:[],assignments:[{id:assignment}]});
 assert.deepEqual(await inventory.orphanInvites(a,log),[{id:orphan,email:orphanEmail}]);
 assert.ok(diagnostics.every(x=>x.status==='passed'));
 await assert.rejects(inventory.contributorInventory(a,{...c,user:{...c.user,privateMetadata:{}}},log),/assertion failed/);
 assert.equal(diagnostics.at(-1).status,'failed');
 // No new SELECT grant: a non-admin runtime scope may not inspect others.
 const sql=connect({userId:r.user.id});
 const [rows]=await sql.transaction([sql`SELECT id FROM public.promises_today_access WHERE id=${contributor}::uuid`]);
 assert.deepEqual(rows,[]);
});
