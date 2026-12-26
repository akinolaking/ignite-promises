import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {ownerTransaction} from '../../scripts/build23-owner-sql.mjs';
import {revisionRows} from '../../scripts/today-reflection-revisions.mjs';
import {checkDay} from '../../server/modules/today/service.mjs';
import {readback as schemaReadback} from '../../scripts/production-build23-migrate.mjs';
const {PGlite}=createRequire(new URL('../native/package.json',import.meta.url))('@electric-sql/pglite');
const base='8898420069fb5f4327a248a9661885559a39335d';
const source=name=>execFileSync('git',['show',base+':'+name],{encoding:'utf8'});
const files=['schema','live','production','journal','billing','live-audio','operations','partners','transport','today','staff-mfa','notifications','privacy'];

test('combined owner transaction upgrades exact Build22 with all 84 original cards, rolls back on divergence, and reapplies without changing saved content',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 // Test only substitutes the fixture database name. Both SQL owner and
 // session must actually be the migration account, not a privileged SET ROLE.
 await db.exec('CREATE ROLE neondb_owner LOGIN CREATEROLE; GRANT CREATE ON SCHEMA public TO neondb_owner; SET SESSION AUTHORIZATION neondb_owner');
 for(const name of files)await db.exec(source('db/'+name+'.sql'));
 const originalCalendar=JSON.parse(source('content/today/calendar.json'));
 const originals=[],ids=new Map();
 for(const week of originalCalendar){
  const w=JSON.parse(source('content/today/'+week.file));
  assert.equal(w.title,week.title);
  if(!ids.has(week.contributor)){
   const {rows:[record]}=await db.query('INSERT INTO public.promises_today_contributors(name,ministry,active) VALUES($1,$2,true) RETURNING id',[week.contributor,'Fixture']);
   ids.set(week.contributor,record.id);
  }
  const {rows:[series]}=await db.query("INSERT INTO public.promises_today_series(contributor_id,title,status,start_date,is_default) VALUES($1,$2,'published',$3,true) RETURNING id",[ids.get(week.contributor),week.title,week.proposedFriday]);
  for(const [position,day] of w.days.entries()){
   const content=checkDay(day);
   const {rows:[card]}=await db.query('INSERT INTO public.promises_today_days(series_id,position,content) VALUES($1,$2,$3) RETURNING id',[series.id,position,JSON.stringify(content)]);
   originals.push({id:card.id,content,start:week.proposedFriday,position});
  }
 }
 assert.equal(originals.length,84);const revisions=await revisionRows();
 for(const [i,record] of originals.entries()){
  assert.deepEqual(record.content,revisions[i].original);
  assert.equal(record.start,revisions[i].start);assert.equal(record.position,revisions[i].position);
 }
 const first=originals[0];
 await db.query('INSERT INTO public.promises_today_deliveries(owner_id,day,card_id) VALUES($1,$2,$3)',['user_Fixture',first.start,first.id]);
 await db.query('INSERT INTO public.promises_today_saves(owner_id,card_id,snapshot) VALUES($1,$2,$3)',['user_Fixture',first.id,JSON.stringify(first.content)]);
 await db.exec("INSERT INTO promises_profiles(owner_id,profile) VALUES('user_Fixture','{\"name\":\"Fixture\"}'); INSERT INTO promises_entries(owner_id,day,mood_id,ref,reflection) VALUES('user_Fixture',CURRENT_DATE,'worried','Psalm 46:1','original reflection')");
 const exactSQL=await ownerTransaction();
 const {rows:[identity]}=await db.query('SELECT current_user AS owner,session_user AS session,current_database() AS db');
 assert.equal(identity.owner,'neondb_owner');assert.equal(identity.session,'neondb_owner');
 assert.match(identity.db,/^[a-z0-9_]+$/);
 assert.equal(exactSQL.split("current_database()='neondb'").length,2);
 const fixtureSQL=exactSQL.replace("current_database()='neondb'","current_database()='"+identity.db+"'");
 const absent=async()=> (await db.query("SELECT to_regclass('public.promises_feedback') IS NULL AND to_regclass('public.promises_today_revisions') IS NULL AND (SELECT count(*) FROM public.promises_today_days WHERE content ? 'reflection')=0 AS intact")).rows[0].intact;
 // Deliberately different role and database must fail without touching existing rows.
 await assert.rejects(db.exec(exactSQL.replace("current_database()='neondb'","current_database()='not_fixture'")),/guard failed/);await db.exec('ROLLBACK');
 assert.equal(await absent(),true);
 await db.exec('RESET SESSION AUTHORIZATION; SET SESSION AUTHORIZATION promises_runtime');
 await assert.rejects(db.exec(fixtureSQL));await db.exec('ROLLBACK; RESET SESSION AUTHORIZATION; SET SESSION AUTHORIZATION neondb_owner');assert.equal(await absent(),true);
 // One mismatched original aborts the *whole* schema + data transaction.
 await db.query("UPDATE public.promises_today_days SET content=content||jsonb_build_object('title','altered fixture') WHERE id=$1",[first.id]);
 await assert.rejects(db.exec(fixtureSQL),/Today calendar differs/);await db.exec('ROLLBACK');
 assert.equal(await absent(),true);
 assert.equal((await db.query('SELECT content FROM public.promises_today_days WHERE id=$1',[first.id])).rows[0].content.title,'altered fixture');
 await db.query('UPDATE public.promises_today_days SET content=$1 WHERE id=$2',[JSON.stringify(first.content),first.id]);
 for(let i=0;i<2;i++){
  const results=await db.exec(fixtureSQL);
  assert.deepEqual(results.at(-1).rows,[{build23_ready:true}]);
  assert.equal((await db.query(schemaReadback)).rows[0].ready,true);
  assert.equal((await db.query('SELECT count(*)::int n FROM public.promises_today_revisions')).rows[0].n,84);
  const current=(await db.query('SELECT id,content FROM public.promises_today_days')).rows;
  assert.equal(current.length,84);
  for(const [j,original] of originals.entries())assert.deepEqual(current.find(c=>c.id===original.id).content,{...original.content,reflection:revisions[j].reflection});
  assert.deepEqual((await db.query('SELECT card_id,snapshot FROM public.promises_today_saves')).rows,[{card_id:first.id,snapshot:first.content}]);
  assert.equal((await db.query('SELECT card_id FROM public.promises_today_deliveries')).rows[0].card_id,first.id);
  assert.equal((await db.query('SELECT reflection FROM public.promises_entries')).rows[0].reflection,'original reflection');
 }
 const archived=(await db.query('SELECT card_id,previous_content,reflection FROM public.promises_today_revisions')).rows;
 for(const [i,original] of originals.entries())assert.deepEqual(archived.find(a=>a.card_id===original.id),{card_id:original.id,previous_content:original.content,reflection:revisions[i].reflection});
});
