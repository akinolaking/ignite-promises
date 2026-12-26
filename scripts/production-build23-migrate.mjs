// Operator-only, reviewed additive Build23 delta. No production access in CI.
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {bindOwner,digest,preflight as build22Preflight,readback as build22Readback} from './production-elevation-migrate.mjs';
export {digest};
const read=n=>readFile(new URL('../db/'+n+'.sql',import.meta.url),'utf8');
function slice(source,start,end){
 const i=source.indexOf(start),j=end?source.indexOf(end,i+start.length):source.length;
 if(i<0||j<i||source.indexOf(start,i+start.length)>=0||end&&source.indexOf(end,j+end.length)>=0)throw Error('Review exact Build23 schema anchors');
 return source.slice(i,j);
}
const strip=s=>s.replace(/^(?:BEGIN|COMMIT);\s*$/gm,'');
export async function build23SQL(){
 const [feedback,faith,board,today,operations,privacy]=await Promise.all(['feedback','faith','prayer-board','today','operations','privacy'].map(read));
 const body=[
  slice(today,'-- Build 23: keep excerpt'),
  strip(feedback), strip(faith),strip(board),
  slice(operations,'ALTER TABLE public.promises_requests DROP CONSTRAINT IF EXISTS promises_requests_route_check;','CREATE INDEX IF NOT EXISTS promises_requests_at'),
  // Only replace erasure trigger declarations/guard/functions; do not rerun
  // historic privacy tables, policy backfills, or unrelated legacy functions.
  slice(privacy,'DO $triggers$','-- Staff member directory may retrieve exactly the display names')
 ].join('\n');
 if(/DROP\s+(TABLE|SCHEMA|COLUMN)|TRUNCATE\s/i.test(body)||/^\s*(?:BEGIN|COMMIT);\s*$/m.test(body))throw Error('Manual migration review required');
 return body;
}
const tables=['feedback','feedback_audit','faith_author_grants','faith_bookmarks','today_votes','today_revisions','board_requests','board_warriors','board_replies','board_audit','decision_backup','salvation_followups'];
const privateTables=['today_revisions','board_requests','board_warriors','board_replies','board_audit','decision_backup','salvation_followups'];
const functions=['promises_feedback_purge_expired()','promises_faith_author(uuid)','promises_today_vote_insights()','promises_today_revise(uuid,text,text)','promises_today_revoke(uuid)','promises_prayer_board(text,uuid,jsonb)','promises_board_notification_events()','promises_board_pause()'];
const array=values=>'ARRAY['+values.map(v=>"'"+v+"'").join(',')+']';
export const ownershipGuard=`SELECT NOT EXISTS(
 SELECT FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind='r'
 AND c.relname LIKE 'promises_%' AND (c.relowner<>current_user::regrole OR NOT c.relrowsecurity))
 AND NOT pg_has_role('promises_runtime',current_user,'MEMBER')
 AND NOT EXISTS(SELECT FROM pg_roles WHERE rolname='promises_runtime' AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb))
 AS ready`;
