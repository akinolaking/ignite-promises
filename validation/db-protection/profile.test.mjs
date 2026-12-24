import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {createJourney} from '../../server/modules/journey/index.mjs';
import {router} from '../../server/shared/http.mjs';
import {downloadJourney, saveMemberProfile, savePreferences} from '../../modules/journey/index.mjs';
const {PGlite}=createRequire(new URL('../native/package.json',import.meta.url))('@electric-sql/pglite');

test('new identity fields survive re-login and old settings writes, with owner-only reads and writes',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  // Upgrade a legacy row in place. Running the migration twice must be safe.
  await db.exec(`CREATE TABLE promises_profiles(owner_id text PRIMARY KEY,
    profile jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(profile)='object'));
    INSERT INTO promises_profiles VALUES('alice','{"name":"Alice","showScore":false,"goal":3}');`);
  for(const file of ['schema','schema','live','production']) {
    await db.exec(await readFile(new URL('../../db/'+file+'.sql',import.meta.url),'utf8'));
  }
  await db.exec('SET ROLE promises_runtime');
  const connect=({userId})=>(strings,...values)=>db.transaction(async tx=>{
    await tx.query("SELECT public.promises_set_context($1, '', '')",[userId]);
    const sql=strings.reduce((acc,part,i)=>acc+(i?'$'+i:'')+part,'');
    return (await tx.query(sql,values)).rows;
  });
  const app=router([createJourney({connect,hasDatabase:()=>true,
    authenticate:async headers=>({userId:headers.owner,adFree:false})}).routes]);
  const client=owner=>async(url,method='GET',body,expected=200)=>{
    let result,status;
    await app({url,method,body,headers:{'content-type':'application/json',owner}},{
      status(n){status=n;return this;},json(data){result=data;},setHeader(){}
    });
    assert.equal(status,expected);
    return result;
  };
  const alice=client('alice'),bob=client('bob');
  assert.deepEqual((await alice('/api/me')).profile,{name:'Alice',showScore:false,goal:3});
  assert.deepEqual((await bob('/api/me')).profile,{});
  const expected={name:'Ada',age:28,gender:'undisclosed',showScore:false,goal:3};
  assert.deepEqual(await saveMemberProfile({name:' Ada ',age:'28',gender:'undisclosed'},alice),expected);
  const his={name:'Ben',age:16,gender:'male'};
  await saveMemberProfile(his,bob);
  assert.deepEqual((await client('alice')('/api/me')).profile,expected);
  assert.deepEqual((await client('bob')('/api/me')).profile,his);
  await savePreferences({translation:'AMP'},alice);
  assert.deepEqual((await downloadJourney(alice)).profile,{...expected,translation:'AMP'});
  assert.deepEqual((await downloadJourney(bob)).profile,his);
  await alice('/api/me','PUT',{profile:{gender:'female'}});
  assert.equal((await alice('/api/me')).profile.gender,'female');
  await alice('/api/me','PUT',{profile:{owner_id:'bob',gender:'male'}},400);
  for(const profile of [{age:'24'},{age:18.5},{age:15},{age:0},{age:121},{age:null},{gender:null},{gender:'other'},{gender:true}]) {
    await alice('/api/me','PUT',{profile},400);
    // An accidental service-side bypass should still fail inside PostgreSQL.
    const sql=connect({userId:'alice'});
    await assert.rejects(sql`UPDATE promises_profiles SET profile=${JSON.stringify(profile)}::jsonb WHERE owner_id='alice'`,
      {code:'23514'});
  }
  const a=connect({userId:'alice'});
  assert.deepEqual(await a`SELECT profile FROM promises_profiles WHERE owner_id='bob'`,[]);
  assert.deepEqual(await a`UPDATE promises_profiles SET profile='{}' WHERE owner_id='bob' RETURNING profile`,[]);
  assert.deepEqual((await bob('/api/me')).profile,his);
  assert.deepEqual((await alice('/api/me')).profile,{...expected,gender:'female',translation:'AMP'});
});
