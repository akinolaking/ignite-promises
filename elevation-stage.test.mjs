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
