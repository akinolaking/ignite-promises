import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {build23SQL,digest,ownershipGuard,migrate,readback} from '../../scripts/production-build23-migrate.mjs';
import {readback as build22Readback} from '../../scripts/production-elevation-migrate.mjs';
const {PGlite}=createRequire(new URL('../native/package.json',import.meta.url))('@electric-sql/pglite');
const base='8898420069fb5f4327a248a9661885559a39335d';
const files=['schema','live','production','journal','billing','live-audio','operations','partners','transport','today','staff-mfa','notifications','privacy'];
const environment={
 PROMISES_PRODUCTION_VERCEL_PROJECT_ID:'prj_6qKsWAFTiH3G1nUNEvK6qfQudtTk',
 PROMISES_PRODUCTION_NEON_PROJECT_ID:'fixture-prod-12345',PROMISES_PRODUCTION_NEON_BRANCH_ID:'br-fixture',
 PROMISES_PRODUCTION_NEON_ENDPOINT_ID:'ep-fixture',PROMISES_PRODUCTION_RUNTIME_ENDPOINT_ID:'ep-fixture',
 PROMISES_PRODUCTION_OWNER_URL:'postgresql://neondb_owner@ep-fixture.neon.tech/neondb?sslmode=require',NEON_API_KEY:'fixture'
};
const fetcher=async url=>Response.json(url.endsWith('/endpoints/ep-fixture')?{endpoint:{id:'ep-fixture',branch_id:'br-fixture',host:'ep-fixture.neon.tech',type:'read_write'}}:url.endsWith('/branches/br-fixture')?{branch:{id:'br-fixture'}}:{project:{id:'fixture-prod-12345'}});
test('review-only plan, separate exact Build23 approval and project binding; fail-closed rollback',async()=>{
 const sql=await build23SQL(),hash=digest(sql);let commands=[];
 const connect=async()=>({query:async q=>{commands.push(q);return {rows:[{ready:q!==readback,locked:true}]}},end:async()=>{}});
 assert.deepEqual(await migrate({mode:'plan',env:{},connect}),{migrationDigest:hash});assert.equal(commands.length,0);
 await assert.rejects(migrate({env:{...environment,PROMISES_PRODUCTION_MIGRATION_APPROVAL:hash},mode:'apply',fetcher,connect}),/approval/);
 await assert.rejects(migrate({env:{...environment,PROMISES_PRODUCTION_BUILD23_MIGRATION_APPROVAL:hash,PROMISES_PRODUCTION_NEON_PROJECT_ID:'rough-queen-87958143'},mode:'apply',fetcher,connect}),/metadata/);
 assert.equal(commands.length,0);
 assert.equal((await migrate({env:environment,mode:'check',fetcher,connect})).migrationInstalled,false);
 assert.ok(!commands.some(q=>q.includes('BEGIN')));
 commands=[];
 await assert.rejects(migrate({env:{...environment,PROMISES_PRODUCTION_BUILD23_MIGRATION_APPROVAL:hash},mode:'apply',fetcher,connect}),/canceled/);
 assert.ok(commands.includes('ROLLBACK'));assert.ok(!commands.includes('COMMIT'));
});
test('real exact Build22 upgrade: rollback, twice apply, preserve profiles, private journal, Today snapshot/delivery, legacy content and telemetry',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE ROLE neondb_owner CREATEROLE; GRANT CREATE ON SCHEMA public TO neondb_owner; SET ROLE neondb_owner');
 for(const n of files)await db.exec(execFileSync('git',['show',base+':db/'+n+'.sql'],{encoding:'utf8'}));
 const ready=async q=>(await db.query(q)).rows[0].ready;
 assert.equal(await ready(build22Readback),true);
 await db.exec(`
 INSERT INTO promises_profiles(owner_id,profile) VALUES('user_fixture','{"name":"Unchanged"}'),('user_other','{"name":"Other"}');
 INSERT INTO promises_entries(owner_id,day,mood_id,ref,reflection) VALUES('user_fixture',CURRENT_DATE,'worried','Psalm 46:1','kept');
 INSERT INTO promises_today_contributors(id,name,ministry,active) VALUES('00000000-0000-0000-0000-000000000001','Fixture','Fixture',true);
 INSERT INTO promises_today_series(id,contributor_id,title,status,start_date,is_default) VALUES('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','Fixture','published','2026-12-18',true);
 INSERT INTO promises_today_days(id,series_id,position,content) VALUES('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002',0,'{"excerpt":"Original excerpt"}');
 INSERT INTO promises_today_deliveries(owner_id,day,card_id) VALUES('user_fixture','2026-12-18','00000000-0000-0000-0000-000000000003');
 INSERT INTO promises_today_saves(owner_id,card_id,snapshot) VALUES('user_fixture','00000000-0000-0000-0000-000000000003','{"excerpt":"Original snapshot"}');
 INSERT INTO promises_resources(id,author_id,title,content,status,reviewed_by,reviewed_at,reviewed_rights,checked_readability) VALUES('00000000-0000-0000-0000-000000000004','user_minister','Original','Original content','published','user_staff',now(),true,true);
 INSERT INTO promises_requests(id,route,method,status,elapsed_ms) VALUES('00000000-0000-0000-0000-000000000005','spiritualState','GET',200,10);
 `);
 const snapshot=async()=> (await db.query(`SELECT
 (SELECT jsonb_agg(to_jsonb(p)) FROM promises_profiles p) profiles,
 (SELECT jsonb_agg(to_jsonb(e)) FROM promises_entries e) entries,
 (SELECT jsonb_agg(to_jsonb(d)) FROM promises_today_days d) days,
 (SELECT jsonb_agg(to_jsonb(d)) FROM promises_today_deliveries d) deliveries,
 (SELECT jsonb_agg(to_jsonb(s)) FROM promises_today_saves s) saves,
 (SELECT jsonb_agg(to_jsonb(r)-'faith'-'contributor_id'-'editorial'-'feature_slot'-'feature_until') FROM promises_resources r) resources,
 (SELECT jsonb_agg(to_jsonb(r)) FROM promises_requests r) requests`)).rows;
 const baseline=await snapshot(),sql=await build23SQL();
 await db.exec('BEGIN;'+sql+'ROLLBACK;');
 assert.equal((await db.query("SELECT to_regclass('public.promises_feedback') IS NULL AS absent")).rows[0].absent,true);
 for(let i=0;i<2;i++){
  await db.exec('BEGIN;'+sql+'COMMIT;');
  assert.equal(await ready(readback),true);assert.equal(await ready(build22Readback),true);
  assert.deepEqual(await snapshot(),baseline);
 }
 await db.exec(`
 INSERT INTO promises_board_requests(id,owner_id,intention,category) VALUES('00000000-0000-0000-0000-000000000006','user_fixture','Private fixture','general'),('00000000-0000-0000-0000-000000000007','user_other','Other fixture','general');
 INSERT INTO promises_board_audit(action,target,actor_hash) VALUES('fixture','00000000-0000-0000-0000-000000000006',sha256(convert_to('user_fixture','UTF8'))),('fixture','00000000-0000-0000-0000-000000000007',sha256(convert_to('user_other','UTF8')));
 INSERT INTO promises_faith_bookmarks(owner_id,resource_id) VALUES('user_fixture','00000000-0000-0000-0000-000000000004');
 INSERT INTO promises_feedback(owner_id,request_key,category,message) VALUES('user_fixture','request-0001','general','Private fixture');
 INSERT INTO promises_today_votes(owner_id,card_id,direction) VALUES('user_fixture','00000000-0000-0000-0000-000000000003','up');
 SET app.user_id='user_fixture';
 `);
 const proof='c'.repeat(64);
 assert.equal((await db.query('SELECT public.promises_erase_request($1) AS state',[proof])).rows[0].state,'issued');
 assert.equal((await db.query('SELECT public.promises_erase_confirm($1) AS state',[proof])).rows[0].state,'erased');
 assert.deepEqual((await db.query('SELECT owner_id FROM promises_board_requests')).rows,[{owner_id:'user_other'}]);
 assert.equal((await db.query('SELECT count(*)::int n FROM promises_board_audit')).rows[0].n,1);
 for(const table of ['promises_feedback','promises_faith_bookmarks','promises_today_votes'])assert.equal((await db.query('SELECT count(*)::int n FROM '+table)).rows[0].n,0);
 await assert.rejects(db.query("INSERT INTO promises_profiles(owner_id,profile) VALUES('user_fixture','{}')"),/Account unavailable/);
 await db.exec('ALTER TABLE promises_feedback DISABLE ROW LEVEL SECURITY');
 assert.equal(await ready(ownershipGuard),false);assert.equal(await ready(readback),false);
 await db.exec('ALTER TABLE promises_feedback ENABLE ROW LEVEL SECURITY; GRANT SELECT ON promises_board_requests TO promises_runtime');
 assert.equal(await ready(readback),false);
 await db.exec('REVOKE SELECT ON promises_board_requests FROM promises_runtime; GRANT SELECT (owner_id) ON promises_board_requests TO promises_runtime');
 assert.equal(await ready(readback),false);
 await db.exec('REVOKE SELECT (owner_id) ON promises_board_requests FROM promises_runtime; GRANT EXECUTE ON FUNCTION public.promises_prayer_board(text,uuid,jsonb) TO PUBLIC');
 assert.equal(await ready(readback),false);
 await db.exec('REVOKE EXECUTE ON FUNCTION public.promises_prayer_board(text,uuid,jsonb) FROM PUBLIC; RESET ROLE; SET ROLE promises_runtime');
 assert.equal(await ready(ownershipGuard),false);
 assert.deepEqual((await db.query('SELECT reflection FROM promises_entries')).rows,[]);
 await assert.rejects(db.query('SELECT * FROM promises_board_requests'),/permission denied/);
 await assert.rejects(db.query('SELECT * FROM promises_today_revisions'),/permission denied/);
 await assert.rejects(db.query('SELECT * FROM promises_erasure'),/permission denied/);
});
