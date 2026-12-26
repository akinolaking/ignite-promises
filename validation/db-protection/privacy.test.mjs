import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {neon,neonConfig} from '@neondatabase/serverless';
import {scopedNeon} from '../../db/scoped-neon.mjs';
import {createIdentity} from '../../server/modules/identity/index.mjs';
import {createJourney} from '../../server/modules/journey/index.mjs';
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
  for(const name of ['schema','live','production','journal','billing','live-audio','operations','partners','transport','today','staff-mfa','privacy','privacy'])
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
      ...state,userId,user:{twoFactorEnabled:true,publicMetadata:{adFree:userId!==other},privateMetadata:{selfPaused:state.paused===userId}},
      setPaused:async pause=>{if(state.clerkDown) throw Error('temporary outage');state.paused=pause?userId:null;},
      sessionActive:async()=>true,remove:async()=>{state.removals.push(userId);if(!state.available)throw Error('temporary outage');return true;}
    })
  },{env,connect});
  const partners=createPartners({authenticate:identity.authenticate,connect,env:{...env,PROMISES_PRAYER_JOURNEY_V2:'true'}});
  const spiritual=createJourney({connect,hasDatabase:()=>true,authenticate:identity.authenticate,env:{...env,PROMISES_SPIRITUAL_SYNC_V2:'true'}});
  const spiritualOff=createJourney({connect,hasDatabase:()=>true,authenticate:identity.authenticate,env});
  const call=handler=>async (authorization,body,status=200,method=body?'POST':'GET')=>{
    let response;
    await handler({method,headers:{authorization,'content-type':'application/json'},body},
      {setHeader(){},status(n){this.code=n;return this},json(data){response={status:this.code,data}}});
    assert.equal(response.status,status,JSON.stringify(response));
    return response.data;
  };
  const one=async query=>(await db.query(query)).rows[0];
  return {db,state,connect,one,account:call(identity.routes.account),partner:call(partners.routes.partners),prayerShare:call(partners.routes.prayerShares),spiritual:call(spiritual.spiritual.spiritualState),spiritualOff:call(spiritualOff.spiritual.spiritualState)};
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
  const code=(await partner(friend)).links[0].verificationCode;
  await partner(owner,{action:'verify',id,code});
  const feeling={moodId:'worried',id,scope:'once',confirmedAt:Date.now()};
  const ready=await partner(owner,{action:'prepare',...feeling});
  await partner(owner,{action:'share',...feeling,token:ready.token});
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

async function connected(partner) {
  const {linkId:id,token}=await partner(owner,{action:'invite',name:'Owner'});
  await partner(friend,{action:'accept',name:'Friend',token});
  const code=(await partner(friend)).links[0].verificationCode;
  await partner(owner,{action:'verify',id,code});
  return id;
}
async function authorised(partner,id,scope='once',time=Date.now()) {
  const choice={id,moodId:'worried',scope,confirmedAt:time};
  const {token}=await partner(owner,{action:'prepare',...choice});
  return {action:'share',...choice,token};
}

test('a forwarded link cannot share until the owner verifies the claimant, and declining consumes the invite',async t=>{
  const {partner,db,connect}=await fixture(t);
  const invite=()=>partner(owner,{action:'invite',name:'Owner'});
  const accept=(token,by=friend,status=200)=>partner(by,{action:'accept',name:'Friend',token},status);
  const declined=await invite();
  await partner(friend,{action:'decline',token:declined.token});
  await accept(declined.token,friend,409);
  const expired=await invite();
  await db.exec("UPDATE promises_partners SET expires_at=now()-interval '1 minute'");
  await accept(expired.token,friend,409);
  await partner(owner,{action:'stop',id:expired.linkId});
  const {linkId:id,token}=await invite();
  await accept(token,other);
  await accept(token,friend,409);
  const mine=(await partner(owner)).links[0],stranger=(await partner(other)).links[0];
  assert.equal(mine.verificationCode,null);
  assert.ok(mine.unverified);
  assert.match(stranger.verificationCode,/^[0-9a-f]{8}$/);
  assert.equal(stranger.feeling,null);
  assert.deepEqual((await partner(friend)).links,[]);
  const restricted=connect({userId:owner});
  await assert.rejects(restricted`SELECT verification_code FROM promises_partners`.then(x=>x),/permission denied/);
  await assert.rejects(restricted`UPDATE promises_partners SET feeling='Hidden'`.then(x=>x),/permission denied/);
  const wrong=stranger.verificationCode==='ffffffff'?'aaaaaaaa':'ffffffff';
  await partner(owner,{action:'verify',id,code:wrong},409);
  await partner(owner,{action:'prepare',id,moodId:'sad',scope:'once',confirmedAt:Date.now()},409);
  await partner(owner,{action:'ghost',id},400);
  await partner(owner,{action:'stop',id});
  assert.equal((await partner(other)).links.length,0);
  await accept(token,other,409);
  const valid=await invite();
  await accept(valid.token);
  const code=(await partner(friend)).links[0].verificationCode;
  await db.exec("UPDATE promises_partners SET expires_at=now()-interval '1 minute'");
  await partner(owner,{action:'verify',id:valid.linkId,code},409);
  assert.equal((await partner(friend)).links[0].verificationCode,null);
});

