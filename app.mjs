import { apiCredentials } from './web-request.mjs';
import { chooseReading } from './pairings.mjs';
import { moods } from './catalogue.mjs';
import { suggest, fallback } from './engine.mjs';
import { startVoice, transcribe } from './voice.mjs';
import { landscape, downloadCard } from './artwork.mjs';
import { initAccount, api, signIn, signUp, manageAccount, signOut, mountPlans, refreshAccess } from './auth.mjs';
import { liveSession } from './live.mjs';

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
const nav = current => `<nav aria-label="Main">${['today','journey','listen','you'].map(id =>
  button(id,icon(id)+id[0].toUpperCase()+id.slice(1),'tab','',id===current?'aria-current="page"':'')).join('')}</nav>`;
const art = scene => `<div class="art" aria-hidden="true">${landscape(scene)}</div>`;
const match = id => moods.find(m => m.id===id);
const defaults = () => ({name:'',scene:'blue',goal:5,showScore:true});
const scenes = {blue:'Blue hour',night:'Midnight',green:'Still water',purple:'Lilac dusk'};
const iso = (date=new Date()) => [date.getFullYear(), date.getMonth()+1, date.getDate()].map(n=>String(n).padStart(2,'0')).join('-');
const dateLabel = (d, opts={day:'numeric',month:'short'}) => d.toLocaleDateString('en-GB',opts);
let account = {userId:null, configured:false, adFree:false, sync:false};
let profile=defaults(), entries=[], page, draft='', proposed=[], choice='', transcript=false;
let preferences={}, media, readingDay, scene, signed=false, format='story', previous='today';
let recording, job, clock, noticeTimer, ready=false, busy=false;
let cleanupPlans;
const initial = location.pathname.endsWith('/Auth.html') ? 'you' :
  location.pathname.endsWith('/Landing.html') ? 'welcome' : 'today';

function notice(text) {
  clearTimeout(noticeTimer);
  toast.textContent=text;
  noticeTimer=setTimeout(()=>{toast.textContent='';},4000);
}

