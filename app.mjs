import {countries} from './modules/journey/index.mjs';
import { apiCredentials, getMedia } from './web/shared/request.mjs';
import { recap as historyPeriod, toggleFeeling, feelingNames, snapshot, saveEntry, savePreferences, clearEntries } from './modules/journey/index.mjs';
import { mountListening } from './web/listen/index.mjs';
import { journalUI } from './web/journal/index.mjs';
import { mountPrayer, preparePrayer, songSuggestions, recap } from './web/prayer.mjs';
import { moods, chooseReading, localMedia, resolveMedia, readingReason, readerUrl, translations } from './modules/recommendations/index.mjs';
import { personaliseOptions } from './modules/checkin/index.mjs';
import { suggest, fallback } from './engine.mjs';
import { startVoice, transcribe } from './web/voice/index.mjs';
import { landscape, downloadCard } from './modules/cards/index.mjs';
import { initAccount, api, signIn, signUp, manageAccount, deleteAccount, signOut, refreshAccess } from './web/identity/index.mjs';
import { liveSession } from './web/live/index.mjs';

import { mountCheckout, checkoutReturn, watchPlanEnd } from './web/billing/index.mjs';
import { partnerUI } from './web/partners/index.mjs';
import { openSupport, clearSupport } from './web/operations.mjs';
import { mountMinistry } from './web/operations-ministry.mjs';
const app = document.querySelector('#app');
const toast = document.querySelector('#toast');
const esc = v => String(v ?? '').replace(/[&<>"']/g, ch =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[ch]);
const paths = {
  live: 'M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM8 6a7 7 0 0 0 0 12m8 0a7 7 0 0 0 0-12M5 3a11.4 11.4 0 0 0 0 18m14 0a11.4 11.4 0 0 0 0-18',
  today: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0',
  journey: 'M4 4a2 2 0 0 1 2-2h13v20H6a2 2 0 0 1-2-2zm0 16a2 2 0 0 1 2-2h13M10 2v9l3-2 3 2V2',
  listen: 'M9 17V5l12-2v12M9 17a3.5 3 0 1 1-7 0 3.5 3 0 0 1 7 0m12-2a3.5 3 0 1 1-7 0 3.5 3 0 0 1 7 0',
  you: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-1a8 6 0 1 1 16 0v1Z',
  mic: 'M9 5a3 3 0 0 1 6 0v6a3 3 0 1 1-6 0ZM5 11a7 7 0 0 0 14 0M12 18v4',
  back: 'M20 12H4m7-7-7 7 7 7', next: 'm9 6 6 6-6 6', tick:'m5 12 5 5L20 7',
  edit:'m3 21 1-5L17 3q1-1 2 0l2 2q1 1 0 2L8 20Zm12-16 4 4',
  open:'M6 18 18 6M6 6h12v12', stop:'M6 6h12v12H6Z',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
};
const icon = id => `<svg class="icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[id]}"/></svg>`;
const button = (act, html, cls='primary', value='', attrs='') =>
  `<button type="button" class="${cls}" data-act="${act}" data-value="${esc(value)}" ${attrs}>${html}</button>`;
const outside = (url, html, cls='link') =>
  `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${html} ${icon('open')}</a>`;
const bar = (label, back='today') => `<header class="bar">${button(back,icon('back'),'round','','aria-label="Back"')}<b>${label}</b></header>`;
const brand = '<div class="brand"><img src="/brand.svg" width="30" height="30" alt="">Promises</div>';
const destinations = { today:'Today', journey:'Journey', listen:'Listen', you:'You' };
const nav = current => `<nav class="browser-nav" aria-label="Main"><div class="browser-brand">${brand}</div>
  <div class="browser-links">${Object.entries(destinations).map(([id,label]) =>
  button(id,icon(id)+`<span>${label}</span>`,'tab','',id===current?'aria-current="page"':'')).join('')}</div></nav>`;
const art = scene => `<div class="art" aria-hidden="true">${landscape(scene)}</div>`;
const match = id => moods.find(m => m.id===id);
const defaults = () => ({personalise:false,name:'',scene:'blue',goal:5,showScore:true,translation:'KJV'});
const scenes = {blue:'Blue hour',night:'Midnight',green:'Still water',purple:'Lilac dusk'};
const iso = (date=new Date()) => [date.getFullYear(), date.getMonth()+1, date.getDate()].map(n=>String(n).padStart(2,'0')).join('-');
const dateLabel = (d, opts={day:'numeric',month:'short'}) => d.toLocaleDateString('en-GB',opts);
let account = {userId:null, configured:false, adFree:false, sync:false};
let profile=defaults(), entries=[], page, draft='', proposed=[], choices=[], ownFeeling='', transcript=false, useWords=false, allFrom='check';
let preferences={}, media, readingDay, scene, signed=false, format='story', previous='today';
let recording, job, clock, noticeTimer, ready=false, busy=false;
let cleanupPlans, cleanupPrayer, stopListening;
const workspace=location.pathname.endsWith('/Console.html')||(location.hostname==='console.mypromises.xyz'&&location.pathname==='/');
const returning=['return','cancel'].includes(new URLSearchParams(location.search).get('checkout'));
if(returning)window.history.replaceState(null,'',location.pathname);
const initial = location.pathname.endsWith('/Auth.html') ? 'you' :
  location.pathname.endsWith('/Landing.html') ? 'welcome' : 'today';

// Keep navigation metadata in memory. Browser history gets opaque integers only,
// never typed words, prayers, entry IDs, invitation links, or account details.
const routes=new Map(),deferredRoutes=[];
let pointer=0,serial=0,restoring=false,backIntent=false,resetNavigation=true;
let signupIntent=false, awaitingBack=false;
let display={large:false,contrast:false,still:false};
try {
  const saved=JSON.parse(localStorage.getItem('promises.display')||'{}');
  for(const key of Object.keys(display))display[key]=saved?.[key]===true;
}catch{}
function applyDisplay(value){
  for(const key of ['large','contrast','still'])document.documentElement.classList.toggle('read-'+key,!!value[key]);
}
applyDisplay(display);
const checkLink=location.hash==='#check-in';
if(checkLink)history.replaceState(null,'',location.pathname+location.search);
const screenKey=id=>id?.startsWith('live')?'live':id==='gate'?'voice':id;
const navigable=new Set(['today','journey','listen','you','signup','check','type','options','all','reading','reflect','studio','voice','partners','subscription','live','journal-review']);
function resetRoutes(){
  routes.clear();deferredRoutes.length=0;pointer=0;resetNavigation=true;awaitingBack=false;signupIntent=false;
}
function recordRoute(id,returnFromVoice=false){
  const key=screenKey(id);
  if(workspace||restoring||!navigable.has(key))return;
  const route={key,source:previous,day:readingDay,allFrom,
    back:key==='subscription'?app.querySelector('.bar button')?.dataset.act:null};
  commitRoute(route,backIntent,returnFromVoice);
}
function commitRoute(route,goingBack,returnFromVoice=false){
  // Rapid taps can reach the next screen before popstate. Render immediately,
  // then serialise only the non-sensitive metadata until the browser catches up.
  if(awaitingBack){deferredRoutes.push([route,goingBack,returnFromVoice]);return;}
  const {key}=route;
  const current=routes.get(pointer);
  if(current?.key===key)return;
  const before=routes.get(current?.parent);
  // Consume the previous browser entry once. Replacing the current state
  // with its parent would leave duplicate stops on the next Back gesture.
  const leavingVoice=returnFromVoice&&current?.key==='voice'&&history.state?.promises===pointer;
  if((goingBack||leavingVoice)&&before?.key===key&&history.state?.promises===pointer){
    pointer=current.parent;
    awaitingBack=true;
    history.back();return;
  }
  // Typing replaces the unfinished recording step. Keep the original caller
  // as the previous browser entry, including after a direct voice launch.
  if(leavingVoice){
    routes.set(pointer,{...route,parent:current.parent});
    return;
  }
  const parent=pointer;
  pointer=++serial;
  routes.set(pointer,{...route,parent});
  if(routes.size>80)routes.delete(routes.keys().next().value);
  try{
    if(resetNavigation)history.replaceState({promises:pointer},'');
    else history.pushState({promises:pointer},'');
    resetNavigation=false;
  }catch{resetRoutes();}
}
function unsaved(){
  if(page?.startsWith('live'))return live.exitWarning?.()||'';
  if(page==='you'&&preferencesChanged())return 'Leave without saving your settings?';
  const note=app.querySelector('#reflection');
  const editor=app.querySelector('#prayer textarea');
  if(note&&note.value!==(currentEntry()?.reflection||''))return 'Discard your unsaved reflection?';
  if(editor&&editor.value!==media?.prayer)return 'Discard the changes to your prayer?';
  if(page==='reading'&&media?.reopened&&media.edited)return 'Discard changes to this Promise?';
  return '';
}
function restoreRoute(route){
  cancelJob();
  const {key,source,day,back}=route;
  if(key==='reading' ||key==='reflect'||key==='studio'){
    if(media&&readingDay===day){
      if(key==='studio')return studio();
      if(key==='reflect')return reflect();
      return reading();
    }
    const saved=entries.find(row=>row.day===day);
    if(saved)return openReading(saved.moodId,day,source==='today'?'today':'journey',saved.ref,key);
    return journey();
  }
  if(key==='subscription')return subscription(back||'you');
  if(key==='signup')return account.userId?you():signup();
  if(key==='partners')return partners.home();
  if(key==='live')return live.home();
  if(key==='journal-review')return journal.returnToReview();
  if(key==='options')return proposed.length?candidates(false):type();
  if(key==='all'){allFrom=route.allFrom;return candidates(true);}
  if(key==='voice')return voice();
  return actions[key]();
}
window.addEventListener('beforeunload',event=>{
  if(!page||workspace||page.startsWith('live'))return;
  if(unsaved()||(!account.sync&&entries.length)||(draft&&['type','all','options','check'].includes(page))){
    event.preventDefault();event.returnValue=true;
  }
});
window.addEventListener('popstate',event=>{
  if(workspace||!page)return;
  const target=event.state?.promises;
  if(awaitingBack&&target===pointer){
    awaitingBack=false;
    for(const next of deferredRoutes.splice(0))commitRoute(...next);
    return;
  }
  deferredRoutes.length=0;
  awaitingBack=false;
  if(!target||target===pointer)return;
  const route=routes.get(target);
  if(!route)return;
  const abandoning=['today','journey','listen','you'].includes(route.key)&&
    ['check','type','options','all','voice','gate'].includes(page)&&(draft||ownFeeling||choices.length);
  const warning=unsaved()||(abandoning?'Discard this check-in?':'');
  if(busy||document.querySelector('dialog[open]')||(warning&&!window.confirm(warning))){
    history.go(target<pointer?1:-1);
    return;
  }
  pointer=target;restoring=true;
  try{restoreRoute(route);}
  finally{restoring=false;}
});

function notice(text) {
  clearTimeout(noticeTimer);
  toast.textContent=text;
  noticeTimer=setTimeout(()=>{toast.textContent='';},4000);
}

function render(id, html, dark=false, returnFromVoice=false) {
  if(page==='you'&&id!=='you')applyDisplay(display);
  if(page==='signup'&&id!=='signup')signupIntent=false;
  if(page?.startsWith('live')&&!id.startsWith('live'))live.leave();
  stopListening?.(); stopListening=undefined;
  cleanupPrayer?.();
  cleanupPrayer=undefined;
  cleanupPlans?.();
  cleanupPlans=undefined;
  const changed=page!==id;
  page=id;
  app.className=(dark?'dark ':'')+(id==='today'?'home':'');
  app.dataset.screen=id;
  app.innerHTML=html;
  recordRoute(id,returnFromVoice);
  if(!workspace)document.title=(({today:'Today',you:'You',signup:'Create account',journey:'Journey',listen:'Listen',studio:'Card studio',welcome:'Welcome',reading:'Your Promise',reflect:'Reflection',partners:'Prayer partner',subscription:'Subscription',live:'Ignite Live',support:'Support'})[screenKey(id)]||'Check in')+' · Promises';
  if(!workspace && (id==='reading'||id==='listen')) stopListening=mountListening(app);
  if(changed){
    const heading=app.querySelector('h1');
    if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}
    document.documentElement.scrollTop=0;
  }
}
function cancelJob(){
  const old=job;
  job=null;
  old?.abort();
  clearInterval(clock);
  recording?.cancel();
  recording=null;
}
function clearDraft(){
  cancelJob();
  draft=''; transcript=false; useWords=false; proposed=[]; choices=[]; ownFeeling=''; allFrom='check'; media=null; preferences={};
}
function week(){
  const now=new Date();
  const start=new Date(now.getFullYear(),now.getMonth(),now.getDate()-(now.getDay()+6)%7,12);
  const days=Array.from({length:7},(_,i)=>{
    const d=new Date(start); d.setDate(d.getDate()+i);
    const saved=entries.some(e=>e.day===iso(d));
    return {d,saved};
  });
  const count=days.filter(x=>x.saved).length;
  return `<section class="week"><div class="between"><h2>This week</h2>
    ${button('journey',(profile.showScore?count+' of '+profile.goal+' days':'Journey')+icon('next'),'inline')}</div>
    <div class="days">${days.map(({d,saved})=>`<span role="img" aria-label="${dateLabel(d)}${saved?', checked in':''}"><i class="${saved?'done':iso(d)===iso()?'now':''}">${saved?icon('tick'):''}</i>${dateLabel(d,{weekday:'narrow'})}</span>`).join('')}</div></section>`;
}
function today(){
  clearDraft();
  const now=new Date(), hour=now.getHours();
  const greeting=hour<12?'morning':hour<18?'afternoon':'evening';
  const name=profile.name.trim().split(/\s+/)[0];
  const saved=entries.find(e=>e.day===iso());
  render('today',`${nav('today')}<div class="browser-content">
    <header class="hello"><small>${dateLabel(now,{weekday:'long',day:'numeric',month:'long'})}</small>
    <h1>Good ${greeting}${name?', '+esc(name):''}.</h1></header>
    <div class="today-grid">
      <section class="today-check">
        <small>Daily check-in</small><h2>How is your heart today?</h2>
        <p>Take a moment with God. Start with a feeling, a few words or your voice.</p>
        <div class="today-actions">${button('check','Check in')}${button('voice',icon('mic')+'Use voice','secondary')}</div>
        ${saved?button('read',icon('journey')+'Today’s Promise'+icon('next'),'line',saved.day):button('type',icon('edit')+'Describe how I feel'+icon('next'),'line')}
      </section>
      <div class="today-side">${week()}
        <section class="today-live"><h2>Worship together</h2><p>Join an Ignite Live gathering or host one.</p>
        ${button('live',icon('live')+'Ignite Live'+icon('next'),'line')}</section>
      </div>
    </div></div>`);
}
function welcome(){
  render('welcome',`${brand}<section class="browser-start"><h1>A moment with God.</h1>
    <p>Check in with how you feel and find Scripture, prayer and music for your day.</p>
    <div class="today-actions">${button('check','Start a check-in')}${button('today','Open Today','secondary')}
    ${button('you','Account options','link')}</div></section>`);
}
const faceData={
  grateful:['#FFCF60','M12 24 Q22 35 32 24','50%'],
  worried:['#B9C8FF','M13 29 Q22 18 31 29','12'],
  peaceful:['#86E6CD','M16 26 Q22 30 28 26','50%'],
  lost:['#FFAD9F','M14 28 Q22 24 30 28','11'],
  tired:['#D6B1F9','M16 27h12','50%'],
  sad:['#87CAFF','M14 29 Q22 21 30 29','50%']
};
function face(id) {
  const [color,mouth,r]=faceData[id];
  const eyes=id==='peaceful'?'M10 16q3 4 7 0m10 0q4 4 7 0':id==='tired'?'M10 17h7m10 0h7':'M15 14v4m14-4v4';
  return `<svg width="46" height="46" viewBox="0 0 44 44" aria-hidden="true"><rect width="44" height="44" rx="${r}" fill="${color}"/><path d="${eyes} ${mouth}" stroke="#121A34" stroke-width="2" fill="none" stroke-linecap="round"/></svg>`;
}
let checkOrigin='today',voiceOrigin='check',typeOrigin='check';
function check(){
  if(['today','journey','live-room','live-end','welcome'].includes(page))checkOrigin=page==='journey'?'journey':'today';
  cancelJob();
  render('check',`${bar('Check in',draft||choices.length||ownFeeling?'exitCheck':checkOrigin)}<h1>How is your heart today?</h1>${choiceHint()}
  <div class="feelings">${Object.keys(faceData).map(id=>button('manual',face(id)+match(id).label,'feeling',id,`aria-pressed="${choices.includes(id)}"`)).join('')}</div>
  <div class="inputrow">${button('type',icon('edit')+'Describe how I feel','plain')}${button('voice',icon('mic'),'round','','aria-label="Use voice"')}</div>
  ${button('all','More feelings','link')}
  <footer>${button('show',confirmLabel(true),'primary','',choices.length?'':'disabled')}</footer>`);
}
function type(){
  const fromVoice=['gate','voice','voice-error','permission','transcribing'].includes(page);
  if(['today','check'].includes(page))typeOrigin=page;
  else if(fromVoice&&voiceOrigin!=='type')typeOrigin=voiceOrigin;
  cancelJob();
  render('type',`${bar(transcript?'Your words':'Check in',typeOrigin==='today'&&draft?'exitCheck':typeOrigin)}<h1>${transcript?'Does this sound right?':'What’s on your mind?'}</h1>
  <div class="writing"><textarea id="words" autocomplete="off" autocorrect="off" spellcheck="false" aria-label="How you feel" rows="7" maxlength="500" placeholder="I’ve been thinking about…">${esc(draft)}</textarea><span id="count">${draft.length} / 500</span></div>
  <footer>${button('suggest','Find my feeling','primary','',!draft.trim()||draft.length>500?'disabled':'')}
  ${button('voice',icon('mic')+(transcript?'Record again':'Use my voice'),'secondary')}${button('manualCheck','Choose a feeling myself','link')}
  ${button('discardWords','Discard my words','link','',draft?'':'hidden')}</footer>`,false,fromVoice);
}
function selectedNames(){
  return feelingNames({context:{moodIds:choices,ownFeeling:ownFeeling.trim()}},id=>match(id)?.label);
}
function choiceHint(){
  return `<p class="journal-hint">Choose up to four. Your last choice leads the reading.</p>
    <p class="checkin-selected" role="status" data-chosen>${esc(selectedNames())}</p>`;
}
function confirmLabel(manual){
  return !manual?'See my Promise':choices.length===1?'Continue with “'+match(choices[0]).label.toLowerCase()+'”':'Continue';
}
function candidates(all=false){
  const options=all?moods:proposed;
  render(all?'all':'options',`${bar('Your check-in',all?allFrom:'type')}<h1>What feels closest?</h1>
  ${all?`<label class="own-feeling">Name it in your words
    <input id="own-feeling" maxlength="60" autocomplete="off" spellcheck="false" placeholder="e.g. homesick" value="${esc(ownFeeling)}">
    <span>Choose the closest theme below for your reading.</span></label>`:''}
  ${choiceHint()}
  <div class="choices">${options.map(({id,label,hint},i)=>button('pick',`
    <span class="tile">${art(Object.keys(scenes)[i%4])}</span><span><b>${label}</b><em>${hint}</em></span>
    <i>${choices.includes(id)?icon('tick'):''}</i>`,'option',id,`aria-pressed="${choices.includes(id)}"`)).join('')}</div>
    ${all?'':button('all','None of these fit','link')}
    ${button('type','Edit my words','link')}
    <footer class="sticky">${button('show','See my Promise','primary','',choices.length?'':'disabled')}</footer>`);
}
function progress(n){
  const el=app.querySelector('progress');
  if(el && Number.isFinite(n)) el.value=n;
}
function results(result){
  cancelJob();
  if(result.source==='support'){
    clearDraft();resetRoutes();
    render('support',`${bar('Check in')}<h1>You deserve support right now.</h1><p>If you may be in immediate danger, contact local emergency services now.</p><p>If it is safe, reach out to someone you trust who can stay with you. If someone is hurting you, choose someone outside that situation.</p><p>This app has not notified anyone. Please do not wait for a reply here.</p><footer>${button('today','Back to Today')}</footer>`);
    return;
  }
  preferences=result.preferences || {};
  proposed=personaliseOptions(result,draft,entries,account.sync && profile.personalise===true); useWords=true;
  choices=[]; ownFeeling=''; media=null; allFrom='type';
  candidates(!proposed.length);
}
async function find(){
  if(!draft.trim()||draft.length>500)return;
  cancelJob();
  const work=job=new AbortController();
  render('finding',`${bar('Check in','type')}<div class="centre"><h1>Finding the words…</h1><progress max="100" aria-label="Finding feelings"></progress>${button('quick','Show suggestions now','link')}</div>`);
  try {
    const result=await suggest(draft,{onProgress:progress,signal:work.signal});
    if(work===job)results(result);
  }catch{
    if(work===job)results(fallback(draft));
  }
}

function voice(){
  if(['today','check','type'].includes(page))voiceOrigin=page;
  cancelJob();
  if(!ready || !account.adFree){
    render('gate',`${bar('Voice check-in',voiceOrigin)}<div class="centre"><div class="round big">${icon('mic')}</div>
    <h1>${!ready?'Checking your account…':account.userId?'Voice isn’t available on this account.':account.configured?'Sign in to use voice.':'Voice isn’t available here yet.'}</h1></div>
    <footer>${account.configured&&!account.userId?button('in','Sign in'):''}
    ${account.userId&&account.billingEnabled?button('subscription',account.access==='unavailable'?'Check subscription':'View plans') : ''}
    ${button('type','Type instead','secondary')}</footer>`);
    return;
  }
  render('voice',`${art('night')}${bar('Voice check-in',voiceOrigin)}<div class="centre"><h1>Take a breath.<br>I’m here.</h1>
    <p>Speak for up to a minute.</p>
    ${button('record',icon('mic'),'microphone','','aria-label="Tap to speak"')}<b>Tap to speak</b></div>
    <footer>${button('type','Type instead','link')}${voiceOrigin!=='check'?button('check','Choose a feeling','link'):''}</footer>`,true);
}
function voiceProblem(err,work){
  if(work!==job) return;
  cancelJob();
  render('voice-error',`${bar('Voice check-in','voice')}<h1>Let’s try again.</h1><p>${esc(err.message)}</p>
    <footer>${button('voice','Try again')}${button('type','Type instead','link')}</footer>`);
}
async function record(){
  if(!account.adFree||page!=='voice')return;
  const work=job=new AbortController();
  render('permission',`${bar('Voice check-in','voice')}<h1>Allow microphone access to begin.</h1>${button('type','Type instead','link')}`);
  try{
    const session=await startVoice({
      signal:work.signal, onLimit:finishVoice, onError:e=>voiceProblem(e,work),
      onLevel:n=>app.querySelector('.wave')?.style.setProperty('--level',String(0.08+n))
    });
    if(work!==job){ session.cancel(); return; }
    recording=session;
    render('recording',`${art('night')}${bar('Voice check-in','voice')}<div class="centre"><h1>Listening…</h1>
      <span id="clock">0:00 / 1:00</span><div class="wave" aria-hidden="true">${Array.from({length:35},(_,i)=>
        '<i style="height:'+Math.round(12+75*Math.abs(Math.sin(i*0.72)*Math.cos(i*0.24)))+'%"></i>').join('')}</div>
      ${button('stop',icon('stop'),'finish','','aria-label="Finish recording"')}<b>Finish</b></div>
      <footer>${button('voice','Cancel','link')}</footer>`,true);
    const start=Date.now();
    clock=setInterval(()=>{
      const secs=Math.min(59,Math.floor((Date.now()-start)/1000));
      const label=document.querySelector('#clock');
      if(label)label.textContent='0:'+String(secs).padStart(2,'0')+' / 1:00';
    },500);
  }catch(err){voiceProblem(err,work);}
}
async function finishVoice(){
  if(!recording||page!=='recording')return;
  const work=job;
  clearInterval(clock);
  try{
    const samples=recording.stop();
    render('transcribing',`${art('night')}${bar('Voice check-in','voice')}<div class="centre"><h1>Writing it down…</h1>
      <progress max="100" aria-label="Transcribing"></progress></div><footer>${button('type','Type instead','link')}</footer>`,true);
    const pcm=await samples;
    if(work!==job){pcm.fill(0); return;}
    const words=await transcribe(pcm,{signal:work.signal,onProgress:progress});
    if(work!==job)return;
    draft=words; transcript=true; resetSuggestions();
    type();
    if(words.length>500)notice('Shorten your words to 500 characters to continue.');
  }catch(err){voiceProblem(err,work);}
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&['permission','recording','transcribing'].includes(page))voice();
});
window.addEventListener('pagehide',()=>{
  live.reset();
  resetRoutes();
  clearSupport();partners.reset();
  journal.reset();
  stopListening?.(); stopListening=undefined;
  cleanupPrayer?.();
  cleanupPrayer=undefined;
  cleanupPlans?.();
  cleanupPlans=undefined;
  page=undefined;
  clearDraft();
  entries=[]; profile=defaults();
  app.replaceChildren();
  app.style.visibility='hidden';
  toast.textContent='';
});
window.addEventListener('pageshow',event=>{
  if(event.persisted)window.location.reload();
});

