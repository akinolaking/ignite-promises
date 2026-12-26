import {endpoint,readBody} from '../../shared/http.mjs';
import {Problem} from '../../shared/errors.mjs';
export function feedbackRoutes({service,authenticate,authenticateEditorial,env,requireConsent}){
 const handler=staff=>endpoint(['GET','POST'],async req=>{
  if(env.PROMISES_FEEDBACK_V1!=='true')throw new Problem(404,'Feedback unavailable.');
  const principal=staff?await authenticateEditorial(req.headers):await authenticate(req.headers);
  if(staff){
   const admins=(env.PROMISES_SUPER_ADMINS||'').split(',').map(x=>x.trim()),max=req.method==='POST'?5:60;
   const recent=age=>Number.isInteger(age)&&age>=0&&age<=max;
   if(!admins.includes(principal.userId))throw new Problem(403,'Administrator access required.','staff_required');
   if(!recent(principal.factorAge)&&!(principal.staffVerificationMethod==='clerk_email_code'&&recent(principal.staffVerificationAge)&&principal.staffVerificationAge<max))throw new Problem(403,'Verify staff access again.','mfa_required');
  }
  const body=req.method==='POST'?readBody(req,['action','requestKey','category','message','replyAllowed','build','platform','screen','screenshot','screenshotType','id','status','priority','assign','reply','incidentId']):null;
  if(!staff&&body?.action!=='withdraw'&&requireConsent)await requireConsent(principal.userId);
  return service(principal.userId,req.params,body,staff);
 });
 return {feedback:handler(false),feedbackStaff:handler(true)};
}
