import { createHash, randomUUID } from 'node:crypto';
import { Problem, bad } from '../../shared/errors.mjs';

const version='2026-12-14';
const validId = x => typeof x==='string' && /^user_[a-zA-Z0-9]{2,100}$/.test(x);
const uuid = value => {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value)) bad();
  return value;
};
const member = userId => ({userId,role:'member'});
const missing = () => { throw new Problem(409,'This item is no longer available. Refresh and try again.'); };
function text(s,max) {
  if (typeof s!=='string' || !s.trim() || s.length>max ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(s)) bad('Check your message.');
  return s.trim();
}
function allowed(body, fields) {
  if (Object.keys(body).some(k=>k!=='action'&&!fields.includes(k))) bad();
}
function directory(env) {
  let list;
  try { list=JSON.parse(env.PROMISES_MINISTERS || '[]'); } catch { return []; }
  if (!Array.isArray(list)) return [];
  return list.filter(x=>validId(x?.id)&&[x.name,x.ministry].every(v=>typeof v==='string' && v.trim() && v.length<=100))
    .map(({id,name,ministry}) => ({
      id,name,ministry,key:createHash('sha256').update(JSON.stringify([id,name,ministry])).digest('hex').slice(0,32)
    }));
}
function requireMfa({factorAge}) {
  if(!Number.isInteger(factorAge)||factorAge<0||factorAge>60)
    throw new Problem(403,'Sign in again with two-step verification.','mfa_required');
}
export function operationsService(store,env) {
  const has=(key,userId)=>validId(userId) && (env[key]||'').split(',').map(x=>x.trim()).includes(userId);
  const admin=id=>has('PROMISES_SUPER_ADMINS',id);
  const reviewer=id=>has('PROMISES_REVIEWERS',id);
  function denied() { throw new Problem(403,'You do not have access to this workspace.','staff_required'); }
  async function requireConsent(userId) {
    if ((await store.consent(member(userId)))?.version!==version)
      throw new Problem(403,'Please review the current terms and privacy notice.','consent_required');
  }
  async function account({userId},body) {
    const ctx=member(userId);

    if (!body) {
      const {consent,requests,resources}=await store.home(ctx);
      const ministers=await activeDirectory(ctx);
      return {
        version,consent,resources, ministers:ministers.map(({key,name,ministry})=>({key,name,ministry})),
        requests:requests.map(({recipient,prompted,...row})=>{
          const minister=ministers.find(m=>m.id===recipient);
          return {...row,minister:minister?.name,recipientKey:minister?.key,
            needsHandover:row.kind==='care'&&['open','accepted'].includes(row.status)&&(prompted||!minister)};
        })
      };
    }
    if (body.action==='consent') {
      allowed(body,['version','accepted','privacy','training']);
      if(body.version!==version||body.accepted!==true||body.privacy!==true||typeof body.training!=='boolean')
        bad('Review the current terms and privacy notice.');
      return store.accept(ctx,version,body.training);
    }
    if(body.action==='withdraw') {
      allowed(body,['id']);
      return await store.withdraw(ctx,uuid(body.id)) ?? missing();
    }
    if(body.consent!==true) bad('Confirm what you would like to share.');
    const requestId=uuid(body.requestId);
    let recipient=null,payload;
    if(body.action==='care'||body.action==='reroute'){
      allowed(body,['requestId','minister','message','consent',...(body.action==='reroute'?['id']:[])]);
      if(typeof body.minister!=='string'||!/^[a-f0-9]{32}$/.test(body.minister))bad();
      const ministers=await activeDirectory(ctx);
      const selected=ministers.find(m=>m.key===body.minister);
      if(!selected) bad('Select an available minister.');
      recipient=selected.id;
      payload={message:text(body.message,800),recipientName:selected.name,ministry:selected.ministry,version};
    } else if (body.action==='report') {
      allowed(body,['requestId','prayer','ref','model','reason','consent']);
      if(!['alignment','harmful','other'].includes(body.reason)||
         !['authored','local','generated','edited'].includes(body.model)) bad();
      const revision={local:'guided-v2',generated:'browser-prompt-v1',edited:'member-v1',authored:'authored-v1'}[body.model];
      payload={prayer:text(body.prayer,2000),ref:text(body.ref,120),model:body.model,revision,reason:body.reason,version};
    } else bad();
    await requireConsent(userId);
    if(body.action==='reroute'){
      payload.previous=uuid(body.id);
      return await store.reroute(ctx,body.id,{requestId,recipient,payload})??missing();
    }
    const row=await store.open(ctx,{requestId,kind:body.action,recipient,payload});
    if(!row) throw new Problem(429,'This request could not be submitted. Please try later.');
    return row;
  }
  async function activeDirectory(ctx){
    const known=directory(env);
    const active=await store.ministers(ctx);
    for(const m of active)if(!known.some(x=>x.id===m.id)){
      const key=createHash('sha256').update(JSON.stringify([m.id,m.name,m.ministry])).digest('hex').slice(0,32);
      known.push({...m,key});
    }
    return known.filter(x=>x.id!==ctx.userId);
  }
  async function recordRequest({requestId,route,method,status,elapsedMs}={}){
    if(!Number.isInteger(status)||status<100||status>599||!Number.isFinite(elapsedMs)||elapsedMs<0)return false;
    const accepted=['config','account','me','entries','operations','cockpit','ministry','partners','billing','stripeWebhook','paystackWebhook','live','media'];
    await store.record({
      requestId:typeof requestId==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(requestId)?requestId:randomUUID(),
      route:accepted.includes(route)?route:'unknown',method:['GET','POST','PUT','DELETE'].includes(method)?method:'OTHER',
      status,elapsedMs:Math.min(900000,Math.round(elapsedMs))
    });
    return true;
  }
  async function mediaPolicy(){
    try {
      const active=await store.policy();
      return {scripture:active.scripture===true,music:active.music===true,generated:active.generated===true};
    }catch{return {scripture:false,music:false,generated:false}}
  }
  async function join(userId,body){
    allowed(body,['id']);
    return await store.assignmentChange({userId,role:'invitee'},uuid(body.id),body.action)??missing();
  }
  async function cockpit(principal,body) {
    requireMfa(principal);
    const {userId}=principal;
    const isAdmin=admin(userId);
    if(['acceptInvite','declineInvite'].includes(body?.action))return join(userId,body);
    let ctx={userId,role:'admin'};
    if(isAdmin){
      if(!body)return {role:'admin',...await store.dashboard(ctx)};
      if(body.action==='invite'){
        allowed(body,['user','scope','name','ministry','verified','checked']);
        const {user,scope,verified,checked}=body;
        if(!validId(user)||user===userId||admin(user)||reviewer(user)||directory(env).some(x=>x.id===user)||
            !['minister','technical','safeguarding','reviewer'].includes(scope)||verified!==true||
            typeof checked!=='boolean'||(!checked&&['minister','safeguarding'].includes(scope)))bad();
        const name=text(body.name,80);
        const ministry=scope==='minister'?text(body.ministry,100):null;
        if(await store.reviewer(member(user)))missing();
        return await store.invite(ctx,{user,scope,name,ministry,checked})??missing();
      }
      if(body.action==='offboard'){
        allowed(body,['id']);
        return await store.assignmentChange(ctx,uuid(body.id),body.action)??missing();
      }
      if(body.action==='stop'){
        allowed(body,['handle','reason']);
        if(typeof body.handle!=='string'||!/^[0-9a-f]{64}$/.test(body.handle)||
          !['safety','rights','abuse'].includes(body.reason))bad();
        return await store.stop(ctx,body.handle,body.reason)??missing();
      }
      if(body.action==='reviewLive'){
        allowed(body,['id']);
        return await store.resolveLive(ctx,uuid(body.id))??missing();
      }
      if(body.action==='control'){
        allowed(body,['provider','enabled']);
        if(!['scripture','music','generated'].includes(body.provider)||typeof body.enabled!=='boolean')bad();
        return await store.control(ctx,body.provider,body.enabled)??missing();
      }
      if(body.action==='reviewResource'){
        allowed(body,['id','status']);
        if(!['published','rejected','retired'].includes(body.status))bad();
        return await store.reviewResource(ctx,uuid(body.id),body.status)??missing();
      }
      // Existing grants can only be revoked. All new access requires acceptance.
      if(body.action==='revoke'){
        allowed(body,['reviewer']);
        if(!validId(body.reviewer)||body.reviewer===userId||admin(body.reviewer)||reviewer(body.reviewer))bad();
        return await store.access(ctx,body.reviewer,false)??missing();
      }
      if(body.action==='grant')bad('Issue a staff invitation.');
    }else{
      if(['invite','offboard','stop','reviewLive','control','reviewResource','grant','revoke'].includes(body?.action))denied();
      if(reviewer(userId))ctx={userId,role:'reviewer'};
      else {
        const grant=await store.assignment(member(userId));
        if(grant&&!grant.accepted){
          if(body)denied();
          return {role:'invited',invitation:grant};
        }
        if(grant?.accepted&&grant.scope!=='minister')ctx={userId,role:grant.scope,assignment:grant.id};
        else if(!grant&&await store.reviewer(member(userId)))ctx={userId,role:'reviewer',delegated:true};
        else denied();
      }
    }
    if(ctx.role==='reviewer'){
      if(!body)return {role:'reviewer',cases:await store.inbox(ctx)};
      if(!['flag','resolve'].includes(body.action))denied();
      allowed(body,['id']);
      const flag=body.action==='flag';
      return await store.change(ctx,{id:uuid(body.id),status:flag?'flagged':'resolved',
        from:flag?['open']:['open','flagged']})??missing();
    }
    if(!body&&ctx.role==='safeguarding')return {role:ctx.role,alerts:await store.safeguard(ctx)};
    if(!body&&ctx.role==='technical')return {role:ctx.role,...await store.technical(ctx)};
    if(['claimAlert','promptHandover'].includes(body?.action)&&(isAdmin||ctx.role==='safeguarding')){
      allowed(body,['id']);
      if(body.action==='promptHandover')return await store.prompt(ctx,uuid(body.id))??missing();
      return await store.escalate(ctx,uuid(body.id),true)??missing();
    }
    if(isAdmin||ctx.role==='technical'){
      if(body?.action==='incident'){
        allowed(body,['category','priority']);
        if(!['audio','billing','accounts','ai','sync','security'].includes(body.category)||!['urgent','standard'].includes(body.priority))bad();
        return await store.incident(ctx,body)??missing();
      }
      if(['claimIncident','resolveIncident'].includes(body?.action)){
        allowed(body,['id']);
        return await store.incident(ctx,{action:body.action,id:uuid(body.id)})??missing();
      }
    }
    denied();
  }
  async function ministry(principal,body) {
    requireMfa(principal);
    const {userId}=principal;
    const ctx={userId,role:'minister'};
    if(!directory(env).some(x=>x.id===userId)){
      const grant=await store.assignment(member(userId));
      if(!grant||grant.scope!=='minister')denied();
      if(!grant.accepted){
        if(!body)return {invitation:grant};
        if(['acceptInvite','declineInvite'].includes(body.action))return join(userId,body);
        denied();
      }
      ctx.assignment=grant.id;
    }
    if(!body)return store.inbox(ctx);
    if(body.action==='submitResource'){
      allowed(body,['title','content']);
      const title=text(body.title,100),content=text(body.content,3000);
      if(/(?:https?:|www\.|[<>]|@|\d(?:[\s()-]*\d){7})/i.test(title+' '+content))bad('Submit plain text without contact details or links.');
      return await store.submitResource(ctx,title,content)??missing();
    }
    const id=uuid(body.id);
    allowed(body,body.action==='reply'?['id','reply']:['id']);
    if(body.action==='escalate')return await store.escalate(ctx,id,false)??missing();
    const fields=body.action==='accept'?{status:'accepted',from:['open']}:
      body.action==='reply'?{status:'responded',from:['accepted'],reply:text(body.reply,1000)}:
      body.action==='close'?{status:'closed',from:['responded']}:bad();
    return await store.change(ctx,{id,...fields})??missing();
  }
  return {account,cockpit,ministry,requireConsent,recordRequest,mediaPolicy};
}
