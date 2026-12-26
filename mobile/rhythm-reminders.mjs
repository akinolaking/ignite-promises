import {rhythmReminderIds,rhythmSchedule,reminderPrefix} from './spiritualRhythms.mjs';
const binding='promises.rhythm.binding.v1';
export function rhythmReminderService({notifications,store,platform,clock=Date.now}){
  let owner=null,serial=Promise.resolve(),generation=0;
  const run=action=>{const task=serial.then(action,action);serial=task.catch(()=>{});return task;};
  const options={keychainAccessible:store.WHEN_UNLOCKED_THIS_DEVICE_ONLY};
  const channel='promises.rhythms.silent';
  const supported=platform==='android'||platform==='ios';
  const all=rhythmReminderIds();
  const cancel=async()=>{await Promise.all(all.map(id=>notifications.cancelScheduledNotificationAsync(id)));await store.deleteItemAsync(binding,options);};
  const allowed=permission=>permission?.granted===true||permission?.status==='granted'||(permission?.ios?.status!=null&&permission.ios.status===notifications.IosAuthorizationStatus?.PROVISIONAL);
  async function refresh(userId,plans,prompt=false){
    const next=userId||null;
    if(next!==owner){owner=next;generation++;}
    const rev=generation;
    return run(async()=>{
      const same=()=>owner===next&&generation===rev;
      if(!supported)return 'unavailable';
      try{
        const raw=await store.getItemAsync(binding,options);
        const prior=raw?JSON.parse(raw):null;
        if(!same())return 'cancelled';
        if(!next||prior?.owner!==next)await cancel();
        if(!next||!same())return 'off';
        const schedule=rhythmSchedule(plans,clock());
        if(!schedule.length){await cancel();return 'off';}
        let permission=await notifications.getPermissionsAsync();
        if(prompt&&!allowed(permission)&&permission?.canAskAgain!==false&&same()){
          if(platform==='android')await notifications.setNotificationChannelAsync(channel,{name:'Spiritual rhythm reminders',importance:notifications.AndroidImportance.LOW,sound:null,enableVibrate:false,showBadge:false});
          permission=await notifications.requestPermissionsAsync({ios:{allowAlert:true,allowSound:false,allowBadge:false},android:{}});
        }
        if(!same())return 'cancelled';
        if(!allowed(permission)){await cancel();return 'denied';}
        if(platform==='android'){
          const info=await notifications.setNotificationChannelAsync(channel,{name:'Spiritual rhythm reminders',importance:notifications.AndroidImportance.LOW,sound:null,enableVibrate:false,showBadge:false});
          if(info?.importance===notifications.AndroidImportance.NONE){await cancel();return 'denied';}
        }
        const timeZone=Intl.DateTimeFormat().resolvedOptions().timeZone||'local';
        const fingerprint=JSON.stringify({schedule,timeZone});
        const requests=await notifications.getAllScheduledNotificationsAsync();
        const present=new Set(requests.filter(r=>r.identifier?.startsWith(reminderPrefix)).map(r=>r.identifier));
        if(prior?.owner===next&&prior.fingerprint===fingerprint&&present.size===schedule.length&&schedule.every(r=>present.has(r.id)))return 'on';
        await cancel();
        const types=notifications.SchedulableTriggerInputTypes;
        for(const entry of schedule){
          if(!same()){await cancel();return 'cancelled';}
          const trigger=entry.at
            ?{type:types.DATE,date:new Date(entry.at)}
            :{type:types.WEEKLY,weekday:entry.weekday,hour:entry.hour,minute:entry.minute};
          const id=await notifications.scheduleNotificationAsync({identifier:entry.id,content:{
            title:'Promises',body:'A gentle invitation to make time for your faith.',sound:false
          },trigger:{...trigger,...(platform==='android'?{channelId:channel}:{})}});
          if(id!==entry.id){if(id)await notifications.cancelScheduledNotificationAsync(id);throw Error('Reminder not confirmed');}
        }
        if(!same()){await cancel();return 'cancelled';}
        await store.setItemAsync(binding,JSON.stringify({owner:next,fingerprint}),options);
        return 'on';
      }catch{await cancel().catch(()=>{});return 'error';}
    });
  }
  async function handles(response){
    const id=response?.notification?.request?.identifier;
    if(!all.includes(id)||!owner)return false;
    await serial;
    const expected=owner;
    if(!expected)return false;
    try{
      const meta=JSON.parse(await store.getItemAsync(binding,options)||'null');
      return owner===expected&&meta?.owner===expected&&JSON.parse(meta.fingerprint).schedule.some(x=>x.id===id);
    }catch{return false;}
  }
  async function retireIfPresent(){
    if(!supported)return;
    try{
      const records=await notifications.getAllScheduledNotificationsAsync();
      if(records.some(r=>all.includes(r.identifier))||await store.getItemAsync(binding,options))await refresh(null,[]);
    }catch{}
  }
  return {refresh,handles,retireIfPresent};
}