function backToCheck(){
  cancelJob();
  if(previous==='options'||previous==='all')candidates(previous==='all');
  else check();
}
async function openReading(id,day=iso(),from='today',savedRef,restoreScreen){
  const saved=savedRef?entries.find(e=>e.day===day):undefined;
  if(!saved&&[ownFeeling,draft].some(t=>t&&fallback(t).source==='support'))return results({source:'support'});
  if(!saved&&media && day===readingDay){
    previous=from;
    return reading();
  }
  const context=saved?.context, moodIds=context?.moodIds || (saved?[id]:choices);
  const words=saved||!useWords?'':draft;
  const selection=chooseReading(id,entries,preferences[id],savedRef,{draft:words,moodIds});
  if(!selection){notice('This reading is unavailable. Choose another feeling.');return;}
  const prayer=preparePrayer(selection,words,{moodIds,recent:entries.slice(0,6).map(e=>e.context?.prayer)});
  cancelJob();
  const work=job=new AbortController();
  previous=from; readingDay=day; scene=profile.scene; signed=false;
  render('loading',`${bar('Your Promise',saved?previous:'backToCheck')}<div class="centre"><h1>One moment…</h1><progress aria-label="Loading your Promise"></progress></div>`);
  const item=await resolveMedia(selection,path=>getMedia(path,work.signal)).catch(()=>localMedia(selection));
  if(work!==job)return;
  job=null;
  media={...item,...prayer,moodIds,ownFeeling:saved?context?.ownFeeling||'':ownFeeling.trim(),
    edition:context?.translation||profile.translation, reopened:!!saved, confirmedAt:saved?null:Date.now(),
    ...(context?.scriptureEdition?{savedScriptureEdition:context.scriptureEdition,savedScriptureRevision:context.scriptureRevision}:{})};
  if(context?.prayer)Object.assign(media,{prayer:context.prayer,prayerSource:context.source});
  if(!restoreScreen)return reading();
  // The history traversal has already selected this entry. After fetching the
  // reading, restore its requested screen without recording a new history stop.
  const wasRestoring=restoring;
  restoring=true;
  try{
    if(restoreScreen==='reflect')return reflect();
    if(restoreScreen==='studio')return studio();
    return reading();
  }finally{restoring=wasRestoring;}
}
const songLink = m => outside(m.spotifyUrl,`${icon('listen')}<span><b>${esc(m.song)}</b><em>${esc(m.artist)} · Spotify</em></span>`,'song');
const currentEntry=()=>entries.find(e=>e.day===readingDay);
function translationSelect(id,edition=profile.translation){
  return `<select id="${id}" aria-label="Bible translation">${translations.map(key=>
    `<option value="${key}" ${key===edition?'selected':''}>${key}</option>`).join('')}</select>`;
}
function readerLink(edition){
  const href=readerUrl(media,edition);
  return href?outside(href,'Read '+esc(edition)+' on Bible.com','inline'):
    '<em>This passage is unavailable in this translation.</em>';
}
async function switchReader(select){
  const owner=account, translation=select.value;
  if(!translations.includes(translation)||!media)return;
  const link=app.querySelector('[data-reader-link]');
  link.innerHTML=readerLink(translation);
  media.edition=translation;
  enableSave();
  select.disabled=true;
  try{
    await savePreferences({translation},owner.sync?api:undefined);
    if(owner===account)profile.translation=translation;
  }catch{
    if(owner===account&&select.isConnected)notice('This translation is open here, but your preference didn’t sync.');
  }finally{select.disabled=false;}
}
function enableSave(){
  media.edited=true;
  const view=app.querySelector('button[data-act="journey"].primary');
  if(view){view.dataset.act='save';view.textContent=account.sync?'Save changes':'Keep changes for this session';}
}
function reading(){
  if(!media)return today();
  const saved=currentEntry();
  const same=media.reopened && !media.edited;
  const names=feelingNames({context:media},id=>match(id)?.label);
  render('reading',`<section class="reading">${art(scene)}${bar('Your Promise',media.reopened?'returnToHistory':'backToCheck')}
    <div class="verse"><small>${esc(names)}</small><h1>${esc(media.verse)}</h1>
    ${outside(media.bibleUrl,esc(media.ref)+' · '+esc(media.version),'verseRef')}${media.savedScriptureEdition&&media.savedScriptureEdition!==media.version?'<p class="credit">Saved in '+esc(media.savedScriptureEdition)+'. This web reading displays '+esc(media.version)+'; open the mobile app for your saved edition.</p>':''}</div>
    ${button('studio','Make a card','white')}</section>
    <section class="readingDetails"><div class="reader-picker">
      ${translationSelect('reader-translation',media.edition)}<span data-reader-link aria-live="polite">${readerLink(media.edition)}</span>
    </div><details class="journal-songs reasoning"><summary>Why this passage?</summary><p>${esc(readingReason(media))}</p></details>
    <h2>A prayer for today</h2><div id="prayer"></div>
    ${songLink(media)}
    <details class="journal-songs"><summary>More songs for this prayer</summary>
    ${songSuggestions(media).map(songLink).join('')}</details>
    <footer>${guestHint()}${same?button('journey','View in Journey'):button('save',media.reopened?'Save changes':saved?'Replace today’s Promise':account.sync?'Save to Journey':'Keep for this session')}
    ${button('reflect',saved?.reflection?'Read reflection':'Write a reflection','link')}
    ${account.userId&&account.adFree&&!media.reopened?button('shareFeeling','Share my feeling','secondary'):''}
    ${account.userId?button('reportPrayer','Report this prayer','link'):''}
    <span class="credit">${esc(media.attribution)}</span></footer></section>`);
  cleanupPrayer=mountPrayer(app.querySelector('#prayer'),media,undefined,{
    onChange:enableSave,onSupport:()=>results({source:"support"}),pro:account.adFree,edition:()=>media.edition,request:(path,signal)=>api(path,'GET',undefined,signal)
  });
}
function reflect(){
  journal.reflect(media,currentEntry());
  if(!account.sync)app.querySelector('footer')?.insertAdjacentHTML('afterbegin',guestHint());
}
async function save(){
  if(!media)return;
  const data={moodId:media.id,day:readingDay,ref:media.ref};
  if(!account.sync||account.journalLimit)data.context=snapshot(media,media.edition);
  const note=document.querySelector('#reflection');
  if(note){
    if(!journal.validate(note))return;
    data.reflection=note.value.trim();
    if(!data.reflection){notice('Write a reflection before saving.');return;}
  }
  if(!media.reopened&&currentEntry()&&!window.confirm('Replace today’s saved Promise? Your existing reflection stays unless you save a new one.'))return;
  const owner=account;
  let updated;
  if(note)note.readOnly=true;
  try{updated=await saveEntry(entries,data,owner.sync?api:undefined,owner.entryRevisions);}
  finally{if(note)note.readOnly=false;}
  if(owner!==account)return;
  entries=updated;
  journal.saved();
  journey();
  notice(account.sync?'Saved to Journey':'Kept until you reload or close the app');
}
function palette(active,act){
  return `<div class="palette">${Object.entries(scenes).map(([id,label])=>button(act,
    `<span class="swatch">${art(id)}</span>${label}`,'scene',id,`aria-pressed="${active===id}"`)).join('')}</div>`;
}
function studio(){
  const name=profile.name.trim();
  render('studio',`${bar('Card studio','reading')}<div class="studio">
    <div class="preview ${format}">${art(scene)}<strong>${esc(media.verse)}</strong><b>${esc(media.ref)} · ${esc(media.version)}</b>
    ${signed?'<i>'+esc(name)+'</i>':''}<small>Promises</small></div>
    <section><h1>Make it yours.</h1><div class="seg">${['story','square'].map(id=>button('format',id,'plain',id,`aria-pressed="${id===format}"`)).join('')}</div>
    ${palette(scene,'scene')}
    ${name?button('signature','Include my name '+(signed?icon('tick'):''),'secondary','',`aria-pressed="${signed}"`):''}
    ${button('download',icon('download')+'Download card')}</section></div>`);
}
function journey(){
  clearDraft();
  journal.home();
}
function listen(){
  clearDraft();
  const order=[...new Set([...entries.map(e=>e.moodId),...moods.map(m=>m.id)])]
    .map(id=>chooseReading(id,[],undefined,entries.find(e=>e.moodId===id)?.ref)).filter(Boolean);
  render('listen',`${nav('listen')}<div class="browser-content">
    <header class="browser-heading"><h1>Songs for today.</h1><p>Find a song for the way you’re feeling or return to one from a saved Promise.</p></header>
    <div class="browser-songs">${order.map(m=>songLink(localMedia(m))).join('')}</div></div>`);
}
const guestHint=()=>account.sync?'':'<p class="guest-hint">Only for this session. Reloading, closing the app or signing in clears guest entries.</p>';
function copySession(){
  const text=entries.map(e=>[e.day+' · '+e.ref,e.context?.prayer,e.reflection].filter(Boolean).join('\n')).join('\n\n');
  if(!text||account.sync||!window.confirm('Save these guest prayers and reflections in a text file on this device? Keep it somewhere safe.'))return;
  const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
  const link=document.createElement('a');link.href=url;link.download='Promises-guest-'+iso()+'.txt';
  try{link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),30000);}
}
function confirmGuestExit(){
  return !!account.userId||(!entries.length&&!draft)||window.confirm('Signing in clears guest entries and unfinished words. Choose Cancel to keep working or save a copy from You.');
}
function accessPanel(){
  return `<section class="access-panel"><h2>Reading &amp; display</h2>
  <p>On this device</p>
  ${[['large','Larger reading text'],['contrast','Stronger contrast'],['still','Reduce motion']].map(([key,label])=>
    `<label class="between">${label}<input type="checkbox" data-display="${key}" ${display[key]?'checked':''}></label>`).join('')}
  <blockquote class="display-sample">God is our refuge and strength, a very present help in trouble.<cite>Psalm 46:1 · WEB</cite></blockquote>
  ${button('resetDisplay','Reset reading options','link')}</section>`;
}
function displayDraft(){
  return Object.fromEntries([...app.querySelectorAll('[data-display]')].map(el=>[el.dataset.display,el.checked]));
}
function preferenceDraft(){
  return {name:app.querySelector('#name').value.trim(),translation:app.querySelector('#preferred-translation').value,
    goal:Number(app.querySelector('#goal').value),showScore:app.querySelector('#score').checked,
    ...(account.sync?{personalise:app.querySelector('#personalise').checked}:{}),
    ...(account.sync&&account.profileCountry&&app.querySelector('#country')?{country:app.querySelector('#country').value||null}:{}),
    scene:app.querySelector('.scene[aria-pressed=true]').dataset.value};
}
function preferencesChanged(){
  if(!ready||!app.querySelector('#name'))return false;
  return Object.entries(preferenceDraft()).some(([k,v])=>v!==profile[k])||
    Object.entries(displayDraft()).some(([k,v])=>v!==display[k]);
}
function signup(){
  if(!confirmGuestExit()||!account.configured||account.userId)return;
  render('signup',`${bar('Create your account','you')}<h1>Before you begin.</h1>
    <p>Review how Promises handles your entries and uses AI. Sharing examples for training is optional and starts off.</p>
    <div class="fields signup-items">${outside('/web/operations-notices.html#terms','Terms and conditions','line')}
    ${outside('/web/operations-notices.html#privacy','Privacy and data use','line')}
    ${outside('/web/operations-notices.html#ai','AI notice','line')}
    ${outside('/web/operations-notices.html#providers','Third-party services','line')}
    <label class="between">I agree to the terms and acknowledge the privacy notice.<input id="signup-check" type="checkbox"></label></div>
    <footer>${button('register','Continue to sign up','primary','','disabled')}${button('you','Cancel','link')}</footer>`);
}
function you(){
  clearDraft();
  render('you',`${nav('you')}<div class="browser-content"><header class="browser-heading"><h1>${esc(profile.name||'Your space')}</h1></header><div class="browser-settings"><section class="browser-panel">
  ${account.error?'<p>'+esc(account.error)+'</p>':''}
  ${!account.userId&&ready?button('today','Continue as guest','link'):''}
  ${!account.sync&&entries.length?guestHint()+button('guestExport','Save a copy of this session','secondary'):''}
  ${!ready?'<p>Loading account…</p>':account.userId?button('account','Manage account','secondary'):
    account.configured?`<div class="pair">${button('in','Sign in')}${button('up','Sign up','secondary')}</div>`:
    '<p>Guest session</p>'}
  ${account.userId&&!account.suspended?button('subscription','Subscription'+icon('next'),'line plan-link'):''}
  ${account.userId&&!account.suspended?`<div class="member-options">
    ${button('partners','Prayer partner &amp; Ghost Mode'+icon('next'),'line')}
    ${button('liveSupport','Prayer &amp; follow-up'+icon('next'),'line')}
    ${button('consent','Data &amp; AI settings'+icon('next'),'line')}</div>`:''}
  ${account.selfPaused?button('resumeAccount','Resume account'):''}
  </section><section class="fields browser-panel"><h2>Settings</h2><label>Your first name<input id="name" maxlength="80" value="${esc(profile.name)}" autocomplete="given-name"></label>
  ${account.sync&&account.profileCountry?'<label>Country (optional)<select id="country"><option value="">Not specified</option>'+Object.entries(countries).map(([code,label])=>'<option value="'+code+'"'+(profile.country===code?' selected':'')+'>'+esc(label)+'</option>').join('')+'</select></label>':''}
  <label>Weekly goal<select id="goal">${[1,2,3,4,5,6,7].map(i=>`<option value="${i}" ${profile.goal===i?'selected':''}>${i} day${i>1?'s':''}</option>`).join('')}</select></label>
  <label class="between">Show weekly score<input type="checkbox" id="score" ${profile.showScore?'checked':''}></label>
  ${account.sync?`<label class="between">Personalise feeling suggestions<input id="personalise" type="checkbox" ${profile.personalise?'checked':''}></label>
    <p class="guest-hint">Use recent Journey choices and custom labels to order suggestions on this device. This is separate from training.</p>`:''}
  <label>Bible translation${translationSelect('preferred-translation')}</label>
  <h2>Card background</h2>${palette(profile.scene,'preferred')}
  ${accessPanel()}
  ${button('prefs',account.sync?'Save settings':'Apply for this session')}
  ${journal.settings()}
  ${entries.length||account.lockedCount?button('clear','Clear Journey','link danger'):''}
  <a href="/web/operations-notices.html" class="inline" target="_blank" rel="noopener noreferrer">Terms, privacy and AI</a>
  ${account.userId&&!account.suspended?button('pauseAccount','Pause account','link'):''}
  ${account.userId&&(!account.suspended||account.selfPaused)?button('deleteAccount','Delete account','link danger'):''}
  ${account.userId?button('out','Sign out','link'):''}</section></div></div>`);
}
let cancelPlanTimer=()=>{};
function observePlan(){
  cancelPlanTimer();
  if(!account.adFree||!account.proUntil||!account.userId)return;
  const owner=account;
  cancelPlanTimer=watchPlanEnd(window,account.proUntil,()=>{
    if(account!==owner||owner.suspended)return;
    const today=iso(),from=historyPeriod([], 'month',today).from;
    const visible=entries.filter(e=>e.day>=from&&e.day<=today);
    account={...owner,history:visible,adFree:false,access:'free',proUntil:null,journalLimit:140,
      nextBefore:null,lockedCount:entries.length-visible.length};
    entries=visible;
    journal.reset();
    // A new lookup is the only way to restore access. Keep unsaved local
    // text when editing today's entry. No auto-navigation to a checkout.
    if(['voice','recording','permission','transcribing'].includes(page))voice();
    else if(['loading','reading','reflect','studio'].includes(page)&&readingDay<from){
      clearDraft();resetRoutes();journey();
    } else if(['journey','journal-review'].includes(page))journey();
    else if(page==='reading'&&!app.querySelector('#prayer textarea'))reading();
    else if(page==='subscription')subscription('you');
    else if(page==='partners')partners.home();
    else if(page==='you'&&!preferencesChanged())you();
    notice('Your last paid period ended. Refresh access to check for renewal.');
  });
}
function subscription(back=page==='gate'?'voice':['journey','partners'].includes(page)?page:'you'){
  if(!account.userId||account.suspended)return you();
  const {access}=account;
  render('subscription',`${bar('Subscription',back)}<small>Promises Pro</small>
    <h1>${account.adFree?'Your Pro plan.':'A little more room.'}</h1>
    <p>Voice check-ins, longer reflections, full history, prayer partners and Ghost Mode.</p>
    ${account.adFree?'':'<h2>US$2.99 a month</h2>'}
    ${access==='unavailable'?'<p>We couldn’t check your plan.</p>':'<div id="plan-picker"></div>'}
    <footer>${button('syncAccess','Refresh access','secondary',back)}</footer>`);
  if(access==='unavailable')return;
  cleanupPlans=mountCheckout({picker:document.getElementById('plan-picker'),back,api,account,notice,manageAccount,refresh:()=>syncAccess(back)});
}
async function syncAccess(back){
  const owner=account,refresh=app.querySelector('[data-act=syncAccess]');
  if(!refresh||refresh.disabled)return;
  refresh.disabled=true;
  try{
    if(page==='subscription')await api('/api/billing');
    const access=await refreshAccess(true);
    if(account!==owner)return;
    journal.reset();
    account={...account,proUntil:null,...access};
    entries=account.history;
    observePlan();
    if(refresh.isConnected)subscription(back);
    else if(page==='gate')voice();
  }catch{
    if(owner===account&&refresh.isConnected)notice('Couldn’t refresh access. Try again.');
  }finally{refresh.disabled=false;}
}
async function prefs(){
  const data=preferenceDraft(),access=displayDraft();
  const owner=account;
  const patch=owner.sync&&owner.profileNameSync?Object.fromEntries(Object.entries(data).filter(([key,val])=>profile[key]!==val)):data;
  const updated=await savePreferences(patch,owner.sync?api:undefined);
  if(owner!==account)return;
  profile={...profile,...updated};display=access;applyDisplay(display);
  let local=true;
  try{localStorage.setItem('promises.display',JSON.stringify(display));}catch{local=false;}
  you();notice(!local?'Reading options will last for this session.':owner.sync?'Settings saved':'Settings applied for this session');
}
async function removeEntries(){
  if(!window.confirm('Delete all saved Promises and reflections? This cannot be undone.'))return;
  const owner=account;
  const updated=await clearEntries(owner.sync?api:undefined);
  if(owner!==account)return;
  entries=updated;account.lockedCount=0;journal.cleared();you();
}
function resetSuggestions(){
  choices=[];ownFeeling='';proposed=[];preferences={};media=null;useWords=false;
}
function select(act,id){
  if(act!=='preferred'){
    const next=toggleFeeling(choices,id);
    if(next===choices)return notice('Unselect one feeling before choosing another.');
    choices=next;media=null;
    const confirm=app.querySelector('[data-act=show]');
    confirm.disabled=!choices.length;
    confirm.textContent=confirmLabel(act==='manual');
    app.querySelector('[data-chosen]').textContent=selectedNames();
    if(act==='manual')app.querySelector('.bar button').dataset.act=choices.length||draft||ownFeeling?'exitCheck':checkOrigin;
  }
  for(const el of app.querySelectorAll('[data-act="'+act+'"]')){
    const selected=act==='preferred'?el.dataset.value===id:choices.includes(el.dataset.value);
    el.setAttribute('aria-pressed',String(selected));
    if(act==='pick')el.querySelector('i').innerHTML=selected?icon('tick'):'';
  }
}
const live=liveSession({app,render,bar,button,icon,esc,art,api,notice,account:()=>account,signIn:()=>confirmGuestExit()&&signIn(),check});
const journal=journalUI({
  app,render,bar,icon,esc,button,api,notice,week,nav,match,iso,
  account:()=>account,entries:()=>entries,setEntries:rows=>{entries=rows},generateRecap:recap
});
const partners=partnerUI({api,account:()=>account,render,bar,button,notice,esc,signIn:()=>confirmGuestExit()&&signIn()});
const actions={
  ...partners.actions,
  shareFeeling:()=>media?.confirmedAt&&!media.reopened&&partners.share(media),
  consent:()=>openSupport({api,section:'consent'}),
  liveSupport:()=>openSupport({api:account.userId&&!account.suspended?api:null,section:'care'}),
  reportPrayer:()=>openSupport({api,section:'report',ref:media.ref,prayer:media.prayer,model:media.prayerSource}),
  pauseAccount:async()=>{if(window.confirm('Pause access on all devices? This ends prayer partnerships. Sign in again to resume. Sharing stays off and subscriptions continue.')){await api('/api/account','POST',{action:'pause'});await signOut();}},
  deleteAccount:()=>deleteAccount({notice}),
  resumeAccount:async()=>{await api('/api/account','POST',{action:'resume'});window.location.reload();},
  ...journal.actions,
  ...live.actions, subscription:()=>subscription(),syncAccess,
  today, welcome, check, journey, listen, you, type, voice, record, stop:finishVoice,
  suggest:find, quick:()=>results(fallback(draft)),
  all:()=>{allFrom=page;candidates(true);},options:()=>candidates(false),
  manualCheck:()=>{resetSuggestions();check();},
  discardWords:()=>{clearDraft();check();},
  backToCheck,
  exitCheck:()=>{if((!draft&&!choices.length&&!ownFeeling)||window.confirm('Discard this check-in?'))actions[page==='type'?typeOrigin:checkOrigin]();},
  returnToHistory:()=>{if(!media.edited||window.confirm('Discard changes to this Promise?'))actions[previous]();},
  manual:id=>select('manual',id), pick:id=>select('pick',id),
  show:()=>openReading(choices[0],iso(),page), reading, reflect, save, studio,
  read:day=>{
    const entry=entries.find(e=>e.day===day);
    if(entry)return openReading(entry.moodId,day,page,entry.ref);
  },
  format:id=>{format=id;studio();},scene:id=>{scene=id;studio();},
  signature:()=>{signed=!signed;studio();},
  download:()=>{
    const owner=account, reading=media;
    return downloadCard({scene,format,verse:media.verse,ref:media.ref,version:media.version,name:signed?profile.name:''},
      ()=>account===owner&&media===reading&&page==='studio');
  },
  preferred:id=>select('preferred',id),prefs,clear:removeEntries,
  in:()=>confirmGuestExit()&&signIn(), up:signup, account:manageAccount, out:signOut,
  guestExport:copySession,
  resetDisplay:()=>{for(const input of app.querySelectorAll('[data-display]'))input.checked=false;applyDisplay({});},
  register:()=>{if(app.querySelector('#signup-check')?.checked){signupIntent=true;signUp();}},
  reloadEntry:()=>{if(window.confirm('Reload Journey? Your unsaved edits will be discarded.'))window.location.reload();}
};
app.addEventListener('change',e=>{
  if(e.target.id==='reader-translation')switchReader(e.target);
  if(e.target.matches('[data-display]'))applyDisplay(displayDraft());
  if(e.target.id==='signup-check')app.querySelector('[data-act=register]').disabled=!e.target.checked;
});
app.addEventListener('input',e=>{
  if(e.target.id==='own-feeling'){
    ownFeeling=e.target.value;media=null;
    app.querySelector('[data-chosen]').textContent=selectedNames();
  }
  if(e.target.id==='words'){
    draft=e.target.value;resetSuggestions();
    if(typeOrigin==='today')app.querySelector('.bar button').dataset.act=draft?'exitCheck':'today';
    app.querySelector('[data-act=discardWords]').hidden=!draft;
    app.querySelector('#count').textContent=draft.length+' / 500';
    app.querySelector('[data-act=suggest]').disabled=!draft.trim()||draft.length>500;
  }
});
app.addEventListener('click',async e=>{
  const target=e.target.closest('button[data-act]');
  if(!target||target.disabled||busy)return;
  const {act,value}=target.dataset;
  if(page==='you'&&!['resetDisplay','preferred','prefs','journalExport','guestExport','consent','liveSupport','account'].includes(act)){
    if(act==='you')return;
    if(preferencesChanged()&&!window.confirm('Leave without saving your settings?'))return;
  }
  if(page==='studio'&&['scene','format','signature'].includes(act)){
    actions[act](value);
    app.querySelector('[data-act="'+act+'"][data-value="'+value+'"]')?.focus({preventScroll:true});
    return;
  }
  const editor=app.querySelector('#prayer textarea');
  if(editor){
    editor.focus();
    notice('Choose “Use my words” or Cancel to finish editing.');
    return;
  }
  const lock=act.startsWith('partner')||['deleteAccount','partnerBlock','partnerUnblock','partnerAck','partnerClear','partnerInvite','partnerAccept','partnerStop','partnerGhost','pauseAccount','resumeAccount','prefs','save','clear','download','out'].includes(act);
  if(lock){busy=true;target.disabled=true;target.setAttribute('aria-busy','true');}
  const original=target.textContent;
  if(act==='save'||act==='prefs')target.textContent='Saving…';
  try{
    backIntent=!!target.closest('.bar');
    const result=actions[act](value);
    backIntent=false;
    await result;
  }catch(err){
    if(err.name!=='AbortError'&&target.isConnected){
      if(act==='save'||act==='prefs'){
        let error=app.querySelector('[data-save-error]');
        if(!error){
          error=document.createElement('p');
          error.dataset.saveError='';error.setAttribute('role','alert');target.before(error);
        }
        if(err.code==='entry_changed'||err.code==='reflection_locked'){
          error.textContent=err.code==='entry_changed'?'Another device changed this day. Copy your edits before reloading.':'A longer reflection is protected. Your edits are still here.';
          if(!app.querySelector('[data-act=reloadEntry]'))error.insertAdjacentHTML('afterend',button('reloadEntry','Reload saved journey','secondary'));
        }else error.textContent='We couldn’t confirm the save. Your changes are still here. Check your connection and try again.';
      }else notice('Couldn’t finish that. Please try again.');
    }
  }finally{
    backIntent=false;
    if(lock){busy=false;target.disabled=false;target.removeAttribute('aria-busy');}
    if(act==='save'||act==='prefs')target.textContent=original;
  }
});

