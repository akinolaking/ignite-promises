import { createIdentity } from './modules/identity/index.mjs';
import { createJourney } from './modules/journey/index.mjs';
import { liveHandler } from './modules/live/index.mjs';
import { createMedia } from './modules/media/index.mjs';
import { createBilling, isolatedTestProject } from './modules/billing/index.mjs';
import { createPartners } from './modules/partners/index.mjs';
import {createFeedback} from './modules/feedback/index.mjs';
import { createNotifications } from './modules/notifications/index.mjs';
import { createFaith } from './modules/faith/index.mjs';
import { createToday } from './modules/today/index.mjs';
import {prayerBoard} from './modules/prayerboard/index.mjs';
import { createOperations } from './modules/operations/index.mjs';
import { database, configured } from './shared/database.mjs';
import { router } from './shared/http.mjs';

export function createApp({connect=database, hasDatabase=configured, clerk, providers,
  env=process.env, readProPolicy, fetcher}={}) {
  const readOnlyTest = isolatedTestProject(env);
  const policy=env.VERCEL==='1'?()=>operations.mediaPolicy():undefined;
  const identity=createIdentity(clerk,{readOnlyTest,connect,env,policy});
  const proEnabled=readProPolicy??(()=>operations.proEnabled());
  const billing=createBilling({connect,authenticate:identity.authenticate,env,fetcher,proEnabled});
  const operations=createOperations({connect,authenticate:identity.authenticate,authenticateApplicant:identity.authenticateApplicant,env,gateways:billing.gateways});
  async function authenticate(headers,withBilling=false) {
    const principal=await identity.authenticate(headers,withBilling);
    if(!withBilling)return principal;
    if(!await proEnabled())return {userId:principal.userId,access:'included',adFree:true,billingEnabled:false,proEnabled:false};
    return {...await billing.access(principal),proEnabled:true};
  }
  const journey=createJourney({connect,hasDatabase,authenticate,env,requireConsent:userId=>requireTerms?operations.requireConsent(userId):undefined,syncFirstName:env.PROMISES_PROFILE_NAME_SYNC_V2==='true'?identity.syncFirstName:undefined,syncCountry:env.PROMISES_PROFILE_COUNTRY_V2==='true'?identity.syncCountry:undefined});
  const live=liveHandler({connect,env,authenticate:async (req,withBilling)=>{
    const principal=await authenticate(req.headers,withBilling);
    if(requireTerms&&(withBilling || req.body?.action==='create')) await operations.requireConsent(principal.userId);
    return principal;
  }});
  const media=createMedia(providers,{authenticate,policy});
  // First-use acceptance is independent from optional participation in training.
  const requireTerms=env.VERCEL==='1'||readOnlyTest||env.PROMISES_REQUIRE_TERMS==='true'||(env.VERCEL_ENV==='preview'&&env.VERCEL_GIT_COMMIT_REF==='feature/promises-edge-checkin');
  const today=createToday({connect,authenticate,authenticateEditorial:identity.authenticateEditorial,env,requireConsent:requireTerms?operations.requireConsent:undefined});
  const faith=env.PROMISES_FAITH_V3==='true'?createFaith({connect,authenticate,authenticateEditorial:identity.authenticateEditorial,env,requireConsent:requireTerms?operations.requireConsent:undefined}):{};
  const partners=createPartners({connect,authenticate,env,requireConsent:requireTerms?operations.requireConsent:undefined});
  const protect=routes=>Object.fromEntries(Object.entries(routes).map(([name,run])=>[name,async(req,res)=>{
    if(requireTerms && ['POST','PUT'].includes(req.method) && name!=='stripeWebhook' && name!=='paystackWebhook'){
      try {
        const {userId}=await identity.authenticate(req.headers);
        await operations.requireConsent(userId);
      }catch(err){
        res.setHeader('Cache-Control','private, no-store');
        return res.status([401,403].includes(err.status)?err.status:503).json(
          err.code==='consent_required'?{code:err.code,error:'Please review the current terms.'}:{error:'Check your account and try again.'});
      }
    }
    return run(req,res);
  }]));
  return router([identity.routes,protect(journey.routes),journey.spiritual,{live},media.routes,protect(billing.routes),
    partners.routes,operations.routes,today,faith,prayerBoard({connect,authenticate:identity.authenticate,requireConsent:requireTerms?operations.requireConsent:undefined,env}),createFeedback({connect,authenticate,authenticateEditorial:identity.authenticateEditorial,env,requireConsent:requireTerms?operations.requireConsent:undefined}).routes,createNotifications({connect,authenticate,enabled:env.PROMISES_NOTIFICATIONS_V2==='true',boardEnabled:env.PROMISES_PRAYER_BOARD_V3==='true',requireConsent:requireTerms?operations.requireConsent:undefined}).routes],{env,connect,recordRequest:operations.recordRequest});
}