test('sharing approval is single-use, bound to one feeling and scope, revocable and time limited',async t=>{
  const {partner,db}=await fixture(t);
  const id=await connected(partner),time=Date.now()+10000;
  const prepare={action:'prepare',id,moodId:'sad',scope:'once',confirmedAt:time};
  await partner(owner,{...prepare,confirmedAt:Date.now()-1000000},409);
  await partner(owner,{...prepare,confirmedAt:Date.now()-5000},409);
  await partner(owner,{...prepare,confirmedAt:time+900000},409);
  await partner(owner,{...prepare,plaintext:'Private journal'},400);
  await partner(owner,{...prepare,scope:'continue'},409);
  await partner(owner,{...prepare,scope:'forever'},400);
  await partner(friend,prepare,409);
  const expired=await authorised(partner,id,'once',time);
  await db.exec("UPDATE promises_partners SET prepared_until=now()-interval '1 minute'");
  await partner(owner,expired,409);
  const share=await authorised(partner,id,'week',time+1);
  await partner(owner,{...share,moodId:'sad'},409);
  await partner(owner,{...share,scope:'once'},409);
  await partner(owner,{...share,confirmedAt:time+2},409);
  await partner(owner,share);
  await partner(owner,share,409);
  const link=(await partner(friend)).links[0];
  assert.equal(link.feeling,'Worried');
  assert.equal(link.weekUntil,null);
  assert.ok((await partner(owner)).links[0].weekUntil);
  assert.ok(!JSON.stringify(link).includes('user_'));
  assert.ok(!JSON.stringify(link).includes(share.token));
  const next=await authorised(partner,id,'continue',time+2);
  await partner(owner,{action:'revoke',id});
  await partner(owner,next,409);
  assert.equal((await partner(friend)).links[0].feeling,null);
  assert.equal((await partner(owner)).links[0].weekUntil,null);
  const restart=await authorised(partner,id,'week',time+3);
  await partner(owner,restart);
  const last=await authorised(partner,id,'continue',time+4);
  await db.exec("UPDATE promises_partners SET week_until=now()-interval '1 second',shared_until=now()-interval '1 second'");
  await partner(owner,last,409);
  assert.equal((await partner(friend)).links[0].feeling,null);
  assert.equal((await partner(owner)).links[0].weekUntil,null);
});

test('only the active recipient can respond, and a ghost notice, replacement or block invalidates reply authority',async t=>{
  const {partner}=await fixture(t);
  const id=await connected(partner),time=Date.now()+10000;
  await partner(owner,await authorised(partner,id,'once',time));
  const {moment}=(await partner(friend)).links[0];
  const act=(action,extra={})=>({action,id,moment,...extra});
  await partner(other,act('check'),409);
  await partner(owner,act('pray'),409);
  await partner(friend,act('pray'));
  await partner(friend,act('pray'),409);
  await partner(friend,act('check'));
  await partner(friend,act('call',{phone:'not allowed'}),400);
  await partner(friend,act('call'));
  await partner(friend,act('acceptCall'),409);
  await partner(owner,act('reschedule',{at:Date.now()+3600000}));
  await partner(friend,act('acceptCall'));
  const view=(await partner(owner)).links[0];
  assert.equal(view.prayed,true);assert.equal(view.asked,true);
  assert.equal(view.callState,'agreed');assert.ok(view.callAt);
  await partner(owner,await authorised(partner,id,'once',time+1));
  await partner(friend,act('pray'),409);
  const newer=(await partner(friend)).links[0];
  assert.equal(newer.callState,null);
  assert.equal(newer.prayed,false);
  await partner(friend,act('call',{moment:newer.moment}));
  await partner(owner,act('declineCall',{moment:newer.moment}));
  assert.equal((await partner(friend)).links[0].callState,'declined');
  await partner(owner,{action:'ghost',id});
  await partner(friend,act('check',{moment:newer.moment}),409);
  await partner(owner,{action:'visible',id});
  await partner(owner,{action:'prepare',id,moodId:'sad',scope:'once',confirmedAt:time+1},409);
  assert.equal((await partner(friend)).links[0].feeling,null);
  await partner(owner,await authorised(partner,id,'once',time+2));
  const pending={id,action:'call',moment:(await partner(friend)).links[0].moment};
  await partner(friend,pending);
  await partner(owner,{action:'block',id});
  await partner(friend,pending,409);
  assert.deepEqual((await partner(friend)).links,[]);
});

