import {bookmarkKey,withBookmark} from './bookmark.mjs';
import {localDay,shiftDay,validDay} from './historyCalendar.mjs';

export const quietMinutes=[5,10,15];
export const focusContexts=['quiet','bible','check','today','prayer'];
export const rhythmPractices=['Scripture','Prayer','Reflection'];
export const emptyRhythms=()=>({v:1,focus:[],prayers:[],plans:[],activity:[],insights:false,sync:{enabled:false,revision:'new',dirty:false,revokePending:false}});
export const validId=value=>typeof value==='string'&&/^[a-zA-Z0-9-]{1,80}$/.test(value);
const plain=(value,size)=>typeof value==='string'?Array.from(value.trim()).slice(0,size).join(''):'';
const date=validDay;
export const newLocalId=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
const keyFor=id=>bookmarkKey(id)?'promises.rhythms.v1.'+id:null;
const maxParts=192;
const slots=['a','b'];
const item=(key,slot,i)=>key+'.'+slot+'.'+i;

// Per-account encrypted, two-slot snapshots. Header commits last; old data
// remains readable if storage fails mid-write. No shared or guest fallback.
export function spiritualVault(store,userId){
  const key=keyFor(userId);
  if(!key)return null;
  const opts={keychainAccessible:store.WHEN_UNLOCKED_THIS_DEVICE_ONLY};
  const read=k=>store.getItemAsync(k,opts);
  const write=(k,v)=>store.setItemAsync(k,v,opts);
  const remove=k=>store.deleteItemAsync(k,opts);
  const header=async()=>{
    const raw=await read(key);
    if(!raw)return null;
    const meta=JSON.parse(raw);
    if(!slots.includes(meta.slot)||!Number.isInteger(meta.count)||meta.count<1||meta.count>maxParts)throw Error('Invalid private data');
    return meta;
  };
  const clear=async meta=>{if(meta)await Promise.all(Array.from({length:meta.count},(_,i)=>remove(item(key,meta.slot,i))));};
  async function readState(){
    const meta=await header();
    if(!meta)return emptyRhythms();
    const parts=await Promise.all(Array.from({length:meta.count},(_,i)=>read(item(key,meta.slot,i))));
    if(parts.some(p=>typeof p!=='string'))throw Error('Incomplete private data');
    const data=JSON.parse(parts.join(''));
    if(data?.v!==1||!Array.isArray(data.prayers)||!Array.isArray(data.plans)||!Array.isArray(data.activity)||!Array.isArray(data.focus))
      throw Error('Invalid private data');
    return data;
  }
  async function save(state){
    const old=await header();
    const parts=JSON.stringify(state).match(/[\s\S]{1,350}/gu);
    if(!parts||parts.length>maxParts)throw Error('Private journal storage limit reached');
    const meta={slot:old?.slot==='a'?'b':'a',count:parts.length};
    try{
      await write(key+'.pending',JSON.stringify(meta));
      await Promise.all(parts.map((value,i)=>write(item(key,meta.slot,i),value)));
      await write(key,JSON.stringify(meta));
    }catch(error){await clear(meta).catch(()=>{});throw error;}
    // The new header is already durable. Cleanup failure does not mean the
    // write failed, and explicit account erasure removes both slots.
    await clear(old).catch(()=>{});
    await remove(key+'.pending').catch(()=>{});
  }
  return {
    load:()=>withBookmark(key,readState),
    change:fn=>withBookmark(key,async()=>{const next=fn(await readState());await save(next);return next;}),
    clear:()=>withBookmark(key,async()=>{
      if(!await read(key)&&!await read(key+'.pending'))return;
      // Remove header first so neither partially deleted slot is readable.
      await remove(key);
      await remove(key+'.pending');
      for(const slot of slots)for(let i=0;i<maxParts;i+=16)
        await Promise.all(Array.from({length:Math.min(16,maxParts-i)},(_,n)=>remove(item(key,slot,i+n))));
    })
  };
}
export const eraseSpiritualData=(store,user)=>spiritualVault(store,user)?.clear()??Promise.resolve();

export function addPrayer(state,id,title,body,day){
  title=plain(title,100);body=plain(body,500);
  if(!validId(id)||!title||!date(day)||state.prayers.length>=40||state.prayers.some(p=>p.id===id))throw Error('Check your prayer request or remove an older one.');
  return {...state,prayers:[{id,title,body,created:day,updated:day,answered:null,testimony:'',updates:[]},...state.prayers]};
}
export function changePrayer(state,id,change,day){
  if(!date(day)||!state.prayers.some(p=>p.id===id))throw Error('Prayer not found');
  return {...state,prayers:state.prayers.map(p=>{
    if(p.id!==id)return p;
    if(change.update){
      const text=plain(change.update,400);
      if(!text||p.updates.length>=8)throw Error('Check your update or start a new request.');
      return {...p,updated:day,updates:[{day,text},...p.updates]};
    }
    if(change.answered===true)return {...p,updated:day,answered:day,testimony:plain(change.testimony,500)};
    if(change.answered===false)return {...p,updated:day,answered:null};
    if(Object.hasOwn(change,'testimony'))return {...p,updated:day,testimony:plain(change.testimony,500)};
    if(Object.hasOwn(change,'title')){
      const title=plain(change.title,100);
      if(!title)throw Error('A request needs a title');
      return {...p,updated:day,title,body:plain(change.body,500)};
    }
    return p;
  })};
}
export function removePrayer(state,id){return {...state,prayers:state.prayers.filter(p=>p.id!==id)};}
export function putRhythm(state,practice,patch){
  if(!rhythmPractices.includes(practice))throw Error('Choose a rhythm');
  const prior=state.plans.find(p=>p.practice===practice)||{practice,days:[1,2,3,4,5,6,7],time:'08:00',remind:false,paused:false,snoozedUntil:null};
  const next={...prior,...patch,practice};
  if(!Array.isArray(next.days)||!next.days.length||next.days.some(n=>!Number.isInteger(n)||n<1||n>7)||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(next.time))throw Error('Choose days and a valid time.');
  next.days=[...new Set(next.days)].sort((a,b)=>a-b);
  return {...state,plans:[...state.plans.filter(p=>p.practice!==practice),next]};
}
export function recordPractice(state,kind,day){
  if(![...rhythmPractices,'Quiet time'].includes(kind)||!date(day))throw Error('Invalid activity');
  if(state.activity.some(p=>p.kind===kind&&p.day===day))return state;
  // Activity is a confirmation, not inferred merely from visiting a screen.
  const start=shiftDay(day,-365);
  return {...state,activity:[{kind,day},...state.activity].filter(p=>p.day>=start).slice(0,1464)};
}

