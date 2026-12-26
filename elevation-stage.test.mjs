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
 for(const delta of [{PROMISES_ELEVATION_RELAY_CHECK:'false'},{LIVE_RELAY_ENV:'production'},{PROMISES_VERCEL_RELAY_RESUME:'false'},{NEON_PROJECT_ID:'production'},{CLERK_PUBLISHABLE_KEY:'pk_live_fixture'},{CLERK_SECRET_KEY:'sk_live_fixture'},{VERCEL_PROJECT_ID:'prj_6qKsWAFTiH3G1nUNEvK6qFQudtTk'},{VERCEL_GIT_COMMIT_REF:'main'}])assert.equal(Boolean(relayCheckEligible({...env,...delta})),false);
});
