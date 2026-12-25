import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { previewSQL } from '../../scripts/preview-db.mjs';
import { scopedNeon } from '../../db/scoped-neon.mjs';
import { neonConfig, neon } from '@neondatabase/serverless';
import { createApp } from '../../server/app.mjs';
const {PGlite}=createRequire(new URL('../native/package.json',import.meta.url))('@electric-sql/pglite');
test('isolated preview migrates twice and uses restricted scoping across contexts',async t=>{
 const db=new PGlite();
 const previous=neonConfig.fetchFunction;
 t.after(async()=>{neonConfig.fetchFunction=previous;await db.close()});
 const script=await previewSQL();
 assert.doesNotMatch(script,/public\.promises_/);
 await db.exec(script);
 await db.exec(script);
 const env={VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'feature/promises-edge-checkin',NEON_PROJECT_ID:'rough-queen-87958143',DATABASE_URL:'postgresql://owner@local.invalid/test'};
 const parsers=Object.fromEntries([16,20,23,25,114,1184,3802].map(id=>[id,x=>x]));
 neonConfig.fetchFunction=async(_,{body})=>{
  const {queries}=JSON.parse(body);
  return Response.json(await db.transaction(async tx=>{
    const results=[];
    for (const {query,params} of queries) results.push(await tx.query(query,params,{rowMode:'array',parsers}));
    return {results};
  }));
 };
 const raw=neon(env.DATABASE_URL);
 const connect=ctx=>scopedNeon(raw,ctx,env);
 const key='d'.repeat(64);
 const bucket=connect({userId:'rate:'+key});
 const debit=()=>bucket`SELECT public.promises_charge_request(${key},2) AS ok`;
 for(const expected of [true,true,false,false]) assert.equal((await debit())[0].ok,expected);
 assert.equal((await connect({userId:'user_owner'})`SELECT public.promises_charge_request(${key},2) AS ok`)[0].ok,false);
 await assert.rejects(async()=>await bucket`SELECT * FROM promises_throttle`);
 const app=createApp({env,connect,readProPolicy:async()=>true,hasDatabase:()=>true,clerk:{billingEnabled:()=>false,verify:async({authorization:id})=>({userId:id,user:{publicMetadata:{adFree:id==='user_owner'}}})}});
 const run=async(user,path,body)=>{
   const res={setHeader(){},status(n){this.code=n;return this},json(data){return {code:this.code,data}}};
   return app({method:body?'POST':'GET',headers:{authorization:user,'content-type':'application/json'},url:'/api/'+path,body},res);
 };
 const post=(uid,body)=>run(uid,'partners',body),owner='user_owner',friend='user_friend';
 assert.equal((await post(owner,{action:'invite',name:'Sample'})).code,403);
 for(const uid of [owner,friend]){
   const {data:{version}}=await run(uid,'operations');
   assert.ok(version);
   assert.equal((await run(uid,'operations',{action:'consent',version,accepted:true,training:false,privacy:true})).code,200);
 }
 // Invitations are available to free members. Only Ghost Mode is a paid action.
 assert.equal((await post(friend,{action:'ghost'})).code,403);
 const freeInvite=await post(friend,{action:'invite',name:'Test'});
 assert.equal(freeInvite.code,200);
 assert.equal((await post(friend,{action:'stop',id:freeInvite.data.linkId})).code,200);
 const {data:{token}}=await post(owner,{action:'invite',name:'Test'});
 assert.equal(token?.length,64);
 assert.equal((await post(friend,{action:'accept',name:'Test',token})).code,200);
 assert.equal((await post(friend,{action:'accept',name:'Test',token})).code,409);
 const link=(await post(friend)).data.links.find(x=>x.verificationCode),id=link.linkId;
 assert.equal((await post(owner,{action:'share',moodId:'worried'})).code,400);
 assert.equal((await post(owner,{action:'verify',code:link.verificationCode,id})).code,200);
 const feeling={moodId:'worried',id,scope:'once',confirmedAt:Date.now()};
 const ready=await post(owner,{action:'prepare',...feeling});
 assert.equal(ready.code,200);
 assert.equal((await post(owner,{action:'share',...feeling,token:ready.data.token})).code,200);
 assert.equal((await post(friend)).data.links.find(x=>x.linkId===id).feeling,'Worried');
 assert.equal((await post('user_other')).data.links.length,0);
 assert.equal((await post(owner,{action:'ghost'})).code,200);
 assert.equal((await post(friend)).data.links.find(x=>x.linkId===id).feeling,null);
 assert.equal((await post(friend)).data.links.find(x=>x.linkId===id).ghost,true);
 // Removing consent must hide the shared notice and block responses while
 // preserving every path that reduces exposure.
 const noticeId=(await post(friend)).data.links.find(x=>x.linkId===id).noticeId;
 await db.exec("DELETE FROM promises_edge.promises_consents WHERE owner_id='user_friend'");
 const redacted=(await post(friend)).data;
 const hidden=redacted.links.find(x=>x.linkId===id);
 assert.equal(redacted.consentRequired,true);
 assert.equal(hidden.linkId,id);
 for(const field of ['noticeId','ghost','verificationCode','callState','feeling','moment'])
   assert.equal(Object.hasOwn(hidden,field),false);
 assert.equal((await post(friend,{action:'ack',id:noticeId})).data.code,'consent_required');
 assert.equal((await post(friend,{action:'stop',ownerId:owner})).code,200);
 await db.exec("UPDATE promises_edge.promises_consents SET version='older' WHERE owner_id='user_owner'");
 assert.equal((await post(owner,{action:'invite',name:'New'})).data.code,'consent_required');
 assert.equal((await post(owner,{action:'quiet',moodId:'worried'})).code,400);
 assert.equal((await post(owner,{action:'quiet'})).code,200);
 assert.equal((await post(owner,{action:'return'})).data.code,'consent_required');
 assert.equal((await post('user_new',{action:'quiet'})).code,200);
 assert.equal((await post('user_new',{action:'accept',name:'Test',token})).data.code,'consent_required');
 assert.equal((await post(owner)).data.links.length,0);
 assert.equal((await db.query("SELECT to_regclass('public.promises_entries') AS id")).rows[0].id,null);
});

