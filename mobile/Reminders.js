import {sansFamily} from './typography';
import React,{useEffect,useRef,useState} from 'react';
import {Alert,AppState,Linking,Platform,Pressable,StyleSheet,Text,TextInput,View,Modal,ScrollView,Switch} from 'react-native';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import {Glyph} from './Glyph';
import DateTimePicker from '@react-native-community/datetimepicker';
import {spiritualVault,putRhythm,recordPractice} from './spiritualRhythms.mjs';
import {localDay} from './historyCalendar.mjs';
import {unifiedReminderService,unifiedKinds,defaultPlan,nextReminder,unifiedNotification} from './unified-reminders.mjs';
const unified=unifiedReminderService({notifications:Notifications,store:SecureStore,platform:Platform.OS,loadOldPlans:async userId=>(await spiritualVault(SecureStore,userId)?.load())?.plans||[]});
const revised=process.env.EXPO_PUBLIC_PROMISES_REFINEMENT_V4==='true';
export const unifiedFlag=process.env.EXPO_PUBLIC_PROMISES_UNIFIED_REMINDERS_V3==='true';
export const clearUnifiedReminderAccount=id=>unified.clearAccount(id);
export const mergeUnifiedGoals=(id,plans)=>unifiedFlag?unified.mergeGoals(id,plans):Promise.resolve();
export async function clearUnifiedPractices(id){if(unifiedFlag)for(const kind of unifiedKinds.slice(1))await unified.update(id,kind,{...defaultPlan(kind),enabled:false});}
import {
  defaultTime,prayerTime,reminderBody,prayerBody,reminderService,reminderTime,reminderKind,reminderKinds
} from './reminders.mjs';

const services=Object.fromEntries(Object.keys(reminderKinds).map(kind=>[kind,
  reminderService({notifications:Notifications,store:SecureStore,platform:Platform.OS,kind})
]));
const observers=new Set();
let times={daily:null,prayer:null}, owner=null, pending;
function publish(next) {
  if(next.daily===times.daily&&next.prayer===times.prayer)return;
  times=next;
  for(const observer of observers)observer({...times});
}
export function observeReminders(observer) {
  if(unifiedFlag)return unified.observe(snapshot=>{const get=kind=>snapshot.activeKinds?.includes(kind)?snapshot.plans.find(p=>p.kind===kind&&p.enabled&&!p.paused)?.time||null:null;observer({daily:get('Check-in'),prayer:get('Prayer')});});
  observers.add(observer);
  observer({...times});
  return ()=>observers.delete(observer);
}
const activeTime=result=>result.enabled?result.time:null;
function refreshAll(userId) {
  if(owner!==userId){
    owner=userId;
    publish({daily:null,prayer:null});
  }
  pending=Promise.all([services.daily.reconcile(userId),services.prayer.reconcile(userId)])
    .then(([daily,prayer])=>{
      if(owner===userId)publish({daily:activeTime(daily),prayer:activeTime(prayer)});
      return {daily,prayer};
    });
  return pending;
}
export async function reconcileReminder(userId) {
  if(unifiedFlag){await unified.reconcile(userId);return unified.snapshot();}
  return (await refreshAll(userId)).daily;
}
async function saveReminder(kind,userId,time) {
  const result=await services[kind].update(userId,time);
  if(owner===userId)publish({...times,[kind]:activeTime(result)});
  return result;
}

Notifications.setNotificationHandler?.({
  handleNotification:async({request})=>({
    shouldShowBanner:true,shouldShowList:true,
    shouldPlaySound:!(reminderKind(request)||unifiedNotification(request?.identifier)),shouldSetBadge:!(reminderKind(request)||unifiedNotification(request?.identifier)),
  }),
});

