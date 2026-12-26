import test from 'node:test';
import assert from 'node:assert/strict';
import {clerkDevHost,staffQAEligible,signInClerkEmailCode,checkBuild23HostedStaff} from './scripts/build23-hosted-staff.mjs';
const id='user_QAtest',marker='00000000-0000-4000-8000-000000000001',email='b23-admin-'+marker+'+clerk_test@example.com';
const key='pk_test_'+Buffer.from('example-fixture.clerk.accounts.dev$').toString('base64');
const env={VERCEL_ENV:'production',VERCEL_PROJECT_ID:'prj_tmpdz7K6wMb7018FhHJ84eKOAO4b',VERCEL_PROJECT_PRODUCTION_URL:'ignite-promises-testing.vercel.app',
 VERCEL_GIT_COMMIT_REF:'feature/promises-build23-20261226',NEON_PROJECT_ID:'rough-queen-87958143',PROMISES_BUILD23_STAGE:'true',PROMISES_BUILD23_STAFF_QA:'true',
 PROMISES_BUILD23_STAFF_QA_MODE:'setup',CLERK_SECRET_KEY:'sk_test_fixture',CLERK_PUBLISHABLE_KEY:key,DATABASE_URL:'postgresql://fixture@ep-test.neon.tech/test'};
const run={...env,PROMISES_BUILD23_STAFF_QA_MODE:'run',PROMISES_SUPER_ADMINS:id,PROMISES_STAFF_ADMIN_EMAILS:JSON.stringify({[id]:email}),PROMISES_STAFF_EMAIL_SIGNIN:'true',PROMISES_ASSIGNED_STAFF_EMAIL_SIGNIN:'true',
 ...Object.fromEntries(['PROMISES_FEEDBACK_V1','PROMISES_TODAY_V2','PROMISES_PRAYER_BOARD_V3','PROMISES_DECISION_V3','PROMISES_FAITH_V3','PROMISES_MINISTRY_APPLICATION_V3'].map(k=>[k,'true']))};
