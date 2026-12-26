import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createJourney} from '../../server/modules/journey/index.mjs';
import {privacyRepository} from '../../server/modules/identity/repository.mjs';
import {identityRoutes} from '../../server/modules/identity/routes.mjs';
import {identityService} from '../../server/modules/identity/service.mjs';
import {setClerkFirstName,setClerkCountry,directoryMember} from '../../server/modules/identity/providers/clerk.mjs';
import {createNotifications} from '../../server/modules/notifications/index.mjs';
import {router} from '../../server/shared/http.mjs';
import {saveMemberProfile,memberDetails} from '../../modules/journey/index.mjs';
import {countries,validCountry} from '../../modules/journey/countries.mjs';
const {PGlite}=createRequire(new URL('../native/package.json',import.meta.url))('@electric-sql/pglite');

async function fixture(t){
  const db=new PGlite(); t.after(()=>db.close());
  for(const file of ['schema','live','production','journal','billing','live-audio','operations','partners','transport','today','staff-mfa','notifications','privacy','notifications','privacy']){
    await db.exec(await readFile(new URL('../../db/'+file+'.sql',import.meta.url),'utf8'));
  }
  const connect=({userId})=>{
    const operations=new WeakMap();
    const execute=queries=>db.transaction(async tx=>{
      await tx.exec('SET LOCAL ROLE promises_runtime');
      await tx.query("SELECT public.promises_set_context($1, '', '')",[userId]);
      const results=[];
      for(const query of queries) {
        const {sql,values}=operations.get(query);
        results.push((await tx.query(sql,values)).rows);
      }
      return results;
    });
    const tag=(strings,...values)=>{
      const sql=strings.reduce((acc,part,i)=>acc+(i?'$'+i:'')+part,'');
      const operation={then(resolve,reject){return execute([operation]).then(([result])=>result).then(resolve,reject);}};
      operations.set(operation,{sql,values});
      return operation;
    };
    tag.transaction=execute;
    return tag;
  };
  const people=new Map(['alice','bob','admin','user_Erase','user_Other'].map(id=>[id,{id,firstName:id==='bob'?'Existing':null,lastName:'',privateMetadata:{retained:true},createdAt:1}]));
  let fail=false; const updates=[];
  const clerk={users:{
    async updateUser(id,p){if(fail)throw Error('fake provider outage');updates.push({id,...p});const u=people.get(id);Object.assign(u,p);return u;},
    async updateUserMetadata(id,p){if(fail)throw Error('fake provider outage');updates.push({id,metadata:p.privateMetadata});const u=people.get(id);u.privateMetadata={...u.privateMetadata,...p.privateMetadata};return u;}
  }};
  const identity=identityService({billingEnabled:()=>false,verify:async h=>{
    const user=people.get(h.authorization);
    if(!user)throw Object.assign(new Error('unknown fixture'),{status:401});
    return {userId:user.id,user,sessionId:'session_fixture',firstFactorAge:0,sessionActive:async()=>true,factorAge:0,remove:async()=>people.delete(user.id),
      setFirstName:name=>setClerkFirstName(clerk,user,name),
      setCountry:country=>setClerkCountry(clerk,user,country),
      memberPage:async(_,__,country)=>({total:people.size,users:[...people.values()].map(v=>directoryMember(v,country))})};
  }},{env:{PROMISES_SUPER_ADMINS:'admin',PROMISES_PROFILE_COUNTRY_V2:'true',PROMISES_PROFILE_NAME_SYNC_V2:'true'},privacy:{...privacyRepository(connect),staffAudit:async()=>{}},validCountry});
  function make(enabled){
    return router([createJourney({connect,hasDatabase:()=>true,authenticate:identity.authenticate,
      ...(enabled?{syncFirstName:identity.syncFirstName,syncCountry:identity.syncCountry}:{})}).routes,
      createNotifications({connect,authenticate:identity.authenticate,enabled}).routes,identityRoutes(identity)],{env:{}});
  }
  function client(owner,enabled=true){
    const run=make(enabled);
    return async (url,method='GET',body,expected=200)=>{
      let result,status;
      await run({url,method,body,headers:{authorization:owner,'content-type':'application/json'}},
        {status(n){status=n;return this;},json(data){result=data;},setHeader(){}});
      assert.equal(status,expected,JSON.stringify(result));
      return result;
    };
  }
  return {db,connect,people,updates,identity,client,fail:value=>{fail=value;}};
}