function render(id, html, dark=false) {
  if(page?.startsWith('live')&&!id.startsWith('live'))live.leave();
  cleanupPlans?.();
  cleanupPlans=undefined;
  const changed=page!==id;
  page=id;
  app.className=(dark?'dark ':'')+(id==='today'?'home':'');
  app.dataset.screen=id;
  app.innerHTML=html;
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
  draft=''; transcript=false; proposed=[]; choice=''; media=null; preferences={};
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
    <div class="days">${days.map(({d,saved})=>`<span aria-label="${dateLabel(d)}${saved?', checked in':''}"><i class="${saved?'done':iso(d)===iso()?'now':''}">${saved?icon('tick'):''}</i>${dateLabel(d,{weekday:'narrow'})}</span>`).join('')}</div></section>`;
}
function today(){
  clearDraft();
  const now=new Date(), hour=now.getHours();
  const greeting=hour<12?'morning':hour<18?'afternoon':'evening';
  const name=profile.name.trim().split(/\s+/)[0];
  const saved=entries.find(e=>e.day===iso());
  render('today',`<header class="between">${brand}${button('you',name?esc(name.slice(0,1).toUpperCase()):icon('you'),'round','','aria-label="Account"')}</header>
    <div class="dash"><div class="hello"><small>${dateLabel(now,{weekday:'long',day:'numeric',month:'long'})}</small>
    <h1>Good ${greeting}${name?',<br>'+esc(name):''}.</h1></div>
    <section class="hero">${art(profile.scene)}<h2>How is your heart<br> today?</h2>
    <div class="pair">${button('check','Check in','white')}${button('voice','Use voice','navy')}</div></section>
    <div class="summary">${week()}
    ${saved?button('read',icon('journey')+'Today’s Promise'+icon('next'),'line',saved.day):button('type',icon('edit')+'Describe how I feel'+icon('next'),'line')}
    ${button('live',icon('live')+'Ignite Live'+icon('next'),'line')}</div></div>
    ${nav('today')}`);
}
function welcome(){
  render('welcome',`${art('night')}${brand}<div class="centre"><h1>A Promise<br>for today.</h1><p>A moment for Scripture, prayer and music.</p></div><footer>${button('today','Get started','white')}${button('you','Sign in','link')}</footer>`,true);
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
function check(){
  preferences={};
  render('check',`${bar('Check in')}<h1>How is your heart today?</h1>
  <div class="feelings">${Object.keys(faceData).map(id=>button('manual',face(id)+match(id).label,'feeling',id,`aria-pressed="${choice===id}"`)).join('')}</div>
  <div class="inputrow">${button('type',icon('edit')+'Describe how I feel','plain')}${button('voice',icon('mic'),'round','','aria-label="Use voice"')}</div>
  ${button('all','More feelings','link')}
  <footer>${button('show',choice?'Continue with “'+match(choice).label.toLowerCase()+'”':'Continue','primary','',choice?'':'disabled')}</footer>`);
}
function type(){
  cancelJob();
  render('type',`${bar(transcript?'Your words':'Check in','check')}<h1>${transcript?'Does this sound right?':'What’s on your mind?'}</h1>
  <div class="writing"><textarea id="words" autocomplete="off" autocorrect="off" spellcheck="false" aria-label="How you feel" rows="7" maxlength="500" placeholder="I’ve been thinking about…">${esc(draft)}</textarea><span id="count">${draft.length} / 500</span></div>
  <footer>${button('suggest','Find my feeling','primary','',!draft.trim()||draft.length>500?'disabled':'')}
  ${button('voice',icon('mic')+(transcript?'Record again':'Use my voice'),'secondary')}${button('check','Choose a feeling myself','link')}</footer>`);
}
function candidates(all=false){
  const options=all?moods:proposed;
  render(all?'all':'options',`${bar('Your check-in',all?'check':'type')}<h1>What feels closest?</h1>
  <div class="choices">${options.map(({id,label,hint},i)=>button('pick',`
    <span class="tile">${art(Object.keys(scenes)[i%4])}</span><span><b>${label}</b><em>${hint}</em></span>
    <i>${choice===id?icon('tick'):''}</i>`,'option',id,`aria-pressed="${id===choice}"`)).join('')}</div>
    ${all?'':button('all','None of these fit','link')}
    <footer class="sticky">${button('show','See my Promise','primary','',choice?'':'disabled')}</footer>`);
}
function progress(n){
  const el=app.querySelector('progress');
  if(el && Number.isFinite(n)) el.value=n;
}
function results(result){
  cancelJob();
  if(result.source==='support'){
    draft=''; transcript=false; proposed=[]; choice='';
    render('support',`${bar('Check in')}<h1>You deserve support right now.</h1><p>If you may be in immediate danger, contact local emergency services now.</p><p>Can you reach someone you trust and ask them to stay with you?</p><footer>${button('today','Back to Today')}</footer>`);
    return;
  }
  preferences=result.preferences || {};
  proposed=result.options;
  choice='';
  candidates(!proposed.length);
}
async function find(){
  if(!draft.trim()||draft.length>500)return;
  cancelJob();
  const work=job=new AbortController();
  render('finding',`${bar('Check in','type')}<div class="centre"><h1>Finding the words…</h1><progress max="100" aria-label="Finding feelings"></progress>${button('quick','Show suggestions now','link')}</div>`);
  const result=await suggest(draft,{onProgress:progress,signal:work.signal});
  if(work===job)results(result);
}

function voice(){
  cancelJob();
  if(!ready || !account.adFree){
    render('gate',`${bar('Voice check-in','check')}<div class="centre"><div class="round big">${icon('mic')}</div>
    <h1>${!ready?'Checking your account…':account.userId?'Voice isn’t available on this account.':account.configured?'Sign in to use voice.':'Voice isn’t available here yet.'}</h1></div>
    <footer>${account.configured&&!account.userId?button('in','Sign in'):''}
    ${account.userId&&account.billingEnabled?button('subscription',account.access==='unavailable'?'Check subscription':'View plans') : ''}
    ${button('type','Type instead','secondary')}</footer>`);
    return;
  }
  render('voice',`${art('night')}${bar('Voice check-in','check')}<div class="centre"><h1>Take a breath.<br>I’m here.</h1>
    <p>Speak for up to a minute.</p>
    ${button('record',icon('mic'),'microphone','','aria-label="Tap to speak"')}<b>Tap to speak</b></div>
    <footer>${button('type','Type instead','link')}</footer>`,true);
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
    draft=words; transcript=true;
    type();
    if(words.length>500)notice('Shorten your words to 500 characters to continue.');
  }catch(err){voiceProblem(err,work);}
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&['permission','recording','transcribing'].includes(page))voice();
});
window.addEventListener('pagehide',()=>{
  live.reset();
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

function localMedia(m){
  return {...m,version:'WEB',attribution:'World English Bible · Public Domain',
    bibleUrl:'https://www.bible.com/bible/206/'+m.chapter,
    spotifyUrl:'https://open.spotify.com/'+(m.trackId?'track/'+m.trackId:'search/'+encodeURIComponent(m.song+' '+m.artist))};
}
async function openReading(id,day=iso(),from='today',savedRef){
  const selection=chooseReading(id,entries,preferences[id],savedRef);
  if(!selection)return;
  clearDraft();
  const work=job=new AbortController();
  previous=from; readingDay=day; scene=profile.scene; signed=false;
  const item=localMedia(selection);
  render('loading',`${bar('Your Promise',previous)}<div class="centre"><h1>One moment…</h1><progress aria-label="Loading your Promise"></progress></div>`);
  try{
    const res=await fetch('/api/media?id='+encodeURIComponent(selection.key),{
      cache:'no-store', credentials:apiCredentials(), redirect:'error',signal:AbortSignal.any([work.signal,AbortSignal.timeout(7000)])
    });
    if(res.ok){
      const data=await res.json();
      if(data.ref===item.ref && data.verse && data.song && /^https:\/\/www\.bible\.com\//.test(data.bibleUrl) &&
        /^https:\/\/open\.spotify\.com\//.test(data.spotifyUrl)) {
        for(const key of ['verse','version','attribution','bibleUrl','song','artist','spotifyUrl']) {
          if(typeof data[key]==='string') item[key]=data[key];
        }
      }
    }
  }catch{/* The local passage and song are available without provider keys. */}
  if(work!==job)return;
  job=null; media=item; reading();
}
const songLink = m => outside(m.spotifyUrl,`${icon('listen')}<span><b>${esc(m.song)}</b><em>${esc(m.artist)} · Spotify</em></span>`,'song');
const currentEntry=()=>entries.find(e=>e.day===readingDay);
function reading(){
  if(!media)return today();
  const saved=currentEntry();
  const same=saved?.moodId===media.id && saved.ref===media.ref;
  render('reading',`<section class="reading">${art(scene)}${bar('Your Promise',previous)}
    <div class="verse"><small>${esc(media.label)}</small><h1>${esc(media.verse)}</h1>
    ${outside(media.bibleUrl,esc(media.ref)+' · '+esc(media.version),'verseRef')}</div>
    ${button('studio','Make a card','white')}</section>
    <section class="readingDetails"><h2>A prayer for today</h2><p>${esc(media.prayer)}</p>
    ${songLink(media)}
    <footer>${same?button('journey','View in Journey'):button('save',saved?'Replace today’s Promise':account.sync?'Save to Journey':'Keep for this session')}
    ${button('reflect',same&&saved.reflection?'Read reflection':'Write a reflection','link')}
    <span class="credit">${esc(media.attribution)}</span></footer></section>`);
}
function reflect(){
  const existing=currentEntry()?.reflection||'';
  render('reflect',`${bar('Reflection','reading')}<h1>What stands out?</h1>
    <p>${esc(media.ref)} · ${esc(media.label)}</p>
    <div class="writing"><textarea id="reflection" autocorrect="off" spellcheck="false" maxlength="2000" aria-label="Reflection" rows="7" placeholder="Today I noticed…" autocomplete="off">${esc(existing)}</textarea></div>
    <footer>${button('save',account.sync?'Save to Journey':'Keep for this session')}</footer>`);
}
async function save(){
  if(!media)return;
  const data={moodId:media.id,day:readingDay,ref:media.ref};
  const note=document.querySelector('#reflection');
  if(note){
    data.reflection=note.value.trim();
    if(!data.reflection){notice('Write a reflection before saving.');return;}
  }
  const entry=account.sync?await api('/api/entries','POST',data):{reflection:currentEntry()?.reflection||'',...data};
  entries=[entry,...entries.filter(e=>e.day!==entry.day)].sort((a,b)=>b.day.localeCompare(a.day));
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
  render('journey',`<small>Journey</small><h1>Your days.</h1>${week()}
    ${entries.length?`<h2>Saved Promises</h2>${entries.map(e=>{
      const m=match(e.moodId);
      return m?button('read',`<span><b>${esc(m.label)}</b><em>${esc(e.ref)}</em></span><span>${dateLabel(new Date(e.day+'T12:00:00'))}</span>${icon('next')}`,'line entry',e.day):'';
    }).join('')}`:`<p>Save a Promise to see it here.</p>${button('check','Check in')}`}
    ${nav('journey')}`);
}
function listen(){
  clearDraft();
  const order=[...new Set([...entries.map(e=>e.moodId),...moods.map(m=>m.id)])]
    .map(id=>chooseReading(id,[],undefined,entries.find(e=>e.moodId===id)?.ref)).filter(Boolean);
  render('listen',`<small>Listen</small><h1>Songs for today.</h1>
    ${order.map(m=>songLink(localMedia(m))).join('')}${nav('listen')}`);
}
function you(){
  clearDraft();
  render('you',`<small>You</small><h1>${esc(profile.name||'Your space')}</h1>
  ${account.error?'<p>'+esc(account.error)+'</p>':''}
  ${!ready?'<p>Loading account…</p>':account.userId?button('account','Manage account','secondary'):
    account.configured?`<div class="pair">${button('in','Sign in')}${button('up','Sign up','secondary')}</div>`:
    '<p>Guest session</p>'}
  ${account.userId&&!account.suspended?button('subscription','Subscription'+icon('next'),'line plan-link'):''}
  <section class="fields"><label>Your first name<input id="name" maxlength="80" value="${esc(profile.name)}" autocomplete="given-name"></label>
  <label>Weekly goal<select id="goal">${[1,2,3,4,5,6,7].map(i=>`<option value="${i}" ${profile.goal===i?'selected':''}>${i} day${i>1?'s':''}</option>`).join('')}</select></label>
  <label class="between">Show weekly score<input type="checkbox" id="score" ${profile.showScore?'checked':''}></label>
  <h2>Card background</h2>${palette(profile.scene,'preferred')}
  ${button('prefs',account.sync?'Save settings':'Apply for this session')}
  ${entries.length?button('clear','Clear Journey','link danger'):''}
  ${account.userId?button('out','Sign out','link'):''}</section>${nav('you')}`);
}
function subscription(back=page==='gate'?'voice':'you'){
  if(!account.userId||account.suspended)return you();
  const {access,billingEnabled}=account;
  const offer=billingEnabled && access==='free';
  const heading={
    subscription:'Your subscription is active.',
    included:'Access included.',
    free:'Free plan.'
  }[access]||'We couldn’t check your plan.';
  render('subscription',`${bar('Subscription',back)}<h1>${heading}</h1>
    ${offer?'<div id="plan-picker"></div>':''}
    ${access==='free'&&!billingEnabled?'<p>Paid plans aren’t available yet.</p>':''}
    ${access==='included'?'<p>Voice check-ins are included with your account.</p>':''}
    <footer>
      ${access==='subscription'?button('account','Manage subscription'):''}
      ${offer?'<em>After checkout, refresh access to update your plan.</em>':''}
      ${button('syncAccess','Refresh access','secondary',back)}
    </footer>`);
  if(offer){
    const picker=app.querySelector('#plan-picker');
    try{cleanupPlans=mountPlans(picker);}
    catch{picker.textContent='Couldn’t load plans. Refresh access to try again.';}
  }
}
async function syncAccess(back){
  const owner=account, refresh=app.querySelector('[data-act=syncAccess]');
  refresh.disabled=true;
  try{
    const access=await refreshAccess();
    if(account!==owner)return;
    account={...account,...access};
    if(refresh.isConnected)subscription(back);
    else if(page==='gate')voice();
  }catch{
    if(owner===account&&refresh.isConnected)notice('Couldn’t refresh access. Try again.');
  }finally{
    refresh.disabled=false;
  }
}
async function prefs(){
  const data={name:app.querySelector('#name').value.trim(),goal:Number(app.querySelector('#goal').value),
    showScore:app.querySelector('#score').checked,scene:app.querySelector('.scene[aria-pressed=true]').dataset.value};
  if(account.sync)await api('/api/me','PUT',{profile:data});
  profile=data; today();
}
async function removeEntries(){
  if(!window.confirm('Delete all saved Promises and reflections? This cannot be undone.'))return;
  if(account.sync)await api('/api/entries','DELETE');
  entries=[];you();
}
function select(act,id){
  for(const el of app.querySelectorAll('[data-act="'+act+'"]')){
    const selected=el.dataset.value===id;
    el.setAttribute('aria-pressed',String(selected));
    if(act==='pick')el.querySelector('i').innerHTML=selected?icon('tick'):'';
  }
  if(act!=='preferred'){
    choice=id;
    const confirm=app.querySelector('[data-act=show]');
    confirm.disabled=false;
    if(act==='manual')confirm.textContent='Continue with “'+match(id).label.toLowerCase()+'”';
  }
}
const live=liveSession({app,render,bar,button,icon,esc,art,api,notice,account:()=>account,signIn,check});
const actions={
  ...live.actions, subscription:()=>subscription(),syncAccess,
  today, welcome, check, journey, listen, you, type, voice, record, stop:finishVoice,
  suggest:find, quick:()=>results(fallback(draft)), all:()=>{choice='';candidates(true);},
  manual:id=>select('manual',id), pick:id=>select('pick',id),
  show:()=>openReading(choice), reading, reflect, save, studio,
  read:day=>{
    const entry=entries.find(e=>e.day===day);
    if(entry)return openReading(entry.moodId,day,page,entry.ref);
  },
  format:id=>{format=id;studio();},scene:id=>{scene=id;studio();},
  signature:()=>{signed=!signed;studio();},
  download:()=>downloadCard({scene,format,verse:media.verse,ref:media.ref,version:media.version,name:signed?profile.name:''}),
  preferred:id=>select('preferred',id),prefs,clear:removeEntries,
  in:signIn, up:signUp, account:manageAccount, out:signOut
};
app.addEventListener('input',e=>{
  if(e.target.id==='words'){
    draft=e.target.value;choice='';proposed=[];
    app.querySelector('#count').textContent=draft.length+' / 500';
    app.querySelector('[data-act=suggest]').disabled=!draft.trim()||draft.length>500;
  }
});
app.addEventListener('click',async e=>{
  const target=e.target.closest('button[data-act]');
  if(!target||target.disabled||busy)return;
  const {act,value}=target.dataset;
  const lock=['prefs','save','clear','download','out'].includes(act);
  if(lock){busy=true;target.disabled=true;}
  try{
    await actions[act](value);
  }catch(err){
    if(err.name!=='AbortError')notice('Couldn’t finish that. Please try again.');
  }finally{
    if(lock){busy=false;target.disabled=false;}
  }
});

if(live.invite)live.home(live.invite);
else actions[initial]();
initAccount(next=>{
  if(!page)return;
  const first=!ready;
  const changed=account.userId!==next.userId;
  account=next; ready=true;
  if(changed||next.suspended){
    if(!first||next.suspended)live.reset();
    clearDraft();
    entries=next.history;
    profile={...defaults(),name:next.name,...next.profile};
    toast.textContent='';
    if(next.suspended)you();
    else if(first&&page?.startsWith('live'))live.updateHostOptions();
    else if(page==='live'&&account.userId)live.create();
    else if(page==='gate'&&account.userId)voice();
    else today();
  }else if(page==='gate')voice();
  else if(page==='live')live.updateHostOptions();
  else if(page==='you')you();
});
if(apiCredentials()==='omit' && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(()=>{});