test('silent exit works regardless of plan, ends both directions and never replays prior sharing',async t=>{
  const {partner,db}=await fixture(t);
  const id=await connected(partner);
  await partner(owner,await authorised(partner,id));
  const reverse=await partner(friend,{action:'invite',name:'Other'});
  await partner(owner,{action:'accept',name:'Owner',token:reverse.token});
  await partner(friend,{action:'quiet'});
  assert.deepEqual((await partner(owner)).links,[]);
  assert.equal((await partner(friend)).quiet,true);
  await partner(friend,{action:'invite',name:'Test'},409);
  const invitation=await partner(owner,{action:'invite',name:'Test'});
  await partner(friend,{action:'accept',name:'Test',token:invitation.token},409);
  await partner(friend,{action:'return'});
  assert.deepEqual(await partner(friend),{links:[],blocks:[]});
  assert.equal((await db.query('SELECT count(*)::integer AS n FROM promises_partners WHERE feeling IS NOT NULL')).rows[0].n,0);
  await partner(other,{action:'quiet'});
  assert.equal((await partner(other)).quiet,true);
});

test('pausing drops the shared status without deleting the journal, and resume needs recent login',async t=>{
  const {partner,account,state,db,one}=await fixture(t);
  const id=await connected(partner);
  await partner(owner,await authorised(partner,id));
  await db.exec("INSERT INTO promises_entries(owner_id,day,mood_id,ref) VALUES('user_testowner',current_date,'sad','John 11:35')");
  assert.deepEqual(await account(owner,{action:'pause'}),{paused:true});
  await partner(owner,null,403);
  assert.deepEqual((await partner(friend)).links,[]);
  state.firstFactorAge=42;
  await account(owner,{action:'resume'},403);
  state.firstFactorAge=0;
  assert.deepEqual(await account(owner,{action:'resume'}),{paused:false});
  assert.equal((await partner(owner)).quiet,true);
  assert.equal((await one('SELECT count(*)::integer AS n FROM promises_entries')).n,1);
  await partner(owner,{action:'return'});
  await connected(partner);
  state.clerkDown=true;
  await account(owner,{action:'pause'},503);
  assert.equal((await partner(owner)).quiet,true);
  assert.deepEqual((await partner(friend)).links,[]);
});

test('reapplying the partner migration preserves earlier connections but never approves pending claims',async t=>{
  const {db,partner}=await fixture(t);
  const {token}=await partner(owner,{action:'invite',name:'Owner'});
  await partner(friend,{action:'accept',token,name:'Claimant'});
  const code=(await partner(friend)).links[0].verificationCode;
  // Emulate an earlier accepted link lacking the fields added by this release.
  await db.exec(`INSERT INTO promises_partners(owner_id,display_name,partner_id,partner_name,expires_at,feeling,shared_at)
     VALUES('user_old','Old','user_earlier','Earlier',now(),'Worried',now()-interval '20 minutes');
     UPDATE promises_partners SET verification_code=NULL WHERE owner_id='user_old'`);
  await db.exec('SET ROLE migration_owner');
  for(const module of ['partners','privacy','partners','privacy'])
    await db.exec(await readFile(new URL('../../db/'+module+'.sql',import.meta.url),'utf8'));
  await db.exec('RESET ROLE');
  const prior=(await partner('user_old')).links[0];
  assert.equal(prior.unverified,false);
  assert.equal(prior.feeling,'Worried');
  assert.equal((await partner(owner)).links[0].unverified,true);
  assert.equal((await partner(friend)).links[0].verificationCode,code);
});