export const readback=`SELECT
 (${ownershipGuard.replace(/ AS ready$/,'')})
 AND NOT EXISTS (SELECT FROM unnest(${array(tables.map(x=>'promises_'+x))}) n WHERE to_regclass('public.'||n) IS NULL)
 AND NOT EXISTS (SELECT FROM unnest(${array(privateTables.map(x=>'promises_'+x))}) n
 WHERE has_table_privilege('promises_runtime','public.'||n,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 OR has_any_column_privilege('promises_runtime','public.'||n,'SELECT,INSERT,UPDATE,REFERENCES'))
 AND NOT EXISTS (SELECT FROM unnest(${array(functions)}) n
 JOIN pg_proc p ON p.oid=to_regprocedure('public.'||n)
 WHERE (p.prosecdef<>(n<>'promises_faith_author(uuid)')) OR p.proowner<>current_user::regrole OR NOT has_function_privilege('promises_runtime',p.oid,'EXECUTE')
 OR EXISTS(SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE'))
 AND NOT EXISTS(SELECT FROM unnest(${array(functions)}) n WHERE to_regprocedure('public.'||n) IS NULL)
 AND NOT has_table_privilege('promises_runtime','public.promises_today_access','DELETE')
 AND EXISTS(SELECT FROM pg_constraint WHERE conrelid='public.promises_today_days'::regclass AND conname='today_reflection_length' AND convalidated)
 AND EXISTS(SELECT FROM pg_constraint WHERE conrelid='public.promises_requests'::regclass AND conname='promises_requests_route_check' AND convalidated AND pg_get_constraintdef(oid) LIKE '%feedbackStaff%' AND pg_get_constraintdef(oid) LIKE '%faithEditorial%' AND pg_get_constraintdef(oid) LIKE '%prayerBoard%' AND pg_get_constraintdef(oid) LIKE '%prayerBoardStaff%')
 AND EXISTS(SELECT FROM pg_trigger WHERE tgrelid='public.promises_today_votes'::regclass AND tgname='promises_prevent_recreation' AND tgenabled='O')
 AND EXISTS(SELECT FROM pg_trigger WHERE tgrelid='public.promises_feedback'::regclass AND tgname='promises_prevent_recreation' AND tgenabled='O')
 AND EXISTS(SELECT FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE t.tgrelid='public.promises_profiles'::regclass AND t.tgname='promises_board_erase_audit' AND t.tgenabled='O'
 AND p.prosecdef AND p.proowner=current_user::regrole AND NOT has_function_privilege('promises_runtime',p.oid,'EXECUTE')
 AND NOT EXISTS(SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE'))
 AND pg_get_functiondef('public.promises_erase_confirm(text)'::regprocedure) LIKE '%promises_today_votes%'
 AND pg_get_functiondef('public.promises_erase_confirm(text)'::regprocedure) LIKE '%promises_feedback%'
 AS ready`;
export async function migrate({env=process.env,mode='check',fetcher=fetch,connect}={}){
 const sql=await build23SQL(),migrationDigest=digest(sql);
 if(mode==='plan')return {migrationDigest};
 if(!['check','apply'].includes(mode))throw Error('Use plan, check or apply');
 if(mode==='apply'&&env.PROMISES_PRODUCTION_BUILD23_MIGRATION_APPROVAL!==migrationDigest)throw Error('Explicit exact Build23 migration approval required');
 const connectionString=await bindOwner(env,fetcher);
 if(!connect){
  const {Client,neonConfig}=await import('@neondatabase/serverless');
  neonConfig.webSocketConstructor=WebSocket;
  connect=async()=>{const c=new Client({connectionString,connectionTimeoutMillis:12000});await c.connect();return c};
 }
 const client=await connect(connectionString);
 const verify=async query=>(await client.query(query)).rows[0]?.ready===true;
 const prior=async()=>await verify(build22Preflight)&&await verify(build22Readback)&&await verify(ownershipGuard);
 try{
  if(!await prior())throw Error('Production Build22 preflight/RLS guard failed');
  if(mode==='check'){
   let installed=false;try{installed=await verify(readback)}catch{}
   return {bindingVerified:true,migrationInstalled:installed,migrationDigest};
  }
  await client.query("BEGIN; SET LOCAL search_path=public,pg_catalog; SET LOCAL lock_timeout='4s'; SET LOCAL statement_timeout='35s';");
  try{
   if((await client.query('SELECT pg_try_advisory_xact_lock(872344739) AS locked')).rows[0]?.locked!==true)throw Error('Migration lock unavailable');
   if(!await prior())throw Error('Production DB ownership changed');
   await client.query(sql);
   if(!await verify(readback)||!await verify(build22Readback))throw Error('Migration readback failed');
   await client.query('COMMIT');
  }catch{await client.query('ROLLBACK').catch(()=>{});throw Error('Migration canceled or commit uncertain; run check before retrying')}
  if(!await verify(readback)||!await verify(build22Readback))throw Error('Post-commit verification failed; do not promote');
  return {bindingVerified:true,migrationInstalled:true,migrationDigest};
 }finally{await client.end().catch(()=>{})}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await migrate({mode:process.argv[2]||'check'})))}
 catch{console.error('Production Build23 migration stopped; verify target, exact approval, owner privileges and readback. No credentials or data printed.');process.exitCode=1}
}
