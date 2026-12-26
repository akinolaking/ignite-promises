import { endpoint,readBody } from '../../shared/http.mjs';
import { Problem } from '../../shared/errors.mjs';
export function notificationRoutes({service,authenticate,enabled,requireConsent}) {
  return {notifications:endpoint(['GET','POST'],async req=>{
    if(!enabled)throw new Problem(404,'Notifications are not yet available.');
    const {userId}=await authenticate(req.headers);
    if(requireConsent)await requireConsent(userId);
    return service(userId,req.params,req.method==='POST'?readBody(req,['action','id']):null);
  })};
}
