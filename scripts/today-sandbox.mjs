// Strictly scoped to the existing isolated testing schema. No real email,
// login, invitation, role, or production record is created by this fixture.
import {readFile} from 'node:fs/promises';
import {friday,londonDay} from '../modules/today/index.mjs';
import {checkDay} from '../server/modules/today/service.mjs';
export async function seedSandbox(client,env) {
 if(env.VERCEL_PROJECT_ID!=='prj_tmpdz7K6wMb7018FhHJ84eKOAO4b'||env.VERCEL_PROJECT_PRODUCTION_URL!=='ignite-promises-testing.vercel.app'||env.NEON_PROJECT_ID!=='rough-queen-87958143'||env.VERCEL_GIT_COMMIT_REF!=='feature/today-contributors-cockpit'||!env.CLERK_SECRET_KEY?.startsWith('sk_test_'))throw Error('Refusing fixture outside testing');
 const author='2c6b5c6a-ad97-416f-a6fe-7749431f8088',series='265b985e-445d-451e-907a-4612ebe9ff7f';
 const draft=JSON.parse(await readFile(new URL('../content/today/01.json',import.meta.url),'utf8'));
 const days=draft.days.map(checkDay);
 if(days.length!==7)throw Error('Invalid QA week');
 const start=friday(londonDay());
 await client.query('BEGIN');
 try{
  await client.query("SET LOCAL statement_timeout='10s'");
  await client.query("INSERT INTO promises_edge.promises_today_contributors(id,name,ministry,active) VALUES($1,'Promises Editorial','Test preview',true) ON CONFLICT DO NOTHING",[author]);
  await client.query("INSERT INTO promises_edge.promises_today_series(id,contributor_id,title,status,start_date,is_default) VALUES($1,$2,$3,'published',$4,false) ON CONFLICT DO NOTHING",[series,author,draft.title,start]);
  for(const [position,day] of days.entries())await client.query("INSERT INTO promises_edge.promises_today_days(series_id,position,content) VALUES($1,$2,$3::jsonb) ON CONFLICT DO NOTHING",[series,position,JSON.stringify(day)]);
  await client.query('COMMIT');
 }catch(error){await client.query('ROLLBACK');throw error}
}
