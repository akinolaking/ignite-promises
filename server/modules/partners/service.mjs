import { randomBytes, createHash } from 'node:crypto';
import { bad, Problem } from '../../shared/errors.mjs';

const digest = token => createHash('sha256').update(token).digest('hex');
const isToken = value => typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const isId = value => typeof value==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
const allowed={
  invite:['name'],accept:['name','token'],decline:['token'],stop:['id','ownerId'],
  verify:['id','code'],quiet:[],return:[],clear:['id'],block:['id'],unblock:['id'],ack:['id'],
  ghost:['id'],visible:['id'],revoke:['id'],
  prepare:['id','moodId','confirmedAt','scope'],share:['id','moodId','confirmedAt','scope','token'],
  pray:['id','moment'],check:['id','moment'],call:['id','moment'],reschedule:['id','moment','at'],
  acceptCall:['id','moment'],declineCall:['id','moment']
};
function validateName(value) {
  if (typeof value !== 'string' || !/^[\p{L}\p{M}\p{N} .’'-]{1,50}$/u.test(value) || !value.trim()) bad('Enter a first name.');
  return value.trim();
}
const unavailable=()=>{throw new Problem(409,'Refresh your partnerships and try again.');};
export function partnerService(store, moods) {
  return async ({userId,adFree}, body) => {
    const db=await store(userId);
    if (!body) {
      const [links,blocks,quiet]=await Promise.all([db.list(),db.blocks(),db.quiet()]);
      // Do not expose a Clerk identifier, including to older installed clients.
      return {links:quiet?[]:links.map(link=>({...link,id:link.linkId})),blocks,...(quiet?{quiet:true}:{})};
    }
    const {action,token,name,moodId,ownerId,id=null,confirmedAt,scope,moment,code,at}=body;
    if (typeof action!=='string'||!Object.hasOwn(allowed,action)||
        Object.keys(body).some(k=>k!=='action'&&!allowed[action].includes(k))||
        (id!==null&&!isId(id))) bad();
    if (['quiet','return'].includes(action)) {
      if (!(await db.setQuiet(action==='quiet'))[0]?.updated) unavailable();
      return {quiet:action==='quiet'};
    }
    if (['ack','block','unblock','clear','revoke'].includes(action)) {
      if (!id) bad();
      const ok=action==='block' ? (await db.block(id))[0]?.blocked :
        action==='ack' ? (await db.ack(id))[0]?.seen :
        action==='unblock' ? (await db.unblock(id)).length : await db.command(action,id);
      if (!ok) unavailable();
      return {updated:true};
    }
    if (action==='stop') {
      if (ownerId!==undefined && (id!==null || (!isId(ownerId) &&
          (typeof ownerId!=='string'||!/^user_[a-zA-Z0-9]{1,100}$/.test(ownerId))))) bad();
      const target=isId(ownerId)?ownerId:id;
      if (!(await db.stop(target?userId:ownerId??userId,target)).length) throw new Problem(409,'This partnership has already ended.');
      return {stopped:true};
    }
    if (action==='accept'||action==='decline') {
      if (!isToken(token)) bad();
      if (action==='decline') {
        // Identical result on stale, replayed or unrecognised links.
        await db.decline(digest(token));
        return {declined:true};
      }
      const [row]=await db.accept(digest(token),validateName(name));
      if (!row?.accepted) throw new Problem(409,'This invitation is no longer available.');
      return {accepted:true,awaitingConfirmation:true};
    }
    if (allowed[action].includes('moment')) {
      if(!id||!isId(moment))bad();
      if(action==='reschedule'&&(!Number.isSafeInteger(at)||at<Date.now()+60000||at>Date.now()+86400000))bad();
      if(!await db.command(action,id,{moment,at:at?new Date(at).toISOString():null}))unavailable();
      return {updated:true};
    }
    if (!adFree && action==='ghost') throw new Problem(403,'This action requires Pro.');
    if (action==='invite') {
      const secret=randomBytes(32).toString('hex');
      const [invite]=await db.invite(validateName(name),digest(secret));
      if (!invite) throw new Problem(409,'Check quiet mode and your existing invitations.');
      return {token:secret,linkId:invite.linkId};
    }
    if (action==='verify') {
      if (!id||typeof code!=='string'||!/^[a-f0-9]{8}$/i.test(code)) bad('Enter the eight-character code.');
      if (!await db.command(action,id,{proof:code.toLowerCase()})) throw new Problem(409,'Check the code and invitation expiry.');
      return {verified:true};
    }
    if (action==='visible'||action==='ghost') {
      // Older clients can omit the identifier for their single verified link.
      const target=id||(await db.list()).find(row=>row.owner)?.linkId;
      if (!target||!await db.command(action,target)) bad('A confirmed prayer partner is required.');
      return {ghost:action==='ghost'};
    }
    if (action==='prepare'||action==='share') {
      const mood=moods.find(m=>m.id===moodId);
      if (!id||!mood||!Number.isSafeInteger(confirmedAt)||!['once','week','continue'].includes(scope)||
          action==='share'&&!isToken(token)) bad('Confirm a new feeling before sharing.');
      // No journal or raw check-in is submitted. The user explicitly approves a
      // label. The second request is single-use and bound to this exact choice.
      const nonce=action==='prepare'?randomBytes(32).toString('hex'):token;
      const proof=digest(JSON.stringify(['partner-v2',userId,id,moodId,confirmedAt,scope,nonce]));
      if (!await db.command(action,id,{proof,label:mood.label,confirmedAt,scope}))
        throw new Problem(409,'Sharing expired or changed. Check your partner and confirm a new feeling.');
      return action==='prepare'?{token:nonce}:{shared:true};
    }
    bad();
  };
}

const localId=value=>typeof value==='string'&&/^[a-zA-Z0-9-]{1,80}$/.test(value);
export function prayerShareService(store){
  return async ({userId},body)=>{
    const db=await store(userId);
    if(!body)return {shares:await db.prayerShares()};
    if(body.action==='revoke'){
      if(!isId(body.id)||Object.keys(body).some(k=>!['action','id'].includes(k)))bad();
      await db.revokePrayerShare(body.id);
      return {revoked:true};
    }
    if(body.action!=='share'||!isId(body.link)||!localId(body.requestKey)||body.confirmed!==true||
      typeof body.text!=='string'||!body.text.trim()||Array.from(body.text).length>500||
      Object.keys(body).some(k=>!['action','link','requestKey','text','confirmed'].includes(k)))bad();
    const id=await db.sharePrayer(body.link,body.requestKey,body.text.trim());
    if(!id)throw new Problem(409,'Refresh your confirmed prayer partner and try again.');
    return {shared:true,id};
  };
}
