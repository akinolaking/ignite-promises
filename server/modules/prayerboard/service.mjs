import {bad,Problem} from '../../shared/errors.mjs';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const clean=(x,n)=>typeof x==='string'&&x.trim().length>0&&x.trim().length<=n&&!/[<>\p{Cc}\p{Cf}]/u.test(x.replaceAll('\n',''))?x.trim():bad('Check your text.');
const noContact=x=>{if(/(?:https?:|www\.|@|\d(?:[\s()-]*\d){7})/i.test(x))bad('Remove links, contact details and identifying information.');return x;};
const id=x=>typeof x==='string'&&uuid.test(x)?x:bad();
const day=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x&&x<=new Date().toISOString().slice(0,10)?x:bad('Choose an actual date.');
const confirm=x=>x===true?true:bad('Confirm your choice.');
const roleAge=x=>Number.isInteger(x)&&x>=0&&x<60;
const allowed=(body,fields)=>{if(Object.keys(body).some(k=>k!=='action'&&!fields.includes(k)))bad();};
export function boardService({repository,env,gatheringPassage}){
 const refs=x=>Array.isArray(x)&&x.length<=5&&new Set(x).size===x.length&&x.every(y=>!!gatheringPassage(y))?x:bad('Choose available Scripture passages.');
 const admins=(env.PROMISES_SUPER_ADMINS||'').split(',').map(x=>x.trim());
 const directory=(()=>{try{return JSON.parse(env.PROMISES_MINISTERS||'[]').filter(x=>typeof x.id==='string'&&typeof x.name==='string'&&typeof x.ministry==='string').map(({id,name,ministry})=>({id,name,ministry}));}catch{return [];}})();
 const ministers=directory.map(x=>x.id);
 const run=async(principal,op,item,data,staff)=>{
  const userId=principal.userId;
  if(staff&&(!admins.includes(userId)||!(roleAge(principal.factorAge)||principal.staffVerificationMethod==='clerk_email_code'&&roleAge(principal.staffVerificationAge))))throw new Problem(403,'Staff verification required.','mfa_required');
  const result=await repository({userId,op,item,data,staff,knownMinister:ministers.includes(userId)});
  if(result?.error)throw new Problem(result.error==='rate'?429:result.error==='conflict'?409:403,'This prayer action is no longer available.');
  if(!result)throw new Problem(503,'Prayer support is unavailable.');
  if(staff&&op==='moderation')result.ministers=[...(result.ministers||[]),...directory.filter(x=>!(result.ministers||[]).some(y=>x.id===y.id))];
  return result;
 };
 return async (principal,body,staff)=>{
  if(!body)return run(principal,staff?'moderation':'home',null,{},staff);
  let data={},item=null;const op=body.action;
  const staffOps=['approveWarrior','revokeWarrior','approveRequest','returnRequest','pin','unpin','expire','approveReply','returnReply','declineReply','resolveReport','assignFollowup'];
  if(staff!==staffOps.includes(op))throw new Problem(403,'This action is not available.');
  if(['decisionLoad','decisionSave','decisionDelete','salvationFollowup','withdrawFollowup','assignFollowup'].includes(op)&&env.PROMISES_DECISION_V3!=='true')throw new Problem(404,'Decision backup is not enabled.');
  if(!['decisionLoad','decisionSave','decisionDelete','salvationFollowup','withdrawFollowup','assignFollowup','moderation'].includes(op)&&env.PROMISES_PRAYER_BOARD_V3!=='true')throw new Problem(404,'Prayer Board is not enabled.');
  if(op==='decisionLoad'||op==='decisionDelete'){allowed(body,[]);}
  else if(op==='decisionSave'){allowed(body,['date','confirmed']);data={date:body.date===null?null:day(body.date),confirmed:confirm(body.confirmed)};}
  else if(op==='board'||op==='withdrawWarrior'){allowed(body,[]);}
  else if(op==='applyWarrior'){allowed(body,['conduct','safeguarding']);data={conduct:confirm(body.conduct),safeguarding:confirm(body.safeguarding)};}
  else{
   item=id(body.id);
   if(op==='salvationFollowup'){allowed(body,['id','message','window','confirmed']);if(!['Morning','Afternoon','Evening','Any'].includes(body.window))bad();data={message:noContact(clean(body.message,800)),window:body.window,confirmed:confirm(body.confirmed)};}
   else if(op==='assignFollowup'){allowed(body,['id','recipient','checked']);if(typeof body.recipient!=='string'||!/^user_[a-zA-Z0-9_]{1,100}$/.test(body.recipient))bad();data={recipient:body.recipient,checked:confirm(body.checked),verifiedMinisters:ministers};}
   else if(op==='submit'||op==='revise'){
    allowed(body,op==='submit'?['id','intention','category','confirmed','notify']:['id','intention','confirmed']);
    data={intention:noContact(clean(body.intention,800)),confirmed:confirm(body.confirmed)};
    if(op==='submit'){if(!['general','health','family','faith','work','gratitude'].includes(body.category)||typeof body.notify!=='boolean')bad();data.category=body.category;data.notify=body.notify;}
   }else if(op==='reply'||op==='reviseReply'){
    allowed(body,op==='reply'?['id','replyId','prayer','refs','confirmed']:['id','prayer','refs','confirmed']);
    data={prayer:noContact(clean(body.prayer,1600)),refs:refs(body.refs),confirmed:confirm(body.confirmed)};
    if(op==='reply')data.replyId=id(body.replyId);
   }else if(op==='answered'){
    allowed(body,['id','date','testimony','close']);if(typeof body.close!=='boolean')bad();data={date:day(body.date),testimony:body.testimony?clean(body.testimony,500):'',close:body.close};
   }else if(op==='link'){allowed(body,['id','linkId']);if(typeof body.linkId!=='string'||!/^[-a-zA-Z0-9]{1,80}$/.test(body.linkId))bad();data={linkId:body.linkId};}
   else if(['returnRequest','returnReply','report'].includes(op)){allowed(body,['id','reason']);data={reason:clean(body.reason,300)};}
   else if(['approveRequest','approveReply','approveWarrior'].includes(op)){allowed(body,['id','checked']);data={checked:confirm(body.checked)};if(op==='approveReply')data.verifiedMinisters=ministers;}
   else if(['withdraw','close','undo','finish','pin','unpin','expire','revokeWarrior','declineReply','resolveReport','withdrawFollowup'].includes(op))allowed(body,['id']);
   else bad();
  }
  return run(principal,op,item,data,staff);
 };
}