const user={id,emailAddresses:[{id:'idn_fixture',emailAddress:email,verification:{status:'verified'}}],primaryEmailAddressId:'idn_fixture',privateMetadata:{promisesBuild23StaffFixture:'admin:'+marker},twoFactorEnabled:false};
test('staff harness only arms exact test project and single synthetic pinned administrator',async()=>{
 assert.equal(clerkDevHost(key),'https://example-fixture.clerk.accounts.dev');
 for(const input of ['pk_live_'+Buffer.from('clerk.mypromises.xyz$').toString('base64'),'pk_test_'+Buffer.from('evil.example.com$').toString('base64'),'','pk_test_x'])assert.equal(clerkDevHost(input),null);
 assert.equal(staffQAEligible(env),true);assert.equal(staffQAEligible(run),true);
 for(const patch of [{VERCEL_ENV:'preview'},{VERCEL_PROJECT_ID:'prj_prod'},{VERCEL_GIT_COMMIT_REF:'main'},{NEON_PROJECT_ID:'prod'},{CLERK_SECRET_KEY:'sk_live_real'},{PROMISES_BUILD23_STAFF_QA:'false'},{PROMISES_SUPER_ADMINS:id+','+'user_other'},{PROMISES_STAFF_ADMIN_EMAILS:JSON.stringify({[id]:'real@example.com'})},{PROMISES_STAFF_EMAIL_SIGNIN:'false'}])assert.equal(staffQAEligible({...run,...patch}),false);
 let called=false;
 assert.deepEqual(await checkBuild23HostedStaff({...run,VERCEL_PROJECT_ID:'prod'},{makeDependencies:async()=>{called=true}}),{status:'not-armed',passed:0,failed:0,blocked:0});assert.equal(called,false);
});
function authFixture({strategy='email_code',factor=0}={}){
 const session={id:'sess_fixture',userId:id,clientId:'client_fixture',status:'active',createdAt:Date.now()-1000};
 const client={id:session.clientId,lastActiveSessionId:session.id,lastAuthenticationStrategy:strategy,sessionIds:[session.id],sessions:[session]};
 const clerk={testingTokens:{createTestingToken:async()=>({token:'temporary-test-token'})},sessions:{getSession:async()=>session,getToken:async()=>({jwt:'x.'+Buffer.from(JSON.stringify({sub:id,sid:session.id,fva:[factor,-1]})).toString('base64url')+'.y'})},clients:{getClient:async()=>client}};
 const called=[];
 const fetcher=async(url,options)=>{
  assert.equal(url.origin,clerkDevHost(key));assert.equal(url.searchParams.get('__clerk_testing_token'),'temporary-test-token');
  called.push(url.pathname);
  if(url.pathname==='/v1/dev_browser')return Response.json({id:'synthetic-dev-browser'});
  assert.equal(url.searchParams.get('__clerk_db_jwt'),'synthetic-dev-browser');
  if(url.pathname==='/v1/client')return Response.json({response:{id:'client_init'}},{headers:{'set-cookie':'__client=synthetic-cookie; Secure; HttpOnly'}});
  assert.equal(options.headers.cookie,'__client=synthetic-cookie');
  if(url.pathname==='/v1/client/sign_ins'){assert.equal(options.body.get('identifier'),email);return Response.json({response:{id:'sia_fixture',supported_first_factors:[{strategy:'email_code',email_address_id:'idn_fixture'}]}})}
  if(url.pathname.endsWith('/prepare_first_factor')){assert.equal(options.body.get('strategy'),'email_code');assert.equal(options.body.get('email_address_id'),'idn_fixture');return Response.json({response:{id:'sia_fixture'}})}
  if(url.pathname.endsWith('/attempt_first_factor')){assert.equal(options.body.get('code'),'424242');return Response.json({response:{status:'complete',created_session_id:session.id}})}
  if(url.pathname.endsWith('/touch')){assert.equal(options.body.get('intent'),'select_session');return Response.json({response:{id:session.id}})}
  if(url.pathname.endsWith('/tokens'))return Response.json({jwt:'x.'+Buffer.from(JSON.stringify({sub:id,sid:session.id,fva:[factor,-1],exp:Math.floor(Date.now()/1000)+60})).toString('base64url')+'.y'});
  assert.fail(url.pathname);
 };
 return {clerk,fetcher,called,session};
}
test('test email flow calls actual FAPI sequence contract and insists on verified client strategy/FVA',async()=>{
 const f=authFixture();
 assert.deepEqual(await signInClerkEmailCode({env,clerk:f.clerk,user,email,fetcher:f.fetcher}),f.session);
 assert.deepEqual(f.called,['/v1/dev_browser','/v1/client','/v1/client/sign_ins','/v1/client/sign_ins/sia_fixture/prepare_first_factor','/v1/client/sign_ins/sia_fixture/attempt_first_factor','/v1/client/sessions/sess_fixture/touch','/v1/client/sessions/sess_fixture/tokens']);
 const wrong=authFixture({strategy:'ticket'});await assert.rejects(signInClerkEmailCode({env,clerk:wrong.clerk,user,email,fetcher:wrong.fetcher}),/assertion failed/);
 const stale=authFixture({factor:-1});await assert.rejects(signInClerkEmailCode({env,clerk:stale.clerk,user,email,fetcher:stale.fetcher}),/assertion failed/);
 await assert.rejects(signInClerkEmailCode({env:{...env,CLERK_PUBLISHABLE_KEY:'pk_live_notallowed'},clerk:f.clerk,user,email,fetcher:f.fetcher}),/assertion failed/);
});


test('synthetic QA aliases stay inside the email local-part length limit',()=>{for(const role of ['admin','contributor','minister','warrior','requester','reader'])assert.ok(('b23-'+role+'-'+marker+'+clerk_test').length<=64);});
