// Generate reviewable transaction for the verified owner console. No network calls.
import {pathToFileURL} from 'node:url';
import {build23SQL,ownershipGuard,readback} from './production-build23-migrate.mjs';
import {preflight,readback as priorReadback} from './production-elevation-migrate.mjs';
import {todayReflectionSQL} from './today-reflection-revisions.mjs';
function guard(label,checks){
 const expression=checks.map(check=>'COALESCE((SELECT ready FROM ('+check.replace(/;\s*$/,'')+') verified),false)').join(' AND ');
 return 'DO $'+label+'$ BEGIN IF NOT ('+expression+') THEN RAISE EXCEPTION \'Build23 owner or readback guard failed\'; END IF; END $'+label+'$;';
}
export async function ownerTransaction(){
 const schema=await build23SQL(),today=await todayReflectionSQL();
 return [
  'BEGIN;', "SET LOCAL search_path=public,pg_catalog;", "SET LOCAL lock_timeout='6s';","SET LOCAL statement_timeout='60s';",
  "DO $lock$ BEGIN IF NOT pg_try_advisory_xact_lock(872344739) THEN RAISE EXCEPTION 'Migration already active'; END IF; END $lock$;",
  guard('before_build23',[preflight,priorReadback,ownershipGuard]),
  schema, today,guard('after_build23',[priorReadback,readback]),'COMMIT;',
  'SELECT ready AS build23_ready FROM ('+readback+') verified;'
 ].join('\n');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.stdout.write(await ownerTransaction());
