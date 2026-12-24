// One daily slot per purpose. The account binding lives only in
// SecureStore. The OS never receives a name, account ID or journal detail.
export const prayerBody='Pause for a moment of prayer.';
export const prayerTime='20:00';
export const reminderKinds={
  daily:{identifier:'promises.daily.v1',key:'promises.reminder.v1',channel:'promises.daily.silent',name:'Daily reminders',route:'check'},
  prayer:{identifier:'promises.prayer.v1',key:'promises.prayer.v1',channel:'promises.prayer.silent',name:'Prayer reminders',route:'prayer'},
};
export function reminderKind(request){
  return Object.keys(reminderKinds).find(kind=>reminderKinds[kind].identifier===request?.identifier);
}
export const reminderBody='Take a moment for yourself.';
export const defaultTime='08:00';
export function reminderTime(time) {
  if(typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return null;
  const [hour,minute]=time.split(':').map(Number);
  return {hour,minute};
}

function exactSchedule(request,time) {
  const desired=reminderTime(time);
  const trigger=request?.trigger;
  // iOS serializes a daily trigger as repeating calendar components.
  const components=trigger?.type==='daily'?trigger:
    trigger?.type==='calendar'&&trigger.repeats?trigger.dateComponents:null;
  return !!desired&&components?.hour===desired.hour&&components?.minute===desired.minute;
}

export function reminderService({notifications,store,platform,kind='daily'}) {
  const {key,identifier,channel,name}=reminderKinds[kind];
  const prayer=kind==='prayer';
  const status=(state,time=prayer?prayerTime:defaultTime)=>({enabled:state==='on',time,state});
  let owner=null,generation=0,pending=Promise.resolve();
  const android=platform==='android';
  const supported=android||platform==='ios';

  // Serialize replacements and account changes. Invalidate an outstanding OS
  // permission prompt immediately, before a new account can use its result.
  function run(task,clearPrevious=false) {
    const revision=generation;
    const current=()=>generation===revision;
    pending=pending.then(async()=>{
      if(!supported)return status('unavailable');
      try{
        // A quick sign-out and sign-in must not skip the intervening cleanup.
        if(clearPrevious)return await remove();
        if(!current())return status('unavailable');
        return await task(current);
      }catch{return status('error');}
    });
    return pending;
  }

  async function scheduled() {
    const requests=await notifications.getAllScheduledNotificationsAsync();
    return requests.find(request=>request.identifier===identifier);
  }

  async function remove(state='off') {
    // Always attempt OS cancellation, even when protected storage is locked.
    const results=await Promise.allSettled([
      notifications.cancelScheduledNotificationAsync(identifier),
      store.deleteItemAsync(key),
    ]);
    try{await notifications.dismissNotificationAsync?.(identifier);}catch{}
    if(results.some(result=>result.status==='rejected')||await scheduled())return status('error');
    return status(state);
  }

  function granted(permission) {
    const ios=permission?.ios;
    if(ios?.allowsAlert===false&&ios?.allowsDisplayInNotificationCenter===false)return false;
    return permission?.granted===true||permission?.status==='granted'||
      (ios?.status!=null&&ios.status===notifications.IosAuthorizationStatus?.PROVISIONAL);
  }

  async function allowed(prompt,current) {
    let channelInfo;
    if(android) {
      channelInfo=prompt?await notifications.setNotificationChannelAsync(channel,{
        name,importance:notifications.AndroidImportance.LOW,
        sound:null,enableVibrate:false,showBadge:false,
      }):await notifications.getNotificationChannelAsync(channel);
      if(channelInfo?.importance===notifications.AndroidImportance.NONE)return false;
    }
    let permission=await notifications.getPermissionsAsync();
    if(prompt&&!granted(permission)&&permission?.canAskAgain!==false&&current()){
      permission=await notifications.requestPermissionsAsync({
        ios:{allowAlert:true,allowBadge:false,allowSound:false},android:{},
      });
    }
    return granted(permission);
  }

  function reconcile(userId) {
    const next=typeof userId==='string'&&userId?userId:null;
    const clearPrevious=!!owner&&next!==owner;
    if(next!==owner){generation++;owner=next;}
    return run(async current=>{
      let raw,record,request;
      try{
        raw=await store.getItemAsync(key);
        record=raw?JSON.parse(raw):null;
        request=await scheduled();
      }catch{return remove('error');}
      if(!current())return status('unavailable');
      if(!raw&&!request)return status('off');
      if(!owner||record?.owner!==owner)return remove();
      if(!exactSchedule(request,record.time))return remove();
      if(!await allowed(false,current))return remove('denied');
      return current()?status('on',record.time):status('unavailable');
    },clearPrevious);
  }

  function update(userId,time) {
    if(!userId||userId!==owner)return Promise.resolve(status('unavailable'));
    return run(async current=>{
      if(time===null)return remove();
      const clock=reminderTime(time);
      if(!clock)return status('invalid');
      if(!await allowed(true,current))return remove('denied');
      if(!current())return status('unavailable');
      try{
        // Replace the same OS identifier. No second reminder can accumulate.
        const id=await notifications.scheduleNotificationAsync({
          identifier,content:{title:'Promises',body:prayer?prayerBody:reminderBody,sound:false},
          trigger:{type:notifications.SchedulableTriggerInputTypes.DAILY,...clock,
            ...(android?{channelId:channel}:{})},
        });
        if(id!==identifier){
          if(id)await notifications.cancelScheduledNotificationAsync(id);
          return remove('error');
        }
        if(!current()||!exactSchedule(await scheduled(),time))return remove('error');
        const record=JSON.stringify({owner:userId,time});
        await store.setItemAsync(key,record,{keychainAccessible:store.WHEN_UNLOCKED_THIS_DEVICE_ONLY});
        if(!current()||await store.getItemAsync(key)!==record)return remove('error');
        return status('on',time);
      }catch{return remove('error');}
    });
  }
  return {reconcile,update};
}
