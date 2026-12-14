import { createHash } from 'node:crypto';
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
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(s)) bad('Check your message.');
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
    const ministers=directory(env).filter(x=>x.id!==userId);
    if (!body) {
      const {consent,requests}=await store.home(ctx);
      return {
        version,consent, ministers:ministers.map(({key,name,ministry})=>({key,name,ministry})),
        requests:requests.map(({recipient,...row})=>({
          ...row,minister:ministers.find(m=>m.id===recipient)?.name
        }))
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
    if(body.action==='care'){
      allowed(body,['requestId','minister','message','consent']);
      const selected=ministers.find(m=>m.key===body.minister);
      if(!selected) bad('Select an available minister.');
      recipient=selected.id;
      payload={message:text(body.message,800),recipientName:selected.name,ministry:selected.ministry,version};
    } else if (body.action==='report') {
      allowed(body,['requestId','prayer','ref','model','reason','consent']);
      if(!['alignment','harmful','other'].includes(body.reason)||
         !['authored','local','generated','edited'].includes(body.model)) bad();
      payload={prayer:text(body.prayer,2000),ref:text(body.ref,120),model:body.model,reason:body.reason,version};
    } else bad();
    await requireConsent(userId);
    const row=await store.open(ctx,{requestId,kind:body.action,recipient,payload});
    if(!row) throw new Problem(429,'This request could not be submitted. Please try later.');
    return row;
  }
  async function cockpit(principal,body) {
    requireMfa(principal);
    const {userId}=principal;
    const isAdmin=admin(userId);
    if (isAdmin && !body) return {role:'admin',...await store.dashboard({userId,role:'admin'})};
    if(body?.action==='stop'){
      if(!isAdmin) denied();
      allowed(body,['handle','reason']);
      if(typeof body.handle!=='string'||!/^[0-9a-f]{64}$/.test(body.handle)||
        !['safety','rights','abuse'].includes(body.reason)) bad();
      return await store.stop({userId,role:'admin'},body.handle,body.reason) ?? missing();
    }
    if(body?.action==='grant'||body?.action==='revoke'){
      if(!isAdmin) denied();
      allowed(body,['reviewer']);
      if(!validId(body.reviewer)||body.reviewer===userId||admin(body.reviewer)||reviewer(body.reviewer)) bad();
      return await store.access({userId,role:'admin'},body.reviewer,body.action==='grant') ?? missing();
    }
    if (!reviewer(userId) && !await store.reviewer(member(userId))) denied();
    const ctx={userId,role:'reviewer',delegated:!reviewer(userId)};
    if (!body) return {role:'reviewer',cases:await store.inbox(ctx)};
    allowed(body,['id']);
    if(!['flag','resolve'].includes(body.action)) bad();
    const flag=body.action==='flag';
    return await store.change(ctx,{id:uuid(body.id),status:flag?'flagged':'resolved',
      from:flag?['open']:['open','flagged']}) ?? missing();
  }
  async function ministry(principal,body) {
    requireMfa(principal);
    const {userId}=principal;
    if(!directory(env).some(x=>x.id===userId)) denied();
    const ctx={userId,role:'minister'};
    if(!body) return {cases:await store.inbox(ctx)};
    const id=uuid(body.id);
    allowed(body,body.action==='reply'?['id','reply']:['id']);
    const fields=body.action==='accept'?{status:'accepted',from:['open']}:
      body.action==='reply'?{status:'responded',from:['accepted'],reply:text(body.reply,1000)}:
      body.action==='close'?{status:'closed',from:['responded']}:bad();
    return await store.change(ctx,{id,...fields}) ?? missing();
  }
  return {account,cockpit,ministry,requireConsent};
}