document.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||event.defaultPrevented||busy||workspace||page?.startsWith('live')||
    document.querySelector('dialog[open],.cl-modalBackdrop')||event.target.closest?.('select'))return;
  const editor=app.querySelector('#prayer textarea');
  if(editor){
    [...app.querySelectorAll('#prayer button')].find(el=>el.textContent==='Cancel')?.click();
    return;
  }
  const back=app.querySelector('.bar button');
  if(back){event.preventDefault();back.click();}
});
if(live.invite)live.home(live.invite);
else if(workspace)live.home();
else if(partners.invited||location.hash==='#partners')partners.home();
else if(checkLink)check();
else if(location.hash==='#welcome')welcome();
else actions[initial]();
initAccount(next=>{
  if(!page)return;
  const first=!ready, returnToSetup=signupIntent||page==='signup';
  const changed=account.userId!==next.userId;
  if(changed||next.suspended){resetRoutes();clearSupport();if(account.userId)partners.reset();}
  account=next; ready=true;
  observePlan();
  if(workspace)mountMinistry({api,account});
  if(next.userId&&next.sync&&!next.suspended&&next.journalLimit)openSupport({api,section:'consent',required:true,onDecline:signOut,onDelete:()=>deleteAccount({notice})}).catch(()=>notice('Please check your data settings.'));
  if(changed||next.suspended){
    if(!first||next.suspended)live.reset();
    clearDraft();
    journal.reset();
    entries=next.history;
    profile={...defaults(),name:next.name,...next.profile};
    toast.textContent='';
    if(next.suspended)you();
    else if(first&&page==='welcome')welcome();
    else if(first&&checkLink&&page==='check')check();
    else if(partners.invited||page==='partners'&&account.userId)partners.home();
    else if(first&&returning)subscription(checkoutReturn(window));
    else if(first&&page?.startsWith('live'))live.updateHostOptions();
    else if(page==='live'&&account.userId)live.create();
    else if(page==='gate'&&account.userId)voice();
    else if(workspace)live.home();
    else if(returnToSetup&&account.userId){you();notice('Choose your name and weekly rhythm, or return to Today.');}
    else if(first&&account.userId&&Object.hasOwn(destinations,page))actions[page]();
    else if(account.userId&&page==='you'&&!first)you();
    else today();
  }else if(page==='gate')voice();
  else if(page==='live')live.updateHostOptions();
  else if(page==='you'&&(first||!preferencesChanged()))you();
});
if(apiCredentials()==='omit' && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js',{type:'module'}).catch(()=>{});