let lastTap;
export function listenForReminders(open) {
  let mounted=true;
  async function receive(response) {
    const notification=response?.notification;
    if(unifiedFlag){const route=await unified.handles(response);const token=notification?.request?.identifier+'-'+notification?.date;
      if(!mounted||!route||token===lastTap)return;lastTap=token;try{Notifications.clearLastNotificationResponse?.();}catch{}open(route);return;}
    const kind=reminderKind(notification?.request);
    if(!kind)return;
    // Cold starts can mount the first screen just before account reconciliation.
    await Promise.resolve();
    await pending;
    const token=kind+'-'+notification.date;
    if(!mounted||token===lastTap)return;
    lastTap=token;
    try{Notifications.clearLastNotificationResponse?.();}catch{}
    if(owner&&times[kind])open(reminderKinds[kind].route);
  }
  const listener=Notifications.addNotificationResponseReceivedListener?.(receive);
  try{void receive(Notifications.getLastNotificationResponse?.());}catch{}
  return ()=>{mounted=false;listener?.remove();};
}

const ink='#11162B',soft='#60677D',blue='#4148E8',link='#343DD2';
const press=({pressed})=>pressed&&{opacity:.68};

function ReminderForm({userId,kind}) {
  const prayer=kind==='prayer';
  const label=prayer?'Prayer reminder':'Daily reminder';
  const initial=prayer?prayerTime:defaultTime;
  const [time,setTime]=useState(initial);
  const [saved,setSaved]=useState(null);
  const [busy,setBusy]=useState(true);
  const [problem,setProblem]=useState('');
  const mounted=useRef(false),pending=useRef(false);
  const enabled=saved?.enabled===true;
  const invalid=!reminderTime(time);
  async function run(action) {
    if(pending.current)return;
    pending.current=true;
    setBusy(true);
    try{
      const result=await action();
      if(!mounted.current)return;
      setSaved(result);
      if(result.enabled)setTime(result.time);
      setProblem(result.state==='denied'?'Allow notifications for Promises in your phone settings, then turn on the reminder.':
        result.state==='error'?'We couldn’t confirm your reminder. Check your phone settings or try again.':
        result.state==='unavailable'?'Reminders are unavailable on this device.':'');
    }finally{
      pending.current=false;
      if(mounted.current)setBusy(false);
    }
  }
  const refresh=()=>run(async()=>(await refreshAll(userId))[kind]);
  useEffect(()=>{
    mounted.current=true;
    void refresh();
    const listener=AppState.addEventListener('change',state=>{
      if(state==='active'&&mounted.current)void refresh();
    });
    return ()=>{mounted.current=false;listener.remove();};
  },[userId]);

  const change=value=>{
    const digits=value.replace(/\D/g,'').slice(0,4);
    setTime(digits.length>2?digits.slice(0,2)+':'+digits.slice(2):digits);
  };
  const save=value=>run(()=>saveReminder(kind,userId,value));
  const disabled=busy||!userId||saved?.state==='unavailable'||(!enabled&&invalid);
  return <View style={s.page}>
    <Pressable accessibilityRole="switch" accessibilityLabel={label}
      accessibilityState={{checked:enabled,disabled,busy}} disabled={disabled}
      onPress={()=>save(enabled?null:time)} style={p=>[s.row,s.rule,press(p)]}>
      <Glyph name={prayer?"BookHeart":"Bell"} color={link} size={21}/>
      <Text style={[s.body,s.grow]}>{label}</Text>
      <View style={[s.track,enabled&&s.on]}><View style={s.knob}/></View>
    </Pressable>
    <View style={s.row}>
      <Glyph name="Clock3" color={soft} size={21}/>
      <View style={s.grow}>
        <Text style={s.body}>Time</Text>
        <Text style={s.note}>Local time, 24-hour clock</Text>
      </View>
      <TextInput accessibilityLabel={prayer?"Prayer time":"Reminder time"} accessibilityHint="Enter four digits using a 24-hour clock"
        value={time} editable={!busy} onChangeText={change} maxLength={5}
        keyboardType="number-pad" selectTextOnFocus placeholder={initial} placeholderTextColor={soft}
        style={[s.body,s.time,invalid&&s.invalid]}/>
    </View>
    {invalid&&<Text style={s.error} accessibilityLiveRegion="polite">Enter a time from 00:00 to 23:59.</Text>}
    {enabled&&time!==saved.time&&<Pressable accessibilityRole="button" disabled={busy||invalid}
      accessibilityState={{disabled:busy||invalid}} onPress={()=>save(time)}
      style={p=>[s.button,(busy||invalid)&&s.disabled,press(p)]}>
      <Text style={[s.body,s.white]}>Save time</Text>
    </Pressable>}
    {!!problem&&<Text accessibilityRole="alert" style={s.error}>{problem}</Text>}
    {saved?.state==='denied'&&<Pressable accessibilityRole="button" style={s.action}
      onPress={()=>Linking.openSettings().catch(()=>setProblem('Open your phone settings and choose Notifications.'))}>
      <Text style={[s.body,s.link]}>Open phone settings</Text>
    </Pressable>}
    {saved?.state==='error'&&<Pressable accessibilityRole="button" style={s.action} disabled={busy} onPress={refresh}>
      <Text style={[s.body,s.link]}>Try again</Text>
    </Pressable>}
    <Text style={s.note}>On your lock screen</Text>
    <View style={[s.preview,Platform.OS==='ios'&&s.apple]}>
      <View style={s.badge}><Glyph name={prayer?'BookHeart':'Bell'} color="#FFFFFF" size={19}/></View>
      <View style={s.grow}>
        <View style={s.line}>
          <Text style={[s.note,s.link,s.grow]}>Promises</Text>
          <Text style={s.note}>{invalid?'':time}</Text>
        </View>
        <Text style={s.body}>{prayer?prayerBody:reminderBody}</Text>
      </View>
    </View>
    <Text style={s.note}>{prayer?'Tap the notification to open Prayer.':'Tap the notification to check in.'}</Text>
    <Text accessibilityLiveRegion="polite" style={s.note}>
      {enabled?'Daily at '+saved.time+' on this phone. ':''}
      Reminders are silent and stop when you sign out.
    </Text>
  </View>;
}