test('explicit first-name and optional country sync to only the authenticated owner; legacy blank repair, outage retry, directory permissions',async t=>{
  const {db,connect,people,updates,identity,client,fail}=await fixture(t);
  const oldAlice=client('alice',false),alice=client('alice'),bob=client('bob');
  await saveMemberProfile({name:'Old name',age:29,gender:'undisclosed'},oldAlice);
  assert.equal(people.get('alice').firstName,null);
  const legacy=(await identity.members({authorization:'admin'},new URLSearchParams())).users.find(row=>row.id==='alice');
  assert.equal(legacy.name,'Old name');assert.equal(legacy.nameSource,'profile');
  assert.ok(!Object.hasOwn(legacy,'needsProfileName'));
  assert.deepEqual(await connect({userId:'bob'})`SELECT * FROM public.promises_staff_profile_names('["alice"]'::jsonb)`,[]);
  await oldAlice('/v1/me','PUT',{profile:{country:'GB'}},400);
  await oldAlice('/v1/me','PUT',{repairName:true},400);
  await alice('/v1/me','PUT',{repairName:true});
  assert.equal(people.get('alice').firstName,'Old name');
  await bob('/v1/me','PUT',{profile:{name:'Bob',age:36,gender:'male',country:'NG'}});
  assert.equal(people.get('bob').firstName,'Bob');
  // Explicitly repair only a blank provider name. The stored profile must
  // never overwrite a nonblank Clerk name in the legacy repair flow.
  await client('bob',false)('/v1/me','PUT',{profile:{name:'Legacy draft'}});
  await bob('/v1/me','PUT',{repairName:true});
  assert.equal(people.get('bob').firstName,'Bob');
  assert.equal((await bob('/v1/me')).profile.name,'Legacy draft');
  await alice('/v1/me','PUT',{profile:{name:'Ari',country:'GB',age:30,gender:'female'}});
  assert.equal((await alice('/v1/me')).profile.country,'GB');
  assert.equal((await alice('/v1/me')).profileCountry,true);
  assert.equal((await oldAlice('/v1/me')).profileCountry,undefined);
  await oldAlice('/v1/me','PUT',{profile:{goal:6}});
  assert.equal((await oldAlice('/v1/me')).profile.country,'GB');
  assert.deepEqual(people.get('alice').privateMetadata,{retained:true,promisesCountry:'GB'});
  assert.equal(people.get('alice').firstName,'Ari');
  const directory=await identity.members({authorization:'admin'},new URLSearchParams());
  assert.deepEqual(directory.users.filter(u=>['alice','bob'].includes(u.id)).map(u=>[u.id,u.name,u.country]),
    [['alice','Ari','GB'],['bob','Bob','NG']]);
  assert.ok(directory.users.every(u=>!Object.hasOwn(u,'privateMetadata')));
  await assert.rejects(identity.members({authorization:'alice'},new URLSearchParams()),{status:403});
  assert.equal(directoryMember(people.get('alice'),false).country,undefined);
  await alice('/v1/me','PUT',{profile:{country:'UK'}},400);
  await alice('/v1/me','PUT',{profile:{country:'gb'}},400);
  await alice('/v1/me','PUT',{profile:{country:'ZZ'}},400);
  await alice('/v1/me','PUT',{profile:{owner_id:'bob',country:'GB'}},400);
  await alice('/v1/me','PUT',{profile:{name:'Override'},repairName:true},400);
  await assert.rejects(db.query("UPDATE promises_profiles SET profile=jsonb_set(profile,'{country}','\"ZZ\"') WHERE owner_id='alice'"));
  await alice('/v1/me','PUT',{profile:{country:null}});
  assert.equal((await alice('/v1/me')).profile.country,null);
  assert.equal(people.get('alice').privateMetadata.promisesCountry,null);
  assert.equal(people.get('bob').privateMetadata.promisesCountry,'NG');
  fail(true);
  await alice('/v1/me','PUT',{profile:{name:'Arielle'}},503);
  assert.equal(people.get('alice').firstName,'Ari');
  await alice('/v1/me','PUT',{profile:{goal:6}}); // unrelated settings remain writable
  fail(false);
  await alice('/v1/me','PUT',{profile:{name:'Arielle'}});
  assert.equal(people.get('alice').firstName,'Arielle');
  assert.equal((await alice('/v1/me')).profile.goal,6);
  assert.ok(updates.every(x=>x.id==='alice'||x.id==='bob'));
  assert.equal(Object.keys(countries).length,249);
  assert.equal(memberDetails({name:'Ari',age:30,gender:'undisclosed',country:'GB'}).profile.country,'GB');
  assert.equal(memberDetails({name:'Ari',age:30,gender:'undisclosed',country:'ZZ'}).field,'country');
});

