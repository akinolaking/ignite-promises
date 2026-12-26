import {endpoint,readBody} from '../../shared/http.mjs';
import {bad} from '../../shared/errors.mjs';
export function boardRoutes({service,authenticate,requireConsent,enabled}){
 if(!enabled)return {};
 const route=staff=>endpoint(['GET','POST'],async req=>{
  if(req.params.size)bad();
  const principal=await authenticate(req.headers,false);
  const body=req.method==='POST'?readBody(req,['action','id','intention','category','confirmed','notify','conduct','safeguarding','reason','checked','prayer','refs','replyId','date','testimony','close','linkId','message','window','recipient']):null;
  if(requireConsent&&!['withdraw','close','report','withdrawWarrior','decisionDelete','withdrawFollowup'].includes(body?.action))await requireConsent(principal.userId);
  return service(principal,body,staff);
 });
 return {prayerBoard:route(false),prayerBoardStaff:route(true)};
}
