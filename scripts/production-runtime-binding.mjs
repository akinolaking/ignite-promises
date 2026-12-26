// Read-only production preflight, intentionally stops the deployment; owner SQL
// must be run separately in the verified Neon console. No passwords logged.
import { neon } from '@neondatabase/serverless';
const e=process.env, expected='ep-green-recipe-bj64oxqj';
if(e.PROMISES_RUNTIME_BINDING_CHECK==='true'){
 const url=URL.parse(e.DATABASE_URL||'');
 if(e.VERCEL_ENV!=='production'||e.VERCEL_PROJECT_ID!=='prj_6qKsWAFTiH3G1nUNEvK6qFQudtTk'||e.APP_ORIGIN?.split(',')[0]!=='https://app.mypromises.xyz'||!e.CLERK_PUBLISHABLE_KEY?.startsWith('pk_live_')||!e.CLERK_SECRET_KEY?.startsWith('sk_live_')||url?.username!=='promises_runtime'||url.hostname.split('.')[0].replace(/-pooler$/,'')!==expected||url.pathname!=='/neondb'||!url.hostname.endsWith('.neon.tech'))throw Error('Production runtime binding mismatch; no promotion');
 const sql=neon(e.DATABASE_URL);
 const rows=await sql`SELECT current_user='promises_runtime' AND current_database()='neondb' AS ready`;
 if(rows[0]?.ready!==true)throw Error('Production runtime role mismatch; no promotion');
 console.log('Production runtime exact Neon endpoint, live identity, database, restricted-role connection VERIFIED. Intentional check-only stop; existing production remains live.');
 throw Error('Check-only deployment intentionally stopped before promotion');
}