test('prayer sharing is per verified link, explicit, time-limited and revocable without revealing private requests',async t=>{
  const {partner,prayerShare,db,connect}=await fixture(t);
  const {linkId:link,token}=await partner(owner,{action:'invite',name:'Owner'});
  const shared={action:'share',link,requestKey:'local-prayer-1',text:'Pray for peace',confirmed:true};
  await partner(friend,{action:'accept',name:'Friend',token});
  await prayerShare(owner,shared,409);
  const code=(await partner(friend)).links[0].verificationCode;
  await partner(owner,{action:'verify',id:link,code});
  await prayerShare(owner,{...shared,confirmed:false},400);
  await prayerShare(owner,{...shared,privateNote:'never share'},400);
  await prayerShare(other,shared,409);
  const result=await prayerShare(owner,shared);
  assert.equal(result.shared,true);
  assert.equal((await prayerShare(owner)).shares[0].requestKey,'local-prayer-1');
  const received=(await prayerShare(friend)).shares[0];
  assert.equal(received.text,'Pray for peace');
  assert.equal(received.mine,false);
  assert.equal(received.requestKey,null);
  assert.ok(!JSON.stringify(received).includes(owner));
  assert.deepEqual((await prayerShare(other)).shares,[]);
  await prayerShare(other,{action:'revoke',id:result.id});
  assert.equal((await prayerShare(friend)).shares.length,1);
  await assert.rejects(connect({userId:other})`SELECT * FROM public.promises_prayer_shares`.then(x=>x),/permission denied/);
  await prayerShare(owner,{action:'revoke',id:result.id});
  assert.deepEqual((await prayerShare(friend)).shares,[]);
  await prayerShare(friend,{...shared,requestKey:'friend-prayer-1'});
  assert.equal((await prayerShare(owner)).shares[0].mine,false);
  await db.exec("UPDATE promises_prayer_shares SET expires_at=clock_timestamp()-interval '1 minute'");
  assert.deepEqual((await prayerShare(owner)).shares,[]);
  await prayerShare(owner,shared);
  await partner(owner,{action:'ghost',id:link});
  assert.deepEqual((await prayerShare(friend)).shares,[]);
  await partner(owner,{action:'visible',id:link});
  assert.deepEqual((await prayerShare(friend)).shares,[]);
  await prayerShare(owner,shared);
  await partner(friend,{action:'block',id:link});
  assert.deepEqual((await prayerShare(owner)).shares,[]);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM public.promises_prayer_shares')).rows[0].n,0);
});

test('opt-in private spiritual backup: RLS, revisions, revocation tombstone and complete account erasure',async t=>{
  const {db,state,connect,account,spiritual,spiritualOff}=await fixture(t);
  const data={prayers:[{id:'test-prayer',title:'Synthetic prayer',body:'Synthetic private note',created:'2026-12-26',updated:'2026-12-26',
    answered:null,testimony:'',updates:[]}],plans:[],activity:[],insights:false};
  assert.deepEqual(await spiritual(owner),{data:null,revision:'new'});
  assert.deepEqual(await spiritual(friend),{data:null,revision:'new'});
  await spiritualOff(owner,null,404);
  await spiritualOff(owner,{expectedRevision:'new',data},404);
  await spiritual(owner,{expectedRevision:'new',data:{...data,focus:['quiet']}},400);
  await spiritual(owner,{expectedRevision:'new',data:{...data,prayers:[{...data.prayers[0],ownerId:friend}]}},400);
  const saved=await spiritual(owner,{expectedRevision:'new',data});
  assert.match(saved.revision,/^[a-f0-9-]{36}$/);
  assert.deepEqual(saved.data,data);
  assert.deepEqual((await spiritual(friend)).data,null);
  assert.deepEqual((await spiritual(owner)).data,data);
  assert.deepEqual(await spiritual(owner,{expectedRevision:'new',data}),saved,'identical retry must be idempotent');
  const changed={...data,insights:true};
  const updated=await spiritual(owner,{expectedRevision:saved.revision,data:changed});
  assert.notEqual(updated.revision,saved.revision);
  await spiritual(owner,{expectedRevision:saved.revision,data},409);
  const otherRead=await connect({userId:friend})`SELECT owner_id,payload FROM public.promises_spiritual_state`;
  assert.deepEqual(otherRead,[]);
  await assert.rejects(connect({userId:friend})`INSERT INTO public.promises_spiritual_state(owner_id,payload) VALUES(${owner},'{}')`.then(x=>x),/row-level security/);
  const revoked=await spiritualOff(owner,null,200,'DELETE');
  assert.equal(revoked.data,null);assert.notEqual(revoked.revision,updated.revision);
  await spiritual(owner,{expectedRevision:updated.revision,data},409);
  await spiritual(owner,{expectedRevision:revoked.revision,data});
  state.available=true;
  const {challenge}=await account(owner,request);
  assert.equal((await account(owner,confirm(challenge))).deleted,true);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM public.promises_spiritual_state')).rows[0].n,0);
});
