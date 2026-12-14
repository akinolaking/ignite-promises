import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {neon,neonConfig} from '@neondatabase/serverless';
import {scopedNeon} from '../../db/scoped-neon.mjs';
import {createIdentity} from '../../server/modules/identity/index.mjs';
import {createPartners} from '../../server/modules/partners/index.mjs';

const {PGlite}=createRequire(new URL('../native/package.json',import.meta.url))('@electric-sql/pglite');
const owner='user_testowner', friend='user_friend', other='user_other';
const request={action:'deleteRequest'};
const confirm=challenge=>({action:'deleteConfirm',challenge,confirmation:'DELETE'});
const env={VERCEL_ENV:'production',DATABASE_URL:'postgresql://promises_runtime@localhost.invalid/test'};

async function fixture(t){
  const db=new PGlite(),previous=neonConfig.fetchFunction;
  t.after(async()=>{neonConfig.fetchFunction=previous;await db.close()});
  // A non-superuser owns the schema so FORCE RLS applies inside the erasure functions too.
  await db.exec('CREATE ROLE migration_owner CREATEROLE NOLOGIN; ALTER SCHEMA public OWNER TO migration_owner; SET ROLE migration_owner;');
  for(const name of ['schema','live','production','journal','billing','live-audio','operations','partners','privacy','privacy'])
    await db.exec(await readFile(new URL('../../db/'+name+'.sql',import.meta.url),'utf8'));
  await db.exec('RESET ROLE');
  const parsers=Object.fromEntries([16,20,23,25,114,1184,3802].map(id=>[id,x=>x]));
  neonConfig.fetchFunction=async(_,{body})=>{
    const {queries}=JSON.parse(body);
    return Response.json(await db.transaction(async tx=>{
      await tx.exec('SET LOCAL ROLE promises_runtime');
      const results=[];
      for(const {query,params} of queries) results.push(await tx.query(query,params,{rowMode:'array',parsers}));
      return {results};
    }));
  };
  const raw=neon(env.DATABASE_URL),connect=ctx=>scopedNeon(raw,ctx,env);
  const state={firstFactorAge:1,factorAge:1,sessionId:'session-owner',available:false,removals:[]};
  const identity=createIdentity({
    billingEnabled:()=>false, publicKey:()=>null,
    verify:async ({authorization:userId})=>({
      ...state,userId,user:{twoFactorEnabled:true,publicMetadata:{adFree:userId!==other}},
      sessionActive:async()=>true,remove:async()=>{state.removals.push(userId);if(!state.available)throw Error('temporary outage');return true;}
    })
  },{env,connect});
  const partners=createPartners({authenticate:identity.authenticate,connect});
  const call=handler=>async (authorization,body,status=200)=>{
    let response;
    await handler({method:body?'POST':'GET',headers:{authorization,'content-type':'application/json'},body},
      {setHeader(){},status(n){this.code=n;return this},json(data){response={status:this.code,data}}});
    assert.equal(response.status,status,JSON.stringify(response));
    return response.data;
  };
  const one=async query=>(await db.query(query)).rows[0];
  return {db,state,connect,one,account:call(identity.routes.account),partner:call(partners.routes.partners)};
}

