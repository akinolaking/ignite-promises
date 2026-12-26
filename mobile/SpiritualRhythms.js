import {Artwork,artworkEnabled} from './artworkAssets';
import React,{useEffect,useRef,useState,useCallback} from 'react';
import {Alert,AppState,Platform,Pressable,StyleSheet,Switch,Text,TextInput,View,Share,useWindowDimensions} from 'react-native';
import {requireOptionalNativeModule} from 'expo';
import * as SecureStore from 'expo-secure-store';
import * as Notifications from 'expo-notifications';
import {sansFamily} from './typography';
import {Glyph} from './Glyph';
import {moodName,MoodMark,MoodPair} from './Feelings';
import {legacySavedPassageMetadata,normalizeSavedPassages} from './journey-bookmarks.mjs';
import {localDay,dayLabel,shiftDay,validDay} from './historyCalendar.mjs';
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
const revised=process.env.EXPO_PUBLIC_PROMISES_REFINEMENT_V4==='true';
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
export function SpiritualLinks({go,where='today',busy=false,model,cohesive=false}){
 const refined=process.env.EXPO_PUBLIC_PROMISES_EXPERIENCE_V3==='true';
 const {width,fontScale}=useWindowDimensions();
 const dashboardPlans=model?.reminderPlans||model?.data?.plans;
 const scheduledPlans=revised&&unifiedFlag?dashboardPlans?.filter(p=>p.kind!=='Check-in'&&model?.reminderSnapshot?.activeKinds?.includes(p.kind)):dashboardPlans;
 const upcoming=nextDashboardPractice(scheduledPlans);
 if(refined&&where==='today'&&(rhythmFlags.quiet||rhythmFlags.rhythms))return <View style={s.stack}>
  <Heading>{revised?'Make space for God':'Make room for God'}</Heading>
  {rhythmFlags.quiet&&<Pressable accessibilityRole="button" accessibilityLabel="Start Quiet Time" disabled={busy} onPress={()=>go('quietTime')} style={[s.elevationCard,revised&&s.elevationCompact,{backgroundColor:'#E8EBFF'}]}>
   <View style={[s.elevationIcon,{backgroundColor:'#D6DBFF'}]}><Artwork id="quiet-window" style={{width:"100%",height:"100%",borderRadius:14}} fallback={<Glyph name="Moon" size={28} color={blue}/>}/></View>
   <View style={s.grow}><Text style={revised?s.elevationTitle:s.heading}>Quiet Time</Text><Note>5–15 min · Scripture and prayer</Note>{!revised&&<View style={{flexDirection:'row',alignItems:'center',gap:5}}><Text style={s.elevationAction}>Start</Text><Glyph name="ArrowRight" size={15}/></View>}</View>
   {revised&&<Glyph name="ArrowRight" size={18}/>}
  </Pressable>}
  {rhythmFlags.rhythms&&<Pressable accessibilityRole="button" accessibilityLabel="Manage your spiritual rhythm" disabled={busy} onPress={()=>go('rhythms')} style={[s.elevationCard,revised&&s.elevationCompact,{backgroundColor:'#F4F6FA'}]}>
   <View style={s.elevationIcon}><Artwork id="spiritual-rhythm" style={{width:"100%",height:"100%",borderRadius:14}} fallback={<Glyph name="CalendarDays" size={26} color={blue}/>}/></View>
   <View style={s.grow}><Text style={revised?s.elevationTitle:s.heading}>Your spiritual rhythm</Text><Note>{upcoming?upcoming.kind+' · '+(revised?new Date(upcoming.at).toLocaleString([], {weekday:'short',hour:'numeric',minute:'2-digit'}):new Date(upcoming.at).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})):'Set your rhythm'}</Note>{['partial','denied','error'].includes(model?.reminderSnapshot?.status)&&(revised||upcoming)&&<Note>Reminder needs attention</Note>}{!revised&&<View style={{flexDirection:'row',alignItems:'center',gap:5}}><Text style={s.elevationAction}>{upcoming?'Manage':'Set your rhythm'}</Text><Glyph name="ArrowRight" size={15}/></View>}</View>
   {revised&&<Glyph name="ChevronRight" size={18}/>}
  </Pressable>}
 </View>;

 if(refined&&where==='journey'){
  const items=[rhythmFlags.prayer&&['Prayer journey','prayerJourney','BookHeart','#E8EBFF'],rhythmFlags.insights&&['Journey highlights','journeyInsights','NotebookPen','#ECF3F0']].filter(Boolean);
  if(!items.length)return null;
  if(cohesive)return <View style={s.journeyMore}>
    <Text accessibilityRole="header" style={s.subheading}>More for your journey</Text>
    <View style={s.groupedRows}>
      {items.map(([label,route,icon,colour],i)=><Pressable key={route} accessibilityRole="button" accessibilityLabel={label} disabled={busy} accessibilityState={{disabled:busy}}
        style={({pressed})=>[s.groupedRow,i>0&&s.groupedDivider,pressed&&{opacity:.7}]} onPress={()=>go(route)}>
        <View style={[s.journeyRelatedIcon,{backgroundColor:colour}]}><Glyph name={icon} size={19} color={blue}/></View>
        <Text style={[s.body,s.grow]}>{label}</Text><Glyph name="ChevronRight" size={17} color={soft}/>
      </Pressable>)}
    </View>
  </View>;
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
    {(!revised||!progress)&&<Heading>{revised?'A moment with God':'Make room for God'}</Heading>}
    {!progress?<>{revised&&<View style={s.quietIntro}><View style={s.quietIcon}><Artwork id="quiet-window" style={{width:"100%",height:"100%",borderRadius:20}} fallback={<Glyph name="Moon" size={38} color={blue}/>}/></View><Text style={s.quietPrompt}>Slow down and be present.</Text></View>}<Note>{unifiedFlag?'Scripture · Silence · Reflection · Prayer':'Scripture, silence, reflection and prayer at your own pace. There is no score or streak.'}</Note>
      <View accessibilityLabel="Quiet Time duration" style={[s.wrap,revised&&s.durationChoices]}>{quietMinutes.map(min=><Pressable key={min} accessibilityRole="radio" accessibilityLabel={min+' minutes'} accessibilityState={{checked:min===duration}} onPress={()=>setDuration(min)} style={[s.chip,revised&&s.durationChip,min===duration&&s.selected]}><Text style={s.body}>{min} min</Text></Pressable>)}</View>
      <Action label={unifiedFlag?"Start":"Begin Quiet Time"} onPress={begin}/>{unifiedFlag?<Pressable accessibilityRole="button" accessibilityLabel="Focus settings" onPress={onSettings}><Text style={s.link}>Focus settings</Text></Pressable>:<Action light label="Focus settings" onPress={onSettings}/>}
    </>:<>
      <View style={[s.panel,revised&&s.quietSession]}>
        {revised&&<View style={s.quietSteps} accessibilityLabel={progress.done?'Session completed':'Step '+(progress.step+1)+' of 4'}>{prompts.map(([label],i)=><View key={label} style={[s.quietStep,(progress.done||i<=progress.step)&&s.quietStepActive]}/>)}</View>}
        {artworkEnabled&&progress.done&&<Artwork id="quiet-candle" style={{width:84,height:84,borderRadius:18,alignSelf:"center"}}/>}<Text style={s.timer} accessibilityLabel={progress.done?'Finished':time+' remaining'}>{progress.done?'Completed':time}</Text>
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
export function PrayerJourney({model,account,offline,onPartners,onPrayerSupport,cohesive=false,backRef,guardRef,onBusy,navigationRef,scrollRef,scrollOffsetRef}){
  // Only account-scoped UI navigation is remembered across a child route.
  // No request bodies, share text, testimony or other private draft content is stored here.
  const resumed=cohesive&&navigationRef?.current?.owner===account.userId?navigationRef.current:null;
  const [title,setTitle]=useState(''),[body,setBody]=useState(''),[selected,select]=useState(resumed?.selected||null);
  const [tab,setTab]=useState(resumed?.tab||'mine'),[page,setPage]=useState(resumed?.page||0);
  const [query,setQuery]=useState(resumed?.query||''),[searching,setSearching]=useState(!!resumed?.searching);
  const [form,setForm]=useState(null),[options,setOptions]=useState(false);
  const listOffset=useRef(resumed?.offset||0),pendingScroll=useRef(resumed?resumed.selected?0:resumed.offset||0:null);
  const mounted=useRef(true),approvalEpoch=useRef(0),currentShare=useRef(null);
  const [scrollTick,refreshScroll]=useState(0);
  const scrollTo=y=>{pendingScroll.current=y;refreshScroll(n=>n+1);};
  useEffect(()=>{
    if(pendingScroll.current!=null&&scrollRef?.current){
      scrollRef.current.scrollTo?.({y:pendingScroll.current,animated:false});pendingScroll.current=null;
    }
  },[scrollTick,selected,form,tab,options,page,model.data]);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;approvalEpoch.current++;if(guardRef)guardRef.current=null;onBusy?.(false);};},[account.userId,guardRef,onBusy]);
  const rememberList=()=>{
    if(scrollOffsetRef&&typeof scrollOffsetRef.current==='number')listOffset.current=scrollOffsetRef.current;
    // Cross-route entry may unmount synchronously before another render.
    if(cohesive&&navigationRef?.current?.owner===account.userId)navigationRef.current.offset=listOffset.current;
  };

  const [comment,setComment]=useState(''),[testimony,setTestimony]=useState(''),[editing,setEditing]=useState(false);
  const [filter,setFilter]=useState(resumed?.filter||'open'),[sharing,setSharing]=useState(false),[shareText,setShareText]=useState('');
  const [links,setLinks]=useState([]),[shares,setShares]=useState([]),[recipient,setRecipient]=useState('');
  const [sharedError,setSharedError]=useState(''),[busy,setBusy]=useState(false),[sharedVisible,setSharedVisible]=useState(false);
  const generation=useRef(0),saving=useRef(false),abort=useRef(null);
  const prayer=model.data?.prayers.find(p=>p.id===selected);
  currentShare.current={owner:activeAccount(account),offline,selected,recipient,links,sharedVisible,text:shareText};
  if(cohesive&&navigationRef)navigationRef.current={owner:account.userId,selected,tab,page,filter,query,searching,offset:listOffset.current};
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
      else{generation.current++;approvalEpoch.current++;abort.current?.abort();setSharedVisible(false);setShares([]);setLinks([]);}
    });
    const timer=setInterval(()=>{if(AppState.currentState==='active'&&!offline)void loadShares();},20000);
    return ()=>{generation.current++;approvalEpoch.current++;abort.current?.abort();listener.remove();clearInterval(timer);};
  },[account.userId,offline]);
  const run=async task=>{
    if(!mounted.current||saving.current)return false;
    saving.current=true;
    if(guardRef?.current)guardRef.current.busy=true;
    setBusy(true);onBusy?.(true);
    try{return await task();}
    finally{
      saving.current=false;
      if(guardRef?.current)guardRef.current.busy=false;
      if(mounted.current){setBusy(false);onBusy?.(false);}
    }
  };
  const reset=()=>{select(null);setTitle('');setBody('');setComment('');setTestimony('');setEditing(false);setSharing(false);setShareText('');setRecipient('');setForm(null);setOptions(false);};
  const open=p=>{if(cohesive){rememberList();scrollTo(0);}reset();select(p.id);setTestimony(p.testimony||'');};
  async function saveNew(){
    if(await run(()=>model.change(prev=>addPrayer(prev,newLocalId(),title,body,localDay())))){
      reset();setFilter('open');if(cohesive){setPage(0);setQuery('');setSearching(false);scrollTo(0);}
    }
  }
  async function saveChange(change){
    if(await run(()=>model.change(prev=>changePrayer(prev,selected,change,localDay())))){
      setComment('');setEditing(false);
      if(cohesive){setForm(null);scrollTo(0);}
      return true;
    }
    return false;
  }
  const enterForm=next=>{
    if(next==='create'){rememberList();setTitle('');setBody('');}
    if(next==='edit'){setTitle(prayer.title);setBody(prayer.body||'');}
    if(next==='update')setComment('');
    if(next==='answer'||next==='testimony')setTestimony(prayer.testimony||'');
    if(next==='share'){setShareText(prayer.title);setRecipient('');}
    setOptions(false);setForm(next);scrollTo(0);
  };
  const formDirty=()=>form==='create'?!!(title.trim()||body.trim()):form==='edit'?title!==prayer?.title||body!==(prayer?.body||''):
    form==='update'?!!comment.trim():form==='answer'||form==='testimony'?testimony!==(prayer?.testimony||''):form==='share'?shareText!==prayer?.title||!!recipient:false;
  const leaveForm=(after)=>{
    if(busy)return true;
    const leave=()=>{
      setForm(null);setTitle('');setBody('');setComment('');setTestimony(prayer?.testimony||'');setShareText('');setRecipient('');
      scrollTo(form==='create'?listOffset.current:0);after?.();
    };
    if(formDirty())Alert.alert('Discard these changes?','Your saved prayer will stay as it is.',[
      {text:'Keep writing',style:'cancel'},{text:'Discard',style:'destructive',onPress:leave}
    ]);else leave();
    return true;
  };
  // External links/reminder opens must honor the same local edit guard.
  // No actual private draft contents are exposed through this reference.
  if(cohesive&&guardRef)guardRef.current={
    busy:saving.current||busy,dirty:!!form&&formDirty(),
    confirmLeave:after=>form?leaveForm(after):(after?.(),true)
  };
  function localBack(){
    if(!cohesive)return false;
    if(busy)return true;
    if(form)return leaveForm();
    if(options){setOptions(false);scrollTo(prayer?0:listOffset.current);return true;}
    if(prayer||selected){reset();scrollTo(listOffset.current);return true;}
    if(tab!=='mine'){setTab('mine');setPage(0);scrollTo(0);return true;}
    if(searching){setSearching(false);setQuery('');setPage(0);scrollTo(0);return true;}
    return false;
  }
  useEffect(()=>{
    if(!backRef||!cohesive)return;
    backRef.current=localBack;
    return ()=>{if(backRef.current===localBack)backRef.current=null;};
  });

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
      if(await model.change(prev=>removePrayer(prev,selected))){reset();if(cohesive)scrollTo(listOffset.current);}
    });
  }
  function confirmShare(){
    const target=links.find(l=>l.linkId===recipient);
    if(!target||!shareText.trim()||!prayer)return;
    const message=shareText.trim();
    const id=prayer.id,owner=activeAccount(account),epoch=approvalEpoch.current;
    Alert.alert('Share this prayer request?', 'Only the text below will be visible to '+target.name+' for 24 hours. Updates, testimony and private notes are not included in this shared snapshot.\n\n'+message,[
      {text:'Keep private',style:'cancel'},
      {text:'Share for 24 hours',onPress:()=>run(async()=>{
        const current=currentShare.current;
        if(!mounted.current||AppState.currentState!=='active'||epoch!==approvalEpoch.current||
          !owner||current?.owner!==owner||current.offline||!current.sharedVisible||current.selected!==id||
          current.recipient!==target.linkId||current.text.trim()!==message||!current.links.some(l=>l.linkId===target.linkId&&l.name===target.name)){
          setSharedError('Sharing approval expired. Review the request and recipient again.');return false;
        }
        try{
          const result=await account.api('/api/prayerShares','POST',{action:'share',link:target.linkId,requestKey:id,text:message,confirmed:true});
          if(result?.shared!==true)throw Error();
          setSharing(false);setShareText('');if(cohesive){setForm(null);setRecipient('');scrollTo(0);}await loadShares();
        }catch{setSharedError('Couldn’t share. Confirm your prayer partner and try again.');}
      })}
    ]);
  }
  if(!model.data)return <Loading model={model}/>;
  if(cohesive){
    const prayerItems=model.data.prayers.filter(p=>(filter==='all'||(filter==='answered'?!!p.answered:!p.answered))&&
      (!query.trim()||(p.title+' '+p.body).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())));
    const sharedItems=shares.filter(x=>tab==='outgoing'?x.mine:!x.mine);
    const items=tab==='mine'?prayerItems:sharedVisible?sharedItems:[];
    const perPage=8,lastPage=Math.max(0,Math.ceil(items.length/perPage)-1),shownPage=Math.min(page,lastPage);
    const visibleItems=items.slice(shownPage*perPage,(shownPage+1)*perPage);
    const error=<>{!!sharedError&&<Text accessibilityRole="alert" style={s.problem}>{sharedError}</Text>}
      {!!model.problem&&<Text accessibilityRole="alert" style={s.problem}>{model.problem}</Text>}</>;
    const deleteRequest=()=>Alert.alert('Delete this prayer?','This removes the private request. Active shared copies can be revoked from Shared by you, or expire after 24 hours.',[
      {text:'Keep',style:'cancel'},{text:'Delete',style:'destructive',onPress:deleteSelected}
    ]);
    const exportPrayers=()=>Alert.alert('Export private prayers?','This includes private requests, updates and testimonies. Choose a trusted destination.',[
      {text:'Keep private',style:'cancel'},{text:'Continue',onPress:()=>{if(mounted.current&&AppState.currentState==='active')void Share.share({message:JSON.stringify(model.data.prayers,null,2)});}}
    ]);
    const clearPrayers=()=>Alert.alert('Clear private spiritual data?','This removes local prayer requests, testimony, focus preferences, rhythm plans, and practice history. Shared snapshots are separate and can be revoked from Shared by you.',[
      {text:'Keep',style:'cancel'},{text:'Clear',style:'destructive',onPress:()=>run(()=>model.clear())}
    ]);
    const choice=(label,icon,onPress,disabled=false)=> <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} accessibilityState={{disabled}}
      style={({pressed})=>[s.detailRow,{opacity:disabled?.45:pressed?.7:1}]} onPress={onPress}>
      <Glyph name={icon} size={19} color={blue}/><Text style={[s.body,s.grow]}>{label}</Text><Glyph name="ChevronRight" size={16} color={soft}/>
    </Pressable>;
    const privacy=<View style={s.compactLabel}><Glyph name="LockKeyhole" size={15} color={soft}/><Note>Private · Only you can see this</Note></View>;
    if(form==='create'||(form&&prayer))return <View style={s.stack}>
      <Heading>{({create:'New private prayer',edit:'Edit prayer',update:'Add an update',answer:'Answered prayer',testimony:'Your testimony',share:'Share a prayer'})[form]}</Heading>
      {form!=='share'&&privacy}
      {['create','edit'].includes(form)&&<>
        <Field label="Prayer request title" value={title} change={setTitle} limit={100}/>
        <Field label={form==='create'?'Private request (optional)':'Private request'} value={body} change={setBody} multiline/>
        <Action label={form==='create'?'Save private prayer':'Save request changes'} disabled={busy||!title.trim()||(form==='create'&&model.data.prayers.length>=40)}
          onPress={form==='create'?saveNew:()=>saveChange({title,body})}/>
      </>}
      {form==='update'&&<><Field label="Private prayer update" value={comment} change={setComment} multiline limit={400}/>
        <Action label="Save prayer update" disabled={busy||!comment.trim()||prayer.updates.length>=8} onPress={()=>saveChange({update:comment})}/></>}
      {['answer','testimony'].includes(form)&&<>
        <Field label="Private testimony (optional)" value={testimony} change={setTestimony} multiline/>
        <Action label={form==='answer'?'Mark prayer answered':'Save testimony'} disabled={busy}
          onPress={()=>saveChange(form==='answer'?{answered:true,testimony}:{testimony})}/>
      </>}
      {form==='share'&&<>
        <Field label="Only this text will be shared" value={shareText} change={setShareText} multiline/>
        <Note>Visible to your chosen, confirmed prayer partner for 24 hours. Your journal, updates and testimony stay private.</Note>
        {links.length&&sharedVisible?<View style={s.groupedRows}>{links.map(link=><Pressable key={link.linkId} accessibilityRole="radio" accessibilityState={{checked:recipient===link.linkId}}
          accessibilityLabel={'Share with '+link.name} style={s.detailRow} onPress={()=>setRecipient(link.linkId)}>
          <Text style={[s.body,s.grow]}>{link.name}</Text>{recipient===link.linkId&&<Glyph name="CircleCheck" color={blue} size={24}/>}
        </Pressable>)}</View>:choice('Manage prayer partners','UserRound',()=>leaveForm(onPartners))}
        <Action label="Review sharing consent" disabled={!recipient||!shareText.trim()||busy||offline||!sharedVisible} onPress={confirmShare}/>
      </>}
      {error}
    </View>;
    if(options)return <View style={s.stack}><Heading>{prayer?'Prayer options':'Prayer journey settings'}</Heading>
      {prayer?<View style={s.groupedRows}>
        {prayer.answered&&choice('Reopen prayer request','ArrowLeft',()=>{setOptions(false);void saveChange({answered:false});},busy)}
        {choice('Delete request','X',deleteRequest,busy)}
      </View>:<>
        {!unifiedFlag&&<SpiritualSyncSettings model={model}/>}
        <View style={s.groupedRows}>
          {choice('Export private prayers','Share2',exportPrayers,busy)}
          {choice('Clear private spiritual data on this phone','X',clearPrayers,busy)}
        </View>
        {choice('Manage prayer partners','UserRound',onPartners)}
      </>}{error}
    </View>;
    if(prayer)return <View style={s.stack}>
      <View style={s.row}><View style={s.grow}><Heading>{prayer.title}</Heading><Note>{prayer.answered?'Answered '+dayLabel(prayer.answered):'Open · '+dayLabel(prayer.created)}</Note></View>
        <Pressable accessibilityRole="button" accessibilityLabel="Prayer options" onPress={()=>{setOptions(true);scrollTo(0);}} style={s.iconButton}><Glyph name="Ellipsis" size={22}/></Pressable></View>
      {privacy}
      {!!prayer.body&&<Text style={s.prayerBody} selectable>{prayer.body}</Text>}
      {!!prayer.testimony&&<View style={s.noteCard}><Text style={s.subheading}>Testimony</Text><Text selectable style={s.body}>{prayer.testimony}</Text></View>}
      <View style={s.groupedRows}>
        {choice('Edit request','PenLine',()=>enterForm('edit'),busy)}
        {prayer.updates.length<8&&choice('Add prayer update','Plus',()=>enterForm('update'),busy)}
        {choice('Share with prayer partner','Share2',()=>enterForm('share'),offline||busy||!sharedVisible)}
        {prayer.answered&&choice('Edit testimony','NotebookPen',()=>enterForm('testimony'),busy)}
      </View>
      {!prayer.answered&&<Action label="Mark prayer answered" disabled={busy} onPress={()=>enterForm('answer')}/>}
      {!!prayer.updates.length&&<View style={s.stack}><Text accessibilityRole="header" style={s.subheading}>Updates</Text>
        {prayer.updates.map((item,i)=><View key={i} style={s.updateRow}><Note>{dayLabel(item.day)}</Note><Text selectable style={s.body}>{item.text}</Text></View>)}
      </View>}
      {sharedVisible&&shares.filter(x=>x.mine&&x.requestKey===prayer.id).map(item=><View style={s.noteCard} key={item.id}><Note>Shared with {item.name} until {new Date(item.expiresAt).toLocaleString()}</Note>
        {choice('Revoke sharing with '+item.name,'X',()=>run(()=>revoke(item.id)),busy||offline)}</View>)}
      {error}
    </View>;
    const changeTab=next=>{setTab(next);setPage(0);setSearching(false);setQuery('');scrollTo(0);};
    return <View style={s.stack}>
      <View style={s.row}><View style={s.grow}><Heading>Your prayers</Heading><Note>{tab==='mine'?'Private requests and testimony':tab==='outgoing'?'Shared by you':'From confirmed prayer partners'}</Note></View>
        {tab==='mine'&&<Pressable accessibilityRole="button" accessibilityLabel="New private prayer" disabled={busy||model.data.prayers.length>=40} accessibilityState={{disabled:busy||model.data.prayers.length>=40}}
          onPress={()=>enterForm('create')} style={[s.iconButton,s.accentIconButton,(busy||model.data.prayers.length>=40)&&{opacity:.45}]}><Glyph name="Plus" color="#FFF" size={23}/></Pressable>}
        <Pressable accessibilityRole="button" accessibilityLabel="Prayer journey settings" disabled={busy} onPress={()=>{rememberList();setOptions(true);scrollTo(0);}} style={s.iconButton}><Glyph name="Ellipsis" size={22}/></Pressable></View>
      <View style={s.wrap} accessibilityRole="tablist">{[['mine','Private'],['outgoing','Shared by you'],['incoming','From partners']].map(([id,label])=><Pressable key={id} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{selected:tab===id}} style={[s.chip,tab===id&&s.selected]} onPress={()=>changeTab(id)}><Text style={s.body}>{label}</Text></Pressable>)}</View>
      {tab==='mine'&&<>
        <View style={s.wrap}>{['open','answered','all'].map(id=><Pressable key={id} accessibilityRole="radio" accessibilityLabel={id+' prayers'}
          accessibilityState={{checked:filter===id}} style={[s.chip,filter===id&&s.selected]} onPress={()=>{setFilter(id);setPage(0);}}><Text style={s.body}>{id[0].toUpperCase()+id.slice(1)}</Text></Pressable>)}</View>
        {model.data.prayers.length>=40&&<Note>40 saved prayers. Delete one to add another.</Note>}
        {!!model.data.prayers.length&&(searching?<TextInput accessibilityLabel="Search private prayers" placeholder="Search private prayers" placeholderTextColor={soft} value={query} onChangeText={value=>{setQuery(value);setPage(0);}} maxLength={120} style={s.input} autoCorrect={false} spellCheck={false}/>
          :<Pressable style={s.searchAction} accessibilityRole="button" accessibilityLabel="Search private prayers" onPress={()=>setSearching(true)}>
            <Text style={s.link}>Search prayers</Text><Glyph name="ChevronRight" size={16}/></Pressable>)}
      </>}
      {tab!=='mine'&&!sharedVisible&&<Note>{offline?'Reconnect to view shared prayers.':'Shared prayers are not yet available.'}</Note>}
      {tab==='mine'&&!items.length&&<View style={s.emptyPrayer}>{artworkEnabled&&!query.trim()&&!model.data.prayers.length?<Artwork id="empty-private-requests" style={{width:80,height:80,borderRadius:18}}/>:<Glyph name="BookHeart" color={blue} size={34}/> }<Text style={s.subheading}>{query.trim()?'No matching prayers':filter==='answered'?'No answered prayers yet':filter==='open'?'No open prayers yet':'No private prayers yet'}</Text>
        <Note>{query.trim()?'Try a different search.':filter==='answered'?'Answered prayers appear here.':'You can write a prayer or request support.'}</Note></View>}
      {tab!=='mine'&&sharedVisible&&!items.length&&<Note>{tab==='outgoing'?'No active shared requests.':'No shared requests right now.'}</Note>}
      {!!visibleItems.length&&<View style={s.groupedRows}>{visibleItems.map((p,i)=>tab==='mine'?<Pressable key={p.id}
        accessibilityRole="button" accessibilityLabel={'Open prayer '+p.title} onPress={()=>open(p)} style={({pressed})=>[s.listRow,i>0&&s.groupedDivider,pressed&&{opacity:.7}]}>
        <View style={s.grow}><Text style={s.rowTitle}>{p.title}</Text><Note>{p.answered?'Answered '+dayLabel(p.answered):'Updated '+dayLabel(p.updated)}</Note>
          {!!p.body&&<Text numberOfLines={2} style={s.note}>{p.body}</Text>}</View>
        <Glyph color={p.answered?'#277566':soft} name={p.answered?'CircleCheck':'ChevronRight'} size={20}/>
      </Pressable>:<View key={p.id} style={[s.sharedRow,i>0&&s.groupedDivider]}>
        <Text style={s.rowTitle}>{p.name}</Text><Text selectable style={s.body}>{p.text}</Text><Note>Visible until {new Date(p.expiresAt).toLocaleString()}</Note>
        {choice(p.mine?'Revoke sharing with '+p.name:'Dismiss shared prayer','X',()=>run(()=>revoke(p.id)),busy||offline)}
      </View>)}</View>}
      {lastPage>0&&<View style={s.row}><Pressable accessibilityRole="button" accessibilityLabel="Previous prayer page" accessibilityState={{disabled:shownPage===0}} disabled={shownPage===0} onPress={()=>{setPage(shownPage-1);scrollTo(0);}} style={s.iconButton}><Glyph name="ChevronLeft" color={shownPage===0?soft:blue}/></Pressable>
        <Note>Page {shownPage+1} of {lastPage+1}</Note><Pressable accessibilityRole="button" accessibilityLabel="Next prayer page" disabled={shownPage===lastPage} accessibilityState={{disabled:shownPage===lastPage}} onPress={()=>{setPage(shownPage+1);scrollTo(0);}} style={s.iconButton}>
          <Glyph name="ChevronRight" color={shownPage===lastPage?soft:blue}/></Pressable></View>}
      {tab==='mine'&&onPrayerSupport&&choice('Request prayer support','MessageCircleHeart',()=>{rememberList();onPrayerSupport();},busy)}
      {tab!=='mine'&&<>{choice('Manage prayer partners','UserRound',()=>{rememberList();onPartners();},busy)}{!offline&&<Action light label="Refresh shared requests" disabled={busy} onPress={loadShares}/>}</>}
      {error}
    </View>;
  }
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
  if(unifiedFlag)return <View style={s.stack}>{!revised&&<Heading>Your spiritual rhythm</Heading>}<UnifiedReminderRows userId={model.userId} model={model} practiceOnly/></View>;
  return <View style={s.stack}><Heading>A rhythm that fits your life</Heading>
    <Note>Make space for Scripture, prayer or reflection. Choose only what serves you. No obligation to complete a streak.</Note>
    {!unifiedFlag&&<SpiritualSyncSettings model={model}/>}
    {rhythmPractices.map(practice=><RhythmEditor key={practice} practice={practice} plan={model.data.plans.find(p=>p.practice===practice)} model={model}/>)}
    {model.status==='denied'&&<Note>Notification permission is off. Your rhythm is saved, but reminders are not delivered. Allow notifications and turn on the reminder again.</Note>}
    {model.status==='error'&&<Note>Couldn’t confirm notification delivery. Reopen or turn the reminder off and on.</Note>}
    {!!model.problem&&<Text accessibilityRole="alert" style={s.problem}>{model.problem}</Text>}
  </View>;
}
export function JourneyPrivacySettings({model}){
  const owner=useRef(model.userId),active=useRef(true),current=useRef(model.userId);current.current=model.userId;
  useEffect(()=>{active.current=true;owner.current=model.userId;return ()=>{active.current=false;};},[model.userId]);
  const guard=()=>{const id=owner.current;return ()=>active.current&&!!id&&current.current===id&&AppState.currentState==='active';};
  if(!model.data)return <Loading model={model}/>;
  return <View style={s.stack}>
    <Text accessibilityRole="header" style={s.subheading}>Journey highlights</Text>
    <Note>See summaries of the moments you save. No scores or predictions.</Note>
    <Toggle label="Show private Journey insights" value={model.data.insights} change={value=>model.change(prev=>({...prev,insights:value}))}/>
    <View style={s.groupedRows}>
      <Pressable accessibilityRole="button" accessibilityLabel="Export private activity" style={s.detailRow} onPress={()=>exportJourneyActivity(model,guard())}>
        <Glyph name="Share2" size={18}/><Text style={[s.body,s.grow]}>Export private activity</Text><Glyph name="ChevronRight" size={17} color={soft}/>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Clear practice history" style={[s.detailRow,s.groupedDivider]} onPress={()=>clearPracticeHistory(model,guard())}>
        <Glyph name="X" size={18} color="#A22E44"/><Text style={[s.body,s.grow,{color:'#A22E44'}]}>Clear practice history</Text><Glyph name="ChevronRight" size={17} color={soft}/>
      </Pressable>
    </View>
    {!!model.problem&&<Text accessibilityRole="alert" style={s.problem}>{model.problem}</Text>}
  </View>;
}
function exportJourneyActivity(model,current=()=>true){
  Alert.alert('Export private activity?', 'The exported file text includes your prayers and testimonies. Only continue if you trust the destination.',[
    {text:'Keep private',style:'cancel'},{text:'Continue',onPress:()=>{if(current())void Share.share({message:JSON.stringify({prayers:model.data.prayers,plans:model.data.plans,activity:model.data.activity},null,2)});}}
  ]);
}
function clearPracticeHistory(model,current=()=>true){
  Alert.alert('Clear practice history?','Your prayer requests, saved check-ins and plans remain.',[{text:'Keep',style:'cancel'},
    {text:'Clear',style:'destructive',onPress:()=>{if(current())void model.change(prev=>({...prev,activity:[]}));}}]);
}
export function JourneyInsights({model,entries,today,openEntry,onSavedVerses,loadSavedPassages=legacySavedPassageMetadata,cohesive=false,backRef,navigationRef,onPrivacy,partialHistory=false,historyCursor,loadHistory,offline=false}){
  const resumed=cohesive&&navigationRef?.current?.owner===model.userId?navigationRef.current:null;
  const [period,setPeriod]=useState(resumed?.period===30?30:7),[savedPassages,setSavedPassages]=useState(null),[savedError,setSavedError]=useState(false);
  const [view,setView]=useState(resumed?.view||'summary'),[loadingHistory,setLoadingHistory]=useState(false),[historyFailure,setHistoryFailure]=useState(false);
  const viewing=useRef(true);
  useEffect(()=>{viewing.current=true;return ()=>{viewing.current=false;};},[model.userId]);
  if(cohesive&&navigationRef)navigationRef.current={owner:model.userId,period,view};
  useEffect(()=>{
    if(!cohesive||!backRef)return;
    const localBack=()=>{
      if(loadingHistory)return true;
      if(view==='summary')return false;
      setView('summary');return true;
    };
    backRef.current=localBack;
    return ()=>{if(backRef.current===localBack)backRef.current=null;};
  });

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
  if(cohesive){
    const preferences=()=>onPrivacy?onPrivacy():setView('settings');
    const from=shiftDay(today,-(period-1));
    const inPeriod=entries.filter(e=>validDay(e.day)&&e.day>=from&&e.day<=today).slice().sort((a,b)=>b.day.localeCompare(a.day));
    // An unloaded cursor older than this range does not make this range partial.
    // A cached/offline view or other unknown coverage is always labelled partial.
    const partial=!!(offline||typeof historyCursor==='string'&&historyCursor>from||partialHistory&&(!historyCursor||typeof historyCursor!=='string'));
    const duration=<View style={s.wrap}>{[7,30].map(n=><Pressable key={n} accessibilityRole="radio" accessibilityState={{checked:period===n}}
      accessibilityLabel={'Past '+n+' days'} disabled={loadingHistory} style={[s.chip,period===n&&s.selected]} onPress={()=>{setPeriod(n);setHistoryFailure(false);}}>
      <Text style={s.body}>{n} days</Text></Pressable>)}</View>;
    const cover=<><Text style={s.note}>{dayLabel(from)} – {dayLabel(today)}</Text>
      {partial&&<Note>Recent history only · Older days may not be loaded.</Note>}
      {partial&&loadHistory&&!offline&&<Action light label={loadingHistory?'Loading earlier days…':'Load remaining days'} disabled={loadingHistory}
        onPress={async()=>{if(loadingHistory)return;setLoadingHistory(true);setHistoryFailure(false);try{if(!await loadHistory(from)&&viewing.current)setHistoryFailure(true);}
          catch{if(viewing.current)setHistoryFailure(true);}finally{if(viewing.current)setLoadingHistory(false);}}}/>}
      {historyFailure&&<Text accessibilityRole="alert" style={s.problem}>Couldn’t load earlier days. Try again when connected.</Text>}</>;
    if(view==='settings')return <JourneyPrivacySettings model={model}/>;
    if(!summary)return <View style={s.stack}><View style={s.emptyPrayer}><Artwork id="journey-notebook" style={{width:88,height:88,borderRadius:18}} fallback={<Glyph name="NotebookPen" size={38} color={blue}/>}/><Heading>Your saved moments</Heading>
      <Note>Choose whether to see your private Journey highlights.</Note>
      <Action label="Review Journey privacy settings" onPress={preferences}/>
    </View></View>;
    if(view==='days')return <View style={s.stack}>
      <Heading>Saved days</Heading>{duration}{cover}
      {inPeriod.length?<View style={s.groupedRows}>{inPeriod.map((entry,i)=><Pressable key={entry.day+'|'+i} accessibilityRole="button" accessibilityLabel={'Revisit saved day '+dayLabel(entry.day)}
        onPress={()=>openEntry(entry)} style={[s.listRow,i>0&&s.groupedDivider]}>
        <MoodMark id={entry.moodId} size={32}/><View style={s.grow}><Text style={s.rowTitle}>{dayLabel(entry.day)}</Text>
          <Note>{moodName(entry.moodId)} · {entry.ref}{entry.reflection?' · Reflection':''}</Note></View><Glyph name="ChevronRight" color={soft}/>
      </Pressable>)}</View>:<Note>{partial?'No loaded check-ins in this period.':'No saved check-ins in this period.'}</Note>}
    </View>;
    return <View style={s.stack}>
      <View style={s.row}><Text accessibilityRole="header" style={[s.heading,s.grow]}>Your saved moments</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Journey preferences" onPress={preferences} style={s.iconButton}><Glyph name="Settings" size={21}/></Pressable></View>
      {duration}{cover}
      <View style={s.highlightHero}>{!!summary.feelings.length&&<MoodPair size={62} ids={summary.feelings.slice(0,3).map(item=>item.moodId)}/>}
        {!summary.feelings.length&&<Artwork id="journey-notebook" style={{width:78,height:78,borderRadius:18}} fallback={<Glyph name="BookHeart" size={38} color={blue}/>}/>}
        <Text style={s.highlightCount}>{summary.checkins}</Text><Text style={[s.body,s.center]}>{partial?'Loaded check-in days':summary.checkins===1?'Day you checked in':'Days you checked in'}</Text>
        <View style={s.metricRow}>
          <View style={s.metric}><Glyph name="NotebookPen" size={20}/><Text style={s.metricNumber}>{summary.reflections}</Text><Note>Reflections</Note></View>
          <View style={s.metric}><Glyph name="CircleCheck" color="#277566" size={20}/><Text style={s.metricNumber}>{summary.answered}</Text><Note>Answered prayers</Note></View>
        </View>
      </View>
      {!!summary.feelings.length&&<View style={s.stack}><Text accessibilityRole="header" style={s.subheading}>Feelings you saved</Text>
        <View style={s.moodGrid}>{summary.feelings.map(item=><Pressable key={item.moodId} accessibilityRole="button" accessibilityLabel={'Revisit saved '+moodName(item.moodId)+' moments'}
          onPress={()=>{const entry=inPeriod.find(e=>(e.context?.moodIds?.length?e.context.moodIds:[e.moodId]).includes(item.moodId));if(entry)openEntry(entry);}} style={s.moodTile}>
          <MoodMark id={item.moodId} size={30}/><View style={s.grow}><Text style={s.rowTitle}>{moodName(item.moodId)}</Text><Note>{item.count} {item.count===1?'day':'days'}</Note></View>
        </Pressable>)}</View>
      </View>}
      {summary.practices.some(item=>item.count>0)&&<View style={s.stack}><Text accessibilityRole="header" style={s.subheading}>Your practices</Text>
        <View style={s.groupedRows}>{summary.practices.filter(item=>item.count>0).map((item,i)=><View key={item.kind} style={[s.detailRow,i>0&&s.groupedDivider]}>
          <Text style={[s.body,s.grow]}>{item.kind}</Text><Note>{item.count} {item.count===1?'day':'days'}</Note></View>)}</View>
      </View>}
      {!!inPeriod.length&&<Action label="See saved days" light onPress={()=>setView('days')}/>}
      {!!summary.passages.length&&<View style={s.stack}><Text accessibilityRole="header" style={s.subheading}>Scripture you returned to</Text>
        <View style={s.groupedRows}>{summary.passages.map((passage,i)=><Pressable key={passage.ref+'|'+passage.edition} accessibilityRole="button" accessibilityLabel={'Revisit '+passage.ref}
          onPress={()=>{const entry=inPeriod.find(e=>e.ref===passage.ref&&(e.context?.scriptureEdition||e.version||e.context?.version||'')===passage.edition);if(entry)openEntry(entry);}}
          style={[s.detailRow,i>0&&s.groupedDivider]}><Glyph name="BookOpen" size={19}/><View style={s.grow}><Text style={s.rowTitle}>{passage.ref}</Text>
            <Note>{passage.edition?passage.edition+' · ':''}{passage.count} saved {passage.count===1?'moment':'moments'}</Note></View><Glyph name="ChevronRight" size={18}/></Pressable>)}</View></View>}
      <View style={s.stack}><Text accessibilityRole="header" style={s.subheading}>Bible bookmarks</Text>
        <Note>All-time · Not included in this period</Note>
        {savedPassages?.userId===model.userId?<View style={s.groupedRows}>{savedPassages.items.slice(0,3).map((item,i)=><View style={[s.detailRow,i>0&&s.groupedDivider]} key={item.ref+'|'+item.edition}><Glyph name="Bookmark" color={blue} size={18}/><Text style={[s.body,s.grow]}>{item.ref} · {item.edition}</Text></View>)}
          {!savedPassages.items.length&&<View style={s.detailRow}><Note>No saved Bible verses yet.</Note></View>}</View>:<Note>{savedError?'Saved passages could not be opened.':'Opening saved passages…'}</Note>}
        {!!onSavedVerses&&<Action label="Open saved Bible verses" light onPress={onSavedVerses}/>}
      </View>
      {!!model.problem&&<Text accessibilityRole="alert" style={s.problem}>{model.problem}</Text>}
    </View>;
  }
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
  journeyMore:{marginTop:8,marginBottom:6,gap:8},subheading:{fontFamily:sansFamily,fontSize:16,lineHeight:24,color:ink,fontWeight:'600'},
  groupedRows:{borderRadius:16,borderWidth:1,borderColor:'#E2E6F1',backgroundColor:'#FFF',overflow:'hidden'},
  groupedRow:{minHeight:56,flexDirection:'row',alignItems:'center',paddingHorizontal:12,paddingVertical:10,gap:12},
  groupedDivider:{borderTopWidth:1,borderColor:'#E8EBF1'},detailRow:{minHeight:50,flexDirection:'row',alignItems:'center',paddingHorizontal:12,paddingVertical:11,gap:10},
  listRow:{minHeight:76,flexDirection:'row',alignItems:'center',paddingHorizontal:13,paddingVertical:13,gap:11},
  sharedRow:{paddingHorizontal:13,paddingVertical:12,gap:7},rowTitle:{fontFamily:sansFamily,fontSize:16,lineHeight:24,color:ink,fontWeight:'600'},
  iconButton:{width:44,minHeight:44,borderRadius:22,backgroundColor:pale,alignItems:'center',justifyContent:'center'},accentIconButton:{backgroundColor:blue},
  emptyPrayer:{borderRadius:20,backgroundColor:pale,padding:20,alignItems:'flex-start',gap:10},
  compactLabel:{flexDirection:'row',alignItems:'center',gap:7},searchAction:{minHeight:44,alignSelf:'flex-start',flexDirection:'row',alignItems:'center',gap:5},
  prayerBody:{fontFamily:sansFamily,fontSize:20,lineHeight:31,color:ink,paddingVertical:12},
  noteCard:{padding:14,borderRadius:16,backgroundColor:'#F4F6FA',gap:6},updateRow:{borderLeftWidth:2,borderColor:'#D5DAF5',paddingLeft:15,paddingVertical:7,gap:4},
  highlightHero:{borderRadius:25,backgroundColor:'#EEF0FF',paddingVertical:23,paddingHorizontal:17,alignItems:'center',gap:8},
  highlightCount:{fontFamily:sansFamily,fontSize:38,lineHeight:45,color:blue,fontVariant:['tabular-nums'],fontWeight:'600'},
  metricRow:{alignSelf:'stretch',flexDirection:'row',flexWrap:'wrap',gap:9,paddingTop:15},metric:{flexGrow:1,flexBasis:'42%',minWidth:108,backgroundColor:'#FFF',borderRadius:16,padding:13,gap:5},
  metricNumber:{fontFamily:sansFamily,fontSize:24,lineHeight:30,color:ink,fontVariant:['tabular-nums']},
  moodGrid:{flexDirection:'row',flexWrap:'wrap',gap:8},moodTile:{flexGrow:1,flexBasis:'46%',minWidth:128,minHeight:62,flexDirection:'row',alignItems:'center',gap:8,borderRadius:14,borderWidth:1,borderColor:'#E2E6F1',padding:10},
  center:{textAlign:'center'},
 journeyRelated:{gap:12,marginTop:12,marginBottom:4},journeyRelatedRow:{flexDirection:'row',gap:10,alignItems:'stretch'},journeyRelatedCard:{flex:1,minHeight:64,flexDirection:'row',alignItems:'center',gap:9,paddingVertical:12,paddingHorizontal:10,borderRadius:16,backgroundColor:'#F4F6FA'},journeyRelatedIcon:{width:36,height:36,alignItems:'center',justifyContent:'center',borderRadius:12},
  elevationCompact:{minHeight:84,padding:14,borderRadius:18},elevationTitle:{fontFamily:sansFamily,fontSize:17,lineHeight:24,color:ink,fontWeight:'600'},
  quietIntro:{alignItems:'center',gap:12,paddingVertical:25,backgroundColor:'#F3F4FF',borderRadius:22},quietIcon:{width:70,height:70,borderRadius:35,backgroundColor:'#E1E6FA',alignItems:'center',justifyContent:'center'},quietPrompt:{fontFamily:'Newsreader',fontSize:25,lineHeight:33,color:ink,textAlign:'center',paddingHorizontal:12},durationChoices:{gap:10},durationChip:{flexGrow:1,alignItems:'center'},quietSession:{backgroundColor:'#F3F4FF',paddingVertical:23},quietSteps:{flexDirection:'row',gap:6,marginBottom:7},quietStep:{flex:1,height:4,borderRadius:2,backgroundColor:'#D8DDF2'},quietStepActive:{backgroundColor:blue},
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