function Schedule({userId}) {
  const [kind,setKind]=useState('daily');
  const [schedule,setSchedule]=useState({daily:null,prayer:null});
  useEffect(()=>observeReminders(value=>{if(owner===userId)setSchedule(value);}),[userId]);
  return <View>
    <View style={s.switcher} accessibilityRole="tablist">
      {['daily','prayer'].map(id=>{
        const selected=id===kind;
        const title=id==='prayer'?'Prayer':'Check-in';
        return <Pressable key={id} accessibilityRole="tab" accessibilityLabel={title}
          accessibilityState={{selected}} accessibilityValue={{text:schedule[id]||'Off'}}
          style={p=>[s.tab,selected&&s.selected,press(p)]} onPress={()=>setKind(id)}>
          <Text style={[s.body,selected&&s.link]}>{title}</Text>
          <Text style={s.note}>{schedule[id]||'Off'}</Text>
        </Pressable>;
      })}
    </View>
    <ReminderForm key={kind} userId={userId} kind={kind}/>
  </View>;
}

export function Reminders({account,model}) {
  const userId=account?.paused||account?.expired||account?.unverified?null:account?.userId;
  return unifiedFlag?<UnifiedReminderRows userId={userId} model={model}/>:<Schedule key={userId||'signed-out'} userId={userId}/>;
}

