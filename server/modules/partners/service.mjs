import { randomBytes, createHash } from 'node:crypto';
import { bad, Problem } from '../../shared/errors.mjs';

const digest = token => createHash('sha256').update(token).digest('hex');
const isId = value => typeof value==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
function validateName(value) {
  if (typeof value !== 'string' || !/^[\p{L}\p{M}\p{N} .’'-]{1,50}$/u.test(value) || !value.trim()) bad('Enter a first name.');
  return value.trim();
}
export function partnerService(store, moods) {
  return async ({userId,adFree}, body) => {
    const db=await store(userId);
    if (!body) {
      const [links,blocks]=await Promise.all([db.list(),db.blocks()]);
      // Installed clients send the received link's `id` back as ownerId.
      // Use an opaque per-invitation value instead of exposing a Clerk ID.
      return {links:links.map(link=>({...link,id:link.linkId})),blocks};
    }
    const {action,token,name,moodId,ownerId,id=null}=body;
    if (id!==null&&!isId(id)) bad();
    if (['ack','block','unblock','clear'].includes(action)) {
      if (!id) bad();
      const ok=action==='block' ? (await db.block(id))[0]?.blocked :
        action==='ack' ? (await db.ack(id))[0]?.seen :
        action==='unblock' ? (await db.unblock(id)).length : (await db.share(null,id)).length;
      if (!ok) throw new Problem(409,'Refresh your partnerships and try again.');
      return {updated:true};
    }
    if (action==='stop') {
      if (ownerId!==undefined && (id!==null || (!isId(ownerId) &&
          (typeof ownerId!=='string'||!/^user_[a-zA-Z0-9]{1,100}$/.test(ownerId))))) bad();
      const target=isId(ownerId)?ownerId:id;
      if (!(await db.stop(target?userId:ownerId??userId,target)).length) throw new Problem(409,'This partnership has already ended.');
      return {stopped:true};
    }
    if (action==='accept') {
      if (typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token)) bad();
      const [row]=await db.accept(digest(token),validateName(name));
      if (!row?.accepted) throw new Problem(409,'This invitation is no longer available.');
      return {accepted:true};
    }
    if (!adFree && action!=='visible') throw new Problem(403,'This action requires Pro.');
    if (action==='invite') {
      const code=randomBytes(32).toString('hex');
      const [invite]=await db.invite(validateName(name),digest(code));
      if (!invite) throw new Problem(409,'End the current invitation first.');
      return {token:code,linkId:invite.linkId};
    }
    if (action==='visible'||action==='ghost') {
      if (!(await db.ghost(action==='ghost',id)).length) bad('An accepted invitation is required.');
      return {ghost:action==='ghost'};
    }
    if (action==='share') {
      const mood=moods.find(m=>m.id===moodId);
      if (!mood || !(await db.share(mood.label,id)).length) bad('Sharing is unavailable.');
      return {shared:true};
    }
    bad();
  };
}
