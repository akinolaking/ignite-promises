import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {bindOwner,elevationSQL,digest,migrate,readback} from '../../scripts/production-elevation-migrate.mjs';
const {PGlite}=createRequire(new URL('../native/package.json',import.meta.url))('@electric-sql/pglite');
const environment={
 PROMISES_PRODUCTION_VERCEL_PROJECT_ID:'prj_6qKsWAFTiH3G1nUNEvK6qfQudtTk',
 PROMISES_PRODUCTION_NEON_PROJECT_ID:'fixture-prod-12345',PROMISES_PRODUCTION_NEON_BRANCH_ID:'br-fixture',
 PROMISES_PRODUCTION_NEON_ENDPOINT_ID:'ep-fixture',PROMISES_PRODUCTION_RUNTIME_ENDPOINT_ID:'ep-fixture',
 PROMISES_PRODUCTION_OWNER_URL:'postgresql://neondb_owner@ep-fixture.neon.tech/neondb?sslmode=require',NEON_API_KEY:'fixture'
};
const fetcher=async url=>Response.json(url.endsWith('/endpoints/ep-fixture')?{endpoint:{id:'ep-fixture',branch_id:'br-fixture',host:'ep-fixture.neon.tech',type:'read_write'}}:url.endsWith('/branches/br-fixture')?{branch:{id:'br-fixture'}}:{project:{id:'fixture-prod-12345'}});
test('explicit project, branch, endpoint, host, role and credential isolation required, no mutation on check',async()=>{
 await bindOwner(environment,fetcher);
 for(const overrides of [{PROMISES_PRODUCTION_NEON_PROJECT_ID:'rough-queen-87958143'},{PROMISES_PRODUCTION_OWNER_URL:'postgresql://promises_runtime@ep-fixture.neon.tech/neondb?sslmode=require'},{PROMISES_PRODUCTION_RUNTIME_ENDPOINT_ID:'ep-other'},{PROMISES_PRODUCTION_VERCEL_PROJECT_ID:'prj_tmpdz7K6wMb7018FhHJ84eKOAO4b'},{PROMISES_PRODUCTION_NEON_BRANCH_ID:'br-other'},{PROMISES_PRODUCTION_OWNER_URL:'postgresql://neondb_owner@ep-fixture-pooler.neon.tech/neondb?sslmode=require'}])
  await assert.rejects(bindOwner({...environment,...overrides},fetcher));
 const commands=[];const connect=async()=>({query:async sql=>{commands.push(sql);return {rows:[{ready:false}]}},end:async()=>{}});
 await assert.rejects(migrate({env:environment,mode:'apply',fetcher,connect}),/approval/);
 assert.equal(commands.length,0);
 await assert.rejects(migrate({env:environment,mode:'check',fetcher,connect}),/preflight/);
 assert.equal(commands.length,1);
});
test('exact delta upgrades existing Build 21 schema twice with row security and preserved records',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE ROLE neondb_owner CREATEROLE; GRANT CREATE ON SCHEMA public TO neondb_owner; SET ROLE neondb_owner');
 const base='a9a36f0075fd7b2b2af1bffffbe243adb1448e82';
 for(const n of ['schema','live','production','journal','billing','live-audio','operations','partners','transport','today','staff-mfa','privacy'])
  await db.exec(execFileSync('git',['show',base+':db/'+n+'.sql'],{encoding:'utf8'}));
 await db.exec("INSERT INTO promises_profiles(owner_id,profile) VALUES('user_fixture','{\"name\":\"Unchanged\"}'); INSERT INTO promises_entries(owner_id,day,mood_id,ref,reflection) VALUES('user_fixture',CURRENT_DATE,'worried','Psalm 46:1','kept')");
 const sql=await elevationSQL();
 await db.exec('BEGIN;'+sql+'ROLLBACK;');
 assert.equal((await db.query("SELECT to_regclass('public.promises_notification_reads') IS NULL AS absent")).rows[0].absent,true);
 for(let i=0;i<2;i++){await db.exec('BEGIN;'+sql+'COMMIT;');assert.equal((await db.query(readback)).rows[0].ready,true);}
 assert.deepEqual((await db.query("SELECT profile FROM promises_profiles WHERE owner_id='user_fixture'")).rows,[{profile:{name:'Unchanged'}}]);
 assert.deepEqual((await db.query("SELECT reflection FROM promises_entries WHERE owner_id='user_fixture'")).rows,[{reflection:'kept'}]);
 await db.exec('RESET ROLE; SET ROLE promises_runtime');
 assert.deepEqual((await db.query('SELECT reflection FROM promises_entries')).rows,[]);
});
test('apply rolls back before commit when readback fails and requires exact digest',async()=>{
 const sql=await elevationSQL();const commands=[];
 const connect=async()=>({query:async q=>{commands.push(q);return {rows:[{ready:q!==readback,locked:true}]}},end:async()=>{}});
 await assert.rejects(migrate({env:{...environment,PROMISES_PRODUCTION_MIGRATION_APPROVAL:digest(sql)},mode:'apply',fetcher,connect}),/canceled/);
 assert.ok(commands.includes('ROLLBACK'));assert.ok(!commands.includes('COMMIT'));
});
