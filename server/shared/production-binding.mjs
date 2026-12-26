// Exact case-sensitive production project ID was independently verified in
// Vercel's General Settings and the actual build system environment.
export const productionProject='prj_6qKsWAFTiH3G1nUNEvK6qfQudtTk';
export const productionNeon='wild-poetry-04002777';
export const productionEndpoint='ep-green-recipe-bj64oxqj';
export function productionBindingChecks(e) {
 const url=URL.parse(e.DATABASE_URL||'');
 return {
  target:e.VERCEL_ENV==='production',
  project:e.VERCEL_PROJECT_ID===productionProject,
  appOrigin:e.APP_ORIGIN?.split(',')[0]==='https://app.mypromises.xyz',
  clerkPublic:e.CLERK_PUBLISHABLE_KEY?.startsWith('pk_live_')===true,
  clerkPrivate:e.CLERK_SECRET_KEY?.startsWith('sk_live_')===true,
  role:url?.username==='promises_runtime',
  neon:e.NEON_PROJECT_ID===productionNeon,
  endpoint:url?.hostname.split('.')[0].replace(/-pooler$/,'')===productionEndpoint,
  database:url?.pathname==='/neondb',
  provider:url?.hostname.endsWith('.neon.tech')===true
 };
}
export function productionBinding(e){return Object.values(productionBindingChecks(e)).every(v=>v===true)}
