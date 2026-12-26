import {Artwork,artworkEnabled} from './artworkAssets';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {AppState,Pressable,StyleSheet,Text,View,ActivityIndicator,useWindowDimensions} from 'react-native';
import {Glyph} from './Glyph';
import {sansFamily} from './typography';
import {localDay} from './historyCalendar.mjs';
const blue='#4148E8',ink='#11162B',muted='#60677D',pale='#F1F3F9';
export const notificationsV2=process.env.EXPO_PUBLIC_PROMISES_NOTIFICATIONS_V2==='true';
const refined=process.env.EXPO_PUBLIC_PROMISES_EXPERIENCE_V3==='true';
const revised=process.env.EXPO_PUBLIC_PROMISES_REFINEMENT_V4==='true';
const empty=()=>({items:[],unread:null,next:null});
function validated(result) {
  if(!result||!Array.isArray(result.items)||!Number.isInteger(result.unread)||result.unread<0||
    result.items.some(row=>!['journey','requests','partners','prayerBoard'].includes(row.destination)||!(/^[a-f0-9]{64}$/.test(row.id))||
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
      const query=[...(process.env.EXPO_PUBLIC_PROMISES_PRAYER_BOARD_V3==='true'?['board=1']:[]),...(before?['before='+before]:[])].join('&');
      const path='/api/notifications'+(query?'?'+query:'');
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
function relativeTime(at){const minutes=Math.max(0,Math.floor((Date.now()-Date.parse(at))/60000));return minutes<1?'Now':minutes<60?minutes+' min ago':minutes<1440?Math.floor(minutes/60)+' hr ago':minutes<10080?(Math.floor(minutes/1440)===1?'1 day ago':Math.floor(minutes/1440)+' days ago'):new Date(at).toLocaleDateString();}
function Button({label,onPress,disabled=false}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress}
    style={({pressed})=>[s.button,{opacity:disabled?.45:pressed?.7:1}]}>
    <Text style={s.link}>{label}</Text>
  </Pressable>;
}
export function Notifications({inbox,offline,go}) {
  const {data,error,busy,request}=inbox;
  const [menu,setMenu]=useState(null);
  const {width,fontScale}=useWindowDimensions();
  const compactDate=revised&&width/fontScale>=350;
  const today=localDay();
  const category=row=>localDay(new Date(row.at))===today?'Today':'Earlier';
  async function open(row){
    setMenu(null);
    if(!row.read&&!await request({action:'read',id:row.id}))return;
    go(row.destination,row.destination==='prayerBoard'?row.thread:undefined);
  }
  return <View style={s.page}>
    <View style={s.toolbar}>
      <Button label="Refresh" disabled={offline||busy} onPress={()=>request()}/>
      <Button label="Mark all read" disabled={offline||busy||!data.unread} onPress={()=>request({action:'readAll'})}/>
    </View>
    {offline&&artworkEnabled&&!data.items.length&&<Artwork id="offline" style={{width:68,height:68,borderRadius:14,alignSelf:'center'}}/>}
    {offline&&<Text style={s.note} accessibilityLiveRegion="polite">{refined?'You’re offline. Reconnect for updates.':'You’re offline. Reconnect to check for updates. Notification permissions are not required for this inbox.'}</Text>}
    {!!error&&<Text style={s.problem} accessibilityRole="alert">{error}</Text>}
    {busy&&!data.items.length&&<ActivityIndicator color={blue} accessibilityLabel="Loading notifications"/>}
    {!data.items.length&&!busy&&!error&&!offline&&(!revised||data.unread!==null)&&<View style={s.empty}>
      {data.unread!==null?<Artwork id="empty-notifications" style={{width:90,height:90,borderRadius:18}} fallback={<Glyph name="Bell" color={blue} size={26}/>}/>:<Glyph name="Bell" color={blue} size={26}/>}<Text style={s.title}>You’re all caught up.</Text>
      {!refined&&<Text style={s.note}>Saved check-ins, prayer request responses and prayer partner updates appear here.</Text>}
    </View>}
    {data.items.map((row,index)=>refined?<View key={row.id}>
      {revised&&(index===0||category(data.items[index-1])!==category(row))&&<Text accessibilityRole="header" style={s.groupHeading}>{category(row)}</Text>}
      <View style={s.compactRow}>
      <View style={s.compactMain}>
        <Pressable onPress={()=>open(row)} disabled={offline||busy} accessibilityRole="button"
          accessibilityLabel={(row.read?'Read: ':'Unread: ')+row.title} style={s.compactEvent}>
          <View style={s.compactIcon}><Glyph name={row.kind==='checkin'?'NotebookPen':'HeartHandshake'} color={blue} size={19}/></View>
          <View style={s.flex}><View style={compactDate?s.compactTop:undefined}><Text style={[s.compactTitle,compactDate&&s.flex]}>{row.title}</Text>
            {compactDate&&<Text style={s.inlineDate}>{relativeTime(row.at)}</Text>}</View><Text style={s.compactDetail}>{row.detail}</Text>
            {!compactDate&&<Text style={s.date}>{relativeTime(row.at)}</Text>}</View>
          {!row.read&&<View style={s.dot} accessibilityElementsHidden/>}
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={'More actions for '+row.title} accessibilityState={{expanded:menu===row.id}} disabled={offline||busy}
          style={s.more} onPress={()=>setMenu(menu===row.id?null:row.id)}><Glyph name="Ellipsis" color={muted} size={22}/></Pressable>
      </View>
      {menu===row.id&&<Button label={row.read?'Mark unread':'Mark read'} disabled={offline||busy}
        onPress={()=>{setMenu(null);request({action:row.read?'unread':'read',id:row.id});}}/>}
    </View></View>:<View key={row.id} style={[s.card,!row.read&&s.unread]}>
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
    {!refined&&<><Button label="Listening activity" onPress={()=>go('activity')}/>
    <Button label="Back to Today" onPress={()=>go('today')}/></>}
  </View>;
}
const s=StyleSheet.create({
  groupHeading:{fontFamily:sansFamily,color:muted,fontSize:13,lineHeight:18,paddingTop:12,paddingBottom:4},compactTop:{flexDirection:'row',alignItems:'baseline',gap:7},inlineDate:{fontFamily:sansFamily,color:muted,fontSize:11,lineHeight:16,flexShrink:0},
  compactRow:{borderBottomWidth:StyleSheet.hairlineWidth,borderColor:'#E2E4EE'},compactMain:{flexDirection:'row',alignItems:'center'},compactEvent:{flex:1,flexDirection:'row',alignItems:'center',gap:10,minHeight:72,paddingVertical:9},compactIcon:{width:36,height:36,borderRadius:12,backgroundColor:pale,alignItems:'center',justifyContent:'center'},compactTitle:{fontFamily:sansFamily,color:ink,fontSize:15.5,lineHeight:21},compactDetail:{fontFamily:sansFamily,color:muted,fontSize:13,lineHeight:18},dot:{width:7,height:7,borderRadius:4,backgroundColor:blue},more:{width:44,minHeight:44,alignItems:'center',justifyContent:'center'},
  page:{gap:14,paddingBottom:18},toolbar:{flexDirection:'row',justifyContent:'space-between',flexWrap:'wrap',gap:8},
  button:{padding:10,minHeight:44,justifyContent:'center',alignItems:'center'},link:{color:blue,fontFamily:sansFamily,fontSize:15},
  card:{borderWidth:1,borderColor:'#DDE1EB',borderRadius:18,padding:12},unread:{backgroundColor:'#F3F4FF',borderColor:'#A8AFFF'},
  event:{flexDirection:'row',alignItems:'center',gap:12,minHeight:66},icon:{backgroundColor:pale,padding:10,borderRadius:14},
  flex:{flex:1},title:{color:ink,fontFamily:sansFamily,fontSize:17,lineHeight:25},
  note:{color:muted,fontFamily:sansFamily,fontSize:14,lineHeight:21},date:{color:muted,fontFamily:sansFamily,fontSize:12,lineHeight:18,marginTop:4},
  problem:{color:'#A02237',fontFamily:sansFamily,fontSize:14},empty:{backgroundColor:pale,borderRadius:18,padding:24,alignItems:'center',gap:10}
});
