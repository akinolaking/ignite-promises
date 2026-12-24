import {sansFamily} from './typography';
import React, {useState} from 'react';
import {Pressable, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import {dayLabel, localDay, validDay} from './historyCalendar.mjs';
import {movements} from './roomMusic.mjs';
import {originals} from './soundtrack.mjs';
const musicTitles={...movements,...Object.fromEntries(originals.map(item=>[item.key,item.title]))};

const ink='#11162B',soft='#60677D',blue='#4148E8',pale='#F1F3F9',rule='#E2E4EE',green='#116C64';
const pressed=state=>state.pressed&&s.pressed;

function Destination({label,note,onPress,busy=false}) {
  if(!onPress)return null;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={note}
    disabled={busy} accessibilityState={{disabled:busy}} onPress={onPress}
    style={state=>[s.destination,pressed(state)]}>
    <View style={s.flex}>
      <Text style={s.label}>{label}</Text>
      <Text style={[s.note,s.subtitle]}>{note}</Text>
    </View>
    <MaterialIcons name="chevron-right" size={22} color={blue}/>
  </Pressable>;
}

function Quiet({children,onPress,busy=false}) {
  if(!onPress)return null;
  return <Pressable accessibilityRole="button" accessibilityLabel={children} onPress={onPress}
    disabled={busy} accessibilityState={{disabled:busy}} style={state=>[s.button,pressed(state)]}>
    <Text style={s.action}>{children}</Text>
  </Pressable>;
}

export function AccountHome({account,profile,busy=false,onToday,onProfile,onPlan,onSettings,onPrivacy,onActivity}) {
  const {height,fontScale}=useWindowDimensions();
  const compact=height/fontScale<790;
  if(!account.userId||account.expired||account.paused)return null;
  return <View style={s.home}>
    <View style={s.row}>
      <Pressable accessibilityRole="button" accessibilityLabel="Return to Today" onPress={onToday}
        disabled={busy} accessibilityState={{disabled:busy}} style={state=>[s.back,pressed(state)]}>
        <MaterialIcons name="arrow-back" size={22} color={blue}/>
      </Pressable>
      <Text accessibilityRole="header" style={[s.label,s.center,s.flex]}>You</Text>
      <View style={{width:46}}/>
    </View>
    <Text style={[s.name,compact&&s.tight]}>{profile?.name?.trim()||'Your space'}</Text>
    <Text style={[s.intro,compact&&s.tight]}>Manage your account and privacy.</Text>
    <View style={[s.links,compact&&s.tight]}>
      <Destination label="Profile details" note="Update your name, age and gender." onPress={onProfile} busy={busy}/>
      <Destination label="Plan and billing" note="View your plan and access." onPress={onPlan} busy={busy}/>
      <Destination label="Account settings" note="Manage or close your account." onPress={onSettings} busy={busy}/>
      <Destination label="Your data choices" note="Privacy, sharing and optional AI use." onPress={onPrivacy} busy={busy}/>
      <Destination label="Activity" note="Listening history and account updates." onPress={onActivity} busy={busy}/>
    </View>
    <View style={[s.return,compact&&s.tight]}>
      <Quiet onPress={onToday} busy={busy}>Back to Today</Quiet>
    </View>
  </View>;
}

// The inbox has no partner messages, journal content or staff events. Only
// accept the player metadata needed to identify and reopen a local preview.
function previews(items,today) {
  if(!Array.isArray(items))return [];
  return items.filter(item=>validDay(item?.day)&&item.day<=today&&
    typeof item.key==='string'&&Object.hasOwn(musicTitles,item.key)&&
    item.title===musicTitles[item.key]&&item.artist==='Promises')
    .map(({day,key,title,artist})=>({day,key,title,artist}))
    .sort((a,b)=>b.day.localeCompare(a.day));
}
function Preview({song,today,onListen,busy}) {
  const date=song.day===today?'Today':dayLabel(song.day)+(song.day.slice(0,4)===today.slice(0,4)?'':', '+song.day.slice(0,4));
  return <Pressable onPress={()=>onListen(song.key)} disabled={busy} accessibilityRole="button"
    accessibilityLabel={'Listen to '+song.title+' by '+song.artist} accessibilityHint={date}
    accessibilityState={{disabled:busy}} style={state=>[s.card,pressed(state)]}>
    <View style={s.badge}><MaterialIcons name="graphic-eq" size={24} color={green}/></View>
    <View style={s.flex}>
      <Text style={s.label}>{song.title}</Text>
      <Text style={s.artist}>{song.artist}</Text>
      {song.day!==today&&<Text style={s.date}>{date}</Text>}
    </View>
    <MaterialIcons name="play-arrow" size={23} color={green}/>
  </Pressable>;
}

export function Activity({account,musicHistory,offline=false,onListen,onPlan,onToday,busy=false}) {
  const [expanded,setExpanded]=useState(false);
  if(!account.userId||account.expired||account.paused)return null;
  const today=localDay();
  const entries=previews(musicHistory,today);
  const recent=entries.filter(item=>item.day===today);
  const earlier=entries.slice(recent.length);
  const review=!offline&&account.access==='unavailable'&&onPlan;
  const preview=(song,i)=><Preview key={song.day+song.key+i} song={song} today={today} onListen={onListen} busy={busy}/>;
  return <View style={s.inbox}>
    {offline&&<View style={s.notice} accessibilityLiveRegion="polite">
      <MaterialIcons name="cloud-off" size={22} color={soft}/>
      <Text style={[s.note,s.flex]}>You’re offline. Only listening activity from this session is available.</Text>
    </View>}
    {!!review&&<>
      <Text style={s.group}>Account</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Review account access" disabled={busy}
        accessibilityState={{disabled:busy}} style={state=>[s.card,pressed(state)]} onPress={onPlan}>
        <View style={[s.badge,s.account]}><MaterialIcons name="account-circle" size={24} color={blue}/></View>
        <View style={s.flex}>
          <Text style={s.label}>Check your access</Text>
          <Text style={s.artist}>We couldn’t confirm your plan. Open Plan and billing to try again.</Text>
        </View>
        <MaterialIcons name="chevron-right" size={22} color={blue}/>
      </Pressable>
    </>}
    {recent.length>0&&<>
      <Text accessibilityRole="header" style={s.group}>Today</Text>
      {recent.map(preview)}
    </>}
    {earlier.length>0&&<>
      <Text accessibilityRole="header" style={s.group}>Earlier</Text>
      {(expanded?earlier:earlier.slice(0,3)).map(preview)}
      {earlier.length>3&&<Pressable accessibilityRole="button" accessibilityState={{expanded,disabled:busy}}
        disabled={busy} onPress={()=>setExpanded(!expanded)} style={state=>[s.more,pressed(state)]}>
        <Text style={s.action}>{expanded?'Show less activity':'View earlier activity'}</Text>
      </Pressable>}
    </>}
    {!entries.length?<View style={s.empty}>
      <View style={s.headphones}><MaterialIcons name="headphones" size={28} color={blue}/></View>
      <Text style={s.emptyTitle}>{review?'No listening history yet':'No activity yet'}</Text>
      <Text style={s.explanation}>Play a song to find it here again until you close Promises.</Text>
      <Quiet busy={busy} onPress={()=>onListen()}>Open player</Quiet>
    </View>:<Text style={s.explanation}>This list clears when you close Promises.</Text>}
    {offline&&<Quiet busy={busy} onPress={onToday}>Back to Today</Quiet>}
  </View>;
}

const label={fontFamily:sansFamily,fontSize:15,lineHeight:21,color:ink};
const note={...label,fontSize:14,lineHeight:20,color:soft};
const s=StyleSheet.create({
  flex:{flex:1},row:{flexDirection:'row',alignItems:'center'},pressed:{opacity:0.65},
  label,note,center:{textAlign:'center'},home:{marginHorizontal:2,marginTop:-8},
  back:{width:46,height:46,borderRadius:23,alignItems:'center',justifyContent:'center',backgroundColor:pale},
  name:{...label,fontFamily:'Newsreader',fontSize:24,lineHeight:32,marginTop:32,marginHorizontal:2},
  intro:{...label,color:soft,marginTop:9,marginHorizontal:2},
  links:{marginHorizontal:2,marginTop:23},
  destination:{flexDirection:'row',alignItems:'center',gap:12,minHeight:72,paddingVertical:14,borderBottomColor:rule,borderBottomWidth:1},
  subtitle:{marginTop:3},return:{marginTop:34},tight:{marginTop:22},
  action:{...label,fontSize:16,lineHeight:23,color:blue,textAlign:'center'},
  button:{backgroundColor:pale,justifyContent:'center',alignItems:'center',paddingVertical:13,paddingHorizontal:12,minHeight:54,borderRadius:27},
  inbox:{flexGrow:1,backgroundColor:'#F4F5FB',marginHorizontal:-20,marginTop:-14,marginBottom:-24,paddingHorizontal:22,paddingBottom:24},
  notice:{marginTop:20,gap:12,flexDirection:'row',alignItems:'center'},
  group:{...label,fontSize:16,lineHeight:23,marginTop:28,marginBottom:4},
  card:{minHeight:100,padding:16,backgroundColor:'white',borderRadius:21,marginTop:12,flexDirection:'row',alignItems:'center',gap:14},
  badge:{width:44,height:44,borderRadius:22,backgroundColor:'#DBF4EB',alignItems:'center',justifyContent:'center'},
  account:{backgroundColor:'#E9E9FF'},artist:{...label,color:'#4A5978',marginTop:5},
  date:{...note,fontSize:13,marginTop:6},more:{minHeight:48,justifyContent:'center',marginTop:15},
  headphones:{width:60,height:60,borderRadius:30,alignItems:'center',justifyContent:'center',backgroundColor:'#E8EBFF'},
  empty:{alignItems:'center',paddingHorizontal:10,marginTop:48},
  emptyTitle:{...label,fontSize:19,lineHeight:26,marginTop:16,textAlign:'center'},
  explanation:{...label,color:soft,textAlign:'center',marginTop:10,marginBottom:23,paddingHorizontal:12}
});
