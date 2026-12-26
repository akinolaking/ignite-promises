import assert from 'node:assert/strict';
import {test} from 'node:test';
import {elevationMigrationEligible,migrate} from './scripts/preview-db.mjs';
const isolated={VERCEL_PROJECT_ID:'prj_tmpdz7K6wMb7018FhHJ84eKOAO4b',VERCEL_PROJECT_PRODUCTION_URL:'ignite-promises-testing.vercel.app',VERCEL_GIT_COMMIT_REF:'feature/promises-elevation-20261226',VERCEL_ENV:'production',PROMISES_ELEVATION_STAGE:'true'};
test('elevation migration requires explicit flag, exact branch and isolated project only',async()=>{
 assert.equal(elevationMigrationEligible(isolated),true);
 for(const delta of [ {PROMISES_ELEVATION_STAGE:'false'},{VERCEL_GIT_COMMIT_REF:'main'},{VERCEL_PROJECT_ID:'wrong'},{VERCEL_PROJECT_PRODUCTION_URL:'mypromises.xyz'},{VERCEL_ENV:'preview'} ]){
  const env={...isolated,...delta};assert.equal(elevationMigrationEligible(env),false);await migrate(env);
 }
 await assert.rejects(migrate(isolated),/Verify sandbox identity binding/);
 const fixture={...isolated,CLERK_SECRET_KEY:'sk_test_fixture',CLERK_PUBLISHABLE_KEY:'pk_test_fixture'};
 await assert.rejects(migrate(fixture),/Verify branch preview database binding/);
 await assert.rejects(migrate({...fixture,NEON_PROJECT_ID:'rough-queen-87958143',DATABASE_URL:'postgresql://fixture@wrong.invalid/db'}),/Preview Neon endpoint missing/);
});

test('contract exposes optional edition metadata and private online reader query alternatives',async()=>{
 const {contract}=await import('./scripts/contracts.mjs');
 const api=contract(),read=api.paths['/v1/media'].get;
 assert.ok(['edition','access','entitlement','passage'].every(name=>read.parameters.some(p=>p.name===name)));
 const schemas=read.responses[200].content['application/json'].schema.anyOf;
 assert.ok(schemas.some(s=>s.properties?.onlineOnly?.const===true));
 assert.ok(schemas.some(s=>s.properties?.shareAllowed?.const===false&&s.properties?.presentationAllowed?.const===false));
});

test('real provider acceptance probe cannot run outside explicit sandbox identity/environment',async()=>{
 const {providerCheckEligible}=await import('./scripts/elevation-provider-check.mjs');
 const testEnv={...isolated,NEON_PROJECT_ID:'rough-queen-87958143',CLERK_PUBLISHABLE_KEY:'pk_test_fixture',CLERK_SECRET_KEY:'sk_test_fixture',PROMISES_ELEVATION_PROVIDER_CHECK:'true'};
 assert.equal(Boolean(providerCheckEligible(testEnv)),true);
 for(const delta of [{CLERK_SECRET_KEY:'sk_live_fixture'},{CLERK_PUBLISHABLE_KEY:'pk_live_fixture'},{PROMISES_ELEVATION_PROVIDER_CHECK:'false'},{NEON_PROJECT_ID:'other'},{VERCEL_PROJECT_ID:'other'},{VERCEL_GIT_COMMIT_REF:'main'}]) assert.equal(Boolean(providerCheckEligible({...testEnv,...delta})),false);
});

test('hosted real media acceptance is explicit and sandbox-only',async()=>{
 const {relayCheckEligible}=await import('./scripts/elevation-relay-check.mjs');
 const env={...isolated,PROMISES_ELEVATION_RELAY_CHECK:'true',LIVE_RELAY_ENV:'test',PROMISES_VERCEL_RELAY_RESUME:'true',NEON_PROJECT_ID:'rough-queen-87958143',CLERK_PUBLISHABLE_KEY:'pk_test_fixture',CLERK_SECRET_KEY:'sk_test_fixture'};
 assert.equal(Boolean(relayCheckEligible(env)),true);
 for(const delta of [{PROMISES_ELEVATION_RELAY_CHECK:'false'},{LIVE_RELAY_ENV:'production'},{PROMISES_VERCEL_RELAY_RESUME:'false'},{NEON_PROJECT_ID:'production'},{CLERK_PUBLISHABLE_KEY:'pk_live_fixture'},{CLERK_SECRET_KEY:'sk_live_fixture'},{VERCEL_PROJECT_ID:'prj_6qKsWAFTiH3G1nUNEvK6qfQudtTk'},{VERCEL_GIT_COMMIT_REF:'main'}])assert.equal(Boolean(relayCheckEligible({...env,...delta})),false);
});

