import {Problem,bad} from '../../shared/errors.mjs';
const kinds=['article','study','series','book','message'];
const slots=['book-month','message-week','message-month'];
const id=v=>{if(typeof v!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v))bad();return v};
const text=(v,max,optional=false)=>{if(optional&&(v==null||v===''))return '';if(typeof v!=='string'||!v.trim()||Array.from(v.trim()).length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(v))bad('Check the content.');return v.trim()};
function link(v){if(!v)return '';const s=text(v,300,true);let url;try{url=new URL(s)}catch{bad('Use a valid HTTPS link.')};if(url.protocol!=='https:'||url.username||url.password||url.hash)bad('Use a valid HTTPS link.');return url.href}
export function validateResource(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['kind','title','summary','body','topic','references','sourceUrl','sourceTitle','sourceAuthor','cover','rightsConfirmed'].includes(k)))bad();
 if(!kinds.includes(v.kind)||v.rightsConfirmed!==true)bad('Confirm content rights.');
 const references=Array.isArray(v.references)&&v.references.length<=8?v.references.map(x=>text(x,100)):bad('Check Scripture references.');
 const cover=link(v.cover);
 if(cover&&!/^https:\/\/(?:assets\.)?mypromises\.xyz\/[A-Za-z0-9_./-]+\.(?:png|jpe?g|webp)$/i.test(cover))bad('Use an approved Promises cover.');
 const sourceUrl=link(v.sourceUrl),sourceTitle=text(v.sourceTitle,150,true),sourceAuthor=text(v.sourceAuthor,100,true);
 if(['book','message'].includes(v.kind)&&(!sourceUrl||!sourceTitle||!sourceAuthor))bad('Add the original title, author and source link.');
 return {kind:v.kind,title:text(v.title,100),summary:text(v.summary,240),body:text(v.body,3000),topic:text(v.topic,60),
  references,sourceUrl,sourceTitle,sourceAuthor,cover,rightsConfirmed:true};
}
const denied=()=>{throw new Problem(403,'This workspace is not assigned to your account.','staff_required')};
const unavailable=()=>{throw new Problem(409,'This item is no longer available.')};
function exact(body,keys){if(!body||Object.keys(body).some(k=>k!=='action'&&!keys.includes(k)))bad()}
function verify(p,write){const max=write?5:60,recent=n=>Number.isInteger(n)&&n>=0&&n<max;
 if(!recent(p.factorAge)&&!(p.staffVerificationMethod==='clerk_email_code'&&recent(p.staffVerificationAge)))throw new Problem(403,'Sign in again with two-step verification.','mfa_required')}
export function faithService(store,{env,requireConsent}){
 const admin=p=>(env.PROMISES_SUPER_ADMINS||'').split(',').map(x=>x.trim()).includes(p.userId);
 async function member(p,body){
  if(!body)return store.feed(p);
  if(!p?.userId)throw new Problem(401,'Sign in to continue.');
  exact(body,['id']);if(!['save','unsave','follow','unfollow'].includes(body.action))bad();
  if(['save','follow'].includes(body.action))await requireConsent?.(p.userId);
  if(!await store.member(p,body.action,id(body.id)))unavailable();
  return store.feed(p);
 }
 async function editorial(p,body){
  verify(p,!!body);
  const isAdmin=admin(p);
  const profile=isAdmin?null:await store.profile(p);
  if(!isAdmin&&!profile)denied();
  if(!body)return store.editorial(p,isAdmin);
  switch(body.action){
   case 'grant': case 'revoke':
    exact(body,['id']);if(!isAdmin)denied();if(!await store.grant(p,id(body.id),body.action==='grant'))unavailable();break;
   case 'draft': case 'submit':
    exact(body,['id','requestId','resource']);if(body.id&&body.requestId)bad();
    if(!await store.write(p,isAdmin,profile?.id,body.id?id(body.id):null,validateResource(body.resource),body.action==='submit',body.requestId?id(body.requestId):null))unavailable();break;
   case 'publish':case 'reject':case 'retire':
    exact(body,body.action==='publish'?['id','reviewed','rights']:['id']);if(!isAdmin)denied();
    if(body.action==='publish'&&(body.reviewed!==true||body.rights!==true))bad('Confirm rights and editorial review.');
    if(!await store.review(p,id(body.id),{publish:'published',reject:'rejected',retire:'retired'}[body.action]))unavailable();break;
   case 'feature':
    exact(body,['id','slot']);if(!isAdmin)denied();if(body.slot!==null&&!slots.includes(body.slot))bad();if(!await store.feature(p,id(body.id),body.slot))unavailable();break;
   default:bad();
  }
  return store.editorial(p,isAdmin);
 }
 return {member,editorial};
}
