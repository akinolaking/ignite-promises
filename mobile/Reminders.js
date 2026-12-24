import {sansFamily} from './typography';
import React,{useEffect,useRef,useState} from 'react';
import {AppState,Linking,Platform,Pressable,StyleSheet,Text,TextInput,View} from 'react-native';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import {Glyph} from './Glyph';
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
    shouldPlaySound:!reminderKind(request),shouldSetBadge:!reminderKind(request),
  }),
});

let lastTap;
export function listenForReminders(open) {
  let mounted=true;
  async function receive(response) {
    const notification=response?.notification;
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

export function Reminders({account}) {
  const userId=account?.paused||account?.expired||account?.unverified?null:account?.userId;
  return <Schedule key={userId||'signed-out'} userId={userId}/>;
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