test('the exact Expo target reads current sandbox access only, with terms and account isolation', async t => {
  const db = new PGlite();
  const previous = neonConfig.fetchFunction;
  t.after(async () => { neonConfig.fetchFunction = previous; await db.close(); });
  await db.exec(await previewSQL());
  const env = {
    VERCEL_ENV:'production',
    VERCEL_PROJECT_ID:'prj_tmpdz7K6wMb7018FhHJ84eKOAO4b',
    VERCEL_PROJECT_PRODUCTION_URL:'ignite-promises-testing.vercel.app',
    NEON_PROJECT_ID:'rough-queen-87958143',
    CLERK_PUBLISHABLE_KEY:'pk_test_' + btoa('preview.clerk.accounts.dev$'),
    CLERK_SECRET_KEY:'sk_test_' + crypto.randomUUID(),
    DATABASE_URL:'postgresql://owner@local.invalid/test'
  };
  const parsers = Object.fromEntries([16,20,23,25,114,1184,3802].map(id => [id,x => x]));
  const statements = [];
  neonConfig.fetchFunction = async (_,{body}) => {
    const {queries} = JSON.parse(body);
    statements.push(...queries.map(x => x.query));
    return Response.json(await db.transaction(async tx => {
      const results = [];
      for (const {query,params} of queries) results.push(await tx.query(query,params,{rowMode:'array',parsers}));
      return {results};
    }));
  };
  const raw = neon(env.DATABASE_URL);
  const owner = 'user_webtest', stranger = 'user_other';
  const web = scopedNeon(raw,{userId:owner},{
    ...env, VERCEL_ENV:'preview', VERCEL_PROJECT_ID:'web',
    VERCEL_PROJECT_PRODUCTION_URL:'ignite-promises.vercel.app',
    VERCEL_GIT_COMMIT_REF:'feature/promises-edge-checkin'
  });
  await web`INSERT INTO promises_test_checkouts(owner_id,provider,attempt_id,state,paid_until,payment_id)
    VALUES(${owner},'stripe',gen_random_uuid(),'active',now()+interval '20 days','test_only')`;
  let providerCalls = 0;
  function requester(settings) {
    const app = createApp({
      env:settings, readProPolicy:async()=>true, connect:ctx => scopedNeon(raw,ctx,settings), hasDatabase:() => true,
      fetcher:async () => { providerCalls++; throw new Error('No gateway access'); },
      clerk:{
        billingEnabled:() => true,
        verify:async ({authorization:id}) => ({
          userId:id, user:{}, subscription:async () => {
            providerCalls++;
            return {status:'inactive',subscriptionItems:[]};
          }
        })
      }
    });
    return async (uid,path,body) => {
      const res = {setHeader(){},status(n){this.code=n; return this;},json(data){return {code:this.code,data};}};
      return app({method:body?'POST':'GET',headers:{authorization:uid,'content-type':'application/json'},
        url:'/api/'+path,body},res);
    };
  }
  const run = requester(env);
  assert.equal((await run(stranger,'me?access=1')).data.access,'included');
  await db.exec("UPDATE promises_edge.promises_controls SET enabled=true WHERE provider='pro'");
  statements.length = 0;
  assert.deepEqual(await run(owner,'me?access=1'), {
    code:200, data:{billingEnabled:false,access:'subscription',adFree:true,proEnabled:true}
  });
  assert.deepEqual(await run(owner,'billing'),{code:200,data:{plan:'pro',readOnly:true}});
  assert.deepEqual(await run(stranger,'billing'),{code:200,data:{plan:'free',readOnly:true}});
  assert.equal((await run(stranger,'me?access=1')).data.adFree,false);
  const checks = statements.filter(sql => sql.includes('promises_test_checkouts'));
  assert.equal(checks.length,4);
  assert.ok(checks.every(sql => /^SELECT EXISTS\(/.test(sql) && !sql.includes('customer_id')));
  const record = {moodId:'worried',day:new Date().toISOString().slice(0,10),ref:'Psalm 46:1',reflection:'a'.repeat(250)};
  assert.equal((await run(owner,'entries',record)).data.code,'consent_required');
  for (const uid of [owner,stranger]) {
    const {data:{version}} = await run(uid,'operations');
    assert.equal((await run(uid,'operations',{action:'consent',accepted:true,training:false,privacy:true,version})).code,200);
  }
  assert.equal((await run(owner,'entries',record)).code,200);
  assert.equal((await run(stranger,'entries',record)).code,400);
  assert.equal((await run(owner,'billing',{provider:'stripe'})).code,405);
  assert.equal((await run(owner,'billing',{action:'manage'})).code,405);
  assert.equal((await run(owner,'stripeWebhook',{})).code,404);
  assert.equal((await run(owner,'paystackWebhook',{})).code,404);
  assert.equal((await run(owner,'billing?owner='+stranger)).code,400);
  const accidental = requester({...env,STRIPE_SECRET_KEY:'sk_test_'+crypto.randomUUID()});
  assert.equal((await accidental(owner,'billing',{provider:'stripe'})).code,405);
  assert.equal(providerCalls,0);
  for (const override of [
    {VERCEL_ENV:'preview'}, {VERCEL_PROJECT_ID:'another-project'},
    {VERCEL_PROJECT_PRODUCTION_URL:'another-project.vercel.app'},
    {NEON_PROJECT_ID:'other'}, {NEON_PROJECT_ID:undefined},
    {CLERK_PUBLISHABLE_KEY:'pk_live_example'}, {CLERK_SECRET_KEY:'sk_live_fixture'},
    {APP_ORIGIN:'https://mypromises.xyz'},
    {VERCEL_PROJECT_ID:'real-production',VERCEL_PROJECT_PRODUCTION_URL:'mypromises.xyz',APP_ORIGIN:'https://mypromises.xyz'}
  ]) {
    statements.length = 0;
    const other = requester({...env,...override});
    const denied=await other(owner,'me?access=1');
    if(denied.code===503)assert.equal(denied.data.adFree,undefined);
    else {assert.equal(denied.code,200);assert.equal(denied.data.adFree,false);}
    assert.ok(!statements.some(query => query.includes('promises_test_checkouts')));
  }
  await web`UPDATE promises_test_checkouts SET paid_until=now() - interval '1 day' WHERE owner_id=${owner}`;
  assert.equal((await run(owner,'me?access=1')).data.adFree,false);
  await web`UPDATE promises_test_checkouts SET state='revoked',paid_until=now()+interval '1 day' WHERE owner_id=${owner}`;
  assert.equal((await run(owner,'me?access=1')).data.adFree,false);
});
