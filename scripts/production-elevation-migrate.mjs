// Manual operator-only command, never invoked by a Vercel/build hook.
// Requires independently verified project/branch/endpoint metadata and an
// owner-only credential supplied securely by the operator for this process.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

const productionVercel='prj_6qKsWAFTiH3G1nUNEvK6qfQudtTk';
const testingNeon='rough-queen-87958143';
const f=n=>readFile(new URL('../db/'+n+'.sql',import.meta.url),'utf8');
function part(source,start,end){
  if(source.split(start).length!==2||source.split(end).length!==2)throw Error('Review migration source anchors');
  const i=source.indexOf(start),j=source.indexOf(end,i+start.length);
  if(j<i)throw Error('Review migration source order');
  return source.slice(i,j);
}
export async function elevationSQL(){
  const [schema,live,operations,notifications,privacy]=await Promise.all(['schema','live','operations','notifications','privacy'].map(f));
  // Exact changed constructs since signed Build 21. Do not rerun historical
  // migrations/backfills or modify existing rows as part of rollout.
  const country='DO $country$ BEGIN\n'+part(schema,"  IF NOT EXISTS (SELECT 1 FROM pg_constraint\n    WHERE conrelid='promises_profiles'::regclass AND conname='promises_profile_country')", "\nEND\n$profile_fields$;")+'\nEND $country$;';
  const relay=part(live,'CREATE OR REPLACE FUNCTION public.promises_live_relay(op text, stream uuid)','\nCOMMIT;');
  const routes=part(operations,'ALTER TABLE public.promises_requests DROP CONSTRAINT IF EXISTS promises_requests_route_check;','CREATE INDEX IF NOT EXISTS promises_requests_at');
  const newObjects=part(privacy,'-- Explicit prayer request snapshots.','CREATE OR REPLACE FUNCTION public.promises_accept_partner(');
  const erasure=part(privacy,'CREATE OR REPLACE FUNCTION public.promises_erase_confirm(digest text)','-- Staff member directory may retrieve exactly the display names');
  const staff=part(privacy,'-- Staff member directory may retrieve exactly the display names','\nCOMMIT;');
  const receipt=notifications.replace(/^(?:BEGIN|COMMIT);\s*$/gm,'');
  const guardTrigger=`DROP TRIGGER IF EXISTS promises_prevent_recreation ON public.promises_spiritual_state;
CREATE TRIGGER promises_prevent_recreation BEFORE INSERT OR UPDATE ON public.promises_spiritual_state
FOR EACH ROW EXECUTE FUNCTION public.promises_prevent_recreation(owner_id);`;
  const body=[country,relay,routes,receipt,newObjects,guardTrigger,erasure,staff].join('\n');
  if(/DROP\s+(TABLE|SCHEMA|COLUMN)|TRUNCATE\s/i.test(body))throw Error('Manual migration review required');
  return body;
}
export const digest=sql=>createHash('sha256').update(sql).digest('hex');
export const preflight= `SELECT
current_database()='neondb' AND current_user='neondb_owner'
AND session_user=current_user
AND to_regclass('public.promises_entries') IS NOT NULL
AND to_regclass('public.promises_profiles') IS NOT NULL
AND to_regprocedure('public.promises_prevent_recreation()') IS NOT NULL
AND to_regprocedure('public.promises_live_relay(text,uuid)') IS NOT NULL
AND EXISTS(SELECT 1 FROM pg_roles WHERE rolname='promises_runtime' AND rolcanlogin AND NOT rolsuper AND NOT rolbypassrls)
AND NOT EXISTS(SELECT 1 FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND c.relname LIKE 'promises_%' AND c.relowner<>current_user::regrole)
AS ready`;
export const readback=`SELECT
(SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' AND relname LIKE 'promises_%' AND NOT relrowsecurity)=0
AND EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.promises_profiles'::regclass AND conname='promises_profile_country' AND convalidated)
AND EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.promises_requests'::regclass AND conname='promises_requests_route_check' AND pg_get_constraintdef(oid) LIKE '%spiritualState%')
AND EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.promises_spiritual_state'::regclass AND tgname='promises_prevent_recreation' AND tgenabled='O')
AND has_table_privilege('promises_runtime','public.promises_spiritual_state','SELECT')
AND NOT has_table_privilege('promises_runtime','public.promises_prayer_shares','SELECT')
AND has_column_privilege('promises_runtime','public.promises_notification_reads','event_id','SELECT')
AND has_function_privilege('promises_runtime','public.promises_staff_profile_names(jsonb)','EXECUTE')
AND has_function_privilege('promises_runtime','public.promises_share_prayer(uuid,text,text)','EXECUTE')
AND pg_get_functiondef('public.promises_live_relay(text,uuid)'::regprocedure) LIKE '%renewPhoneRelay%'
AND pg_get_functiondef('public.promises_erase_confirm(text)'::regprocedure) LIKE '%DELETE FROM public.promises_spiritual_state%'
AS ready`;
export async function bindOwner(env,fetcher=fetch){
  const project=env.PROMISES_PRODUCTION_NEON_PROJECT_ID,branch=env.PROMISES_PRODUCTION_NEON_BRANCH_ID,endpoint=env.PROMISES_PRODUCTION_NEON_ENDPOINT_ID;
  if(env.PROMISES_PRODUCTION_VERCEL_PROJECT_ID!==productionVercel||!project||project===testingNeon||!/^[a-z0-9-]+$/.test(project)||!/^br-[a-z0-9-]+$/.test(branch||'')||!/^ep-[a-z0-9-]+$/.test(endpoint||''))throw Error('Verified production target metadata required');
  const uri=URL.parse(env.PROMISES_PRODUCTION_OWNER_URL||'');
  if(!uri||!['postgresql:','postgres:'].includes(uri.protocol)||uri.username!=='neondb_owner'||uri.pathname!=='/neondb'||!['require','verify-ca','verify-full'].includes(uri.searchParams.get('sslmode'))||uri.hostname.split('.')[0]!==endpoint||!uri.hostname.endsWith('.neon.tech')||!env.NEON_API_KEY)throw Error('Owner connection and Neon API authentication required');
  const get=async path=>{
    const response=await fetcher('https://console.neon.tech/api/v2/projects/'+project+path,{headers:{Authorization:'Bearer '+env.NEON_API_KEY},redirect:'error'});
    if(!response.ok)throw Error('Neon project metadata verification failed');
    return response.json();
  };
  const [p,b,e]=await Promise.all([get(''),get('/branches/'+branch),get('/endpoints/'+endpoint)]);
  if(p.project?.id!==project||b.branch?.id!==branch||e.endpoint?.id!==endpoint||e.endpoint?.branch_id!==branch||e.endpoint?.host!==uri.hostname||e.endpoint?.type!=='read_write')throw Error('Production endpoint binding does not match Neon API');
  // The operator separately confirms this exact endpoint matches the
  // existing Vercel runtime host without exposing its credentials.
  if(env.PROMISES_PRODUCTION_RUNTIME_ENDPOINT_ID!==endpoint)throw Error('Production runtime endpoint confirmation required');
  return uri.toString();
}
export async function migrate({env=process.env,mode='check',fetcher=fetch,connect}={}){
  const sql=await elevationSQL();
  if(mode==='plan')return {migrationDigest:digest(sql)};
  if(!['check','apply'].includes(mode))throw Error('Use plan, check or apply');
  if(mode==='apply'&&env.PROMISES_PRODUCTION_MIGRATION_APPROVAL!==digest(sql))throw Error('Explicit exact migration approval required');
  const connectionString=await bindOwner(env,fetcher);
  if(!connect){
    const {Client,neonConfig}=await import('@neondatabase/serverless');
    neonConfig.webSocketConstructor=WebSocket;
    connect=async()=>{const client=new Client({connectionString,connectionTimeoutMillis:12000});await client.connect();return client};
  }
  const client=await connect(connectionString);
  try{
    if((await client.query(preflight)).rows[0]?.ready!==true)throw Error('Production DB ownership/preflight guard failed');
    if(mode==='check'){
      let installed=false;try{installed=(await client.query(readback)).rows[0]?.ready===true}catch{}
      return {bindingVerified:true,migrationInstalled:installed,migrationDigest:digest(sql)};
    }
    await client.query('BEGIN; SET LOCAL search_path=public,pg_catalog; SET LOCAL lock_timeout=\'4s\'; SET LOCAL statement_timeout=\'35s\';');
    try{
      if((await client.query('SELECT pg_try_advisory_xact_lock(872344739) AS locked')).rows[0]?.locked!==true)throw Error('Migration lock unavailable');
      if((await client.query(preflight)).rows[0]?.ready!==true)throw Error('Production DB ownership changed');
      await client.query(sql);
      if((await client.query(readback)).rows[0]?.ready!==true)throw Error('Migration readback failed');
      await client.query('COMMIT');
    }catch(e){await client.query('ROLLBACK').catch(()=>{});throw Error('Migration canceled or commit uncertain; run check before retrying');}
    if((await client.query(readback)).rows[0]?.ready!==true)throw Error('Post-commit verification failed; do not promote');
    return {bindingVerified:true,migrationInstalled:true,migrationDigest:digest(sql)};
  }finally{await client.end().catch(()=>{});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(JSON.stringify(await migrate({mode:process.argv[2]||'check'})));}
  catch{console.error('Production migration stopped; no credentials or database details printed. Verify target, approval, owner privileges and readback.');process.exitCode=1;}
}