const text={fontFamily:sansFamily,color:ink,letterSpacing:-.3};
const s=StyleSheet.create({
  page:{paddingHorizontal:6,paddingTop:8,gap:16},
  row:{flexDirection:'row',alignItems:'center',gap:14,minHeight:64},
  rule:{borderBottomColor:'#DCE0EB',borderBottomWidth:1,paddingBottom:10},
  grow:{flex:1},body:{...text,fontSize:16,lineHeight:23},note:{...text,color:soft,fontSize:14,lineHeight:21},
  track:{height:30,width:51,borderRadius:15,padding:3,backgroundColor:'#C9CFDB'},
  on:{backgroundColor:blue,alignItems:'flex-end'},knob:{height:24,width:24,borderRadius:12,backgroundColor:'#FFFFFF'},
  time:{fontVariant:['tabular-nums'],textAlign:'center',paddingHorizontal:10,paddingVertical:12,width:104,
    minHeight:50,borderRadius:15,borderWidth:1,borderColor:'#C9CFDB'},
  invalid:{borderColor:'#B1223D'},error:{...text,color:'#B1223D',fontSize:14,lineHeight:21},
  button:{backgroundColor:blue,borderRadius:28,minHeight:55,alignItems:'center',justifyContent:'center'},
  white:{color:'#FFFFFF'},link:{color:link},disabled:{opacity:.5},action:{minHeight:44,justifyContent:'center'},
  switcher:{backgroundColor:'#F1F3F9',flexDirection:'row',padding:4,gap:4,borderRadius:20},
  tab:{flex:1,minHeight:58,justifyContent:'center',alignItems:'center',borderRadius:16,paddingVertical:6},
  selected:{backgroundColor:'#FFFFFF',shadowColor:ink,shadowOpacity:.08,shadowOffset:{width:0,height:1},shadowRadius:3,elevation:2},
  preview:{flexDirection:'row',alignItems:'center',backgroundColor:'#F1F3F9',borderRadius:24,paddingHorizontal:16,paddingVertical:16,gap:12},
  apple:{backgroundColor:'#F4F5FB',borderRadius:18},
  line:{flexDirection:'row',alignItems:'center',gap:8},
  badge:{height:34,width:34,borderRadius:10,backgroundColor:blue,alignItems:'center',justifyContent:'center'},
});