test('notification reads derive from real account-owned source rows; pagination, mark read/all/unread, isolation, profile erasure cascade',async t=>{
  const {db,client,connect}=await fixture(t);
  const alice=client('alice'),bob=client('bob');
  await client('alice',false)('/v1/notifications','GET',undefined,404);
  await alice('/v1/me','PUT',{profile:{name:'Alice'}});
  await bob('/v1/me','PUT',{profile:{name:'Bob'}});
  assert.deepEqual(await alice('/v1/notifications'),{items:[],unread:0,next:null});
  await alice('/v1/entries','POST',{moodId:'worried',day:new Date().toISOString().slice(0,10),ref:'Psalm 46:1'});
  await bob('/v1/entries','POST',{moodId:'worried',day:new Date().toISOString().slice(0,10),ref:'Psalm 46:1'});
  await db.exec(`
    INSERT INTO promises_entries(owner_id,day,mood_id,ref,reflection,created_at)
      SELECT 'alice',current_date-(i::integer),'worried','Psalm 46:1','private content',now()-(i||' days')::interval FROM generate_series(1,25) AS i;
    INSERT INTO promises_cases(owner_id,request_id,kind,recipient,payload,reply,status)
      VALUES('alice',gen_random_uuid(),'care','minister','{}','private response','responded');
  `);
  const first=await alice('/v1/notifications');
  assert.equal(first.unread,27);assert.equal(first.items.length,25);assert.equal(first.items[0].kind,'care');
  assert.equal(first.items[0].destination,'requests');
  assert.ok(!JSON.stringify(first).includes('private content')&&!JSON.stringify(first).includes('private response'));
  const page=await alice('/v1/notifications?before='+first.next);
  assert.equal(page.items.length,2);assert.equal(page.next,null);
  const seen=first.items[0].id,bobId=(await bob('/v1/notifications')).items[0].id;
  assert.notEqual(seen,bobId);
  assert.equal((await alice('/v1/notifications','POST',{action:'read',id:seen})).unread,26);
  assert.equal((await alice('/v1/notifications')).items[0].read,true);
  await bob('/v1/notifications','POST',{action:'read',id:seen},404);
  await alice('/v1/notifications','POST',{action:'read',id:bobId},404);
  assert.equal((await bob('/v1/notifications')).unread,1);
  assert.equal((await alice('/v1/notifications','POST',{action:'unread',id:seen})).unread,27);
  assert.equal((await alice('/v1/notifications','POST',{action:'readAll'})).unread,0);
  assert.equal((await alice('/v1/notifications')).unread,0);
  assert.equal((await bob('/v1/notifications')).unread,1);
  assert.deepEqual(await connect({userId:'bob'})`SELECT event_id FROM public.promises_notification_reads WHERE owner_id='alice'`,[]);
  await assert.rejects(async()=>await connect({userId:'bob'})`INSERT INTO public.promises_notification_reads(owner_id,event_id) VALUES('alice',${seen})`);
  await alice('/v1/notifications?before='+bobId,'GET',undefined,409);
  await alice('/v1/notifications','POST',{action:'readAll',id:seen},400);
  // A real verified active prayer-partner link exposes only a generic
  // activity notice to the intended participants, and never the feeling.
  await db.exec(`INSERT INTO promises_partners(owner_id,display_name,partner_id,partner_name,expires_at,
    verified_at,feeling,shared_at,shared_until,moment,prayed,asked,call_state)
    VALUES('alice','Private Alice','bob','Private Bob',now()+interval '24 hours',now(),'private feeling',now(),now()+interval '24 hours',gen_random_uuid(),true,true,'requested');
    UPDATE promises_partners SET verified_at=now(),verification_code=NULL WHERE owner_id='alice';`);
  const shared=(await bob('/v1/notifications')).items.find(x=>x.kind==='partnerShare');
  assert.equal(shared.destination,'partners');
  const updates=await alice('/v1/notifications');
  assert.equal(updates.unread,3);
  assert.deepEqual(new Set(updates.items.filter(x=>x.kind.startsWith('partner')).map(x=>x.kind)),
    new Set(['partnerCheck','partnerCall','partnerPrayer']));
  assert.ok(!JSON.stringify(updates).includes('private feeling')&&!JSON.stringify(updates).includes('Private Bob'));
  await db.exec("UPDATE promises_partners SET shared_until=now()-interval '1 second' WHERE owner_id='alice'");
  assert.ok(!(await alice('/v1/notifications')).items.some(x=>x.kind.startsWith('partner')));
  assert.ok(!(await bob('/v1/notifications')).items.some(x=>x.kind.startsWith('partner')));
  await db.exec("DELETE FROM promises_profiles WHERE owner_id='alice'");
  assert.equal((await db.query("SELECT count(*)::int AS count FROM promises_profiles WHERE owner_id='alice'")).rows[0].count,0);
  assert.equal((await db.query("SELECT count(*)::int AS count FROM promises_notification_reads WHERE owner_id='alice'")).rows[0].count,0);
});