test('only a verified owner can erase, with blocked stale writes and safe recovery after a provider outage',async t=>{
  const {db,state,connect,account,one}=await fixture(t);
  await db.exec(`
    INSERT INTO promises_profiles(owner_id) VALUES('user_testowner'),('user_friend');
    INSERT INTO promises_entries(owner_id,day,mood_id,ref) VALUES('user_testowner',current_date,'sad','John 11:35');
    INSERT INTO promises_consents(owner_id,version) VALUES('user_testowner','test');
    INSERT INTO promises_consent_records(owner_id,version,training,terms,privacy) VALUES('user_testowner','test',false,true,true);
    INSERT INTO promises_live_sessions(code,owner_id,request_key,title) VALUES('SAMP11','user_testowner','synthetic','Sample');
    INSERT INTO promises_live_audio(code,listener_limit) VALUES('SAMP11',3);
    INSERT INTO promises_live_seats(code,token_hash) VALUES('SAMP11',repeat('a',64));
    INSERT INTO promises_cases(owner_id,request_id,kind,payload) VALUES('user_testowner',gen_random_uuid(),'report','{}');
    INSERT INTO promises_ops_audit(actor_id,role,event,subject) VALUES('user_testowner','reviewer','reports.read','user_testowner');
    INSERT INTO promises_partner_blocks(owner_id,blocked_id,label) VALUES('user_friend','user_testowner','Sample');
    INSERT INTO promises_test_checkouts(owner_id,attempt_id,provider) VALUES('user_testowner',gen_random_uuid(),'stripe');
  `);
  const restricted=connect({userId:owner});
  await assert.rejects(restricted`SELECT * FROM public.promises_erasure`.then(x=>x),/permission denied/);
  await account(owner,{...request,userId:friend},400);
  state.firstFactorAge=5;
  assert.equal((await account(owner,request,403)).code,'recent_login_required');
  state.firstFactorAge=1;
  state.factorAge=-1;
  await account(owner,request,403);
  state.factorAge=1;
  const {challenge}=await account(owner,request);
  assert.match(challenge,/^[a-f0-9]{64}$/);
  assert.notEqual((await one('SELECT proof FROM promises_erasure')).proof,challenge);
  await account(owner,{...confirm(challenge),confirmation:'delete'},400);
  await account(friend,confirm(challenge),409);
  state.sessionId='different';
  await account(owner,confirm(challenge),409);
  state.sessionId='session-owner';
  await db.exec("UPDATE promises_erasure SET expires_at=now()-interval '1 minute'");
  await account(owner,confirm(challenge),409);
  const again=await account(owner,request);
  await db.exec("INSERT INTO promises_paid_checkouts(owner_id,attempt_id,provider,state) VALUES('user_testowner',gen_random_uuid(),'stripe','open')");
  assert.equal((await account(owner,confirm(again.challenge),409)).code,'billing_unresolved');
  await db.exec(`
    UPDATE promises_paid_checkouts SET state='expired';
    INSERT INTO promises_paid_billing_events(provider,event_id,attempt_id,owner_id)
      SELECT provider,'synthetic',attempt_id,owner_id FROM promises_paid_checkouts;
    INSERT INTO promises_cases(owner_id,recipient,request_id,kind,payload)
      VALUES('user_friend','user_testowner',gen_random_uuid(),'care','{"message":"retain"}');
  `);
  assert.equal((await account(owner,confirm(again.challenge),409)).code,'handover_required');
  assert.equal((await one('SELECT count(*)::int AS n FROM promises_entries')).n,1);
  assert.deepEqual(state.removals,[]);
  await db.exec("UPDATE promises_cases SET status='closed' WHERE kind='care'");
  assert.deepEqual(await account(owner,confirm(again.challenge)),{deleted:false,identityPending:true});
  assert.deepEqual(state.removals,[owner]);
  for(const table of ['entries','consents','consent_records','live_sessions','live_audio','live_seats','test_checkouts','partner_blocks'])
    assert.equal((await one('SELECT count(*)::int AS n FROM promises_'+table)).n,0,table);
  assert.equal((await one('SELECT owner_id FROM promises_profiles')).owner_id,friend);
  assert.match((await one('SELECT actor_id FROM promises_ops_audit')).actor_id,/^retired:/);
  assert.match((await one('SELECT recipient FROM promises_cases')).recipient,/^retired:/);
  for(const table of ['paid_checkouts','paid_billing_events'])
    assert.match((await one('SELECT owner_id FROM promises_'+table)).owner_id,/^retired:/);
  await assert.rejects(restricted`INSERT INTO promises_profiles(owner_id) VALUES(${owner})`.then(x=>x),/Account unavailable/);
  await assert.rejects(restricted`INSERT INTO promises_paid_checkouts(owner_id,attempt_id,provider)
    VALUES(${owner},gen_random_uuid(),'stripe')`.then(x=>x),/Account unavailable/);
  await account(owner,confirm(again.challenge),409);
  const retry=await account(owner,request);
  assert.equal(retry.retry,true);
  state.available=true;
  assert.deepEqual(await account(owner,confirm(retry.challenge)),{deleted:true});
  assert.deepEqual(state.removals,[owner,owner]);
});

test('in-app notices require recipient acknowledgement, support revocation and block both directions',async t=>{
  const {partner}=await fixture(t);
  const invite=(from=owner)=>partner(from,{action:'invite',name:'Sample'});
  const accept=(token,by=friend,status=200)=>partner(by,{action:'accept',token,name:'Friend'},status);
  const {linkId:id,token}=await invite();
  await accept(token);
  await partner(owner,{action:'share',moodId:'worried',id});
  assert.equal((await partner(friend)).links[0].feeling,'Worried');
  await partner(owner,{action:'clear',id});
  assert.equal((await partner(friend)).links[0].feeling,null);
  await partner(owner,{action:'ghost',id});
  const notice=(await partner(friend)).links[0];
  assert.ok(notice.noticeId);
  const ack={action:'ack',id:notice.noticeId};
  await partner(other,ack,409);
  await partner(owner,ack,409);
  await partner(friend,ack);
  assert.ok((await partner(owner)).links[0].seenAt);
  await partner(owner,{action:'visible',id});
  await partner(owner,{action:'ghost',id});
  await partner(friend,ack,409);
  const reverse=await invite(friend);
  await accept(reverse.token,owner);
  await partner(other,{action:'block',id},409);
  await partner(friend,{action:'block',id});
  assert.deepEqual(await partner(owner),{links:[],blocks:[]});
  const blocked=await partner(friend);
  assert.equal(blocked.links.length,0);
  assert.equal(blocked.blocks.length,1);
  assert.ok(!JSON.stringify(blocked).includes(owner));
  const replacement=await invite();
  const fromFriend=await invite(friend);
  await accept(replacement.token,friend,409);
  await accept(fromFriend.token,owner,409);
  const unblock={action:'unblock',id:blocked.blocks[0].id};
  await partner(owner,unblock,409);
  await partner(friend,unblock);
  await accept(replacement.token);
  await partner(owner,{action:'share',moodId:'worried',id},400);
  const incoming=(await partner(friend)).links.find(row=>!row.owner);
  assert.equal(incoming.feeling,null);
  assert.equal(incoming.id,replacement.linkId);
  await partner(friend,{action:'stop',ownerId:incoming.id});
  const remaining=(await partner(friend)).links;
  assert.equal(remaining.length,1);
  assert.equal(remaining[0].linkId,fromFriend.linkId);
});