export function useUnifiedReminders(userId){
 const [snapshot,setSnapshot]=useState(()=>unified.snapshot());
 useEffect(()=>{
   if(!unifiedFlag)return;
   const remove=unified.observe(setSnapshot);
   const app=AppState.addEventListener('change',state=>{if(state==='active')void unified.reconcile(userId);});
   void unified.reconcile(userId);
   return()=>{remove();app.remove();};
 },[userId]);
 return snapshot.owner===userId?snapshot:{owner:userId,plans:[],conflicts:[],status:'loading'};
}
function formatTime(time){
 const {hour,minute}=reminderTime(time)||{hour:8,minute:0};
 return (hour%12||12)+':'+String(minute).padStart(2,'0')+(hour>=12?' pm':' am');
}
const weekdays=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const dayLabel=days=>days.length===7?'Every day':days.join(',')==='2,3,4,5,6'?'Mon–Fri':days.map(d=>weekdays[d-1]).join(' · ');
export function UnifiedReminderRows({userId,model,practiceOnly=false}){
 const liveSnapshot=useUnifiedReminders(userId),snapshot=model?.reminderSnapshot||liveSnapshot,[editing,setEditing]=useState(null),[draft,setDraft]=useState(null),[picker,setPicker]=useState(false),[busy,setBusy]=useState(false);
 const rows=unifiedKinds.filter(kind=>!practiceOnly||kind!=='Check-in');
 const selected=kind=>snapshot.plans.find(p=>p.kind===kind)||defaultPlan(kind);
 const baseline=useRef(null),saveLock=useRef(false);
 const edit=kind=>{const value={...selected(kind)};baseline.current=JSON.stringify(value);setDraft(value);setEditing(kind);setPicker(false);};
 const dismiss=()=>{if(busy||saveLock.current)return;setEditing(null);setDraft(null);setPicker(false);};
 const cancel=()=>{if(busy||saveLock.current)return;if(revised&&draft&&JSON.stringify(draft)!==baseline.current){Alert.alert('Discard reminder changes?','Your saved reminder will stay the same.',[{text:'Keep editing',style:'cancel'},{text:'Discard',style:'destructive',onPress:dismiss}]);}else dismiss();};
 async function save(patch=draft){
   if(busy||saveLock.current||!editing||!patch.days.length)return;
   saveLock.current=true;setBusy(true);
   try{const status=await unified.update(userId,editing,patch,patch.enabled);
     if(model?.data&&editing!=='Check-in')await model.change(prev=>putRhythm(prev,editing,{days:patch.days,time:patch.time,remind:false,paused:false,snoozedUntil:null}));
     if(['on','off','denied','partial'].includes(status)){setEditing(null);setDraft(null);setPicker(false);}
   }finally{saveLock.current=false;setBusy(false);}
 }
 const next=snapshot.plans.filter(p=>rows.includes(p.kind)&&snapshot.activeKinds?.includes(p.kind)).map(p=>nextReminder(p)).filter(n=>n!=null).sort((a,b)=>a-b)[0];
 return <View style={u.stack}>
   {!practiceOnly&&<Text style={u.title}>Reminders</Text>}
   {next&&['on','partial'].includes(snapshot.status)?<Text style={u.note}>Next reminder · {new Date(next).toLocaleString(undefined,{weekday:'short',hour:'numeric',minute:'2-digit'})}</Text>:null}
   {rows.map(kind=>{const plan=selected(kind),done=!!model?.data?.activity.some(a=>a.kind===kind&&a.day===localDay());
     return <View key={kind} style={u.row}>
       <Pressable accessibilityRole="button" accessibilityLabel={'Edit '+kind+' reminder'} style={revised?[u.grow,u.rowContent]:u.grow} onPress={()=>edit(kind)} disabled={snapshot.status==='loading'}>
        {revised&&<View style={u.rowIcon}><Glyph name={kind==='Prayer'?'BookHeart':kind==='Scripture'?'BookOpen':kind==='Reflection'?'NotebookPen':'CalendarDays'} size={19}/></View>}<View style={u.grow}><Text style={u.body}>{kind}</Text><Text style={u.note}>{plan.enabled?(plan.paused?'Paused · ':'')+dayLabel(plan.days)+' · '+formatTime(plan.time):'Not set'}</Text></View>{revised&&<Glyph name="ChevronRight" size={17} color={ink}/>}
       </Pressable>
       {practiceOnly&&<Pressable accessibilityRole="button" accessibilityLabel={done?'Recorded '+kind:'Record '+kind+' today'} accessibilityState={{disabled:done}} disabled={done} onPress={()=>model.change(prev=>recordPractice(prev,kind,localDay()))}><Text style={u.link}>{done?'Recorded':'Record'}</Text></Pressable>}
       {!revised&&<Pressable accessibilityRole="button" accessibilityLabel={'Manage '+kind} onPress={()=>edit(kind)}><Glyph name="ChevronRight" size={20} color={ink}/></Pressable>}
     </View>;
   })}
   {snapshot.conflicts.map(c=><View key={c.kind} style={u.warning}><Text style={u.body}>{c.kind} reminder needs review</Text>
    <Text style={u.note}>Keeping {formatTime(c.selected.time)}. Your previous rhythm was {formatTime(c.alternative.time)} · {dayLabel(c.alternative.days)}.</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={'Review '+c.kind+' times'} onPress={()=>{baseline.current=JSON.stringify(selected(c.kind));setEditing(c.kind);setDraft({...c.alternative});setPicker(false);}}><Text style={u.link}>Review times</Text></Pressable></View>)}
   {['denied','partial'].includes(snapshot.status)&&<Pressable onPress={()=>Linking.openSettings()} accessibilityRole="button"><Text style={u.link}>Allow notifications in phone settings</Text></Pressable>}
   {snapshot.status==='error'&&<Pressable onPress={()=>unified.reconcile(userId)} accessibilityRole="button"><Text style={u.link}>Reminder changes need confirmation. Retry</Text></Pressable>}
   <Modal visible={!!editing} transparent animationType="slide" onRequestClose={cancel}>
    <View style={u.backdrop}><View style={u.sheet}><ScrollView contentContainerStyle={u.stack}>
     {revised?<View style={u.modalHeading}><Text accessibilityRole="header" style={[u.title,u.grow]}>{editing}</Text><Pressable accessibilityRole="button" accessibilityLabel="Cancel" disabled={busy} onPress={cancel} style={u.close}><Glyph name="X" size={21} color={ink}/></Pressable></View>:<Text accessibilityRole="header" style={u.title}>{editing}</Text>}
     {draft&&<>
      <View style={u.row}><Text style={[u.body,u.grow]}>Reminder</Text><Switch accessibilityLabel="Enable reminder" value={draft.enabled} onValueChange={enabled=>setDraft({...draft,enabled,paused:false,snoozedUntil:null})}/></View>
      <Pressable accessibilityRole="button" accessibilityLabel="Choose reminder time" onPress={()=>setPicker(true)} style={u.row}><Text style={[u.body,u.grow]}>Time</Text><Text style={u.link}>{formatTime(draft.time)}</Text></Pressable>
      {picker&&<DateTimePicker value={(()=>{const d=new Date();const clock=reminderTime(draft.time);d.setHours(clock.hour,clock.minute,0,0);return d;})()} mode="time" display={Platform.OS==='ios'?'spinner':'default'} onValueChange={(event,date)=>{if(date)setDraft(prev=>({...prev,time:String(date.getHours()).padStart(2,'0')+':'+String(date.getMinutes()).padStart(2,'0')}));if(Platform.OS==='android')setPicker(false);}} onDismiss={()=>setPicker(false)}/>}
      <View style={u.wrap}>{weekdays.map((name,i)=><Pressable key={name} accessibilityRole="checkbox" accessibilityLabel={name} accessibilityState={{checked:draft.days.includes(i+1)}} style={[u.chip,draft.days.includes(i+1)&&u.selected]} onPress={()=>setDraft(prev=>({...prev,days:prev.days.includes(i+1)?prev.days.filter(d=>d!==i+1):[...prev.days,i+1].sort((a,b)=>a-b)}))}><Text style={u.body}>{name}</Text></Pressable>)}</View>
      {draft.enabled&&<><Pressable accessibilityRole="button" onPress={()=>setDraft({...draft,paused:!draft.paused,snoozedUntil:null})}><Text style={u.link}>{draft.paused?'Resume':'Pause'}</Text></Pressable>
       {!draft.paused&&<Pressable accessibilityRole="button" onPress={()=>setDraft({...draft,snoozedUntil:Date.now()+3600000})}><Text style={u.link}>{draft.snoozedUntil>Date.now()?'Snoozed for one hour':'Snooze one hour'}</Text></Pressable>}</>}
      <Pressable accessibilityRole="button" accessibilityLabel="Save reminder" disabled={busy||!draft.days.length} onPress={()=>save()} style={[u.save,(busy||!draft.days.length)&&{opacity:.5}]}><Text style={u.white}>Save</Text></Pressable>
     </>}
     {!revised&&<Pressable accessibilityRole="button" disabled={busy} onPress={cancel}><Text style={u.link}>Cancel</Text></Pressable>}
    </ScrollView></View></View>
   </Modal>
 </View>;
}
const u=StyleSheet.create({
 rowContent:{flexDirection:'row',alignItems:'center',gap:10,minHeight:44},rowIcon:{width:36,height:36,borderRadius:10,backgroundColor:'#F1F3F9',alignItems:'center',justifyContent:'center'},modalHeading:{flexDirection:'row',alignItems:'center',gap:10},close:{width:44,height:44,justifyContent:'center',alignItems:'center'},
 stack:{gap:12},title:{fontFamily:sansFamily,fontSize:22,color:ink},body:{fontFamily:sansFamily,fontSize:16,color:ink},note:{fontFamily:sansFamily,fontSize:14,color:soft,lineHeight:20},
 row:{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:13,paddingHorizontal:5,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:'#DCE0EB',minHeight:64},
 grow:{flex:1},link:{fontFamily:sansFamily,fontSize:15,color:link,paddingVertical:10},warning:{padding:12,borderRadius:15,backgroundColor:'#F1F3F9'},
 backdrop:{flex:1,backgroundColor:'#0005',justifyContent:'flex-end'},sheet:{maxHeight:'90%',backgroundColor:'#fff',borderTopLeftRadius:25,borderTopRightRadius:25,padding:24,paddingBottom:38},
 wrap:{flexDirection:'row',flexWrap:'wrap',gap:7},chip:{padding:12,borderRadius:18,backgroundColor:'#F1F3F9'},selected:{backgroundColor:'#DDE5FF'},save:{backgroundColor:blue,borderRadius:24,padding:15,alignItems:'center'},white:{fontFamily:sansFamily,fontSize:16,color:'#fff'}
});
