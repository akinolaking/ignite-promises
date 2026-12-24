import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { productionSQL } from '../../scripts/production-sql.mjs';
const {PGlite}=createRequire(new URL('../native/package.json',import.meta.url))('@electric-sql/pglite');
test('guarded production migration upgrades an existing member journal twice, keeping row policies',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  await db.exec("CREATE ROLE neondb_owner CREATEROLE; GRANT CREATE ON SCHEMA public TO neondb_owner; SET ROLE neondb_owner");
  for(const name of ['schema','live','production'])await db.exec(await readFile('db/'+name+'.sql','utf8'));
  await db.exec("INSERT INTO promises_entries(owner_id,day,mood_id,ref,reflection) VALUES ('synthetic',CURRENT_DATE,'worried','Psalm 46:1','kept')");
  const script=(await productionSQL()).replace("current_database()<>'neondb'","false");
  for(let i=0;i<2;i++)await db.exec(script);
  assert.deepEqual((await db.query("SELECT reflection,context FROM promises_entries")).rows,[{reflection:'kept',context:null}]);
  await db.exec('RESET ROLE;SET ROLE promises_runtime');
  assert.deepEqual((await db.query("SELECT reflection FROM promises_entries")).rows,[]);
});
test('payment summary requires admin context and reveals no raw checkouts',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  await db.exec("CREATE ROLE neondb_owner CREATEROLE; GRANT CREATE ON SCHEMA public TO neondb_owner; SET ROLE neondb_owner");
  for(const name of ['schema','live','production'])await db.exec(await readFile('db/'+name+'.sql','utf8'));
  const script=(await productionSQL()).replace("current_database()<>'neondb'","false");
  await db.exec(script);
  await db.exec("RESET ROLE; INSERT INTO promises_paid_checkouts(owner_id,attempt_id,provider,state) VALUES ('user_synthetic',gen_random_uuid(),'stripe','open');SET ROLE promises_runtime;SELECT set_config('app.user_id','user_administrator',false)");
  for(const role of ['member','reviewer','technical','safeguarding','minister','admin']){
    await db.query("SELECT set_config('app.ops_role',$1,false)",[role]);
    assert.deepEqual((await db.query('SELECT * FROM promises_ops_billing')).rows,
      role==='admin'?[{provider:'stripe',status:'open',count:1}]:[]);
    assert.deepEqual((await db.query('SELECT * FROM promises_paid_checkouts')).rows,[]);
  }
});
