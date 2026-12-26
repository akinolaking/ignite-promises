// Print a single, reviewable transaction. Never take production credentials
// in CI. Run once in the production Neon SQL editor as the migration role.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
export async function productionSQL(){
  const files=['schema','live','production','journal','billing','live-audio','operations','partners','transport','today','staff-mfa','notifications','feedback','faith','prayer-board','privacy'];
  const sources=await Promise.all(files.map(n=>readFile(new URL('../db/'+n+'.sql',import.meta.url),'utf8')));
  const combined=sources.join('\n').replace(/^(?:BEGIN|COMMIT);\s*$/gm,'');
  if(/DROP\s+(TABLE|SCHEMA|COLUMN)|TRUNCATE\s/i.test(combined))throw Error('Manual migration review required');
  return `BEGIN;
SET LOCAL search_path=public,pg_catalog;
SET LOCAL lock_timeout='4s';
SET LOCAL statement_timeout='35s';
DO $verify$
BEGIN
 IF NOT pg_try_advisory_xact_lock(872344739) THEN RAISE EXCEPTION 'Migration already active'; END IF;
 IF current_database()<>'neondb' OR current_user<>'neondb_owner'
    OR to_regclass('public.promises_entries') IS NULL OR to_regclass('public.promises_profiles') IS NULL
    OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='promises_runtime' AND rolcanlogin AND NOT rolsuper AND NOT rolbypassrls)
    OR EXISTS(SELECT 1 FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND c.relname LIKE 'promises_%' AND c.relowner<>current_user::regrole)
 THEN RAISE EXCEPTION 'Check production binding and ownership'; END IF;
END
$verify$;
${combined}
DO $verify$
BEGIN
  IF (SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' AND relname LIKE 'promises_%' AND NOT relrowsecurity)>0
    OR has_table_privilege('promises_runtime','public.promises_throttle','SELECT')
    OR NOT has_column_privilege('promises_runtime','public.promises_entries','context','INSERT')
    OR NOT has_function_privilege('promises_runtime','public.promises_charge_request(text,integer)','EXECUTE')
  THEN RAISE EXCEPTION 'Review row security and runtime privileges'; END IF;
END
$verify$;
COMMIT;
SELECT 'Promises v2 verified' AS result;`;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.stdout.write(await productionSQL());
