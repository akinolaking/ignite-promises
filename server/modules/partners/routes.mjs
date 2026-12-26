import { endpoint,readBody } from '../../shared/http.mjs';
import {Problem} from '../../shared/errors.mjs';

const protective=new Set(['quiet','stop','clear','revoke','block','decline']);
const paid=new Set(['ghost']);

export function partnerRoutes({service,authenticate,requireConsent}) {
  return {partners:endpoint(['GET','POST'], async req => {
    const body=req.method==='POST'?readBody(req,['action','name','token','moodId','ownerId','id','confirmedAt','scope','moment','at','code']):null;
    const principal=await authenticate(req.headers,paid.has(body?.action));
    if (requireConsent&&!protective.has(body?.action)) {
      try {await requireConsent(principal.userId);}
      catch(err){
        if(body||err.code!=='consent_required')throw err;
        // A pending notice must never force consent before revocation. Supply
        // only the fields needed to identify and end the affected links.
        const {links,quiet}=await service(principal,null);
        return {links:links.map(({linkId,id,name,owner,pending})=>({linkId,id,name,owner,pending})),
          blocks:[],quiet:!!quiet,consentRequired:true};
      }
    }
    return service(principal,body);
  })};
}

export function prayerShareRoutes({authenticate,requireConsent,service,enabled=false}){
  return {prayerShares:endpoint(['GET','POST'],async req=>{
    const body=req.method==='POST'?readBody(req,['action','id','link','requestKey','text','confirmed']):null;
    const principal=await authenticate(req.headers,false);
    if(!enabled&&body?.action!=='revoke')throw new Problem(404,'Prayer sharing is not available.');
    // Existing shared content must remain revocable even after a feature
    // rollback or new privacy notice. New reads/writes need current consent.
    if(body?.action!=='revoke'&&requireConsent)await requireConsent(principal.userId);
    return service(principal,body);
  })};
}
