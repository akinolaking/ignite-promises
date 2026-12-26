import React,{useEffect,useRef,useState,useCallback} from 'react';
import {Alert,AppState,Platform,Pressable,StyleSheet,Switch,Text,TextInput,View,Share,useWindowDimensions} from 'react-native';
import {requireOptionalNativeModule} from 'expo';
import * as SecureStore from 'expo-secure-store';
import * as Notifications from 'expo-notifications';
import {sansFamily} from './typography';
import {Glyph} from './Glyph';
import {moodName} from './Feelings';
import {legacySavedPassageMetadata,normalizeSavedPassages} from './journey-bookmarks.mjs';
import {localDay} from './historyCalendar.mjs';
import {quietMinutes,focusContexts,rhythmPractices,spiritualVault,newLocalId,addPrayer,changePrayer,removePrayer,
  putRhythm,recordPractice,quietPhase,journeyInsights,emptyRhythms} from './spiritualRhythms.mjs';
import {spiritualSync,sharedPayload,syncStatus} from './spiritual-sync.mjs';
import {focusController} from './rhythm-focus.mjs';
import {rhythmReminderService} from './rhythm-reminders.mjs';
import {unifiedFlag,useUnifiedReminders,UnifiedReminderRows,mergeUnifiedGoals,clearUnifiedPractices} from './Reminders';

export const rhythmFlags={
  quiet:process.env.EXPO_PUBLIC_PROMISES_QUIET_TIME_V2==='true',
  prayer:process.env.EXPO_PUBLIC_PROMISES_PRAYER_JOURNEY_V2==='true',
  rhythms:process.env.EXPO_PUBLIC_PROMISES_RHYTHMS_V2==='true',
  insights:process.env.EXPO_PUBLIC_PROMISES_JOURNEY_INSIGHTS_V2==='true',
  sync:process.env.EXPO_PUBLIC_PROMISES_SPIRITUAL_SYNC_V2==='true'
};
const bridge=Platform.OS==='android'?requireOptionalNativeModule?.('PromisesFocus'):null;
const focus=focusController(bridge,Platform.OS);
const reminders=rhythmReminderService({notifications:Notifications,store:SecureStore,platform:Platform.OS});
const focusLabels={quiet:'Guided Quiet Time',bible:'Bible reading',check:'Check-in',today:'Today reading',prayer:'Prayer'};
const activeAccount=a=>a?.userId&&!a.paused&&!a.expired&&!a.unverified?a.userId:null;
const anyFlag=Object.values(rhythmFlags).some(Boolean);
export function useSpiritualRhythms(account,go,offline=false){
  const userId=anyFlag?activeAccount(account):null;
  const reminderSnapshot=useUnifiedReminders(userId);
  const vault=React.useMemo(()=>spiritualVault(SecureStore,userId),[userId]);
  const [saved,setSaved]=useState(null);
  const [status,setStatus]=useState(null);
  const [problem,setProblem]=useState('');
  const [syncResult,setSyncResult]=useState('off');
  const revision=useRef(0);
  const current=useRef(null);
  current.current={userId,saved,offline,api:account.api};
  const syncer=React.useMemo(()=>vault&&rhythmFlags.sync?spiritualSync({vault,api:(...args)=>current.current.api(...args),
    current:()=>current.current.userId===userId,online:()=>!current.current.offline}):null,[vault,userId]);
  const open=useRef(go);open.current=go;
  async function syncAction(action='refresh',choice){
    if(!syncer||!vault)return 'off';
    const epoch=revision.current;
    try{
      const result=await syncer[action](choice);
      if(revision.current!==epoch)return 'off';
      const next=await vault.load();
      if(revision.current!==epoch)return 'off';
      setSaved({userId,data:next});setSyncResult(result);
      if(unifiedFlag)void mergeUnifiedGoals(userId,next.plans);
      if(rhythmFlags.rhythms&&!unifiedFlag)reminders.refresh(userId,next.plans).then(status=>revision.current===epoch&&setStatus(status));
      return result;
    }catch{if(revision.current===epoch)setSyncResult('offline');return 'offline';}
  }
  const syncRef=useRef(syncAction);syncRef.current=syncAction;
  useEffect(()=>{
    const epoch=++revision.current;
    setSaved(null);setProblem('');setStatus(null);setSyncResult('off');
    if(!vault)return;
    vault.load().then(data=>{
      if(revision.current===epoch){setSaved({userId,data});if(syncer&&(syncStatus(data).enabled||syncStatus(data).revokePending))void syncRef.current();if(rhythmFlags.rhythms&&!unifiedFlag)reminders.refresh(userId,data.plans).then(async s=>{
        if(revision.current!==epoch)return;
        setStatus(s);
        const response=Notifications.getLastNotificationResponse?.();
        if(await reminders.handles(response)&&revision.current===epoch){
          try{await Notifications.clearLastNotificationResponse?.();}catch{}
          open.current?.('rhythms');
        }
      });}
    }).catch(()=>{if(revision.current===epoch)setProblem('Your private data couldn’t load. Try reopening Promises.');});
    return()=>{revision.current++;};
  },[vault,userId]);
  useEffect(()=>{
    if(!syncer)return;
    const app=AppState.addEventListener('change',state=>{if(state==='active')void syncRef.current();});
    return()=>app.remove();
  },[syncer]);
  useEffect(()=>{if(syncer&&!offline)void syncRef.current();},[syncer,offline]);
  useEffect(()=>{
    if(!rhythmFlags.rhythms||unifiedFlag||!userId)return;
    const tap=async response=>{
      if(await reminders.handles(response)){
        try{await Notifications.clearLastNotificationResponse?.();}catch{}
        if(current.current.userId===userId)open.current?.('rhythms');
      }
    };
    const listener=Notifications.addNotificationResponseReceivedListener?.(tap);
    const app=AppState.addEventListener('change',state=>{
      if(state==='active'&&current.current.saved?.userId===userId)
        reminders.refresh(userId,current.current.saved.data.plans).then(setStatus);
    });
    try{void tap(Notifications.getLastNotificationResponse?.());}catch{}
    return()=>{listener?.remove();app.remove();};
  },[userId]);
  const data=saved?.userId===userId?saved.data:null;
  async function change(fn,prompt=false){
    if(!vault||!data)return false;
    const epoch=revision.current;
    try{
      const next=await vault.change(prev=>{
        const value=fn(prev),meta=syncStatus(prev);
        if(meta.enabled&&JSON.stringify(sharedPayload(prev))!==JSON.stringify(sharedPayload(value)))
          return {...value,sync:{...meta,dirty:true}};
        return value;
      });
      if(revision.current!==epoch)return false;
      setSaved({userId,data:next});setProblem('');
      if(syncer&&(syncStatus(next).enabled||syncStatus(next).revokePending)){setSyncResult('queued');void syncRef.current();}
      if(rhythmFlags.rhythms&&!unifiedFlag){const result=await reminders.refresh(userId,next.plans,prompt);if(revision.current===epoch)setStatus(result);}
      return true;
    }catch(error){if(revision.current===epoch)setProblem(error.message==='Private journal storage limit reached'?error.message:'Couldn’t save. Check storage and try again.');return false;}
  }
  async function clear(){
    if(!vault)return false;
    const epoch=revision.current;
    try{
      const old=await vault.load();
      if(syncer&&(syncStatus(old).enabled||syncStatus(old).revokePending)){
        const result=await syncer.disable();
        if(result==='revocation-pending')await vault.change(prev=>({...emptyRhythms(),sync:syncStatus(prev)}));
        else await vault.clear();
        setSyncResult(result);
      }else await vault.clear();
      if(revision.current!==epoch)return false;
      await focus.end().catch(()=>{});
      if(rhythmFlags.rhythms&&!unifiedFlag)await reminders.refresh(userId,[]);
      if(unifiedFlag)await clearUnifiedPractices(userId);
      const clean=await vault.load();
      if(revision.current!==epoch)return false;
      setSaved({userId,data:clean});setProblem('');setStatus('off');return true;
    }catch{if(revision.current===epoch)setProblem('Couldn’t erase private data. Please retry.');return false;}
  }
  const exportCloud=()=>syncer?.exportCloud()??Promise.reject(Error('Backup unavailable'));
  return {data,problem,status,change,clear,userId,syncResult,syncAction,exportCloud,reminderSnapshot,reminderPlans:reminderSnapshot.plans};
}
export function reconcileSpiritualSignIn(account){
  if(unifiedFlag)return;
  if(!rhythmFlags.rhythms){void reminders.retireIfPresent();return;}
  const userId=activeAccount(account);
  if(!userId)void reminders.refresh(null,[]);
}

