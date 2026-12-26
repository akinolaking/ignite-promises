// Read-only production preflight, intentionally stops the deployment; owner SQL
// must be run separately in the verified Neon console. No passwords logged.
import { neon } from '@neondatabase/serverless';
import {productionBindingChecks} from '../server/shared/production-binding.mjs';
const e=process.env;
const checkOnly=e.PROMISES_RUNTIME_BINDING_CHECK==='true';
const releaseBuild=e.PROMISES_PRODUCTION_RELEASE_BUILD==='true';
const build23=e.PROMISES_BUILD23_PRODUCTION_RELEASE==='true';
if(build23&&!releaseBuild)throw Error('Build23 must use verified production release binding');
if(checkOnly||releaseBuild){
 const checks=productionBindingChecks(e);
 console.log('Production readonly binding checks: '+JSON.stringify({...checks,systemProjectPresent:!!e.VERCEL_PROJECT_ID,systemProjectId:/^prj_[A-Za-z0-9]+$/.test(e.VERCEL_PROJECT_ID||'')?e.VERCEL_PROJECT_ID:'unrecognized',systemProjectProductionURL:/^[a-zA-Z0-9.-]+$/.test(e.VERCEL_PROJECT_PRODUCTION_URL||'')?e.VERCEL_PROJECT_PRODUCTION_URL:'unrecognized'}));
 if(Object.values(checks).some(v=>v!==true))throw Error('Production runtime binding mismatch; no promotion');
 const sql=neon(e.DATABASE_URL);
 const rows=await sql`SELECT current_user='promises_runtime' AND current_database()='neondb'
 AND to_regclass('public.promises_spiritual_state') IS NOT NULL
 AND to_regclass('public.promises_notification_reads') IS NOT NULL
 AND has_table_privilege(current_user,'public.promises_spiritual_state','SELECT')
 AND NOT has_table_privilege(current_user,'public.promises_prayer_shares','SELECT')
 AND has_function_privilege(current_user,'public.promises_live_relay(text,uuid)','EXECUTE') AS ready`;
 if(rows[0]?.ready!==true)throw Error('Production runtime role mismatch; no promotion');
 console.log('Production runtime exact Neon endpoint, live identity, migrated database and restricted-role connection VERIFIED.');
 if(build23){
  const [schema]=await sql`SELECT
   to_regclass('public.promises_feedback') IS NOT NULL
   AND to_regclass('public.promises_faith_bookmarks') IS NOT NULL
   AND to_regclass('public.promises_today_votes') IS NOT NULL
   AND to_regclass('public.promises_today_revisions') IS NOT NULL
   AND to_regclass('public.promises_board_requests') IS NOT NULL
   AND to_regclass('public.promises_decision_backup') IS NOT NULL
   AND has_function_privilege(current_user,'public.promises_prayer_board(text,uuid,jsonb)','EXECUTE')
   AND has_function_privilege(current_user,'public.promises_today_vote_insights()','EXECUTE')
   AND has_function_privilege(current_user,'public.promises_today_revoke(uuid)','EXECUTE')
   AND NOT has_table_privilege(current_user,'public.promises_today_access','DELETE')
   AND NOT has_table_privilege(current_user,'public.promises_board_requests','SELECT')
   AND NOT has_any_column_privilege(current_user,'public.promises_board_requests','SELECT')
   AND NOT has_table_privilege(current_user,'public.promises_today_revisions','SELECT')
   AND NOT has_any_column_privilege(current_user,'public.promises_today_revisions','SELECT')
   AND NOT has_table_privilege(current_user,'public.promises_decision_backup','SELECT')
   AND NOT has_any_column_privilege(current_user,'public.promises_decision_backup','SELECT')
   AS ready`;
  if(schema?.ready!==true)throw Error('Build23 schema and privacy guard failed; no production promotion');
  console.log('Build23 production schema and restricted board/decision/revision access VERIFIED.');
 }
 if(checkOnly)throw Error('Check-only deployment intentionally stopped before promotion');
}
