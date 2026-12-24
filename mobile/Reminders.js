import {sansFamily} from './typography';
import React,{useEffect,useRef,useState} from 'react';
import {AppState,Linking,Platform,Pressable,StyleSheet,Text,TextInput,View} from 'react-native';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import {Glyph} from './Glyph';
import {defaultTime,reminderBody,reminderService,reminderTime} from './reminders.mjs';

const reminders=reminderService({notifications:Notifications,store:SecureStore,platform:Platform.OS});
export const reconcileReminder=reminders.reconcile;

const ink='#11162B',soft='#60677D',blue='#4148E8',link='#343DD2';
const press=({pressed})=>pressed&&{opacity:.68};

function ReminderForm({userId}) {
  const [time,setTime]=useState(defaultTime);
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
  const refresh=()=>run(()=>reconcileReminder(userId));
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
  const save=value=>run(()=>reminders.update(userId,value));
  const disabled=busy||!userId||saved?.state==='unavailable'||(!enabled&&invalid);
  return <View style={s.page}>
    <Pressable accessibilityRole="switch" accessibilityLabel="Daily reminder"
      accessibilityState={{checked:enabled,disabled,busy}} disabled={disabled}
      onPress={()=>save(enabled?null:time)} style={p=>[s.row,s.rule,press(p)]}>
      <Glyph name="Bell" color={soft} size={21}/>
      <Text style={[s.body,s.grow]}>Daily reminder</Text>
      <View style={[s.track,enabled&&s.on]}><View style={s.knob}/></View>
    </Pressable>
    <View style={s.row}>
      <Glyph name="Clock3" color={soft} size={21}/>
      <View style={s.grow}>
        <Text style={s.body}>Time</Text>
        <Text style={s.note}>Local time, 24-hour clock</Text>
      </View>
      <TextInput accessibilityLabel="Reminder time" accessibilityHint="Enter four digits using a 24-hour clock"
        value={time} editable={!busy} onChangeText={change} maxLength={5}
        keyboardType="number-pad" selectTextOnFocus placeholder="08:00" placeholderTextColor={soft}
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
    <View style={s.preview}>
      <Text style={[s.note,s.link]}>On your lock screen</Text>
      <Text style={s.body}>{reminderBody}</Text>
    </View>
    <Text accessibilityLiveRegion="polite" style={s.note}>
      {enabled?'Daily at '+saved.time+' on this phone. ':''}
      Reminders are silent and stop when you sign out.
    </Text>
  </View>;
}

export function Reminders({account}) {
  const userId=account?.paused||account?.expired?null:account?.userId;
  return <ReminderForm key={userId||'signed-out'} userId={userId}/>;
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
  preview:{marginTop:10,backgroundColor:'#F1F3F9',borderRadius:18,paddingHorizontal:18,paddingVertical:16,gap:5},
});
