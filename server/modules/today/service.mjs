import {createHash} from 'node:crypto';
import {Problem,bad} from '../../shared/errors.mjs';
const uuid=v=>{if(typeof v!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v))bad();return v};
const text=(v,max)=>{if(typeof v!=='string'||!v.trim()||Array.from(v.trim()).length>max||/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(v))bad('Check the content length and text.');return v.trim()};
const has=(env,id)=>/^user_[A-Za-z0-9]+$/.test(id||'')&&(env.PROMISES_SUPER_ADMINS||'').split(',').map(x=>x.trim()).includes(id);
const mfa=(p,max=60)=>{const recent=age=>Number.isInteger(age)&&age>=0&&age<=max;if(!recent(p.factorAge)&&!(p.staffVerificationMethod==='clerk_email_code'&&recent(p.staffVerificationAge)&&p.staffVerificationAge<max))throw new Problem(403,'Sign in again with two-step verification.','mfa_required')};
const denied=()=>{throw new Problem(403,'This workspace is not assigned to your account.','staff_required')};
const unavailable=()=>{throw new Problem(409,'This item is no longer available. Refresh and try again.')};
const hash=(id,day)=>createHash('sha256').update('today-v1:'+id+':'+day).digest().readUInt32BE();
function fields(body,keys){if(!body||Object.keys(body).some(k=>k!=='action'&&!keys.includes(k)))bad()}
function source(v){if(v==null||v==='')return null;let u;try{u=new URL(v)}catch{bad('Use a YouTube source link.')};if(u.protocol!=='https:'||u.hostname!=='www.youtube.com'||u.pathname!=='/watch'||!/^[A-Za-z0-9_-]{11}$/.test(u.searchParams.get('v')||''))bad('Use a YouTube source link.');return 'https://www.youtube.com/watch?v='+u.searchParams.get('v')}
export const reflectionWords=v=>typeof v==='string'&&v.trim()?v.trim().split(/\s+/u).length:0;
function checkReflection(v){const cleaned=text(v,4500);if(reflectionWords(cleaned)>250)bad('Use no more than 250 words for a reflection.');return cleaned}
export function checkDay(d){
  if(!d||Object.keys(d).some(k=>!['topic','title','reference','scripture','excerpt','reflection','prayer','sourceUrl','sourceTitle','sourceSpeaker','sourceNote'].includes(k)))bad();
  return {topic:text(d.topic,44),title:text(d.title,72),reference:text(d.reference,90),scripture:text(d.scripture,1800),
    excerpt:text(d.excerpt,250),...(d.reflection===undefined?{}:{reflection:checkReflection(d.reflection)}),prayer:text(d.prayer,500),sourceUrl:source(d.sourceUrl),
    sourceTitle:d.sourceTitle?text(d.sourceTitle,180):null,sourceSpeaker:d.sourceSpeaker?text(d.sourceSpeaker,120):null,
    sourceNote:d.sourceNote?text(d.sourceNote,200):null};
}
export function todayService(store,{env,requireConsent,now=()=>new Date(),calendar}) {
  const {londonDay,friday,week,validDay,chooseDaily}=calendar;
  const enabled=env.PROMISES_TODAY_V2==='true';
  const ensureEnabled=()=>{if(!enabled)throw new Problem(503,'This feature is not available yet.')};
  const day=()=>londonDay(now());
  async function feed(principal) {
    const today=day(), start=friday(today);
    const slots=week(today);
    const {candidates,followed,assigned,contributors,saved,votes=[]}=await store.feed(principal,start,today);
    const chosen=slots.filter(s=>!s.locked).flatMap(({day})=>{
      const list=candidates.filter(c=>c.day===day);
      const current=assigned.find(a=>a.day===day);
      // An assigned item that has been retired remains unavailable rather than
      // silently displaying a different devotional as the same saved day.
      const card=current?list.find(c=>c.id===current.id):chooseDaily(list,new Set(followed),hash(principal?.userId||'public',day));
      return card?[card]:[];
    });
    let persist=!!principal?.userId;
    if(persist&&requireConsent)try{await requireConsent(principal.userId)}catch(error){if(error.code==='consent_required')persist=false;else throw error;}
    if(persist)await store.assign(principal,chosen);
    // Concurrent reads/follow actions never change a delivery already assigned.
    const cards=persist?await store.delivered(principal,start,today):chosen;
    return {today,start,slots:slots.map(s=>({...s,card:cards.find(c=>c.day===s.day)||null})),contributors,followed,saved,...(enabled?{votes:principal?.userId?votes:[]}:{})};
  }
  async function member(principal,body){
    if(!principal?.userId)throw new Problem(401,'Sign in to continue.');
    if(body.action==='follow'||body.action==='unfollow'){
      fields(body,['id']);if(body.action==='follow')await requireConsent?.(principal.userId);
      if(!await store.follow(principal,uuid(body.id),body.action==='follow'))unavailable();
    }else if(body.action==='save'||body.action==='unsave'){
      fields(body,['id']);if(body.action==='save')await requireConsent?.(principal.userId);
      if(!await store.save(principal,uuid(body.id),body.action==='save',friday(day()),day()))unavailable();
    }else if(['voteUp','voteDown','clearVote'].includes(body.action)){
      ensureEnabled();fields(body,['id']);const id=uuid(body.id);
      if(body.action!=='clearVote')await requireConsent?.(principal.userId);
      if(!await store.vote(principal,id,body.action==='clearVote'?null:body.action==='voteUp'?'up':'down'))unavailable();
    }else bad();
    return feed(principal);
  }
  async function editorial(principal,body){
    mfa(principal,body?5:60);
    const admin=has(env,principal.userId);
    if(body?.action==='claim'){
      fields(body,[]);
      if(!principal.verifiedEmail||!await store.claim(principal))unavailable();
      return store.editorial(principal,false);
    }
    const profile=admin?null:await store.profile(principal);
    // Pending invitee can see only their own invitation (not the directory).
    if(!admin&&!profile){
      if(body)denied();
      return {role:'invitee',contributors:[],series:[],invited:await store.invited(principal)};
    }
    if(!body)return store.editorial(principal,admin);
    if(body.action==='invite'){
      if(!admin)denied();fields(body,['name','email','ministry','avatar']);
      const email=text(body.email,254).toLowerCase();
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))bad('Use a valid email.');
      const avatar=body.avatar?text(body.avatar,300):null;
      // An approved portrait may be stored on the application's own asset host.
      if(avatar&&avatar!=='https://elevationmanchester.org/wp-content/uploads/pastor-tosin-babalola.jpg'&&!/^https:\/\/(?:assets\.)?mypromises\.xyz\/[A-Za-z0-9_./-]+\.(?:png|jpe?g|webp)$/i.test(avatar))bad('Use an approved Promises portrait URL.');
      await store.invite(principal,{name:text(body.name,100),email,ministry:text(body.ministry,100),avatar});
    }else if(body.action==='submit'){
      fields(body,['contributorId','title','days']);
      const id=uuid(body.contributorId);
      if(!admin&&id!==profile.id)denied();
      if(!Array.isArray(body.days)||body.days.length!==7)bad('A complete series needs seven days.');
      await store.submit(principal,admin,id,text(body.title,100),body.days.map(checkDay));
    }else if(body.action==='publish'){
      if(!admin)denied();fields(body,['id','start','isDefault','rights','reviewed']);
      if(body.rights!==true||body.reviewed!==true||typeof body.isDefault!=='boolean'||!validDay(body.start)||friday(body.start)!==body.start||body.start<friday(day()))bad('Choose a Friday and confirm editorial review and rights.');
      if(!await store.publish(principal,uuid(body.id),body.start,body.isDefault))unavailable();
    }else if(body.action==='revise'){
      if(!admin)denied();ensureEnabled();fields(body,['id','expectedReflection','reflection','reviewed','rights']);
      if(body.reviewed!==true||body.rights!==true||typeof body.expectedReflection!=='string'||Array.from(body.expectedReflection).length>4500)bad('Confirm the editorial review and rights.');
      if(!await store.revise(principal,uuid(body.id),body.expectedReflection,checkReflection(body.reflection)))unavailable();
    }else if(body.action==='retire'){
      if(!admin)denied();fields(body,['id']);if(!await store.retire(principal,uuid(body.id)))unavailable();
    }else if(body.action==='revoke'){
      if(!admin)denied();fields(body,['id']);if(!await store.revoke(principal,uuid(body.id)))unavailable();
    }else bad();
    return store.editorial(principal,admin);
  }
  async function voteExport(principal,after){
    if(!principal?.userId)throw new Problem(401,'Sign in to continue.');
    ensureEnabled();return store.voteExport(principal,after===null?null:uuid(after));
  }
  return {feed,member,editorial,voteExport};
}
