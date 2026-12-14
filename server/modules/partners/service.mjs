import { randomBytes, createHash } from 'node:crypto';
import { bad, Problem } from '../../shared/errors.mjs';

const digest = token => createHash('sha256').update(token).digest('hex');
function validateName(value) {
  if (typeof value !== 'string' || !/^[\p{L}\p{M}\p{N} .’'-]{1,50}$/u.test(value) || !value.trim()) bad('Enter a first name.');
  return value.trim();
}
export function partnerService(store, moods) {
  return async ({userId,adFree}, body) => {
    const db=await store(userId);
    if (!body) return {links: await db.list()};
    const {action,token,name,moodId,ownerId}=body;
    if (action==='stop') {
      if (ownerId!==undefined && (typeof ownerId!=='string'||!/^user_[a-zA-Z0-9]{1,100}$/.test(ownerId))) bad();
      await db.stop(ownerId ?? userId);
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
      if (!(await db.invite(validateName(name),digest(code))).length) throw new Problem(409,'End the current invitation first.');
      return {token:code};
    }
    if (action==='visible'||action==='ghost') {
      if (!(await db.ghost(action==='ghost')).length) bad('An accepted invitation is required.');
      return {ghost:action==='ghost'};
    }
    if (action==='share') {
      const mood=moods.find(m=>m.id===moodId);
      if (!mood || !(await db.share(mood.label)).length) bad('Sharing is unavailable.');
      return {shared:true};
    }
    bad();
  };
}