export function quietPhase(start,duration,now){
  if(!quietMinutes.includes(duration)||!Number.isFinite(start)||!Number.isFinite(now))return null;
  const seconds=Math.max(0,Math.min(duration*60,Math.floor((now-start)/1000)));
  const total=duration*60;
  if(seconds>=total)return {done:true,remaining:0,step:3};
  const portions=[.2,.5,.8,1];
  const step=portions.findIndex(x=>seconds<total*x);
  const end=Math.floor(total*portions[step]);
  return {done:false,step,remaining:end-seconds,sessionRemaining:total-seconds};
}

// Private deterministic facts from entries the member actually saved and
// practices explicitly confirmed. No prediction, rating or diagnosis.
export function journeyInsights(entries,state,today=localDay(),days=7){
  if(!state.insights)return null;
  const start=shiftDay(today,-(days===30?29:6));
  const inRange=day=>date(day)&&day>=start&&day<=today;
  const saved=entries.filter(e=>inRange(e.day));
  const verses=new Map(),feelings=new Map();
  for(const entry of saved){
    // Entries contain choices the member submitted, including mixed feelings.
    // Count unique days rather than assigning a mood score.
    const selected=Array.isArray(entry.context?.moodIds)&&entry.context.moodIds.length?entry.context.moodIds:[entry.moodId];
    for(const moodId of new Set(selected)){
      if(typeof moodId!=='string'||!/^[a-z0-9-]{1,50}$/.test(moodId))continue;
      const item=feelings.get(moodId)||{moodId,days:new Set(),passages:new Set()};
      item.days.add(entry.day);
      if(typeof entry.ref==='string'&&entry.ref.trim())item.passages.add(entry.ref.trim());
      feelings.set(moodId,item);
    }
    if(typeof entry.ref!=='string'||!entry.ref.trim())continue;
    const ref=entry.ref.trim(),edition=entry.context?.scriptureEdition||entry.version||entry.context?.version||'';
    const key=ref+'|'+edition;
    const found=verses.get(key)||{ref,edition,count:0};
    found.count++;
    verses.set(key,found);
  }
  return {
    days:days===30?30:7,
    checkins:new Set(saved.map(e=>e.day)).size,
    reflections:saved.filter(e=>typeof e.reflection==='string'&&e.reflection.trim()).length,
    practices:[...rhythmPractices,'Quiet time'].map(kind=>({kind,count:new Set(state.activity.filter(a=>a.kind===kind&&inRange(a.day)).map(a=>a.day)).size})),
    answered:state.prayers.filter(p=>inRange(p.answered)).length,
    feelings:[...feelings.values()].map(item=>({moodId:item.moodId,count:item.days.size,passages:[...item.passages].slice(0,3)}))
      .sort((a,b)=>b.count-a.count||a.moodId.localeCompare(b.moodId)).slice(0,8),
    passages:[...verses.values()].sort((a,b)=>b.count-a.count||a.ref.localeCompare(b.ref)).slice(0,5)
  };
}

export const reminderPrefix='promises.rhythm.v1.';
export const rhythmReminderIds=()=>rhythmPractices.flatMap(practice=>[...Array.from({length:7},(_,i)=>reminderPrefix+practice.toLowerCase()+'.'+(i+1)),reminderPrefix+practice.toLowerCase()+'.snooze']);
export function rhythmSchedule(plans,now=Date.now()){
  return plans.flatMap(p=>{
    if(!rhythmPractices.includes(p.practice)||!p.remind||p.paused)return [];
    const prefix=reminderPrefix+p.practice.toLowerCase()+'.';
    const [hour,minute]=p.time.split(':').map(Number);
    const schedule=p.days.map(weekday=>({id:prefix+weekday,practice:p.practice,weekday,hour,minute}));
    if(Number.isFinite(p.snoozedUntil)&&p.snoozedUntil>now){
      // Keep the regular weekly rhythm unless a specific occurrence would
      // ring again before the one-hour snooze. In that case replace the
      // conflicting weekday with next week's one-off and restore recurring
      // weekly scheduling on foreground reconciliation.
      const first=new Date(now);
      const entries=schedule.map(entry=>{
        const occurrence=new Date(first);
        occurrence.setDate(first.getDate()+(entry.weekday-first.getDay()-1+7)%7);
        occurrence.setHours(hour,minute,0,0);
        if(occurrence.getTime()<=now)occurrence.setDate(occurrence.getDate()+7);
        if(occurrence.getTime()>p.snoozedUntil)return entry;
        occurrence.setDate(occurrence.getDate()+7);
        return {...entry,at:occurrence.getTime(),weekday:undefined,hour:undefined,minute:undefined};
      });
      return [...entries,{id:prefix+'snooze',practice:p.practice,at:p.snoozedUntil}];
    }
    return schedule;
  });
}