// Screen lifecycle manages automatic opt-in focus for the four existing entry
// points. It never starts when locked/backgrounded or when a guest browses.
export function useOptionalFocus(context,data,visible){
  const enabled=rhythmFlags.quiet&&visible&&context&&context!=='quiet'&&data?.focus.includes(context);
  useEffect(()=>{
    if(!enabled)return;
    let active=true;
    const start=()=>{if(active&&AppState.currentState==='active')void focus.start(context,15).catch(()=>{});};
    start();
    const listener=AppState.addEventListener('change',state=>{
      if(state==='active')start();
      else void focus.end().catch(()=>{});
    });
    return()=>{active=false;listener.remove();void focus.end().catch(()=>{});};
  },[enabled,context]);
}

function Action({label,onPress,light=false,danger=false,disabled=false}){
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled}} disabled={disabled} onPress={onPress}
    style={({pressed})=>[s.button,light&&s.light,danger&&s.danger,{opacity:disabled?.45:pressed?.73:1}]}>
    <Text style={[s.label,!light&&s.white,danger&&s.dangerText]}>{label}</Text></Pressable>;
}
function Heading({children}){return <Text accessibilityRole="header" style={s.heading}>{children}</Text>;}
function Note({children}){return <Text style={s.note}>{children}</Text>;}
function Loading({model}){return !model.data?<Text style={s.note} accessibilityRole="alert">{model.problem||'Opening your private space…'}</Text>:null;}
function Toggle({label,value,change,disabled=false}){
  return <View style={s.row}><Text style={[s.body,s.grow]}>{label}</Text>
    <Switch accessibilityLabel={label} value={value} onValueChange={change} disabled={disabled} trackColor={{true:blue}}/></View>;
}
function nextDashboardPractice(plans,now=Date.now()){
 const date=new Date(now),candidates=[];
 for(const p of plans||[]){
  if(!(p.enabled??p.remind)||p.paused||!Array.isArray(p.days)||!/^\d{2}:\d{2}$/.test(p.time||''))continue;
  const kind=p.kind||p.practice,[hour,minute]=p.time.split(':').map(Number);
  if(p.snoozedUntil>now)candidates.push({kind,at:p.snoozedUntil});
  for(let offset=0;offset<=7;offset++){
   const when=new Date(date);when.setDate(date.getDate()+offset);when.setHours(hour,minute,0,0);
   if(p.days.includes(when.getDay()+1)&&when.getTime()>now&&(!p.snoozedUntil||when.getTime()>p.snoozedUntil)){candidates.push({kind,at:when.getTime()});break;}
  }
 }
 return candidates.sort((a,b)=>a.at-b.at)[0]||null;
}
export function SpiritualLinks({go,where='today',busy=false,model}){
 const refined=process.env.EXPO_PUBLIC_PROMISES_EXPERIENCE_V3==='true';
 const {width,fontScale}=useWindowDimensions();
 const upcoming=nextDashboardPractice(model?.reminderPlans||model?.data?.plans);
 if(refined&&where==='today'&&(rhythmFlags.quiet||rhythmFlags.rhythms))return <View style={s.stack}>
  <Heading>Make room for God</Heading>
  {rhythmFlags.quiet&&<Pressable accessibilityRole="button" accessibilityLabel="Start Quiet Time" disabled={busy} onPress={()=>go('quietTime')} style={[s.elevationCard,{backgroundColor:'#E8EBFF'}]}>
   <View style={[s.elevationIcon,{backgroundColor:'#D6DBFF'}]}><Glyph name="Moon" size={28} color={blue}/></View>
   <View style={s.grow}><Text style={s.heading}>Quiet Time</Text><Note>5–15 min · Scripture and prayer</Note><View style={{flexDirection:'row',alignItems:'center',gap:5}}><Text style={s.elevationAction}>Start</Text><Glyph name="ArrowRight" size={15}/></View></View>
  </Pressable>}
  {rhythmFlags.rhythms&&<Pressable accessibilityRole="button" accessibilityLabel="Manage your spiritual rhythm" disabled={busy} onPress={()=>go('rhythms')} style={[s.elevationCard,{backgroundColor:'#F4F6FA'}]}>
   <View style={s.elevationIcon}><Glyph name="CalendarDays" size={26} color={blue}/></View>
   <View style={s.grow}><Text style={s.heading}>Your spiritual rhythm</Text><Note>{upcoming?upcoming.kind+' · '+new Date(upcoming.at).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}):'Set your rhythm'}</Note>{upcoming&&['partial','denied','error'].includes(model?.reminderSnapshot?.status)&&<Note>Reminder needs attention</Note>}<View style={{flexDirection:'row',alignItems:'center',gap:5}}><Text style={s.elevationAction}>{upcoming?'Manage':'Set your rhythm'}</Text><Glyph name="ArrowRight" size={15}/></View></View>
  </Pressable>}
 </View>;

 if(refined&&where==='journey'){
  const items=[rhythmFlags.prayer&&['Prayer journey','prayerJourney','BookHeart','#E8EBFF'],rhythmFlags.insights&&['Journey highlights','journeyInsights','NotebookPen','#ECF3F0']].filter(Boolean);
  if(!items.length)return null;
  return <View style={s.journeyRelated}><Text accessibilityRole="header" style={s.heading}>More for your journey</Text>
    <View style={[s.journeyRelatedRow,(width/fontScale<335||items.length===1)&&{flexDirection:'column'}]}>
      {items.map(([label,route,icon,colour])=><Pressable key={route} accessibilityRole="button" accessibilityLabel={label} disabled={busy} accessibilityState={{disabled:busy}} style={({pressed})=>[s.journeyRelatedCard,pressed&&{opacity:.7}]} onPress={()=>go(route)}>
        <View style={[s.journeyRelatedIcon,{backgroundColor:colour}]}><Glyph name={icon} size={21} color={blue}/></View>
        <Text style={[s.body,s.grow,{fontWeight:'600'}]}>{label}</Text><Glyph name="ChevronRight" size={17} color={soft}/>
      </Pressable>)}
    </View>
  </View>;
 }
  const links=where==='today'?[rhythmFlags.quiet&&['Quiet time','quietTime','Moon'],rhythmFlags.rhythms&&['Spiritual rhythms','rhythms','CalendarDays']]:
    [rhythmFlags.prayer&&['Prayer journey','prayerJourney','BookHeart'],rhythmFlags.insights&&['Journey insights','journeyInsights','NotebookPen']];
  const items=links.filter(Boolean);
  if(!items.length)return null;
  return <View style={s.panel}>{items.map(([label,route,icon])=><Pressable key={route} accessibilityRole="button" accessibilityLabel={label} disabled={busy}
    accessibilityState={{disabled:busy}} style={p=>[s.row,p.pressed&&{opacity:.7}]} onPress={()=>go(route)}>
    <Glyph name={icon} size={20} color={blue}/><Text style={[s.body,s.grow]}>{label}</Text><Glyph name="ChevronRight" size={18} color={soft}/>
  </Pressable>)}</View>;
}
export function FocusSettings({model}){
  const [state,setState]=useState(''),[details,setDetails]=useState(false);
  const refresh=()=>Promise.resolve(focus.status()).then(setState).catch(()=>setState('unavailable'));
  useEffect(()=>{
    void refresh();
    const sub=AppState.addEventListener('change',status=>{if(status==='active')void refresh();});
    return()=>sub.remove();
  },[]);
  if(!model.data)return <Loading model={model}/>;
  return <View style={s.panel}>
    <Heading>{unifiedFlag?'Focus':'Quiet time and focus'}</Heading>
    {unifiedFlag&&<><Note>{Platform.OS==='ios'?'Managed in iPhone Focus settings.':state==='permission'?'Permission required':state==='already-active'?'System Focus is active':state==='unavailable'?'Unavailable on this phone':'Ready'}</Note><Pressable accessibilityRole="button" accessibilityLabel="How Focus works" onPress={()=>setDetails(v=>!v)}><Text style={s.link}>How Focus works</Text></Pressable></>}
    {(!unifiedFlag||details)&&<Note>{Platform.OS==='ios'?'Use your iPhone’s Focus settings or a Shortcuts automation when you open Promises. In Settings → Focus, create a custom focus, choose permitted people and apps, then Add Schedule → App → Promises. This applies while the app is open, not to a specific reading screen. Only you can activate system Focus; Promises cannot silently suspend other apps.':'Optional Android notification silencing. Promises uses its own temporary Do Not Disturb rule; existing modes, calls, alarms and important bypasses are respected. Promises requests an end on exit or after at most 15 minutes; Android controls actual interruption settings. You can always end the rule in system settings.'}</Note>}
    {Platform.OS==='android'&&<>
      {state==='permission'?<>{!unifiedFlag&&<Note>Special notification policy access is required. Your reading and check-in work without it.</Note>}<Action label="Open Do Not Disturb settings" light onPress={()=>focus.settings()}/></>:
        state==='unavailable'?<Note>Automatic focus is unavailable on this phone.</Note>:
        state==='already-active'?<Note>A system Focus or Do Not Disturb rule is already active. Promises will leave it unchanged.</Note>:null}
      {focusContexts.map(key=><Toggle key={key} label={focusLabels[key]} value={model.data.focus.includes(key)}
        disabled={state==='unavailable'||(!model.data.focus.includes(key)&&state==='permission')}
        change={on=>model.change(prev=>({...prev,focus:on?[...new Set([...prev.focus,key])]:prev.focus.filter(v=>v!==key)}))}/>)}
      <Action label="End Promises focus now" light onPress={()=>focus.end().then(ok=>{if(!ok)Alert.alert('Focus needs attention','Open system Do Not Disturb settings and turn off Promises.');return refresh();})}/>
    </>}
    {!!model.problem&&<Text style={s.problem}>{model.problem}</Text>}
  </View>;
}
const prompts=[
  ['Read slowly','Read the passage and notice a phrase that speaks to you.'],
  ['Be still','Rest in silence. You do not need to find the right words.'],
  ['Reflect','What stands out? You may simply hold that thought.'],
  ['Pray','Bring your thoughts to God, in your own words or in silence.']
];
export function QuietTime({model,passage,onSettings,onDone}){
  const [duration,setDuration]=useState(5),[start,setStart]=useState(null),[now,setNow]=useState(Date.now),[focusNote,setFocusNote]=useState('');
  const [saving,setSaving]=useState(false);
  const progress=start?quietPhase(start,duration,now):null;
  useEffect(()=>{
    if(!start)return;
    const timer=setInterval(()=>setNow(Date.now()),250);
    const listener=AppState.addEventListener('change',state=>{
      if(state==='active')setNow(Date.now());
      else {void focus.end().then(ok=>setFocusNote(ok?'Focus ended when you left Promises.':'Check system Do Not Disturb settings to end focus.')).catch(()=>{});}
    });
    return()=>{clearInterval(timer);listener.remove();void focus.end().catch(()=>{});};
  },[start,duration]);
  useEffect(()=>{if(progress?.done)void focus.end().catch(()=>{});},[progress?.done]);
  if(!model.data)return <Loading model={model}/>;
  async function begin(){
    const time=Date.now();setStart(time);setNow(time);
    if(model.data.focus.includes('quiet')){
      const result=await focus.start('quiet',duration).catch(()=> 'unavailable');
      setFocusNote(result==='active'?'Focus on':result==='already-active'?'System Focus unchanged':'Focus not started');
    }
  }
  async function finish(){
    if(saving)return;
    setSaving(true);await focus.end().catch(()=>{});
    if(await model.change(prev=>recordPractice(prev,'Quiet time',localDay())))onDone();
    else setSaving(false);
  }
  const time=progress&&!progress.done?Math.floor(progress.sessionRemaining/60)+':'+String(progress.sessionRemaining%60).padStart(2,'0'):'';
  return <View style={s.stack}>
    <Heading>Make room for God</Heading>
    {!progress?<><Note>{unifiedFlag?'Scripture · Silence · Reflection · Prayer':'Scripture, silence, reflection and prayer at your own pace. There is no score or streak.'}</Note>
      <View style={s.wrap}>{quietMinutes.map(min=><Pressable key={min} accessibilityRole="radio" accessibilityLabel={min+' minutes'} accessibilityState={{checked:min===duration}} onPress={()=>setDuration(min)} style={[s.chip,min===duration&&s.selected]}><Text style={s.body}>{min} min</Text></Pressable>)}</View>
      <Action label={unifiedFlag?"Start":"Begin Quiet Time"} onPress={begin}/>{unifiedFlag?<Pressable accessibilityRole="button" accessibilityLabel="Focus settings" onPress={onSettings}><Text style={s.link}>Focus settings</Text></Pressable>:<Action light label="Focus settings" onPress={onSettings}/>}
    </>:<>
      <View style={s.panel}>
        <Text style={s.timer} accessibilityLabel={progress.done?'Finished':time+' remaining'}>{progress.done?'Completed':time}</Text>
        <Heading>{progress.done?'Take this peace with you':prompts[progress.step][0]}</Heading>
        {!progress.done&&<Note>{prompts[progress.step][1]}</Note>}
        {!progress.done&&progress.step===0&&<><Text selectable style={s.verse}>{passage?.verse}</Text><Note>{passage?.ref} · {passage?.version}</Note></>}
        {!progress.done&&progress.step===3&&!!passage?.prayer&&<Text selectable style={s.body}>{passage.prayer}</Text>}
        {!!focusNote&&<Note>{focusNote}</Note>}
      </View>
      {progress.done?<Action label="Save completed Quiet Time" disabled={saving} onPress={finish}/>:
        <Action light label="End without saving" onPress={()=>{setStart(null);void focus.end();}}/>}
      {!!model.problem&&<Text style={s.problem}>{model.problem}</Text>}
    </>}
  </View>;
}