test('real erasure action clears country and notification receipts before deleting the scoped Clerk identity; other owner stays intact',async t=>{
  const {db,people,client,connect}=await fixture(t);
  const owner=client('user_Erase'),other=client('user_Other');
  await owner('/v1/me','PUT',{profile:{name:'Test Owner',country:'GB'}});
  await other('/v1/me','PUT',{profile:{name:'Other Test',country:'NG'}});
  const day=new Date().toISOString().slice(0,10);
  await owner('/v1/entries','POST',{moodId:'worried',day,ref:'Psalm 46:1'});
  await other('/v1/entries','POST',{moodId:'worried',day,ref:'Psalm 46:1'});
  await owner('/v1/notifications','POST',{action:'readAll'});
  await other('/v1/notifications','POST',{action:'readAll'});
  assert.equal(people.get('user_Erase').privateMetadata.promisesCountry,'GB');
  assert.deepEqual(await connect({userId:'user_Other'})`SELECT profile FROM promises_profiles WHERE owner_id='user_Erase'`,[]);
  const pending=await owner('/v1/account','POST',{action:'deleteRequest'});
  assert.equal(typeof pending.challenge,'string');
  await other('/v1/account','POST',{action:'deleteConfirm',confirmation:'DELETE',challenge:pending.challenge},409);
  assert.deepEqual(await owner('/v1/account','POST',{action:'deleteConfirm',confirmation:'DELETE',challenge:pending.challenge}),{deleted:true});
  assert.ok(!people.has('user_Erase'));
  assert.equal((await db.query("SELECT count(*)::int AS count FROM promises_profiles WHERE owner_id='user_Erase'")).rows[0].count,0);
  assert.equal((await db.query("SELECT count(*)::int AS count FROM promises_notification_reads WHERE owner_id='user_Erase'")).rows[0].count,0);
  assert.equal((await other('/v1/me')).profile.country,'NG');
  assert.equal((await other('/v1/notifications')).items.length,1);
  assert.equal((await other('/v1/notifications')).unread,0);
});
