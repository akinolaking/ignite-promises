import {bad,Problem} from '../../shared/errors.mjs';
const categories=['improvement','issue','general'],statuses=['new','acknowledged','planned','resolved','closed'];
const fields=(x,keys)=>x&&Object.keys(x).every(k=>keys.includes(k));
const text=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v);
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
export function feedbackService(store,cleanScreenshot){
 return async(owner,params,body,staff)=>{
  if(!body){
   if(!staff){const attachment=params.get('attachment');if(attachment){if(params.size!==1||!uuid(attachment))bad();const result=await store.attachment(owner,attachment);if(!result)throw new Problem(404,'Screenshot unavailable.');return result;}const exporting=params.get('export')==='1',offset=Number(params.get('offset')||0);if([...params.keys()].some(k=>!['export','offset'].includes(k)||params.getAll(k).length!==1)||params.has('export')&&!exporting||!Number.isSafeInteger(offset)||offset<0||offset>10000)bad();return store.list(owner,exporting,offset)}
   const filter={category:params.get('category'),build:params.get('build'),screen:params.get('screen'),status:params.get('status'),offset:Number(params.get('offset')||0)};
   if([...params.keys()].some(k=>!Object.hasOwn(filter,k)||params.getAll(k).length!==1)||filter.category&&!categories.includes(filter.category)||filter.status&&!statuses.includes(filter.status)||filter.build&&!/^[0-9.]{1,16}$/.test(filter.build)||filter.screen&&!/^[a-zA-Z]{1,40}$/.test(filter.screen)||!Number.isSafeInteger(filter.offset)||filter.offset<0||filter.offset>10000)bad();
   return store.staffList(owner,filter);
  }
  if(params.size)bad();
  let item;
  if(staff){
   if(body.action==='purgeExpired'&&fields(body,['action']))return {removed:await store.purge(owner)};
   if(!fields(body,['action','id','status','priority','assign','reply','incidentId'])||body.action!=='triage'||!uuid(body.id)||body.status!==undefined&&!statuses.includes(body.status)||body.priority!==undefined&&!['low','normal','high'].includes(body.priority)||body.assign!==undefined&&!['me','none'].includes(body.assign)||body.reply!==undefined&&!text(body.reply,1000)||body.incidentId!==undefined&&body.incidentId!==null&&!uuid(body.incidentId))bad();
   item=await store.staffUpdate(owner,{id:body.id,status:body.status??null,priority:body.priority??null,assign:body.assign??null,reply:body.reply?.trim()??null,linkIncident:Object.hasOwn(body,'incidentId'),incidentId:body.incidentId??null});
  }else if(body.action==='submit'){
   if(!fields(body,['action','requestKey','category','message','replyAllowed','build','platform','screen','screenshot','screenshotType'])||!categories.includes(body.category)||!text(body.message,1500)||typeof body.replyAllowed!=='boolean'||typeof body.requestKey!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(body.requestKey)||body.build!=null&&!/^[0-9.]{1,16}$/.test(body.build)||body.platform!=null&&!['android','ios','web'].includes(body.platform)||body.screen!=null&&!/^[a-zA-Z]{1,40}$/.test(body.screen))bad();
   let screenshot=null,screenshotType=null;
   if(body.screenshot!=null||body.screenshotType!=null){
    screenshot=cleanScreenshot(body.screenshot,body.screenshotType);
    if(!screenshot)bad('Choose a valid small redacted screenshot.');
    screenshotType=body.screenshotType;
   }
   item=await store.submit(owner,{...body,message:body.message.trim(),build:body.build??null,platform:body.platform??null,screen:body.screen??null,screenshot,screenshotType});
   if(item?.limited)throw new Problem(429,'Daily feedback limit reached. Try again tomorrow.');
   if(!item)throw new Problem(409,'Feedback changed after submission. Start a new report.');

  }else if(body.action==='withdraw'&&fields(body,['action','id'])&&uuid(body.id))item=await store.withdraw(owner,body.id);
  else bad();
  if(!item)throw new Problem(404,'Feedback unavailable.');
  return {item};
 };
}
