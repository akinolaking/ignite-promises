import {reminderKinds,reminderTime,defaultTime,prayerTime} from './reminders.mjs';
import {rhythmPractices,rhythmReminderIds,reminderPrefix} from './spiritualRhythms.mjs';
export const unifiedKinds=['Check-in',...rhythmPractices];
export const unifiedFlag=process.env.EXPO_PUBLIC_PROMISES_UNIFIED_REMINDERS_V3==='true';
const allDays=[1,2,3,4,5,6,7];
const legacyBinding='promises.rhythm.binding.v1';
const binding='promises.unified.binding.v3';
const prefix='promises.unified.v3.';
const keyFor=owner=>typeof owner==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(owner)?prefix+owner:null;
const oldId=kind=>kind==='Check-in'?reminderKinds.daily.identifier:kind==='Prayer'?reminderKinds.prayer.identifier:null;
const baseId=kind=>oldId(kind)||prefix+kind.toLowerCase()+'.daily';
const weeklyId=(kind,d)=>kind==='Check-in'?prefix+'check.'+d:reminderPrefix+kind.toLowerCase()+'.'+d;
const snoozeId=kind=>kind==='Check-in'?prefix+'check.snooze':reminderPrefix+kind.toLowerCase()+'.snooze';
const ids=new Set([...rhythmReminderIds(),...unifiedKinds.flatMap(k=>[baseId(k),snoozeId(k),...allDays.map(d=>weeklyId(k,d))])]);
export const unifiedNotification=id=>ids.has(id);
export const defaultPlan=kind=>({kind,time:kind==='Prayer'?prayerTime:defaultTime,days:allDays,enabled:false,paused:false,snoozedUntil:null,configured:false});
const routeFor=kind=>({'Check-in':'check',Scripture:'browseBible',Prayer:'prayer',Reflection:'note'})[kind];
const normalize=(kind,plan={})=>{
 const time=reminderTime(plan.time)?plan.time:defaultPlan(kind).time;
 const days=Array.isArray(plan.days)?[...new Set(plan.days.filter(d=>Number.isInteger(d)&&d>=1&&d<=7))].sort((a,b)=>a-b):allDays;
 return {...defaultPlan(kind),time,days:days.length?days:allDays,enabled:plan.enabled===true,paused:plan.paused===true,configured:plan.configured===true,primary:plan.primary==='weekly'?'weekly':'base',weeklyMode:plan.weeklyMode===true||plan.primary==='weekly',anchor:Number.isInteger(plan.anchor)&&plan.anchor>=1&&plan.anchor<=7?plan.anchor:null,
   snoozedUntil:Number.isSafeInteger(plan.snoozedUntil)?plan.snoozedUntil:null};
};
const upcoming=(time,day,now)=>{
 const {hour,minute}=reminderTime(time);const d=new Date(now);
 d.setDate(d.getDate()+(day-d.getDay()-1+7)%7);d.setHours(hour,minute,0,0);
 if(+d<=now)d.setDate(d.getDate()+7);
 return +d;
};
export function nextReminder(plan,now=Date.now()){
 if(!plan?.enabled||plan.paused)return null;
 const next=Math.min(...plan.days.map(day=>upcoming(plan.time,day,now)));
 return plan.snoozedUntil>now&&next<=plan.snoozedUntil?plan.snoozedUntil:plan.snoozedUntil>now?Math.min(next,plan.snoozedUntil):next;
}
export function nextPracticeReminder(plans,now=Date.now()){
 return (plans||[]).filter(p=>p.kind!=='Check-in').map(plan=>({kind:plan.kind,practice:plan.kind,time:plan.time,at:nextReminder(plan,now)}))
  .filter(p=>p.at!=null).sort((a,b)=>a.at-b.at)[0]||null;
}
export function unifiedSchedule(plans,now=Date.now()){
 return plans.flatMap(plan=>{
  if(!plan.enabled||plan.paused)return [];
  const {kind,time,days,snoozedUntil}=plan,{hour,minute}=reminderTime(time);
  // Retain old daily identifier to atomically replace old daily prayer rather than
  // creating another daily prayer. Weekly migration also uses it for the first day.
  const snooze=snoozedUntil>now;
  const entries=days.length===7&&!snooze&&!plan.weeklyMode&&plan.primary!=='weekly'?[{id:baseId(kind),kind,type:'daily',hour,minute}]:
    days.map((day,i)=>{
      const at=upcoming(time,day,now),id=day===(plan.anchor||days[0])&&plan.primary!=='weekly'?baseId(kind):weeklyId(kind,day);
      if(snooze&&at<=snoozedUntil){const later=new Date(at);later.setDate(later.getDate()+7);return {id,kind,type:'date',at:+later};}
      return {id,kind,type:'weekly',weekday:day,hour,minute};
    });
  if(snooze)entries.push({id:snoozeId(kind),kind,type:'date',at:snoozedUntil});
  return entries;
 });
}
export function migrateReminderPlans(owner,legacy,oldPlans,rhythmOwner){
 const conflicts=[];
 const plans=unifiedKinds.map(kind=>{
  const prior=kind==='Check-in'?legacy.daily:kind==='Prayer'?legacy.prayer:null;
  const rhythm=oldPlans?.find(p=>p.practice===kind);
  const option=rhythm?normalize(kind,{...rhythm,enabled:rhythm.remind===true,primary:'weekly',configured:true}):defaultPlan(kind);
  // Vault plans are scoped by owner. Legacy binding provides extra assurance
  // for an outstanding OS schedule; a mismatched binding never authorizes taps.
  if(prior?.owner===owner&&reminderTime(prior.time)){
    const selected=normalize(kind,{time:prior.time,enabled:true,configured:true});
    if(option.enabled&&(option.time!==selected.time||option.days.length!==7||option.paused||option.snoozedUntil)){
      conflicts.push({kind,selected,alternative:option});
    }
    return selected;
  }
  return option;
 });
 return {owner,plans,conflicts,v:3,tag:'r-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)};
}
const equivalent=(request,entry)=>{
 const t=request?.trigger;
 if(!t)return false;
 if(entry.type==='date'){
   const actual=t.date??t.value??t.timestamp;
   const time=actual instanceof Date?+actual:typeof actual==='number'?actual:Date.parse(actual);
   return Math.abs(time-entry.at)<2000;
 }
 const c=t.type==='calendar'?t.dateComponents:t;
 return c?.hour===entry.hour&&c?.minute===entry.minute&&
   (entry.type==='daily'?(t.type==='daily'||t.type==='calendar'&&t.repeats&&!c.weekday):
      (t.type==='weekly'||t.type==='calendar'&&t.repeats)&&c.weekday===entry.weekday);
};
export function unifiedReminderService({notifications,store,platform,loadOldPlans,clock=Date.now,timeZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone||'local'}){
 let owner=null,generation=0,tail=Promise.resolve(),state={owner:null,plans:[],conflicts:[],status:'off'};
 const observers=new Set(),opts={keychainAccessible:store.WHEN_UNLOCKED_THIS_DEVICE_ONLY};
 const read=async k=>{const raw=await store.getItemAsync(k,opts);return raw?JSON.parse(raw):null;};
 const write=(k,v)=>store.setItemAsync(k,JSON.stringify(v),opts);
 const drop=k=>store.deleteItemAsync(k,opts);
 const publish=next=>{state=next;for(const fn of observers)fn(state);};
 const queue=fn=>{const task=tail.then(fn,fn);tail=task.catch(()=>{});return task;};
 const current=(revision,account)=>generation===revision&&owner===account;
 const getRequests=()=>notifications.getAllScheduledNotificationsAsync();
 const cancel=async id=>{await notifications.cancelScheduledNotificationAsync(id);try{await notifications.dismissNotificationAsync?.(id);}catch{}};
 const clearSchedules=async()=>{for(const item of await getRequests())if(ids.has(item.identifier))await cancel(item.identifier);await drop(binding);};
 const granted=p=>p?.ios?.allowsAlert===false&&p?.ios?.allowsDisplayInNotificationCenter===false?false:
    p?.granted===true||p?.status==='granted'||(p?.ios?.status!=null&&p.ios.status===notifications.IosAuthorizationStatus?.PROVISIONAL);
 async function load(account){
   const key=keyFor(account),existing=await read(key);
   if(existing?.owner===account&&existing.v===3&&Array.isArray(existing.plans)){
     if(existing.tag)return existing;
     const updated={...existing,tag:'r-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)};
     await write(key,updated);return updated;
   }
   const [daily,prayer,rhythm,old]=await Promise.all([read(reminderKinds.daily.key),read(reminderKinds.prayer.key),read(legacyBinding),loadOldPlans(account)]);
   const migrated=migrateReminderPlans(account,{daily,prayer},old,rhythm?.owner);
   await write(key,migrated); // Persist choices before touching OS notifications.
   return migrated;
 }
 async function install(record,rev,prompt){
   const account=record.owner,active=()=>current(rev,account);
   if(!active())return 'cancelled';
   const plans=record.plans,items=unifiedSchedule(plans,clock());
   if(!items.length){await clearSchedules();return 'off';}
   let permission=await notifications.getPermissionsAsync();
   const channelFor=kind=>{
     const p=record.plans.find(p=>p.kind===kind);
     return kind==='Check-in'?reminderKinds.daily.channel:kind==='Prayer'&&p?.primary!=='weekly'?reminderKinds.prayer.channel:'promises.rhythms.silent';
   };
   const channelNames={[reminderKinds.daily.channel]:'Daily reminders',[reminderKinds.prayer.channel]:'Prayer reminders','promises.rhythms.silent':'Spiritual rhythm reminders'};
   const channels=[...new Set(items.map(item=>channelFor(item.kind)))];
   const createChannel=channel=>notifications.setNotificationChannelAsync(channel,{name:channelNames[channel],importance:notifications.AndroidImportance.LOW,sound:null,enableVibrate:false,showBadge:false});
   if(prompt&&!granted(permission)&&permission?.canAskAgain!==false&&active()){
     if(platform==='android')for(const channel of channels)await createChannel(channel);
     permission=await notifications.requestPermissionsAsync({ios:{allowAlert:true,allowBadge:false,allowSound:false},android:{}});
   }
   if(!active())return 'cancelled';
   if(!granted(permission)){await clearSchedules();return 'denied';} // Preserve choices for re-enabling.
   const blocked=new Set();
   if(platform==='android'){
     for(const channel of channels){const info=await createChannel(channel);if(info?.importance===notifications.AndroidImportance.NONE)blocked.add(channel);}
   }
   // Do not bypass a member's disabled legacy notification channel merely
   // because the scheduler was unified.
   const validItems=items.filter(item=>!blocked.has(channelFor(item.kind)));
   if(!validItems.length){await clearSchedules();return 'denied';}
   const desired=new Map(validItems.map(item=>[item.id,item])), prior=await getRequests(), present=new Map(prior.map(x=>[x.identifier,x]));
   const meta=await read(binding);
   const tz=timeZone(), changedZone=meta?.owner===account&&meta.zone!==tz;
   // Every installed identifier is confirmed before any superseded notification
   // is removed. If scheduling fails, old verified IDs and migration choices remain.
   for(const item of validItems){
     if(!active())return 'cancelled';
     if(!changedZone&&equivalent(present.get(item.id),item)&&present.get(item.id)?.content?.data?.rhythmTag===record.tag)continue;
     const types=notifications.SchedulableTriggerInputTypes;
     const trigger=item.type==='date'?{type:types.DATE,date:new Date(item.at)}:
       {type:item.type==='daily'?types.DAILY:types.WEEKLY,hour:item.hour,minute:item.minute,...(item.weekday?{weekday:item.weekday}:{})};
     const id=await notifications.scheduleNotificationAsync({identifier:item.id,content:{title:'Promises',body:'A gentle invitation to make time for your faith.',sound:false,data:{rhythmTag:record.tag}},
       trigger:{...trigger,...(platform==='android'?{channelId:channelFor(item.kind)}:{})}});
     if(id!==item.id){if(id)await cancel(id);throw Error('Unconfirmed notification');}
   }
   if(!active())return 'cancelled';
   const verified=await getRequests();
   if(!validItems.every(item=>{const request=verified.find(r=>r.identifier===item.id);return equivalent(request,item)&&request.content?.data?.rhythmTag===record.tag;}))throw Error('Schedule could not be verified');
   for(const request of verified)if(ids.has(request.identifier)&&!desired.has(request.identifier))await cancel(request.identifier);
   if(!active())return 'cancelled';
   const final=await getRequests();
   if(final.some(r=>ids.has(r.identifier)&&!desired.has(r.identifier))||!validItems.every(item=>equivalent(final.find(r=>r.identifier===item.id),item)))throw Error('Schedule replacement not verified');
   await write(binding,{owner:account,zone:tz,tag:record.tag,ids:validItems.map(x=>({id:x.id,kind:x.kind}))});
   return blocked.size?'partial':'on';
 }
 function reconcile(account,prompt=false){
   account=keyFor(account)?account:null;
   if(account!==owner){owner=account;generation++;publish({owner:account,plans:[],conflicts:[],status:'loading'});}
   const rev=generation;
   return queue(async()=>{
    if(platform!=='ios'&&platform!=='android')return 'unavailable';
    try{
      if(!current(rev,account))return 'cancelled';
      const meta=await read(binding);
      // Do not keep a reminder for a different owner on this device.
      if(!account){await clearSchedules();publish({owner:null,plans:[],conflicts:[],status:'off'});return 'off';}
      const record=await load(account);
      if(!current(rev,account))return 'cancelled';
      if(meta?.owner&&meta.owner!==account)await clearSchedules();
      const old=await Promise.all([read(reminderKinds.daily.key),read(reminderKinds.prayer.key),read(legacyBinding)]);
      if(!meta&&(old.some(x=>x?.owner&&x.owner!==account)||!old.some(x=>x?.owner===account)))await clearSchedules();
      const status=await install(record,rev,prompt);
      if(current(rev,account)){const bound=await read(binding);if(current(rev,account))publish({...record,status,activeKinds:bound?.owner===account?[...new Set(bound.ids.map(x=>x.kind))]:[]});}
      return status;
    }catch{if(current(rev,account))publish({...state,status:'error'});return 'error';}
   });
 }
 function update(account,kind,patch,prompt=false){
   const rev=generation;
   if(!current(rev,account)||!unifiedKinds.includes(kind))return Promise.resolve('cancelled');
   return queue(async()=>{
     let record;
     try{
       if(!current(rev,account))return 'cancelled';
       record=await load(account);
       const previous=record.plans.find(x=>x.kind===kind)||defaultPlan(kind);
       const plan=normalize(kind,{...previous,...patch,primary:previous.primary||'base',configured:true});
       const requiresWeekly=plan.days.length!==7||plan.snoozedUntil>clock()||previous.weeklyMode;
       if(requiresWeekly){plan.weeklyMode=true;plan.anchor=previous.anchor||plan.days[0];}
       record={...record,plans:record.plans.map(x=>x.kind===kind?plan:x),conflicts:record.conflicts.filter(c=>c.kind!==kind)};
       await write(keyFor(account),record);
       const status=await install(record,rev,prompt);
       if(current(rev,account)){const bound=await read(binding);if(current(rev,account))publish({...record,status,activeKinds:bound?.owner===account?[...new Set(bound.ids.map(x=>x.kind))]:[]});}
       return status;
     }catch{if(current(rev,account))publish({...record||state,status:'error'});return 'error';}
   });
 }
 async function handles(response){
   const request=response?.notification?.request,id=request?.identifier;
   if(!ids.has(id))return null;
   await Promise.resolve();await tail;
   const account=owner;
   if(!account)return null;
   try{
     const meta=await read(binding),match=meta?.ids?.find(x=>x.id===id);
     if(account!==owner||meta?.owner!==account||!match)return null;
     const tag=request?.content?.data?.rhythmTag;
     if(tag)return tag===meta.tag?routeFor(match.kind):null;
     // Preserve a pending tap from a pre-upgrade notification only when its
     // historical SecureStore owner is this very account.
     if(id===oldId('Check-in')||id===oldId('Prayer')){
       const previous=await read(id===oldId('Check-in')?reminderKinds.daily.key:reminderKinds.prayer.key);
       return account===owner&&previous?.owner===account?routeFor(match.kind):null;
     }
     const previous=await read(legacyBinding);
     return account===owner&&previous?.owner===account&&rhythmReminderIds().includes(id)?routeFor(match.kind):null;
   }catch{return null;}
 }
 async function mergeGoals(account,goals){
   const rev=generation;
   if(!current(rev,account))return;
   return queue(async()=>{
     if(!current(rev,account))return;
     const record=await load(account);
     const plans=record.plans.map(plan=>{
       const goal=goals?.find(p=>p.practice===plan.kind);
       return goal&&!plan.configured?normalize(plan.kind,{...plan,time:goal.time,days:goal.days}):plan;
     });
     if(JSON.stringify(plans)!==JSON.stringify(record.plans)){await write(keyFor(account),{...record,plans});if(current(rev,account))publish({...record,plans,status:state.status});}
   });
 }
 return {reconcile,update,handles,mergeGoals,snapshot:()=>state,observe(fn){observers.add(fn);fn(state);return()=>observers.delete(fn);},clearAccount:async account=>{if(keyFor(account))await drop(keyFor(account));for(const key of [reminderKinds.daily.key,reminderKinds.prayer.key,legacyBinding]){const record=await read(key);if(record?.owner===account)await drop(key);}if(owner===account)await reconcile(null);}};
}

export async function eraseUnifiedReminderPreferences(store,account){
 const key=keyFor(account);if(!key)return;
 await store.deleteItemAsync(key);
 for(const legacy of [reminderKinds.daily.key,reminderKinds.prayer.key,legacyBinding]){
   try{const raw=await store.getItemAsync(legacy);if(raw&&JSON.parse(raw)?.owner===account)await store.deleteItemAsync(legacy);}catch{}
 }
}
