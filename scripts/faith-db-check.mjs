const {PGlite}=await import(process.env.PROMISES_PGLITE_MODULE||'@electric-sql/pglite');
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {faithRepository} from '../server/modules/faith/repository.mjs';
import {faithService} from '../server/modules/faith/service.mjs';
import {operationsRepository} from '../server/modules/operations/repository.mjs';
const db=new PGlite();
const paths=['schema','live','production','journal','billing','live-audio','operations','partners','transport','today','staff-mfa','notifications','faith','privacy'];
for(const n of paths){try{await db.exec(await readFile(new URL('../db/'+n+'.sql',import.meta.url),'utf8'))}catch(err){console.error('Failed migration',n,err.message);throw err}}
console.log('Full schema installed');
const uid={admin:'user_AdminFaith',author:'user_AuthorFaith',member:'user_MemberFaith',other:'user_OtherFaith'};
const contributorId='17cf8ed1-1305-4bdd-89cf-398edd25b838';
await db.query('INSERT INTO promises_today_contributors(id,name,ministry,active) VALUES ($1,$2,$3,true)',[contributorId,'Verified contributor','Faith team']);
await db.query('INSERT INTO promises_today_access(id,email,owner_id) VALUES ($1,$2,$3)',[contributorId,'faith-test@example.invalid',uid.author]);
for(const id of Object.values(uid))await db.query('INSERT INTO promises_profiles(owner_id) VALUES($1)',[id]);
async function connect(){
 const sql=(pieces,...params)=>({q:pieces.reduce((v,p,i)=>v+(i?'$'+i:'')+p,''),params});
 sql.transaction=async requests=>db.transaction(async tx=>{
  await tx.exec('SET LOCAL ROLE promises_runtime');
  const rows=[];
  for(const {q,params} of requests)try{rows.push((await tx.query(q,params)).rows)}catch(err){console.error('Fail query:',q.slice(0,500),err.message);throw err;}
  return rows;
 });
 return sql;
}
const repo=faithRepository(connect),svc=faithService(repo,{env:{PROMISES_SUPER_ADMINS:uid.admin}});
const p=k=>({userId:uid[k],factorAge:0});
const admin=(action)=>svc.editorial(p('admin'),action),author=(action)=>svc.editorial(p('author'),action);
const member=(action)=>svc.member(p('member'),action);
const resource={kind:'study',title:'Test faith study',summary:'A private editorial test',body:'Original teaching text',topic:'Faith',references:['John 3:16'],rightsConfirmed:true};
await assert.rejects(author(),e=>e.code==='staff_required');await admin({action:'grant',id:contributorId});
assert.equal((await author()).role,'contributor');assert.equal((await svc.member(p('author'))).canAuthor,true);
let result=await author({action:'draft',resource,requestId:'7326e5b1-f598-4bc6-932d-9854b0ed04a6'}),id=result.items[0].id;
assert.equal((await author({action:'draft',resource,requestId:id})).items.length,1);
assert.equal(result.items[0].status,'draft');assert.equal((await member()).items.length,0);
await db.transaction(async tx=>{
 await tx.exec('SET LOCAL ROLE promises_runtime');
 await tx.query(`SELECT public.promises_set_context($1,'','')`,[uid.other]);
 await tx.exec("SELECT set_config('app.ops_role','faith_author',true),set_config('app.today_role','editor',true)");
 assert.equal((await tx.query('SELECT count(*)::int AS n FROM promises_resources WHERE id=$1',[id])).rows[0].n,0);
});
await assert.rejects(svc.editorial(p('other')),e=>e.code==='staff_required');
await author({action:'submit',id,resource});await author({action:'submit',id,resource});assert.equal((await member()).items.length,0);
await assert.rejects(author({action:'publish',id,rights:true,reviewed:true}),e=>e.code==='staff_required');
await admin({action:'reject',id});await author({action:'submit',id,resource:{...resource,title:'Revised faith study'}});
await admin({action:'publish',id,rights:true,reviewed:true});
assert.equal((await member()).items[0].title,'Revised faith study');
assert.equal((await svc.member(null)).items[0].author,'Verified contributor');
assert.equal((await member({action:'save',id})).bookmarks[0],id);
assert.deepEqual((await svc.member(p('other'))).bookmarks,[]);
assert.equal((await member({action:'follow',id:contributorId})).followed[0],contributorId);
let editorial=await admin({action:'submit',resource:{...resource,kind:'book',title:'Book recommendation',sourceTitle:'Test book',sourceUrl:'https://example.invalid/book',sourceAuthor:'Sample author'}});
const book=editorial.items.find(x=>x.title==='Book recommendation').id;
await admin({action:'publish',id:book,rights:true,reviewed:true});
await admin({action:'feature',id:book,slot:'book-month'});
assert.equal((await member()).items[0].featured,'book-month');
assert.equal((await member()).items[0].id,book);
await admin({action:'retire',id:book});assert.equal((await member()).items.some(x=>x.id===book),false);
await admin({action:'retire',id});assert.equal((await member()).items.some(x=>x.id===id),false);
await admin({action:'revoke',id:contributorId});await assert.rejects(author(),e=>e.code==='staff_required');
await db.query("INSERT INTO promises_requests(id,route,method,status,elapsed_ms) VALUES(gen_random_uuid(),'faith','GET',200,1)");
const ops=operationsRepository(connect);
const legacy=await ops.submitResource({userId:'user_LegacyPastor',role:'minister'},'Legacy resource','Original legacy teaching');
assert.equal(legacy.status,'pending');
assert.equal(await ops.reviewResource({userId:uid.admin,role:'admin'},id,'published'),undefined);
assert.equal((await ops.reviewResource({userId:uid.admin,role:'admin'},legacy.id,'published')).status,'published');
assert.equal((await member()).items.find(x=>x.id===legacy.id).title,'Legacy resource');
// Replay operations and today/faith/priv records; do not reset existing resources.
for(const n of ['operations','today','faith','privacy']){await db.exec(await readFile(new URL('../db/'+n+'.sql',import.meta.url),'utf8'))}
assert.equal((await member()).items.some(x=>x.id===legacy.id),true);
assert.equal((await member()).items.some(x=>x.id===id),false);
await db.transaction(async tx=>{
 await tx.exec('SET LOCAL ROLE promises_runtime');
 await tx.query(`SELECT public.promises_set_context($1,'','')`,[uid.member]);
 const digest='a'.repeat(64);
 assert.equal((await tx.query('SELECT promises_erase_request($1) AS state',[digest])).rows[0].state,'issued');
 assert.equal((await tx.query('SELECT promises_erase_confirm($1) AS state',[digest])).rows[0].state,'erased');
});
assert.equal((await db.query('SELECT count(*)::int AS n FROM promises_faith_bookmarks WHERE owner_id=$1',[uid.member])).rows[0].n,0);
console.log('Real PGlite lifecycle, authorization isolation, draft/review/publish, feature/retire, legacy resource, replay, deletion verified.');
await db.close();