test('production hosted check requires exact production binding, flags, live canonical Clerk and no live billing',async()=>{
 const {productionRelayCheckEligible}=await import('./scripts/elevation-relay-check.mjs');
 const env={VERCEL_ENV:'production',VERCEL_PROJECT_ID:'prj_6qKsWAFTiH3G1nUNEvK6qfQudtTk',
  APP_ORIGIN:'https://app.mypromises.xyz',NEON_PROJECT_ID:'wild-poetry-04002777',
  DATABASE_URL:'postgresql://promises_runtime:fixture@ep-green-recipe-bj64oxqj-pooler.unit.neon.tech/neondb',
  CLERK_PUBLISHABLE_KEY:'pk_live_'+Buffer.from('clerk.mypromises.xyz$').toString('base64'),CLERK_SECRET_KEY:'sk_live_fixture',
  PROMISES_PRODUCTION_RELAY_CHECK:'true',PROMISES_VERCEL_RELAY_PRODUCTION:'true',LIVE_RELAY_ENV:'production',PROMISES_VERCEL_RELAY_RESUME:'true'};
 assert.equal(productionRelayCheckEligible(env),true);
 for(const delta of [{PROMISES_PRODUCTION_RELAY_CHECK:'false'},{PROMISES_VERCEL_RELAY_PRODUCTION:'false'},
  {LIVE_RELAY_ENV:'test'},{PROMISES_VERCEL_RELAY_RESUME:'false'},{NEON_PROJECT_ID:'rough-queen-87958143'},
  {DATABASE_URL:'postgresql://promises_runtime:fixture@other.unit.neon.tech/neondb'},
  {CLERK_PUBLISHABLE_KEY:'pk_live_wrong'},{CLERK_SECRET_KEY:'sk_test_fixture'},{VERCEL_PROJECT_ID:'other'},
  {PROMISES_BILLING_MODE:'live'},{CLERK_BILLING_ENABLED:'true'}])assert.equal(productionRelayCheckEligible({...env,...delta}),false);
 assert.equal(productionRelayCheckEligible({...env,VERCEL_PROJECT_ID:undefined,PROMISES_PRODUCTION_PROJECT_BINDING:env.VERCEL_PROJECT_ID}),false);
 assert.equal(productionRelayCheckEligible({...env,VERCEL_PROJECT_ID:'wrong',PROMISES_PRODUCTION_PROJECT_BINDING:env.VERCEL_PROJECT_ID}),false);
});

test('production ticket redemption targets only fixed live Clerk, refuses non-fixture or incomplete session',async()=>{
 const {productionFixtureSession}=await import('./scripts/elevation-relay-check.mjs');
 const user={id:'user_fixture'},revoke=[];
 const clerk={signInTokens:{
  async createSignInToken(params){assert.deepEqual(params,{userId:user.id,expiresInSeconds:90});return {id:'ticket_fixture',token:'synthetic-ticket'};},
  async revokeSignInToken(id){revoke.push(id);}
 },testingTokens:{async createTestingToken(){return {token:'synthetic-testing-token'};}},
 sessions:{async getSession(id){assert.equal(id,'sess_fixture');return {id,userId:user.id,status:'active',actor:null};}}};
 const fetcher=async(url,opts)=>{
  assert.equal(url.origin,'https://clerk.mypromises.xyz');assert.equal(url.pathname,'/v1/client/sign_ins');
  assert.equal(url.searchParams.get('__clerk_testing_token'),'synthetic-testing-token');
  assert.equal(opts.redirect,'error');assert.equal(opts.headers.origin,'https://app.mypromises.xyz');
  assert.equal(opts.body.get('strategy'),'ticket');assert.equal(opts.body.get('ticket'),'synthetic-ticket');
  return Response.json({response:{status:'complete',created_session_id:'sess_fixture'}});
 };
 assert.equal((await productionFixtureSession(clerk,user,fetcher)).userId,user.id);
 await assert.rejects(productionFixtureSession({...clerk,sessions:{async getSession(){return {id:'sess_fixture',userId:'other',status:'active'};}}},user,fetcher),/Relay QA stopped/);
 await assert.rejects(productionFixtureSession(clerk,user,async()=>Response.json({response:{status:'needs_second_factor'}})),/Relay QA stopped/);
 assert.equal(revoke.length,3);
});