export function SpiritualSyncSettings({model}){
  const [details,setDetails]=useState(false);
  if(!rhythmFlags.sync||!model.data)return null;
  const meta=syncStatus(model.data);
  const result=model.syncResult;
  return <View style={s.panel}>
    <Heading>{unifiedFlag?'Private activity backup':'Private account backup'}</Heading>
    {unifiedFlag&&<><Note>Back up your private activity across devices.</Note><Pressable accessibilityRole="button" accessibilityLabel="What’s included?" onPress={()=>setDetails(v=>!v)}><Text style={s.link}>What’s included?</Text></Pressable></>}
    {(!unifiedFlag||details)&&<Note>Optional. Your requests, testimony, rhythms and confirmed activity can synchronize to your signed-in Promises account. Focus and notification opt-in stay on this phone. Backup is protected by account access and a secure connection, not end-to-end encrypted. No pastor, prayer partner or AI receives this backup.</Note>}
    <Toggle label="Sync private activity to my account" value={meta.enabled}
      disabled={meta.revokePending} change={on=>on?Alert.alert('Enable private backup?','Your private prayer requests, testimony, rhythms and activity will be stored with your Promises account. Backup is account-protected, not end-to-end encrypted.',[
        {text:'Keep on phone',style:'cancel'},{text:'Enable backup',onPress:()=>model.syncAction('enable')}
      ]):Alert.alert('Turn off and remove cloud backup?','Your local data stays on this phone. If offline, the cloud removal is queued until you reconnect.',[
        {text:'Keep backup',style:'cancel'},{text:'Remove cloud backup',style:'destructive',onPress:()=>model.syncAction('disable')}
      ])}/>
    {result==='conflict'&&<>
      <Text accessibilityRole="alert" style={s.problem}>Private activity differs on your phone and cloud. Nothing has been overwritten. Choose which copy to use.</Text>
      <Action label="Use this phone’s copy" light onPress={()=>Alert.alert('Replace cloud copy?','This replaces the cloud activity with the private activity on this phone.',[
        {text:'Cancel',style:'cancel'},{text:'Replace cloud copy',style:'destructive',onPress:()=>model.syncAction('resolve','local')}
      ])}/>
      <Action label="Use cloud copy" light onPress={()=>Alert.alert('Use cloud copy?','This replaces overlapping local private activity when a cloud copy exists. You can export first.',[
        {text:'Cancel',style:'cancel'},{text:'Use cloud copy',style:'destructive',onPress:()=>model.syncAction('resolve','cloud')}
      ])}/>
    </>}
    <Note>{({synced:'Private activity is up to date.',queued:'Local changes are saved. Backup will retry when you reconnect.',offline:'Backup could not connect. Local data is still here.',revoked:'The cloud backup was removed on another device. Local data stays on this phone.', 'revocation-pending':'Cloud removal is pending. No new activity will be uploaded.',off:'Private activity stays on this phone.'})[result]||''}</Note>
    {(meta.enabled||meta.revokePending)&&<>
      <Action label="Refresh private backup" light onPress={()=>model.syncAction()}/>
      <Action label="Export cloud backup" light onPress={()=>Alert.alert('Export cloud backup?', 'The backup contains private prayers and activity. Select a trusted destination.',[
        {text:'Keep private',style:'cancel'},{text:'Continue',onPress:async()=>{
          try{const data=await model.exportCloud();if(data)await Share.share({message:JSON.stringify(data,null,2)});else Alert.alert('No cloud backup to export.');}
          catch{Alert.alert('Cloud backup unavailable','Reconnect to your account and try again.');}
        }}
      ])}/>
    </>}
  </View>;
}
function Field({label,value,change,limit=500,multiline=false}){
  return <View style={s.stack}><Text style={s.label}>{label}</Text><TextInput accessibilityLabel={label}
    style={[s.input,multiline&&s.multiline]} value={value} onChangeText={change} maxLength={limit} multiline={multiline}
    autoCorrect={false} spellCheck={false} textAlignVertical={multiline?'top':'center'}/></View>;
}
const eligibleLinks=data=>(data?.consentRequired||data?.quiet?[]:data?.links||[]).filter(x=>x.linkId&&!x.pending&&!x.unverified&&!x.ghost&&x.name);
export function PrayerJourney({model,account,offline,onPartners}){
  const [title,setTitle]=useState(''),[body,setBody]=useState(''),[selected,select]=useState(null);
  const [comment,setComment]=useState(''),[testimony,setTestimony]=useState(''),[editing,setEditing]=useState(false);
  const [filter,setFilter]=useState('open'),[sharing,setSharing]=useState(false),[shareText,setShareText]=useState('');
  const [links,setLinks]=useState([]),[shares,setShares]=useState([]),[recipient,setRecipient]=useState('');
  const [sharedError,setSharedError]=useState(''),[busy,setBusy]=useState(false),[sharedVisible,setSharedVisible]=useState(false);
  const generation=useRef(0),saving=useRef(false),abort=useRef(null);
  const prayer=model.data?.prayers.find(p=>p.id===selected);
  async function loadShares(){
    if(offline||!activeAccount(account))return false;
    const rev=++generation.current;
    abort.current?.abort();const ctrl=abort.current=new AbortController();
    try{
      const [partners,result]=await Promise.all([
        account.api('/api/partners','GET',undefined,ctrl.signal),
        account.api('/api/prayerShares','GET',undefined,ctrl.signal)]);
      if(rev!==generation.current||ctrl.signal.aborted)return false;
      const available=eligibleLinks(partners);
      setLinks(available);
      setShares(Array.isArray(result?.shares)?result.shares.filter(row=>row.expiresAt&&Date.parse(row.expiresAt)>Date.now()):[]);
      setRecipient(prev=>available.some(l=>l.linkId===prev)?prev:'');
      setSharedError('');setSharedVisible(true);return true;
    }catch{if(rev===generation.current){
      setLinks([]);setShares([]);setRecipient('');setSharedVisible(false);setSharedError('Shared requests are unavailable. Your private prayers remain accessible.');
    }return false;}
  }
  useEffect(()=>{
    setSharedVisible(false);setShares([]);setLinks([]);
    if(!offline){void loadShares();}
    const listener=AppState.addEventListener('change',state=>{
      if(state==='active'&&!offline)void loadShares();
      else{generation.current++;abort.current?.abort();setSharedVisible(false);setShares([]);setLinks([]);}
    });
    const timer=setInterval(()=>{if(AppState.currentState==='active'&&!offline)void loadShares();},20000);
    return ()=>{generation.current++;abort.current?.abort();listener.remove();clearInterval(timer);};
  },[account.userId,offline]);
  const run=async task=>{
    if(saving.current)return false;
    saving.current=true;setBusy(true);
    try{return await task();}
    finally{saving.current=false;setBusy(false);}
  };
  const reset=()=>{select(null);setTitle('');setBody('');setComment('');setTestimony('');setEditing(false);setSharing(false);setShareText('');setRecipient('');};
  const open=p=>{reset();select(p.id);setTestimony(p.testimony||'');};
  async function saveNew(){
    if(await run(()=>model.change(prev=>addPrayer(prev,newLocalId(),title,body,localDay())))){reset();setFilter('open');}
  }
  async function saveChange(change){
    if(await run(()=>model.change(prev=>changePrayer(prev,selected,change,localDay())))){setComment('');setEditing(false);}
  }
  async function revoke(id){
    try{
      const result=await account.api('/api/prayerShares','POST',{action:'revoke',id});
      if(result?.revoked!==true)throw Error();
      setShares(items=>items.filter(x=>x.id!==id));await loadShares();return true;
    }catch{setSharedError('Couldn’t confirm removal. Reconnect and try again.');return false;}
  }
  async function deleteSelected(){
    await run(async()=>{
      // Delete private data even while offline. Shared snapshots are separate
      // from the journal and remain visible in the outgoing share list until
      // revoked or the 24-hour visibility window expires.
      if(!offline&&sharedVisible){
        for(const item of shares.filter(x=>x.mine&&x.requestKey===selected))await revoke(item.id);
      }
      if(await model.change(prev=>removePrayer(prev,selected)))reset();
    });
  }
  function confirmShare(){
    const target=links.find(l=>l.linkId===recipient);
    if(!target||!shareText.trim()||!prayer)return;
    const message=shareText.trim();
    const id=prayer.id;
    Alert.alert('Share this prayer request?', 'Only the text below will be visible to '+target.name+' for 24 hours. Updates, testimony and private notes are not included in this shared snapshot.\n\n'+message,[
      {text:'Keep private',style:'cancel'},
      {text:'Share for 24 hours',onPress:()=>run(async()=>{
        try{
          const result=await account.api('/api/prayerShares','POST',{action:'share',link:target.linkId,requestKey:id,text:message,confirmed:true});
          if(result?.shared!==true)throw Error();
          setSharing(false);setShareText('');await loadShares();
        }catch{setSharedError('Couldn’t share. Confirm your prayer partner and try again.');}
      })}
    ]);
  }
  if(!model.data)return <Loading model={model}/>;
  return <View style={s.stack}>
    <Heading>Prayer journey</Heading>
    <Note>Your requests, updates and testimonies are private by default. Optional account backup is separate from sharing. You choose what, if anything, a confirmed prayer partner can see.</Note>
    {prayer?<View style={s.panel}>
      <Heading>{prayer.title}</Heading>
      <Note>Created {prayer.created}{prayer.answered?' · Answered '+prayer.answered:''}</Note>
      {!editing&&!!prayer.body&&<Text selectable style={s.body}>{prayer.body}</Text>}
      {editing?<><Field label="Prayer request title" value={title} change={setTitle} limit={100}/><Field label="Private request" value={body} change={setBody} multiline/>
        <Action label="Save request changes" disabled={busy||!title.trim()} onPress={()=>saveChange({title,body})}/>
        <Action label="Cancel edits" light onPress={()=>setEditing(false)}/></>:
        <Action label="Edit request" light onPress={()=>{setTitle(prayer.title);setBody(prayer.body);setEditing(true);}}/>}
      <Text style={s.label}>Updates</Text>
      {prayer.updates.length?prayer.updates.map((item,i)=><View style={s.rule} key={i}><Note>{item.day}</Note><Text selectable style={s.body}>{item.text}</Text></View>):<Note>No updates yet.</Note>}
      {prayer.updates.length<8&&<><Field label="Private prayer update" value={comment} change={setComment} multiline limit={400}/>
        <Action label="Save prayer update" light disabled={busy||!comment.trim()} onPress={()=>saveChange({update:comment})}/></>}
      <Field label="Private testimony (optional)" value={testimony} change={setTestimony} multiline/>
      {prayer.answered?<><Action label="Save testimony" light disabled={busy} onPress={()=>saveChange({testimony})}/><Action label="Reopen prayer request" light disabled={busy} onPress={()=>saveChange({answered:false})}/></>:
        <Action label="Mark prayer answered" disabled={busy} onPress={()=>saveChange({answered:true,testimony})}/>}
      {!sharing?<Action label="Share with prayer partner" light disabled={offline||busy||!sharedVisible} onPress={()=>{setShareText(prayer.title);setSharing(true);}}/>:<>
        <Field label="Only this text will be shared" value={shareText} change={setShareText} multiline/>
        <Note>Choose a confirmed prayer partner. This does not share your journal, updates or testimony.</Note>
        {links.length?links.map(link=><Pressable key={link.linkId} accessibilityRole="radio" accessibilityState={{checked:recipient===link.linkId}}
          accessibilityLabel={'Share with '+link.name} style={[s.chip,recipient===link.linkId&&s.selected]} onPress={()=>setRecipient(link.linkId)}><Text style={s.body}>{link.name}</Text></Pressable>):
          <Action label="Manage prayer partners" light onPress={onPartners}/>}
        <Action label="Review sharing consent" disabled={!recipient||!shareText.trim()||busy||offline} onPress={confirmShare}/>
        <Action label="Keep private" light onPress={()=>setSharing(false)}/>
      </>}
      {sharedVisible&&shares.filter(x=>x.mine&&x.requestKey===prayer.id).map(item=><View style={s.rule} key={item.id}><Note>Shared with {item.name} until {new Date(item.expiresAt).toLocaleString()}</Note>
        <Action label={'Revoke sharing with '+item.name} light disabled={busy||offline} onPress={()=>run(()=>revoke(item.id))}/></View>)}
      <Action label="Back to my prayers" light onPress={reset}/>
      <Action label="Delete request" danger disabled={busy} onPress={()=>Alert.alert('Delete this prayer?','This removes the private request. Active shared copies can be revoked from Shared by you, or expire after 24 hours.',[{text:'Keep',style:'cancel'},{text:'Delete',style:'destructive',onPress:deleteSelected}])}/>
    </View>:<>
      <View style={s.panel}><Heading>New prayer request</Heading>
        <Field label="Prayer request title" value={title} change={setTitle} limit={100}/>
        <Field label="Private request (optional)" value={body} change={setBody} multiline/>
        <Action label="Save private prayer" disabled={busy||!title.trim()||model.data.prayers.length>=40} onPress={saveNew}/>
        {model.data.prayers.length>=40&&<Note>40 requests are saved on this phone. Delete an older one to add more.</Note>}
      </View>
      <View style={s.wrap}>{['open','answered','all'].map(id=><Pressable key={id} accessibilityRole="radio" accessibilityLabel={id+' prayers'}
        accessibilityState={{checked:filter===id}} onPress={()=>setFilter(id)} style={[s.chip,filter===id&&s.selected]}><Text style={s.body}>{id[0].toUpperCase()+id.slice(1)}</Text></Pressable>)}</View>
      {model.data.prayers.filter(p=>filter==='all'||(filter==='answered'?!!p.answered:!p.answered)).map(p=>
        <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={'Open prayer '+p.title} onPress={()=>open(p)} style={s.panel}>
          <Text style={s.label}>{p.title}</Text><Note>{p.answered?'Answered '+p.answered:'Updated '+p.updated}</Note>
        </Pressable>)}
      {!unifiedFlag&&<SpiritualSyncSettings model={model}/>}
      <Heading>Shared by you</Heading>
      {sharedVisible?shares.filter(x=>x.mine).map(item=><View key={item.id} style={s.panel}>
        <Text style={s.label}>{item.name}</Text><Text selectable style={s.body}>{item.text}</Text>
        <Note>Visible until {new Date(item.expiresAt).toLocaleString()}</Note>
        <Action label={'Revoke sharing with '+item.name} light disabled={busy} onPress={()=>run(()=>revoke(item.id))}/>
      </View>):<Note>Reconnect to check previously shared requests. Shared snapshots expire after 24 hours.</Note>}
      {sharedVisible&&!shares.some(x=>x.mine)&&<Note>No active shared requests.</Note>}
      <Heading>From your prayer partners</Heading>
      {sharedVisible?shares.filter(x=>!x.mine).map(item=><View key={item.id} style={s.panel}>
        <Text style={s.label}>{item.name}</Text><Text selectable style={s.body}>{item.text}</Text><Note>Visible until {new Date(item.expiresAt).toLocaleString()}</Note>
        <Action label="Dismiss shared prayer" light disabled={busy} onPress={()=>run(()=>revoke(item.id))}/>
      </View>):<Note>Reconnect to view shared requests. No partner requests are stored offline.</Note>}
      {sharedVisible&&!shares.some(x=>!x.mine)&&<Note>No shared requests right now.</Note>}
      <Action label="Manage prayer partners" light onPress={onPartners}/>
      {!offline&&<Action label="Refresh shared requests" light disabled={busy} onPress={loadShares}/>}
      <Action label="Export private prayers" light onPress={()=>Alert.alert('Export private prayers?', 'This includes private requests, updates and testimonies. Choose a trusted destination.',[
        {text:'Keep private',style:'cancel'},{text:'Continue',onPress:()=>Share.share({message:JSON.stringify(model.data.prayers,null,2)})}
      ])}/>
      <Action label="Clear private spiritual data on this phone" danger onPress={()=>Alert.alert('Clear private spiritual data?', 'This removes local prayer requests, testimony, focus preferences, rhythm plans, and practice history. Shared snapshots are separate and can be revoked above.',[
        {text:'Keep',style:'cancel'},{text:'Clear',style:'destructive',onPress:()=>run(()=>model.clear())}
      ])}/>
    </>}
    {!!sharedError&&<Text accessibilityRole="alert" style={s.problem}>{sharedError}</Text>}
    {!!model.problem&&<Text accessibilityRole="alert" style={s.problem}>{model.problem}</Text>}
  </View>;
}

