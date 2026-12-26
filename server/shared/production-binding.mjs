// Legacy production project does not expose VERCEL_PROJECT_ID reliably.
// The project-scoped marker is accepted only if the Vercel system ID is absent,
// and only with the exact independently verified production database endpoint,
// runtime role, app origin and live identity. A conflicting system ID fails.
export const productionProject='prj_6qKsWAFTiH3G1nUNEvK6qFQudtTk';
export const productionNeon='wild-poetry-04002777';
export const productionEndpoint='ep-green-recipe-bj64oxqj';
export function productionBindingChecks(e) {
 const url=URL.parse(e.DATABASE_URL||'');
 return {
  target:e.VERCEL_ENV==='production',
  project:e.VERCEL_PROJECT_ID===productionProject||(!e.VERCEL_PROJECT_ID&&e.PROMISES_PRODUCTION_PROJECT_BINDING===productionProject),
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
