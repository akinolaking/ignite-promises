import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Client, neonConfig} from '@neondatabase/serverless';

// A distinct role and schema for the one integrated preview. Nothing is
// copied from pre-existing tables. No preview SQL executes on production.
export async function previewSQL() {
  const names=['schema','live','production','journal','billing','live-audio','operations','partners','transport','today','staff-mfa','notifications','feedback','faith','prayer-board','privacy'];
  const scripts=await Promise.all(names.map(n=>readFile(new URL('../db/'+n+'.sql', import.meta.url),'utf8')));
  const sql=scripts.join('\n').replace(/^(BEGIN|COMMIT);\s*$/gm,'')
    .replace(/\bpublic\b/g,'promises_edge')
    .replace(/\bpromises_runtime\b/g,'promises_edge_app')
    .replace('promises_edge_app LOGIN NOINHERIT','promises_edge_app NOLOGIN NOINHERIT')
    .replace('OR NOT rolcanlogin','OR rolcanlogin');
  return `BEGIN;
    SET LOCAL lock_timeout='6s';
    SET LOCAL statement_timeout='25s';
    SELECT pg_advisory_xact_lock(872344738);
    CREATE SCHEMA IF NOT EXISTS promises_edge;
    REVOKE ALL ON SCHEMA promises_edge FROM PUBLIC;
    SET LOCAL search_path=promises_edge,pg_catalog;
    ${sql}
    GRANT promises_edge_app TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
    SET LOCAL ROLE promises_edge_app;
    SELECT promises_edge.promises_set_context('migration_probe','','');
    COMMIT;`;
}
// This is the existing isolated test project, not the public production site.
// Merely pushing a branch cannot activate the migration; the testing project
// must explicitly opt in. Never expand this gate to arbitrary previews.
export function elevationMigrationEligible(env) {
  return env.VERCEL_PROJECT_ID==='prj_tmpdz7K6wMb7018FhHJ84eKOAO4b' &&
    env.VERCEL_PROJECT_PRODUCTION_URL==='ignite-promises-testing.vercel.app' &&
    env.VERCEL_GIT_COMMIT_REF==='feature/promises-elevation-20261226' &&
    env.VERCEL_ENV==='production' && env.PROMISES_ELEVATION_STAGE==='true';
}
export function build23MigrationEligible(env) {
  return env.VERCEL_PROJECT_ID==='prj_tmpdz7K6wMb7018FhHJ84eKOAO4b' &&
    env.VERCEL_PROJECT_PRODUCTION_URL==='ignite-promises-testing.vercel.app' &&
    env.VERCEL_GIT_COMMIT_REF==='feature/promises-build23-20261226' &&
    env.VERCEL_ENV==='production' && env.PROMISES_BUILD23_STAGE==='true';
}
export async function migrate(env=process.env) {
  // Report safe booleans for the acceptance-only branch; never show credentials.
  console.log('Build24 QA binding diagnostics '+JSON.stringify({branch:env.VERCEL_GIT_COMMIT_REF==='feature/promises-build24-acceptance-20261226',project:env.VERCEL_PROJECT_ID==='prj_tmpdz7K6wMb7018FhHJ84eKOAO4b',host:env.VERCEL_PROJECT_PRODUCTION_URL==='ignite-promises-testing.vercel.app',target:env.VERCEL_ENV==='production',qa:env.PROMISES_BUILD24_STAGE_QA==='true',staff:env.PROMISES_BUILD23_STAFF_QA==='true',member:env.PROMISES_BUILD23_HOSTED_QA==='true',pin:!!env.PROMISES_BUILD23_QA_EXPECTED_SHA&&env.PROMISES_BUILD23_QA_EXPECTED_SHA===env.VERCEL_GIT_COMMIT_SHA}));
  // Test-only Build24 candidate, existing isolated restricted schema only.
  if(env.VERCEL_GIT_COMMIT_REF==='feature/promises-build24-acceptance-20261226'){
    if(env.PROMISES_BUILD24_STAGE_QA!=='true')return;
    if(env.VERCEL_PROJECT_ID!=='prj_tmpdz7K6wMb7018FhHJ84eKOAO4b'||env.VERCEL_PROJECT_PRODUCTION_URL!=='ignite-promises-testing.vercel.app'||env.VERCEL_ENV!=='production'||env.NEON_PROJECT_ID!=='rough-queen-87958143'||!env.CLERK_SECRET_KEY?.startsWith('sk_test_')||!env.CLERK_PUBLISHABLE_KEY?.startsWith('pk_test_')||env.VERCEL_GIT_COMMIT_SHA!==env.PROMISES_BUILD23_QA_EXPECTED_SHA||!/^[a-f0-9]{40}$/.test(env.PROMISES_BUILD23_QA_EXPECTED_SHA||''))throw Error('Build24 isolated QA exact binding refused');
    if(env.PROMISES_BUILD23_STAFF_QA==='true'){
      const result=await (await import('./build24-hosted-staff.mjs')).checkBuild23HostedStaff(env);
      if(result?.status==='not-armed')throw Error('Build24 exact staff QA not armed');
    }
    if(env.PROMISES_BUILD23_HOSTED_QA==='true'){
      const result=await (await import('./build24-hosted-check.mjs')).checkBuild23Hosted(env);
      if(result?.status==='not-armed')throw Error('Build24 exact member QA not armed');
    }
    return;
  }
  const existing=env.VERCEL_ENV==='preview'&&env.VERCEL_GIT_COMMIT_REF==='feature/promises-edge-checkin';
  const testing=env.VERCEL_PROJECT_ID==='prj_tmpdz7K6wMb7018FhHJ84eKOAO4b'&&
    env.VERCEL_PROJECT_PRODUCTION_URL==='ignite-promises-testing.vercel.app'&&
    env.VERCEL_GIT_COMMIT_REF==='feature/today-contributors-cockpit'&&env.VERCEL_ENV==='production';
  const elevation=elevationMigrationEligible(env);
  const build23=build23MigrationEligible(env);
  if(!existing&&!testing&&!elevation&&!build23)return;
  if((testing||elevation||build23)&&(!env.CLERK_SECRET_KEY?.startsWith('sk_test_')||!env.CLERK_PUBLISHABLE_KEY?.startsWith('pk_test_')))throw Error('Verify sandbox identity binding');
  if (env.NEON_PROJECT_ID!=='rough-queen-87958143'||!env.DATABASE_URL) throw Error('Verify branch preview database binding');
  const url=env.DATABASE_URL_UNPOOLED||env.DATABASE_URL;
  if (!URL.parse(url)?.hostname.endsWith('.neon.tech')) throw Error('Preview Neon endpoint missing');
  neonConfig.webSocketConstructor=WebSocket;
  const client=new Client({connectionString:url,connectionTimeoutMillis:12000});
  try {
    await client.connect();
    await client.query(await previewSQL());
    if(testing)await (await import('./today-sandbox.mjs')).seedSandbox(client,env);
    console.log('Preview schema ready. Restricted role verified.');
    if(elevation&&env.PROMISES_ELEVATION_PROVIDER_CHECK==='true')await (await import('./elevation-provider-check.mjs')).checkProviders(env);
    if(elevation&&env.PROMISES_ELEVATION_RELAY_CHECK==='true')await (await import('./elevation-relay-check.mjs')).checkRelayHosted(env);
    if(build23&&env.PROMISES_BUILD23_HOSTED_QA==='true'){
      const result=await (await import('./build23-hosted-check.mjs')).checkBuild23Hosted(env);
      if(result.status==='not-armed')throw Error('Build23 QA configuration invalid');
    }
    if(build23&&env.PROMISES_BUILD23_STAFF_QA==='true'){
      const result=await (await import('./build23-hosted-staff.mjs')).checkBuild23HostedStaff(env);
      if(result?.status==='not-armed')throw Error('Build23 staff QA configuration invalid');
    }
  }catch(e){
    console.error('Preview migration stopped', /^[A-Z0-9]{5}$/.test(e.code)?e.code:'transport',Number(e.position)||0);
    throw Error('Preview storage verification failed');
  }finally{await client.end();}
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) await migrate();