const dayNames=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
function RhythmEditor({practice,plan,model}){
  const [time,setTime]=useState(plan?.time||'08:00');
  const [days,setDays]=useState(plan?.days||[1,2,3,4,5,6,7]);
  const [busy,setBusy]=useState(false);
  const valid=/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)&&days.length>0;
  async function save(patch,prompt=false){
    if(busy)return;
    setBusy(true);
    await model.change(prev=>putRhythm(prev,practice,{days,time,...patch}),prompt);
    setBusy(false);
  }
  const done=model.data.activity.some(a=>a.kind===practice&&a.day===localDay());
  return <View style={s.panel}>
    <Heading>{practice}</Heading>
    <View style={s.wrap}>{dayNames.map((name,i)=><Pressable accessibilityRole="checkbox" accessibilityLabel={practice+' '+name} key={name}
      accessibilityState={{checked:days.includes(i+1)}} style={[s.chip,days.includes(i+1)&&s.selected]} onPress={()=>setDays(prev=>prev.includes(i+1)?prev.filter(d=>d!==i+1):[...prev,i+1])}><Text style={s.note}>{name}</Text></Pressable>)}</View>
    <Field label={practice+' local time (HH:MM)'} value={time} change={setTime} limit={5}/>
    <Note>Local device time. You can change your days without losing your history.</Note>
    <Action label={'Save '+practice.toLowerCase()+' rhythm'} light onPress={()=>save({})} disabled={!valid||busy}/>
    <Toggle label={practice+' reminders'} value={!!plan?.remind} disabled={!valid||busy} change={value=>save({remind:value,snoozedUntil:null},value)}/>
    {!!plan?.remind&&<>
      <Action light label={plan.paused?'Resume '+practice.toLowerCase()+' reminders':'Pause '+practice.toLowerCase()+' reminders'}
        disabled={!valid||busy} onPress={()=>save({paused:!plan.paused,snoozedUntil:null},!plan.paused)}/>
      {!plan.paused&&<Action light label={'Snooze '+practice.toLowerCase()+' for one hour'} disabled={!valid||busy} onPress={()=>save({snoozedUntil:Date.now()+3600000})}/>}
      {plan.snoozedUntil>Date.now()&&<Note>A snoozed reminder is scheduled for {new Date(plan.snoozedUntil).toLocaleTimeString()}. Your other reminders remain in place.</Note>}
    </>}
    <Action label={done?'Recorded for today':'I made time for '+practice.toLowerCase()} disabled={busy||done}
      onPress={()=>model.change(prev=>recordPractice(prev,practice,localDay()))}/>
  </View>;
}
export function SpiritualRhythms({model}){
  if(!model.data)return <Loading model={model}/>;
  if(unifiedFlag)return <View style={s.stack}><Heading>Your spiritual rhythm</Heading><UnifiedReminderRows userId={model.userId} model={model} practiceOnly/></View>;
  return <View style={s.stack}><Heading>A rhythm that fits your life</Heading>
    <Note>Make space for Scripture, prayer or reflection. Choose only what serves you. No obligation to complete a streak.</Note>
    {!unifiedFlag&&<SpiritualSyncSettings model={model}/>}
    {rhythmPractices.map(practice=><RhythmEditor key={practice} practice={practice} plan={model.data.plans.find(p=>p.practice===practice)} model={model}/>)}
    {model.status==='denied'&&<Note>Notification permission is off. Your rhythm is saved, but reminders are not delivered. Allow notifications and turn on the reminder again.</Note>}
    {model.status==='error'&&<Note>Couldn’t confirm notification delivery. Reopen or turn the reminder off and on.</Note>}
    {!!model.problem&&<Text accessibilityRole="alert" style={s.problem}>{model.problem}</Text>}
  </View>;
}
export function JourneyInsights({model,entries,today,openEntry,onSavedVerses,loadSavedPassages=legacySavedPassageMetadata}){
  const [period,setPeriod]=useState(7),[savedPassages,setSavedPassages]=useState(null),[savedError,setSavedError]=useState(false);
  useEffect(()=>{
    let active=true;
    setSavedPassages(null);setSavedError(false);
    if(!model.data?.insights||!model.userId)return;
    loadSavedPassages(model.userId,{get:key=>SecureStore.getItemAsync(key),set:(key,value)=>SecureStore.setItemAsync(key,value,{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY}),remove:key=>SecureStore.deleteItemAsync(key)})
      .then(items=>{if(active)setSavedPassages({userId:model.userId,items:normalizeSavedPassages(items)});})
      .catch(()=>{if(active)setSavedError(true);});
    return()=>{active=false;};
  },[model.userId,model.data?.insights,loadSavedPassages]);

  if(!model.data)return <Loading model={model}/>;
  const summary=journeyInsights(entries,model.data,today,period);
  function exportLocal(){
    Alert.alert('Export private activity?', 'The exported file text includes your prayers and testimonies. Only continue if you trust the destination.',[
      {text:'Keep private',style:'cancel'},{text:'Continue',onPress:()=>Share.share({message:JSON.stringify({prayers:model.data.prayers,plans:model.data.plans,activity:model.data.activity},null,2)})}
    ]);
  }
  return <View style={s.stack}>
    <Heading>Deeper Journey</Heading>
    <Note>Private facts from moments you saved, requests you marked answered and practices you confirmed. No scores, prediction or diagnosis.</Note>
    {!unifiedFlag&&<SpiritualSyncSettings model={model}/>}
    <Toggle label="Show private Journey insights" value={model.data.insights} change={value=>model.change(prev=>({...prev,insights:value}))}/>
    {summary&&<View style={s.panel}>
      <View style={s.wrap}>{[7,30].map(n=><Pressable key={n} accessibilityRole="radio" accessibilityState={{checked:period===n}} accessibilityLabel={'Past '+n+' days'} style={[s.chip,period===n&&s.selected]} onPress={()=>setPeriod(n)}><Text style={s.body}>{n} days</Text></Pressable>)}</View>
      <Text style={s.label}>{summary.checkins} saved check-in days · {summary.reflections} reflections</Text>
      <Text style={s.body}>{summary.answered} prayers marked answered on this phone</Text>
      {summary.practices.map(p=><Text key={p.kind} style={s.body}>{p.kind}: {p.count} days you recorded</Text>)}
      <Heading>Feelings you saved</Heading>
      {summary.feelings.map(item=><Pressable key={item.moodId} accessibilityRole="button" accessibilityLabel={'Revisit saved '+moodName(item.moodId)+' moments'} onPress={()=>{
        const entry=entries.find(e=>(e.context?.moodIds?.length?e.context.moodIds:[e.moodId]).includes(item.moodId)&&item.passages.includes(e.ref));
        if(entry)openEntry(entry);
      }} style={s.rule}><Text style={s.label}>{moodName(item.moodId)} · {item.count} saved {item.count===1?'day':'days'}</Text>
        {!!item.passages.length&&<Note>{item.passages.join(' · ')}</Note>}
      </Pressable>)}
      {!summary.feelings.length&&<Note>No saved feelings in this period.</Note>}
      <Heading>Passages you returned to</Heading>
      {summary.passages.map(p=><Pressable key={p.ref+'|'+p.edition} accessibilityRole="button" accessibilityLabel={'Revisit '+p.ref} onPress={()=>{
        const entry=entries.find(e=>e.ref===p.ref&&(e.context?.scriptureEdition||e.version||e.context?.version||'')===p.edition);
        if(entry)openEntry(entry);
      }} style={s.rule}><Text style={s.label}>{p.ref}{p.edition?' · '+p.edition:''}</Text><Note>{p.count} saved moments</Note></Pressable>)}
      {!summary.passages.length&&<Note>No saved passages in this period.</Note>}
      <Heading>Your saved Bible passages</Heading>
      <Note>These are actual Bible bookmarks on this account; older bookmarks do not have a recorded saved date and are shown separately from the period above.</Note>
      {savedPassages?.userId===model.userId?savedPassages.items.slice(0,6).map(item=><View key={item.ref+'|'+item.edition} style={s.rule}><Text style={s.label}>{item.ref} · {item.edition}</Text></View>):
        <Note>{savedError?'Saved passages could not be opened.':'Opening saved passages…'}</Note>}
      {savedPassages?.userId===model.userId&&!savedPassages.items.length&&<Note>No saved Bible passages yet.</Note>}
      {!!onSavedVerses&&<Action label="Open saved Bible verses" light onPress={onSavedVerses}/>}
      <Note>Only currently loaded check-in entries are summarized. Older history might not yet be included.</Note>
    </View>}
    <Action light label="Export private activity" onPress={exportLocal}/>
    <Action danger label="Clear practice history" onPress={()=>Alert.alert('Clear practice history?','Your prayer requests, saved check-ins and plans remain.',[{text:'Keep',style:'cancel'},{text:'Clear',style:'destructive',onPress:()=>model.change(prev=>({...prev,activity:[]}))}])}/>
    {!!model.problem&&<Text style={s.problem}>{model.problem}</Text>}
  </View>;
}
const ink='#11162B',blue='#4148E8',soft='#60677D',pale='#F1F3F9';
const s=StyleSheet.create({
 journeyRelated:{gap:12,marginTop:12,marginBottom:4},journeyRelatedRow:{flexDirection:'row',gap:10,alignItems:'stretch'},journeyRelatedCard:{flex:1,minHeight:64,flexDirection:'row',alignItems:'center',gap:9,paddingVertical:12,paddingHorizontal:10,borderRadius:16,backgroundColor:'#F4F6FA'},journeyRelatedIcon:{width:36,height:36,alignItems:'center',justifyContent:'center',borderRadius:12},
  elevationCard:{flexDirection:'row',alignItems:'center',gap:12,borderRadius:22,padding:16,minHeight:110},elevationIcon:{width:50,height:50,borderRadius:18,backgroundColor:'#E8EBFF',alignItems:'center',justifyContent:'center'},elevationAction:{fontFamily:sansFamily,color:blue,fontSize:14,lineHeight:21,marginTop:7},
  link:{fontFamily:sansFamily,fontSize:15,color:blue,paddingVertical:10},stack:{gap:14},panel:{gap:13,padding:16,borderRadius:20,backgroundColor:pale},
  row:{flexDirection:'row',alignItems:'center',gap:12,minHeight:48},grow:{flex:1},
  label:{fontFamily:sansFamily,fontSize:16,lineHeight:24,color:ink},
  body:{fontFamily:sansFamily,fontSize:16,lineHeight:25,color:ink},
  note:{fontFamily:sansFamily,fontSize:14,lineHeight:21,color:soft},
  heading:{fontFamily:sansFamily,fontSize:22,lineHeight:30,color:ink,letterSpacing:-.5},
  timer:{fontFamily:sansFamily,fontSize:36,lineHeight:46,color:blue,fontVariant:['tabular-nums']},
  verse:{fontFamily:sansFamily,fontSize:21,lineHeight:33,color:ink},
  button:{minHeight:48,paddingVertical:11,paddingHorizontal:15,borderRadius:25,backgroundColor:blue,alignItems:'center',justifyContent:'center'},
  light:{backgroundColor:'#E1E6FA'},white:{color:'white'},danger:{backgroundColor:'#FCE9EC'},dangerText:{color:'#A22E44'},
  chip:{borderRadius:20,borderWidth:1,borderColor:'#CBD0DF',paddingVertical:9,paddingHorizontal:12,minHeight:44,justifyContent:'center'},
  selected:{backgroundColor:'#DDE4FD',borderColor:blue},
  wrap:{flexDirection:'row',flexWrap:'wrap',gap:8},rule:{borderBottomWidth:StyleSheet.hairlineWidth,borderColor:'#C9CFDB',paddingBottom:9,gap:9},
  input:{fontFamily:sansFamily,color:ink,backgroundColor:'#FFF',borderRadius:14,borderWidth:1,borderColor:'#C9CFDB',paddingHorizontal:13,paddingVertical:11,minHeight:48,fontSize:16},
  multiline:{minHeight:100},problem:{fontSize:14,lineHeight:22,color:'#A22E44'}
});
