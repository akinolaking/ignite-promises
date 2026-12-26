import React,{useCallback,useEffect,useRef,useState} from 'react';
import {AppState,Pressable,StyleSheet,Text,View,ActivityIndicator} from 'react-native';
import {Glyph} from './Glyph';
import {sansFamily} from './typography';
const blue='#4148E8',ink='#11162B',muted='#60677D',pale='#F1F3F9';
export const notificationsV2=process.env.EXPO_PUBLIC_PROMISES_NOTIFICATIONS_V2==='true';
const empty=()=>({items:[],unread:null,next:null});
function validated(result) {
  if(!result||!Array.isArray(result.items)||!Number.isInteger(result.unread)||result.unread<0||
    result.items.some(row=>!['journey','requests','partners'].includes(row.destination)||!(/^[a-f0-9]{64}$/.test(row.id))||
      typeof row.read!=='boolean'||typeof row.title!=='string'||typeof row.detail!=='string'||!Number.isFinite(Date.parse(row.at)))||
    (result.next!==null&&!/^[a-f0-9]{64}$/.test(result.next)))throw Error('Invalid notification response.');
  return result;
}

// The signed-in Screen owns this hook and is unmounted when its account
// changes. Never persist account notifications in a device-global cache.
export function useNotifications({account,offline,page,revision}){
  const enabled=notificationsV2&&!!account.userId&&account.sync&&!account.paused&&!account.expired;
  const [data,setData]=useState(empty),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const active=useRef(null), latest=useRef(data);
  const request=useCallback(async({before,action,id}={})=>{
    if(!enabled||offline)return false;
    if(active.current?.mutation)return false;
    active.current?.controller.abort();
    const task={controller:new AbortController(),mutation:!!action};
    active.current=task;
    setBusy(true);setError('');
    try{
      const path='/api/notifications'+(before?'?before='+before:'');
      const next=validated(await account.api(path,action?'POST':'GET',action?{action,...(id?{id}:{})}:undefined,task.controller.signal));
      if(active.current!==task||task.controller.signal.aborted)return false;
      const combined=before?{...next,items:[...latest.current.items,...next.items.filter(row=>!latest.current.items.some(old=>old.id===row.id))]}:next;
      latest.current=combined;
      setData(combined);return true;
    }catch(e){
      if(active.current===task&&!task.controller.signal.aborted)
        setError(e?.status===404?'Notifications are not enabled on this server yet.':'Could not refresh notifications. Please try again.');
      return false;
    }finally{
      if(active.current===task){active.current=null;setBusy(false);}
    }
  },[enabled,offline,account.userId,account.api]);
  useEffect(()=>{
    setData(empty());latest.current=empty();setError('');setBusy(false);
    return ()=>{active.current?.controller.abort();active.current=null;};
  },[account.userId,enabled]);
  useEffect(()=>{
    if(!enabled||offline||!['today','notifications'].includes(page))return;
    void request();
    const subscription=AppState.addEventListener('change',state=>{if(state==='active')void request();});
    const timer=setInterval(()=>{if(AppState.currentState==='active'&&!active.current&&page==='today')void request();},60000);
    return ()=>{clearInterval(timer);subscription.remove();};
  },[enabled,offline,page,revision,request]);
  return {enabled,data,error,busy,request};
}
function Button({label,onPress,disabled=false}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress}
    style={({pressed})=>[s.button,{opacity:disabled?.45:pressed?.7:1}]}>
    <Text style={s.link}>{label}</Text>
  </Pressable>;
}
export function Notifications({inbox,offline,go}) {
  const {data,error,busy,request}=inbox;
  async function open(row){
    if(!row.read&&!await request({action:'read',id:row.id}))return;
    go(row.destination);
  }
  return <View style={s.page}>
    <View style={s.toolbar}>
      <Button label="Refresh" disabled={offline||busy} onPress={()=>request()}/>
      <Button label="Mark all read" disabled={offline||busy||!data.unread} onPress={()=>request({action:'readAll'})}/>
    </View>
    {offline&&<Text style={s.note} accessibilityLiveRegion="polite">You’re offline. Reconnect to check for updates. Notification permissions are not required for this inbox.</Text>}
    {!!error&&<Text style={s.problem} accessibilityRole="alert">{error}</Text>}
    {busy&&!data.items.length&&<ActivityIndicator color={blue} accessibilityLabel="Loading notifications"/>}
    {!data.items.length&&!busy&&!error&&!offline&&<View style={s.empty}>
      <Glyph name="Bell" color={blue} size={26}/><Text style={s.title}>You’re all caught up.</Text>
      <Text style={s.note}>Saved check-ins, prayer request responses and prayer partner updates appear here.</Text>
    </View>}
    {data.items.map(row=><View key={row.id} style={[s.card,!row.read&&s.unread]}>
      <Pressable onPress={()=>open(row)} disabled={offline||busy} accessibilityRole="button"
        accessibilityLabel={(row.read?'Read: ':'Unread: ')+row.title} style={s.event}>
        <View style={s.icon}><Glyph name={row.kind==='checkin'?'NotebookPen':'HeartHandshake'} color={blue} size={21}/></View>
        <View style={s.flex}>
          <Text style={s.title}>{row.title}{!row.read?' · New':''}</Text>
          <Text style={s.note}>{row.detail}</Text>
          <Text style={s.date}>{row.kind?.startsWith('partner')?'Shared ' :''}{new Date(row.at).toLocaleString()}</Text>
        </View>
        <Glyph name="ChevronRight" color={muted}/>
      </Pressable>
      <Button label={row.read?'Mark unread':'Mark read'} disabled={offline||busy}
        onPress={()=>request({action:row.read?'unread':'read',id:row.id})}/>
    </View>)}
    {!!data.next&&<Button label="Show earlier notifications" disabled={offline||busy} onPress={()=>request({before:data.next})}/>}
    <Button label="Listening activity" onPress={()=>go('activity')}/>
    <Button label="Back to Today" onPress={()=>go('today')}/>
  </View>;
}
const s=StyleSheet.create({
  page:{gap:14,paddingBottom:18},toolbar:{flexDirection:'row',justifyContent:'space-between',flexWrap:'wrap',gap:8},
  button:{padding:10,minHeight:44,justifyContent:'center',alignItems:'center'},link:{color:blue,fontFamily:sansFamily,fontSize:15},
  card:{borderWidth:1,borderColor:'#DDE1EB',borderRadius:18,padding:12},unread:{backgroundColor:'#F3F4FF',borderColor:'#A8AFFF'},
  event:{flexDirection:'row',alignItems:'center',gap:12,minHeight:66},icon:{backgroundColor:pale,padding:10,borderRadius:14},
  flex:{flex:1},title:{color:ink,fontFamily:sansFamily,fontSize:17,lineHeight:25},
  note:{color:muted,fontFamily:sansFamily,fontSize:14,lineHeight:21},date:{color:muted,fontFamily:sansFamily,fontSize:12,lineHeight:18,marginTop:4},
  problem:{color:'#A02237',fontFamily:sansFamily,fontSize:14},empty:{backgroundColor:pale,borderRadius:18,padding:24,alignItems:'center',gap:10}
});
