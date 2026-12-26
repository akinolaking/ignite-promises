import {sansFamily} from './typography';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking, Modal, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path, Rect, SvgXml } from 'react-native-svg';
import Icon from './ScreenIcon';
import { toQR,nativeRelayTarget,relayMount } from '../modules/live/index.mjs';
import { randomUUID } from 'expo-crypto';
import { moods } from '../modules/recommendations/index.mjs';
import { stopRoomMusic } from './RoomMusic';
import { useDeviceVisible } from './DeviceGate';
import { playerArt,gatheringCoverId } from './playerArt.mjs';
import {Artwork,artworkEnabled} from './artworkAssets';
import { Landscape } from './Art';
import { sessionCode, sessionInvite, webRoom } from './release.mjs';
import { Action, blue, grey, ink, mist, styles, liveRoomV3, refinementV4, RoomTile, RoomSheet, RoomPerson, RoomCover, roomLayout } from './LiveControls';
import {GatheringPassagePicker,gatheringsV2} from './GatheringPassagePicker';
import { ConsoleDesk, Gatherings, newPass, scheduledStart } from './LiveConsole';

const themes = { peace:'Peace', hope:'Hope', comfort:'Comfort', strength:'Strength', gratitude:'Gratitude', guidance:'Guidance' };
const tea='#16695A';
function AudioLine({label,detail,press,icon='headphones',disabled=false}){
  const content=<>
    <Icon name="graphic-eq" color={tea} size={24}/>
    <View style={s.fill}>
      <Text style={styles.bold}>{label}</Text>
      {!!detail&&<Text style={[s.small,s.green]}>{detail}</Text>}
    </View>
    <Icon name={icon} color={tea} size={23}/>
  </>;
  return press?<Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
    accessibilityState={{disabled}} style={[s.audio,disabled&&s.dim]} onPress={press}>{content}</Pressable>:
    <View accessibilityLiveRegion="polite" style={s.audio}>{content}</View>;
}
// Mount only after an explicit tap. The Expo hook owns teardown and releases
// the native player on leave, role changes, revocation and room closure.
function Playing({url,stop,report,onInterrupted}) {
  const {useAudioPlayer,useAudioPlayerStatus}=require('expo-audio');
  const player=useAudioPlayer(url);
  const state=useAudioPlayerStatus(player);
  const [failed,setFailed]=useState(false);
  const [quiet,setQuiet]=useState(false);
  useEffect(()=>{
    try {stopRoomMusic();player.play();}
    catch {setFailed(true);}
  },[player]);
  const stats=useRef({start:Date.now(),since:Date.now(),mode:'idle',metrics:{delay:null,stalls:0,stalled:0,heard:0,loss:0,reconnects:0}});
  const latest=useRef(report);latest.current=report;
  const ended=failed||state.didJustFinish||state.playbackState==='error';
  useEffect(()=>{if(ended)onInterrupted?.();},[ended,onInterrupted]);
  useEffect(()=>{
    const s=stats.current,now=Date.now();
    if(s.mode!=='idle')s.metrics[s.mode]+=Math.max(0,now-s.since);
    s.since=now;
    const next=ended?'idle':state.playing?'heard':s.metrics.delay!==null&&state.isBuffering?'stalled':'idle';
    if(next==='heard'&&s.metrics.delay===null){
      s.metrics.delay=now-s.start;
      latest.current({...s.metrics});
    }
    if(s.mode!==next&&next==='stalled')s.metrics.stalls++;
    s.mode=next;
  },[ended,state.playing,state.isBuffering]);
  useEffect(()=>{
    const clock=setInterval(()=>{
      const s=stats.current;
      if(s.metrics.delay===null)return;
      const metrics={...s.metrics};
      if(s.mode!=='idle')metrics[s.mode]+=Math.max(0,Date.now()-s.since);
      latest.current(metrics);
    },30000);
    return ()=>clearInterval(clock);
  },[]);
  return <>
    <AudioLine label={ended?'Broadcast unavailable.':state.playing?'Listening to worship audio':'Connecting to the room…'}
      detail={ended?'You can try again.':quiet?'Volume lowered':'Live audio'} icon={ended?'volume-off':'headphones'}/>
    <View style={s.row}>
      {!ended&&<Pressable accessibilityRole="button" style={[s.fill,s.touch]} onPress={()=>{player.volume=quiet?1:.35;setQuiet(!quiet);}}>
        <Text style={s.link}>{quiet?'Restore volume':'Lower volume'}</Text>
      </Pressable>}
      <Pressable accessibilityRole="button" style={[s.fill,s.touch]} onPress={stop}>
        <Text style={s.link}>{ended?'Close player':'Stop listening'}</Text>
      </Pressable>
    </View>
  </>;
}

function DeviceAudio({playback,report,relayResume,relayTarget}){
  const [source,setSource]=useState(null),[waiting,setWaiting]=useState(null);
  const tries=useRef(0),used=useRef(new Set());
  const allow=relayResume===true&&process.env.EXPO_PUBLIC_PROMISES_VERCEL_RELAY_RESUME==='true'&&((relayTarget==='test'&&process.env.EXPO_PUBLIC_BUILD_CHANNEL==='testing')||(relayTarget==='production'&&process.env.EXPO_PUBLIC_BUILD_CHANNEL==='production'&&process.env.EXPO_PUBLIC_PROMISES_VERCEL_RELAY_PRODUCTION==='true'));
  useEffect(()=>{
    if(!allow||!waiting||!playback||used.current.has(playback)||AppState.currentState!=='active')return;
    if(tries.current>=3){setWaiting(null);return;}
    tries.current++;used.current.add(playback);setWaiting(null);setSource(playback);
  },[allow,waiting,playback]);
  useEffect(()=>{
    if(!waiting)return;
    const timeout=setTimeout(()=>setWaiting(null),30000);
    return ()=>clearTimeout(timeout);
  },[waiting]);
  useEffect(()=>{
    if(!allow)setWaiting(null);
    const sub=AppState.addEventListener('change',state=>{if(allow&&state!=='active'){setWaiting(null);setSource(null);}});
    return ()=>sub.remove();
  },[allow]);
  const interrupt=React.useCallback(()=>{
    if(allow&&tries.current<3&&source&&AppState.currentState==='active'){
      setWaiting(source);setSource(null);
    }
  },[allow,source]);
  return source?<Playing key={source} url={source} report={report} onInterrupted={interrupt} stop={()=>{setWaiting(null);setSource(null);}}/>:
    waiting?<><Text style={styles.note}>Reconnecting when the gathering supplies a fresh audio ticket…</Text>
      <Pressable accessibilityRole="button" style={s.touch} onPress={()=>setWaiting(null)}><Text style={s.link}>Stop listening</Text></Pressable></>:
    <AudioLine label="Listen to worship audio" detail="Starts on this phone" icon="play-arrow" press={()=>{if(allow&&AppState.currentState!=='active')return;tries.current=0;used.current=new Set([playback]);setWaiting(null);setSource(playback);}}/>;
}

function RoomQR({invite,size=188}){
  const code=React.useMemo(()=>{
    const cells=toQR(invite,0),size=Math.sqrt(cells.length);
    let d='';
    for(let i=0;i<cells.length;i++)if(cells[i])d+='M'+(4+i%size)+' '+(4+Math.floor(i/size))+'h1v1h-1z';
    return {d,n:size+8};
  },[invite]);
  return <View accessible accessibilityLabel="Scan this code to join" style={{alignItems:'center'}}>
    <Svg width={size} height={size} viewBox={'0 0 '+code.n+' '+code.n}>
      <Rect x="0" y="0" width={code.n} height={code.n} fill="#fff"/>
      <Path d={code.d} fill="#101D40"/>
    </Svg>
  </View>;
}

function Presentation({room,invite}){
  const [shown,setShown]=useState(false);
  const verse=room.passage??moods.find(m=>m.id===room.moodId);
  return <>
    <Action subtle label="Present Scripture and QR code" onPress={()=>setShown(true)}/>
    {shown&&<Modal visible onRequestClose={()=>setShown(false)} animationType="fade" presentationStyle="fullScreen">
      <SafeAreaView style={{flex:1,backgroundColor:'#0C1433'}}>
        <ScrollView contentContainerStyle={{flexGrow:1,padding:24,gap:18,justifyContent:'center'}}>
          <Text accessibilityRole="header" style={[styles.title,styles.white]}>{room.title}</Text>
          {verse&&<><Text selectable style={styles.quote}>{verse.verse}</Text><Text style={[styles.bold,styles.white]}>{verse.ref} · {verse.version||'WEB'}</Text>{!!verse.attribution&&(!liveRoomV3||verse.edition==='NKJV')&&<Text style={[styles.note,styles.white]}>{verse.attribution}</Text>}</>}
          {!!room.caption&&<Text style={[styles.bold,styles.white]}>{room.caption}</Text>}
          <RoomQR invite={invite} size={260}/>
          <Text style={[styles.code,{textAlign:'center'}]}>{room.code}</Text>
          <Action subtle label="Close presentation" onPress={()=>setShown(false)}/>
        </ScrollView>
      </SafeAreaView>
    </Modal>}
  </>;
}

function Responses({room}){
  const rows = Object.keys(themes).filter(k => room.counts[k] >= 3).sort((a,b)=>room.counts[b]-room.counts[a]);
  return <View style={styles.section}>
    <Text style={styles.bold}>{room.total === 1 ? '1 response' : room.total+' responses'}</Text>
    {rows.length ? rows.map(k => <View key={k} style={styles.row}>
      <Text style={styles.themeLabel}>{themes[k]}</Text>
      <View style={styles.track}><View style={[styles.fill,{width:(100*room.counts[k]/room.total)+'%'}]}/></View>
      <Text style={styles.bold}>{room.counts[k]}</Text>
    </View>) : <Text style={styles.note}>A theme appears when three people choose it.</Text>}
  </View>;
}

function Display({ room }) {
  const verse = room.passage??moods.find(m => m.id === room.moodId);
  return <>
    <Text accessibilityRole="header" style={styles.title}>{room.title}</Text>
    <Text style={styles.note}>{room.hostLabel?'Hosted by '+room.hostLabel+' · ':''}{room.restricted?'Host approval required':'Open by code'}</Text>
    {!!room.caption&&<Text accessibilityLiveRegion="polite" style={styles.bold}>{room.caption}</Text>}
    <View style={styles.hero}>
      <Landscape scene="night"/>
      <View style={styles.shade}/>
      <Text style={styles.kicker}>SESSION CODE</Text>
      <Text selectable accessibilityLabel={room.code.split('').join(' ')} style={styles.code} adjustsFontSizeToFit numberOfLines={1}>{room.code}</Text>
      {verse && <>
        <Text style={styles.quote}>{verse.verse}</Text>
        <Text style={[styles.bold,styles.white]}>{verse.ref} · {verse.version||'WEB'}</Text>{!!verse.attribution&&(!liveRoomV3||verse.edition==='NKJV')&&<Text style={[styles.note,styles.white]}>{verse.attribution}</Text>}
      </>}
    </View>
    <Responses room={room}/>
  </>;
}

function Sunset({small=false,room}) {
  return <View style={small?s.artSmall:s.art} accessible={false} importantForAccessibility="no-hide-descendants">
    <Artwork id={gatheringCoverId(room)} testID="gathering-invitation-cover" resizeMode="cover" style={{width:'100%',height:'100%'}} fallback={<SvgXml xml={playerArt.original} width="100%" height="100%"/>}/>
  </View>;
}

function RoomAction({icon,label,description=label,press,highlight,disabled}){
  return <Pressable accessibilityRole="button" accessibilityLabel={description} accessibilityState={{disabled}}
    style={[s.shortcut,disabled&&s.dim]} disabled={disabled} onPress={press}>
    <View style={[s.circle,highlight&&s.mint]}><Icon name={icon} color={highlight?tea:ink} size={23}/></View>
    <Text style={[s.small,s.center,highlight&&s.green]}>{label}</Text>
  </Pressable>;
}

// Keep the guest's mounted audio player and its admission lease under the
// reader. No journal entry, check-in or microphone is involved in reading.
function SharedVerse({room,verse,close}){
  const [praying,setPraying]=useState(false);
  const visible=useDeviceVisible();
  const back=()=>praying?setPraying(false):close();
  const [book,number]=verse.ref.split(':');
  return <Modal visible={visible} presentationStyle="fullScreen" onRequestClose={back}>
    <SafeAreaView style={s.reader}>
      <View style={s.row}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={back} style={s.circle}>
          <Icon name="arrow-back" size={21} color={blue}/>
        </Pressable>
        <Text accessibilityRole="header" style={[styles.bold,s.fill,s.center]}>{praying?'Prayer':'Scripture'}</Text>
        <View style={s.spacer}/>
      </View>
      <ScrollView contentContainerStyle={s.passage}>
        <Text accessibilityRole="header" style={s.heading}>{book}</Text>
        <Text style={s.link}>{verse.version||'World English Bible   ·   WEB'}</Text>
        {!!verse.attribution&&(!liveRoomV3||verse.edition==='NKJV')&&<Text style={styles.note}>{verse.attribution}</Text>}
        <View style={s.highlight}>
          <Text style={s.link}>{number}</Text>
          <Text selectable style={[s.quote,s.fill]}>{verse.verse}</Text>
        </View>
        {praying&&<Text selectable style={s.quote}>{verse.prayer}</Text>}
        {!!verse.prayer&&<Pressable accessibilityRole="button" style={s.touch} onPress={()=>setPraying(value=>!value)}>
          <Text style={s.link}>{praying?'Finish prayer':'Pray with this verse'}</Text>
        </Pressable>}
      </ScrollView>
      <Pressable accessibilityRole="button" accessibilityLabel="Return to the room" style={s.returnBar} onPress={close}>
        <Sunset small room={room}/>
        <View style={s.fill}>
          <Text style={[styles.bold,styles.white]}>{room.title}</Text>
          <Text style={[s.small,s.pale]}>Live  ·  Tap to return</Text>
        </View>
        <Icon name="keyboard-arrow-up" color="#DBE6FF" size={25}/>
      </Pressable>
    </SafeAreaView>
  </Modal>;
}

function Listening({room,base,quality,browser,openAudio,busy,leave,onCare,onCheck,onReport,memberOptions,compact=false}){
  const [reading,setReading]=useState(false);
  const visible=useDeviceVisible();
  const [output,setOutput]=useState(false),[more,setMore]=useState(false);
  const verse=room.passage??moods.find(m=>m.id===room.moodId);
  const playback=room.admitted&&relayMount(room.playback,room.code,'listen',nativeRelayTarget(base,process.env.EXPO_PUBLIC_BUILD_CHANNEL))?room.playback:null;
  const publicInvite=room.admitted&&!room.restricted&&sessionInvite(base,room.code);
  const host=room.hostLabel?.trim();
  const read=()=>setReading(true);
  async function share(){
    if(!publicInvite)return;
    try{await Share.share({message:publicInvite});}
    catch{Alert.alert('Couldn’t share the link.','You can share the room code instead.');}
  }
  if(compact&&!refinementV4)return <>
    <View style={s.row}><Text style={[roomLayout.label,s.fill]}>{room.scheduled?'Scheduled gathering':'Live gathering'}</Text>
      {!!publicInvite&&<Pressable accessibilityRole="button" accessibilityLabel="Share invite" style={s.touch} disabled={busy} onPress={share}><Icon name="ios-share" color={ink} size={23}/></Pressable>}
      <Pressable accessibilityRole="button" accessibilityLabel="Leave session" disabled={busy} onPress={leave} style={s.leave}><Text style={s.rose}>Leave</Text></Pressable>
    </View>
    <Text accessibilityRole="header" style={roomLayout.heading}>{room.title}</Text>
    <Text style={styles.note}>{room.restricted?'Private gathering':'Open by code'} · {room.code}</Text>
    <View style={roomLayout.stage}>
      <View style={roomLayout.people}>
        <RoomPerson name={host||'Host'} status="Host"/>
        <RoomPerson name="You" status="Listener · mic off" mic/>
      </View>
      {!!room.visitor&&<Text style={styles.note}>Guest {room.visitor.slice(0,6)}</Text>}
    </View>
    {playback?<DeviceAudio key={playback.split('?')[0]} playback={playback} report={quality} relayResume={room.relayResume} relayTarget={nativeRelayTarget(base,process.env.EXPO_PUBLIC_BUILD_CHANNEL)}/>:
      browser&&!room.playback?<AudioLine label="Listen in browser" detail="Room audio" disabled={busy} icon="north-east" press={openAudio}/>:
      <Text style={styles.note}>Audio not available yet.</Text>}
    {verse&&<RoomTile title="Scripture" detail={verse.ref+' · '+(verse.version||'WEB')} icon="BookOpen" onPress={read}/>}
    {!!room.caption&&<Text accessibilityLiveRegion="polite" style={styles.bold}>{room.caption}</Text>}
    <RoomTile title={onCare?'Give my life to Christ':'Check in'} icon="Heart" disabled={busy} onPress={onCare||onCheck}/>
    <RoomTile title="Room options" detail="Themes, co-host and reporting" icon="Ellipsis" disabled={busy} onPress={()=>setMore(true)}/>
    <RoomSheet shown={more&&visible} title="Room options" close={()=>setMore(false)}>
      {memberOptions?.(()=>setMore(false))}
      {(playback||browser)&&<RoomTile title="Audio output" detail="Choose a device in phone settings" icon="Headphones" onPress={()=>setOutput(v=>!v)}/>}
      {output&&<Text style={styles.note}>Choose headphones or Bluetooth in your phone’s audio settings.</Text>}
      {room.admitted&&<Action subtle label="Report session" disabled={busy} onPress={()=>{setMore(false);onReport()}}/>}
      {!!onCare&&<Action subtle label="Check in on my own" disabled={busy} onPress={()=>{setMore(false);onCheck()}}/>}
    </RoomSheet>
    {reading&&verse&&<SharedVerse key={verse.id} room={room} verse={verse} close={()=>setReading(false)}/>}
  </>;
  if(compact)return <>
    <View style={s.row}><Text style={[roomLayout.label,s.fill]}>{room.scheduled?'Scheduled gathering':'Live gathering'}</Text>
      {!!publicInvite&&<Pressable accessibilityRole="button" accessibilityLabel="Share invite" style={s.touch} disabled={busy} onPress={share}><Icon name="ios-share" color={ink} size={23}/></Pressable>}
      <Pressable accessibilityRole="button" accessibilityLabel="Leave session" disabled={busy} onPress={leave} style={s.leave}><Text style={s.rose}>Leave</Text></Pressable>
    </View>
    {artworkEnabled?<View style={s.row}>
      <RoomCover room={room}/>
      <View style={s.fill}>
        <Text accessibilityRole="header" style={roomLayout.heading}>{room.title}</Text>
        <Text style={styles.note}>{room.restricted?'Private gathering':'Open by code'} · {room.code}</Text>
      </View>
    </View>:<>
      <Text accessibilityRole="header" style={roomLayout.heading}>{room.title}</Text>
      <Text style={styles.note}>{room.restricted?'Private gathering':'Open by code'} · {room.code}</Text>
    </>}
    {verse&&<Pressable accessibilityRole="button" accessibilityLabel="Scripture" onPress={read} style={s.versePreview}>
      <Text style={[s.quote,{fontSize:17,lineHeight:25}]} numberOfLines={3}>{verse.verse}</Text>
      <View style={s.row}><Text style={[styles.note,s.fill]}>{verse.ref} · {verse.version||'WEB'}</Text><Icon name="chevron-right" color={blue} size={23}/></View>
      {!!verse.attribution&&(!liveRoomV3||verse.edition==='NKJV')&&<Text style={styles.note}>{verse.attribution}</Text>}
    </Pressable>}
    <View style={roomLayout.stage}>
      <View style={roomLayout.people}>
        <RoomPerson name={host||'Host'} status="Host"/>
        <RoomPerson name="You" status="Listener · mic off" mic/>
      </View>
    </View>
    {playback?<DeviceAudio key={playback.split('?')[0]} playback={playback} report={quality} relayResume={room.relayResume} relayTarget={nativeRelayTarget(base,process.env.EXPO_PUBLIC_BUILD_CHANNEL)}/>:
      browser&&!room.playback?<AudioLine label="Listen in browser" detail="Room audio" disabled={busy} icon="north-east" press={openAudio}/>:
      <Text style={styles.note}>Audio not available yet.</Text>}
    {!!room.caption&&<Text accessibilityLiveRegion="polite" style={styles.bold}>{room.caption}</Text>}
    <View style={s.quick}>
      {(playback||browser)&&<RoomAction icon="headphones" label="Output" description="Audio output" highlight press={()=>setOutput(true)}/>}
      <RoomAction icon="favorite-border" label={onCare?'Care':'Check in'} description={onCare?'Give my life to Christ':'Check in'} disabled={busy} press={onCare||onCheck}/>
      {room.admitted&&<RoomAction icon="outlined-flag" label="Report" description="Report session" disabled={busy} press={onReport}/>}
      <RoomAction icon="more-horizontal" label="More" description="Room options" disabled={busy} press={()=>setMore(true)}/>
    </View>
    <RoomSheet shown={output&&visible} title="Audio output" close={()=>setOutput(false)}>
      <Text style={styles.bold}>Your phone’s audio output</Text>
      <Text style={styles.note}>Choose headphones or Bluetooth in your phone’s audio settings. Your microphone stays off.</Text>
    </RoomSheet>
    <RoomSheet shown={more&&visible} title="Room options" close={()=>setMore(false)}>
      {memberOptions?.(()=>setMore(false))}
      {!!room.visitor&&<Text style={styles.note}>Guest {room.visitor.slice(0,6)}</Text>}
      {!!onCare&&<Action subtle label="Check in on my own" disabled={busy} onPress={()=>{setMore(false);onCheck()}}/>}
    </RoomSheet>
    {reading&&verse&&<SharedVerse key={verse.id} room={room} verse={verse} close={()=>setReading(false)}/>}
  </>;
  return <>
    <View style={s.row}>
      <View style={s.dot}/>
      <Text accessibilityRole="header" style={[styles.bold,s.fill]}>{room.scheduled?'Scheduled':'Live'}  ·  {room.title}</Text>
      {!!publicInvite&&<Pressable accessibilityRole="button" accessibilityLabel="Share invite"
        style={s.touch} onPress={share} disabled={busy}>
        <Icon name="ios-share" color={ink} size={23}/>
      </Pressable>}
      <Pressable accessibilityRole="button" accessibilityLabel="Leave session" onPress={leave}
        disabled={busy} accessibilityState={{disabled:busy}} style={[s.leave,busy&&s.dim]}>
        <Text style={s.rose}>Leave</Text>
      </Pressable>
    </View>
    {verse&&<Pressable accessibilityRole="button" accessibilityLabel={'Open '+verse.ref} onPress={read} style={s.verse}>
      <Text style={s.quote}>{verse.verse}</Text>
      <Text style={styles.note}>{verse.ref} · {verse.version||'WEB'}</Text>{!!verse.attribution&&(!liveRoomV3||verse.edition==='NKJV')&&<Text style={styles.note}>{verse.attribution}</Text>}
    </Pressable>}
    {!!room.caption&&<Text accessibilityLiveRegion="polite" style={styles.bold}>{room.caption}</Text>}
    {playback?<DeviceAudio key={playback.split('?')[0]} playback={playback} report={quality} relayResume={room.relayResume} relayTarget={nativeRelayTarget(base,process.env.EXPO_PUBLIC_BUILD_CHANNEL)}/>:
      browser&&!room.playback?<AudioLine label="Listen in browser" detail="Open room audio on the web"
        disabled={busy} icon="north-east" press={openAudio}/>:null}
    {(playback||browser)&&output&&<Text accessibilityLiveRegion="polite" style={styles.note}>
      Choose your headphones or Bluetooth device in your phone’s audio settings. Check the volume before listening.
    </Text>}
    <View style={s.identity}>
      <View style={s.avatar} accessible={false}>{host?<Text style={s.heading}>{Array.from(host)[0].toUpperCase()}</Text>:
        <Icon name="person-outline" color={tea} size={28}/>}</View>
      <View style={s.fill}>
        <Text style={styles.bold}>{host?'Hosted by '+host:'Host'}</Text>
        <Text style={s.small}>{room.restricted?'Host approval required':'Open by code'}</Text>
      </View>
      <Text selectable accessibilityLabel={'Session code '+room.code.split('').join(' ')} style={s.code}>{room.code}</Text>
    </View>
    <View style={s.quick}>
      {(playback||browser&&!room.playback)&&<RoomAction icon="headphones" label="Output" highlight
        press={()=>setOutput(value=>!value)}/>}
      {verse&&<RoomAction icon="menu-book" label="Read" press={read}/>}
      {onCare?<RoomAction icon="favorite-border" label="Care" description="Give my life to Christ" disabled={busy} press={onCare}/>:
        <RoomAction icon="favorite-border" label="Check in" description="Check in on my own" disabled={busy} press={onCheck}/>}
      {room.admitted&&<RoomAction icon="outlined-flag" label="Report" description="Report session" disabled={busy} press={onReport}/>}
    </View>
    <Responses room={room}/>
    {reading&&verse&&<SharedVerse key={verse.id} room={room} verse={verse} close={()=>setReading(false)}/>}
  </>;
}

// Room state lives in Screen so the person can check in and then return.
// No journal history, actual check-in or recording is available here.
export function Live({ backRef, account, session, setSession, identifiers, onBusy, onCheck, onExit, exitLabel='Back to Today', initialCode, initialConsole=false, audioSource=null, miniPlayer, onCare }) {
  const visible=useDeviceVisible();
  const [creating,setCreating] = useState(!!(audioSource&&initialConsole&&account.userId&&!session?.room));
  const [studio,setStudio]=useState(initialConsole?'gatherings':null);
  const [cohost,setCohost]=useState(false);
  const [deniedOwner,denyOwner]=useState(null);
  const [scheduled,setScheduled]=useState(false);
  const [day,setDay]=useState(''),[time,setTime]=useState('');
  const studioBack=useRef(null);
  const [code,setCode] = useState(initialCode || '');
  const [title,setTitle] = useState('');
  const [restricted,setRestricted]=useState(false);
  const [hostLabel,setHostLabel]=useState('');
  const [named,showName]=useState(false),[setupOptions,setSetupOptions]=useState(false);
  const [pass,setPass]=useState('');
  const [qr,showQR]=useState(false);
  const [moodId,setMoodId] = useState(null);
  const [selection,setSelection] = useState(session?.shared || null);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const {room,host,shared} = session || {};
  const browser = !room?.ended && webRoom(account.base, room?.code);
  const invite = host && !room?.ended && sessionInvite(account.base, room?.code);
  const launch = url => Linking.openURL(url).catch(()=>Alert.alert('Couldn’t open your browser. Please try again.'));
  const post = useRef(null), poll = useRef(null), alive = useRef(true);
  const {api} = account;
  const deskBusy=React.useCallback(value=>{setBusy(value);onBusy(value);},[onBusy]);
  function visitor(key) {
    const guests=identifiers.current.guests;
    if (!guests.has(key)) guests.set(key,{token:randomUUID(),theme:null});
    return guests.get(key);
  }
  async function depart(){
    if(host || !room?.admissionRequired || room.ended)return;
    try { await api('/api/live','POST',{action:'depart',code:room.code,token:visitor(room.code).token}); }
    catch { /* A missed departure is released by the server lease. */ }
  }
  async function openAudio(confirmed=false){
    if(room?.restricted&&confirmed!==true){
      Alert.alert('Switch to your browser?','This releases your place in the app. You’ll need the current pass and host approval to join again.',[
        {text:'Stay',style:'cancel'},{text:'Continue',onPress:()=>openAudio(true)}
      ]);return;
    }
    if(!room?.admissionRequired)return launch(browser);
    const key=room.code;
    setBusy(true);
    poll.current?.abort();
    await depart();
    if(!alive.current)return;
    setCode(key);
    setSession(null);
    setBusy(false);
    await launch(browser);
  }
  async function report(reason){
    if (!room?.admitted || host || busy)return;
    setBusy(true);
    try {
      await api('/api/live','POST',{action:'report',code:room.code,token:visitor(room.code).token,reason});
      if(alive.current)setMessage('Sent to the Promises team for review.');
    } catch {
      if(alive.current)setMessage('Couldn’t send this report. Try again.');
    } finally {if(alive.current)setBusy(false);}
  }

  useEffect(()=>{
    alive.current = true;
    return ()=>{
      alive.current = false;
      post.current?.abort();
      poll.current?.abort();
    };
  },[]);

  useEffect(()=>{
    if (!room || room.ended || room.needsPass) return;
    const checkCode = room.code;
    let timer,closed = false;
    function schedule() {
      if (closed || (AppState.currentState && AppState.currentState!=='active')) return;
      timer = setTimeout(refresh, 9000);
    }
    async function refresh() {
      if (closed) return;
      if (post.current || poll.current) return schedule();
      const task = poll.current = new AbortController();
      try {
        const updated = room.admissionRequired ? await api('/api/live','POST',
          host?{action:'resume',code:checkCode}:{action:'join',code:checkCode,token:visitor(checkCode).token},task.signal)
          : await api('/api/live?code='+checkCode,'GET',undefined,task.signal);
        if (!closed && !task.signal.aborted && updated?.code===checkCode) {
          setSession(prev=>prev?.room.code===checkCode ? {...prev,room:updated} : prev);
          setMessage(old=>old==='Reconnecting…' ? '' : old);
        }
      } catch (err) {
        if (!closed && !task.signal.aborted) {
          if (err.status===403) {
            setSession(null);
            setMessage('You no longer have access to this session.');
          } else if ([404,410].includes(err.status)) {
            setSession(prev=>prev && {...prev,room:{...prev.room,ended:true}});
          } else setMessage('Reconnecting…');
        }
      } finally {
        if (poll.current===task) {
          poll.current=null;
          schedule();
        }
      }
    }
    const listener=AppState.addEventListener('change',state=>{
      clearTimeout(timer);
      if (state==='active') refresh();
      else {poll.current?.abort();poll.current=null;}
    });
    schedule();
    return ()=>{
      closed=true;
      listener.remove();
      clearTimeout(timer);
      poll.current?.abort();
      poll.current=null;
    };
  }, [room?.code,room?.ended,room?.needsPass,room?.admissionRequired,api,setSession,host]);

  async function send(action,selectedCode) {
    if (!alive.current || post.current) return;
    const controller=post.current=new AbortController();
    poll.current?.abort();
    setBusy(true);onBusy(true);setMessage('');
    const nextCode=selectedCode || (creating?null:room?.code) || code;
    try {
      let body,token;
      const ids=identifiers.current;
      if (action==='create') {
        const startsAt=scheduled?scheduledStart(day,time):null;
        if(scheduled&&!startsAt){setMessage('Choose a valid local date and time within the next 90 days.');return;}
        const signature=JSON.stringify([title.trim(),moodId,restricted,hostLabel.trim(),startsAt]);
        if (ids.pending?.signature!==signature) ids.pending = { signature, requestId:randomUUID(),pass:restricted?newPass():null };
        body={action,title:title.trim(),moodId,requestId:ids.pending.requestId,...(restricted?{pass:ids.pending.pass}:{}),
          ...(hostLabel.trim()?{hostLabel:hostLabel.trim()}:{}),...(startsAt&&{startsAt})};
      }else if(action==='requestAccess'){
        body={action:'join',code:nextCode,token:visitor(nextCode).token,pass:pass.trim()};
      } else if (action==='share' || action==='withdraw') {
        // Reuse one token across retries, changes and rejoining in this app session.
        token=visitor(nextCode);
        body={action:'share',code:nextCode,token:token.token,theme:action==='withdraw'?null:selection};
      } else if (action!=='join') body={action,code:nextCode};
      let next=await api(body?'/api/live':'/api/live?code='+nextCode,body?'POST':'GET',body,controller.signal);
      if (action==='join' && next?.code===nextCode && next.admissionRequired && !next.ended && !controller.signal.aborted) {
        next=await api('/api/live','POST',{action:'join',code:nextCode,token:visitor(nextCode).token},controller.signal);
      }
      if (controller.signal.aborted) return;
      if (!next || !/^[A-Z0-9]{6}$/.test(next.code) || (action!=='create' && next.code!==nextCode) ||
          !Number.isFinite(next.total) || !next.counts) throw new Error('Invalid session');
      if(action==='create'){
        if(ids.pending?.pass)ids.access={code:next.code,pass:ids.pending.pass};
        ids.pending=null;
        resetCreate();
      }
      if(action==='requestAccess'&&next.needsPass)setMessage('Check the pass or ask the host for a new one.');
      if(!next.needsPass)setPass('');
      if (token) token.theme=body.theme;
      const newShared=ids.guests.get(next.code)?.theme || null;
      setSelection(newShared);
      if((action==='create'||action==='resume')&&room?.code&&room.code!==next.code)void depart();
      setSession({room:next,host:action==='create'||action==='resume'||!!host&&room?.code===next.code,shared:newShared});
      if(studio==='gatherings'&&(action==='create'||action==='resume')){
        studioBack.current='gatherings';setStudio('room');
      }
      if (next.ended) ids.guests.delete(next.code);
    } catch (err) {
      if (!controller.signal.aborted) {
        if(action!=='create'&&room?.code===nextCode&&[404,410].includes(err.status)){
          setSession(current=>current?.room.code===nextCode?{...current,room:{...current.room,ended:true}}:current);
        }
        else setMessage(({
          400:'Check your details and try again.',
          401:'Sign in again to continue.',
          403:action==='join'?'You don’t have access to this session.':'Only the host can manage this session.',
          404:'We couldn’t find that session. Check the code.',
          409:'The session changed. Try again with the latest code.',
          410:'This session has ended.',
          429:'Please wait a moment and try again.',
        })[err.status] || 'Couldn’t reach Ignite Live. Please try again.');
      }
    } finally {
      if (!controller.signal.aborted) {
        post.current=null;setBusy(false);onBusy(false);
      }
    }
  }

  function closeStudio(){showQR(false);setMessage('');setStudio(studioBack.current);}
  function resetCreate(){
    setCreating(false);setTitle('');setMoodId(null);setRestricted(false);
    showName(false);setHostLabel('');setScheduled(false);setDay('');setTime('');setSetupOptions(false);
  }
  function minimiseCreate(){setCreating(false);setMessage('');}
  const leaveHostView=()=>Alert.alert('Leave host view?','The gathering stays open. Audio from this phone stops.',[
    {text:'Stay',style:'cancel'},{text:'Leave',style:'destructive',onPress:()=>studio==='room'&&studioBack.current==='gatherings'?closeStudio():onExit()}]);
  const leave=()=>{
    setPass('');showQR(false);setCohost(false);void depart();setSession(null);
    if(studio==='room'&&studioBack.current==='gatherings')closeStudio();
    else onExit();
  };
  useEffect(()=>{
    if(!backRef)return;
    backRef.current=()=>{
      if(busy)return;
      if(creating){minimiseCreate();return;}
      if(liveRoomV3&&host&&room&&!room.ended&&studio!=='gatherings'){leaveHostView();return;}
      if(studio==='room'&&!room?.ended){closeStudio();return;}
      if(studio==='gatherings'){onExit();return;}
      if(cohost){setCohost(false);return;}
      if(!room||host&&!room.ended){onExit();return;}
      if(room.ended){leave();return;}
      Alert.alert(room.admitted?'Leave this session?':room.admissionRequired?'Leave the queue?':'Leave this session?',
        room.restricted?'You’ll need a pass and host approval to rejoin.':room.admissionRequired?'You’ll lose your place. Use the same code to rejoin.':'You can rejoin using the same code.',[
          {text:'Stay',style:'cancel'},{text:'Leave',style:'destructive',onPress:leave}
        ]);
    };
    return ()=>{backRef.current=null;};
  });
  const error=message?<Text accessibilityLiveRegion="polite" style={styles.note}>{message}</Text>:null;
  if (!account.connected) return <>
    <Text style={s.heading}>Join a gathering</Text>
    <Text style={styles.note}>{account.offline?'Return online to join or host a live session.':'Live gatherings are unavailable right now. Please try again later.'}</Text>
    <Action label="Check in" onPress={onCheck}/>
  </>;
  if(studio==='gatherings'&&!creating)return <>
    {error}
    <Gatherings account={account} busy={busy} exitLabel={exitLabel} back={onExit}
      create={()=>{setCreating(true);setMessage('');}} resume={roomCode=>send('resume',roomCode)}/>
  </>;
  if (room?.ended&&!creating) return <>
    {refinementV4&&artworkEnabled&&<RoomCover room={room} wide testID="gathering-ended-cover"/>}
    <Text accessibilityRole="header" style={styles.title}>This session has ended.</Text>
    <Action label="Check in" onPress={()=>{setSession(null);onCheck();}}/>
    <Action label="Done" subtle onPress={leave}/>
  </>;
  if(!creating&&room&&!host&&room.needsPass)return <>
    <Text style={styles.title}>Private gathering</Text>
    <Text style={styles.note}>Ask the host for the 12-character pass.</Text>
    <TextInput style={styles.input} value={pass} secureTextEntry autoCorrect={false} autoCapitalize="none" maxLength={12}
      accessibilityLabel="Access pass" onChangeText={setPass}/>
    {error}
    <Action label="Request entry" disabled={busy||!/^[a-f0-9]{12}$/i.test(pass)} onPress={()=>send('requestAccess')}/>
    <Action label="Leave waiting room" subtle disabled={busy} onPress={leave}/>
  </>;
  if (!creating && room && !host && room.admissionRequired && !room.admitted) return <>
    {refinementV4&&artworkEnabled&&<RoomCover room={{waiting:true}} wide testID="gathering-waiting-cover"/>}
    <Text accessibilityRole="header" style={styles.title}>{room.title}</Text>
    <Text accessibilityLiveRegion="polite" style={styles.bold}>
      {room.pendingApproval?'Waiting for the host · guest '+room.visitor.slice(0,6):room.scheduled?'Starting '+new Date(room.startsAt).toLocaleString():room.locked?'Admissions paused':'You’re number '+room.position+' in the queue'}
    </Text>
    <Text style={styles.note}>You’ll join when a place opens.</Text>
    {error}
    <Action label="Leave waiting room" subtle disabled={busy} onPress={leave}/>
  </>;
  const shareInvite=async()=>{if(!invite)return;try{await Share.share({message:invite});}catch{Alert.alert('Couldn’t share the link.','Share the session code instead.')}};
  const endRoom=()=>Alert.alert('End session?','Everyone will leave this session.',[
    {text:'Cancel',style:'cancel'},{text:'End session',style:'destructive',onPress:()=>send('end')}
  ]);
  const reviewReport=(reason,label)=>Alert.alert('Review report',label+' · '+room.title+'\n\nThe Promises team receives the room reference, time and reason. Your private prayers and Journey are not included.',[
    {text:'Cancel',style:'cancel'},{text:'Send report',onPress:()=>report(reason)}
  ],{cancelable:true});
  const reportRoom=()=>Alert.alert('Report session','Choose a reason.',[
    {text:'Inappropriate content',onPress:()=>refinementV4?reviewReport('content','Inappropriate content'):report('content')},{text:'Safety concern',onPress:()=>refinementV4?reviewReport('safety','Safety concern'):report('safety')},{text:'Audio problem',onPress:()=>refinementV4?reviewReport('sound','Audio problem'):report('sound')}
  ],{cancelable:true});
  const themeOptions=close=> <>
    <Text style={styles.bold}>Choose a theme to share</Text>
    <View style={styles.grid}>{Object.entries(themes).map(([key,label])=>
      <Pressable accessibilityRole="radio" accessibilityState={{checked:selection===key}} key={key} onPress={()=>setSelection(key)} disabled={busy}
        style={[styles.cell,selection===key&&styles.chosen]}><Text style={styles.bold}>{label}</Text></Pressable>)}</View>
    <Action label={shared?(shared===selection?'Shared':'Update theme'):'Share theme'} disabled={busy||!selection||shared===selection} onPress={()=>send('share')}/>
    {shared&&<Action label="Withdraw my theme" subtle disabled={busy} onPress={()=>send('withdraw')}/>}
    <Responses room={room}/>
    {room.admitted&&!account.userId&&account.configured&&<Action label="Sign in as a co-host" subtle disabled={busy} onPress={()=>{close();account.signIn(room.code)}}/>}
    {room.admitted&&account.userId&&!cohost&&<Action label="Co-host access" subtle disabled={busy} onPress={()=>{close();setCohost(true)}}/>}
  </>;
  if(liveRoomV3&&room&&!creating)return host?<>
    <View style={s.row}><Text style={[roomLayout.label,s.fill]}>{room.scheduled?'Scheduled gathering':'Live gathering'}</Text>
      {invite&&<Pressable accessibilityRole="button" accessibilityLabel="Share invite" onPress={shareInvite} style={s.touch} disabled={busy}><Icon name="ios-share" size={23} color={ink}/></Pressable>}
    </View>
    {refinementV4&&artworkEnabled?<View style={s.row}>
      <RoomCover room={room}/>
      <View style={s.fill}>
        <Text accessibilityRole="header" style={roomLayout.heading}>{room.title}</Text>
        <Text style={styles.note}>{room.restricted?'Private gathering':'Open by code'} · {room.code}</Text>
      </View>
    </View>:<>
    <Text accessibilityRole="header" style={roomLayout.heading}>{room.title}</Text>
    <Text style={styles.note}>{room.restricted?'Private gathering':'Open by code'} · {room.code}</Text>
    </>}
    {room.scheduled&&<Text style={styles.note}>Scheduled for {new Date(room.startsAt).toLocaleString()}</Text>}
    {!!room.caption&&<Text accessibilityLiveRegion="polite" style={styles.bold}>{room.caption}</Text>}
    {error}
    <ConsoleDesk key={room.code} compact host account={account} room={room} keys={identifiers} setSession={setSession} onBusy={deskBusy}
      onOwnerAccess={allowed=>denyOwner(allowed?null:room.code)} close={leaveHostView}
      inviteOptions={<>{invite&&<Action label={qr?'Hide QR code':'Show QR code'} subtle onPress={()=>showQR(!qr)}/>}
      {invite&&qr&&<RoomQR invite={invite}/>}
      {gatheringsV2&&invite&&<Presentation room={room} invite={invite}/>}<Responses room={room}/></>}/>
    {deniedOwner!==room.code&&<Pressable accessibilityRole="button" accessibilityLabel="End session" disabled={busy} onPress={endRoom} style={[roomLayout.danger,busy&&s.dim]}><Text style={roomLayout.dangerText}>End session</Text></Pressable>}
    <Action subtle label={exitLabel} disabled={busy} onPress={leaveHostView}/>
  </>:<>
    <Listening compact room={room} base={account.base} busy={busy} leave={leave}
      quality={metrics=>api('/api/live','POST',{action:'quality',code:room.code,token:visitor(room.code).token,metrics}).catch(()=>{})}
      browser={browser} openAudio={openAudio} onCare={onCare} onCheck={onCheck} onReport={reportRoom} memberOptions={themeOptions}/>
    {error}
    {cohost&&room.admitted&&account.userId&&<ConsoleDesk compact key={room.code} account={account} room={room}
      seat={visitor(room.code).token} keys={identifiers} setSession={setSession} onBusy={deskBusy} close={()=>setCohost(false)}
      presentation={gatheringsV2&&sessionInvite(account.base,room.code)?<Presentation room={room} invite={sessionInvite(account.base,room.code)}/>:null}/>}
  </>;

  if (room&&!creating) return <>
    {host?<Display room={room}/>:<Listening room={room} base={account.base} busy={busy} leave={leave}
      quality={metrics=>api('/api/live','POST',{action:'quality',code:room.code,token:visitor(room.code).token,metrics}).catch(()=>{})}
      browser={browser} openAudio={openAudio} onCare={onCare} onCheck={onCheck}
      onReport={()=>Alert.alert('Report session','Choose a reason.',[
        {text:'Inappropriate content',onPress:()=>report('content')},
        {text:'Safety concern',onPress:()=>report('safety')},
        {text:'Audio problem',onPress:()=>report('sound')}
      ],{cancelable:true})}/>}
    {room.scheduled && <Text style={styles.note}>Scheduled for {new Date(room.startsAt).toLocaleString()}</Text>}
    {room.visitor && <Text style={styles.note}>Guest {room.visitor.slice(0,6)}</Text>}
    {error}
    {host ? <>
      {studio==='room'?<ConsoleDesk key={room.code} host account={account} room={room} keys={identifiers} setSession={setSession} onBusy={deskBusy} onOwnerAccess={allowed=>denyOwner(allowed?null:room.code)} close={closeStudio}/>:<Action label="Manage gathering" subtle disabled={busy} onPress={()=>{studioBack.current=null;setStudio('room');}}/>}
      {invite&&<Action label={qr?'Hide QR code':'Show QR code'} subtle onPress={()=>showQR(!qr)}/>}
      {invite&&qr&&<RoomQR invite={invite}/>}
      {gatheringsV2&&invite&&<Presentation room={room} invite={invite}/>}
      {invite && <Action label="Share invite"  disabled={busy} onPress={async ()=>{
        try { await Share.share({message:invite}); }
        catch { Alert.alert('Couldn’t share the link.', 'Share the session code instead.'); }
      }}/>}
      {deniedOwner!==room.code&&<Action label="End session" disabled={busy} onPress={()=>Alert.alert('End session?','Everyone will leave this session.',[
        {text:'Cancel',style:'cancel'},{text:'End session',style:'destructive',onPress:()=>send('end')}
      ])}/>}
      <Action subtle label={exitLabel} disabled={busy} onPress={onExit}/>
    </> : <>
      {room.admitted&&!account.userId&&account.configured&&<Action label="Sign in as a co-host" subtle disabled={busy} onPress={()=>account.signIn(room.code)}/>}
      {room.admitted&&account.userId&&(cohost?<ConsoleDesk key={room.code} account={account} room={room}
        seat={visitor(room.code).token} keys={identifiers} setSession={setSession} onBusy={deskBusy} close={()=>setCohost(false)}
        presentation={gatheringsV2&&sessionInvite(account.base,room.code)?<Presentation room={room} invite={sessionInvite(account.base,room.code)}/>:null}/>:<Action label="Co-host access" subtle disabled={busy} onPress={()=>setCohost(true)}/>)}
      <Text style={styles.bold}>Choose a theme to share</Text>
      <View style={styles.grid}>{Object.entries(themes).map(([key,label])=>
        <Pressable accessibilityRole="radio" accessibilityState={{checked:selection===key}}
          key={key} onPress={()=>setSelection(key)} disabled={busy}
          style={[styles.cell,selection===key && styles.chosen]}>
          <Text style={[styles.bold,selection===key && {color:blue}]}>{label}</Text>
        </Pressable>
      )}</View>
      <Action label={shared?(shared===selection?'Shared':'Update theme'):'Share theme'}
        disabled={busy || !selection || shared===selection} onPress={()=>send('share')}/>
      {shared && <Action label="Withdraw my theme" subtle disabled={busy} onPress={()=>send('withdraw')}/>}
      {!!onCare&&<Action label="Check in on my own" subtle disabled={busy} onPress={onCheck}/>}
    </>}
  </>;

  if(liveRoomV3&&creating)return <>
    <Text accessibilityRole="header" style={roomLayout.heading}>Start a gathering</Text>
    <Text style={styles.bold}>Gathering name</Text>
    <TextInput value={title} accessibilityLabel="Session name" maxLength={80} editable={!busy} style={styles.input}
      placeholder="Evening prayer" placeholderTextColor={grey} onChangeText={setTitle}/>
    <Text style={styles.bold}>Who can join?</Text>
    <View style={roomLayout.audience} accessibilityRole="radiogroup">
      {[[false,'Open by code','Anyone with your code'],[true,'Private','Pass and host approval']].map(([value,label,detail])=>
        <Pressable key={label} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{checked:restricted===value,disabled:busy}}
          disabled={busy} onPress={()=>setRestricted(value)} style={[roomLayout.audienceChoice,restricted===value&&roomLayout.audienceSelected]}>
          <Text style={styles.bold}>{label}</Text><Text style={styles.note}>{detail}</Text>
        </Pressable>)}
    </View>
    <Text style={styles.bold}>Scripture · optional</Text>
    {gatheringsV2?<GatheringPassagePicker selected={moodId} onSelect={setMoodId} disabled={busy} userId={account.userId} preferred={account.profile?.scriptureEdition||account.profile?.translation}/>:
      <View style={styles.grid}>{moods.slice(0,6).map(m=><Pressable accessibilityRole="button" key={m.id} disabled={busy} accessibilityState={{selected:moodId===m.id}} style={[styles.cell,moodId===m.id&&styles.chosen]} onPress={()=>setMoodId(moodId===m.id?null:m.id)}><Text style={styles.bold}>{m.ref}</Text></Pressable>)}</View>}
    <RoomTile title="More setup options" detail={scheduled?'Scheduled for later':named?'Host name added':'Host name and scheduling'} icon="Settings" disabled={busy} onPress={()=>setSetupOptions(true)}/>
    <RoomSheet shown={setupOptions&&visible} title="Setup options" close={()=>setSetupOptions(false)}>
      <Action label={named?'Remove host name':'Add host display name'} subtle disabled={busy} onPress={()=>{setHostLabel('');showName(!named)}}/>
      {named&&<TextInput value={hostLabel} accessibilityLabel="Host display name" maxLength={48} editable={!busy} style={styles.input} placeholder="Host display name" placeholderTextColor={grey} onChangeText={setHostLabel}/>}
      <Pressable accessibilityRole="checkbox" accessibilityState={{checked:scheduled}} disabled={busy} style={[styles.action,styles.subtle]} onPress={()=>setScheduled(!scheduled)}><Text style={styles.bold}>{scheduled?'✓ ':''}Schedule for later</Text></Pressable>
      {scheduled&&<><TextInput value={day} onChangeText={setDay} accessibilityLabel="Start date, year month day" placeholder="YYYY-MM-DD" placeholderTextColor={grey} style={styles.input} editable={!busy} maxLength={10}/>
      <TextInput value={time} onChangeText={setTime} accessibilityLabel="Local start time, hours and minutes" placeholder="HH:MM" placeholderTextColor={grey} style={styles.input} editable={!busy} maxLength={5}/></>}
      <Action label="Done" onPress={()=>setSetupOptions(false)}/>
    </RoomSheet>
    {error}
    <Action label={scheduled?'Schedule session':'Go live'} disabled={busy||!title.trim()} onPress={()=>send('create')}/>
    <Text style={[styles.note,s.center]}>{scheduled?'Audio stays off until you start it.':'Your microphone stays off until you enable it.'}</Text>
    <Action label={studio==='gatherings'?'Back to gatherings':'Join instead'} subtle disabled={busy} onPress={minimiseCreate}/>
  </>;
  const valid=code.length===6;
  return <>
    <Text accessibilityRole="header" style={creating?styles.title:s.heading}>{creating?'Host a session':'Join a gathering'}</Text>
    {creating ? <>
      {!!audioSource&&<Text style={styles.note}>{audioSource==='music'?'Your instrumental stays private until you choose Share music in the room.':audioSource==='mic'?'Your microphone stays off until you turn it on.':'Connect your encoder after creating the room.'}</Text>}
      <Text style={styles.bold}>Session name</Text>
      <TextInput value={title} accessibilityLabel="Session name" maxLength={80} editable={!busy} style={styles.input}
        placeholder="Sunday service" placeholderTextColor={grey} onChangeText={setTitle}/>
      <Action label={named?'Remove host name':'Add host display name'} subtle onPress={()=>{setHostLabel('');showName(!named);}}/>
      {named&&<TextInput value={hostLabel} accessibilityLabel="Host display name" maxLength={48} editable={!busy}
        style={styles.input} placeholder="Host display name · optional" placeholderTextColor={grey} onChangeText={setHostLabel}/>}
      <Pressable accessibilityRole="checkbox" accessibilityState={{checked:restricted}} style={[styles.action,styles.subtle]}
        onPress={()=>setRestricted(!restricted)}><Text style={styles.bold}>{restricted?'✓ ':''}Require pass and approval</Text></Pressable>
      <Pressable accessibilityRole="checkbox" accessibilityState={{checked:scheduled}} disabled={busy}
        style={[styles.action,styles.subtle]} onPress={()=>setScheduled(!scheduled)}><Text style={styles.bold}>{scheduled?'✓ ':''}Schedule for later</Text></Pressable>
      {scheduled&&<>
        <TextInput value={day} onChangeText={setDay} accessibilityLabel="Start date, year month day" placeholder="YYYY-MM-DD"
          placeholderTextColor={grey} style={styles.input} editable={!busy} maxLength={10}/>
        <TextInput value={time} onChangeText={setTime} accessibilityLabel="Local start time, hours and minutes" placeholder="HH:MM"
          placeholderTextColor={grey} style={styles.input} editable={!busy} maxLength={5}/>
      </>}
      <Text style={styles.bold}>Shared verse · optional</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.carousel}>
        {moods.map(m=><Pressable accessibilityRole="button" key={m.id} disabled={busy}
          accessibilityState={{selected:moodId===m.id}} style={[styles.card,moodId===m.id&&styles.chosen]}
          onPress={()=>setMoodId(moodId===m.id?null:m.id)}>
          <Text style={styles.bold}>{m.ref}</Text><Text style={styles.note}>{m.verse}</Text>
        </Pressable>)}
      </ScrollView>
      <GatheringPassagePicker selected={moodId} onSelect={setMoodId} disabled={busy} userId={account.userId} preferred={account.profile?.scriptureEdition||account.profile?.translation}/>
      {error}
      <Action label={scheduled?'Schedule session':'Start session'} disabled={busy || !title.trim()} onPress={()=>send('create')}/>
      <Action label={studio==='gatherings'?'Back to gatherings':'Join instead'} subtle disabled={busy} onPress={minimiseCreate}/>
    </> : <>
      <View style={s.inputBar}>
        <Icon name="keyboard" size={22} color={blue}/>
        <TextInput accessibilityLabel="Session code" autoCapitalize="characters" keyboardType="default"
          spellCheck={false} autoCorrect={false} value={code} placeholder="Enter a code or paste a link" placeholderTextColor={grey}
          style={[s.input,!!code&&s.typed]} editable={!busy} onChangeText={text=>setCode(sessionCode(text,account.production))}
          returnKeyType="go" onSubmitEditing={()=>{if(valid)send('join');}}/>
      </View>
      {error}
      <View style={s.invitation}>
        <Sunset/>
        {valid?<View style={s.row}>
          <Icon name="vpn-key" size={22} color={blue}/>
          <Text style={[styles.note,s.fill]}>Your microphone stays off. If the gathering is private, you’ll need a pass.</Text>
        </View>:<View style={s.row}>
          <Icon name="qr-code-scanner" size={26} color={blue}/>
          <View style={s.fill}>
            <Text style={styles.bold}>Have a QR code?</Text>
            <Text style={styles.note}>Scan it with your phone’s camera and open the invitation in Promises.</Text>
          </View>
        </View>}
      </View>
      <Action label="Join session" disabled={busy || !valid} onPress={()=>send('join')}/>
      {account.userId ? <>
        <Pressable accessibilityRole="button" disabled={busy} accessibilityState={{disabled:busy}}
          onPress={()=>valid?send('resume'):setStudio('gatherings')} style={s.manage}>
          <Icon name="graphic-eq" size={24} color={blue}/>
          <View style={s.fill}>
            <Text style={styles.bold}>{valid?'Resume as host':'My gatherings'}</Text>
            <Text style={styles.note}>{valid?'Open this room’s host controls':'Open your host controls'}</Text>
          </View>
          <Icon name="chevron-right" size={23} color={blue}/>
        </Pressable>
        {miniPlayer}
        <Action label="Host a session" subtle disabled={busy} onPress={()=>{setCreating(true);setMessage('');}}/>
      </> : <>{miniPlayer}
        {account.configured&&<Action label="Sign in to host" subtle disabled={busy} onPress={()=>account.signIn(code)}/>}
      </>}
      {!!account.error && <Text style={styles.note}>{account.error}</Text>}
    </>}
  </>;
}

const row={flexDirection:'row',alignItems:'center',gap:12};
const s=StyleSheet.create({
  row,fill:{flex:1},center:{textAlign:'center'},dim:{opacity:.5},
  heading:{fontFamily:sansFamily,fontSize:21,lineHeight:28,color:ink},
  quote:{fontFamily:sansFamily,fontSize:19,lineHeight:28,color:ink},
  small:{fontFamily:sansFamily,fontSize:14,lineHeight:21,color:grey},
  link:{fontFamily:sansFamily,fontSize:15,lineHeight:22,color:blue},
  rose:{fontFamily:sansFamily,fontSize:15,lineHeight:22,color:'#A33249'},
  green:{color:tea},pale:{color:'#DEE5FC'},mint:{backgroundColor:'#E1F4EF'},
  inputBar:{...row,minHeight:53,paddingHorizontal:19,borderRadius:27,backgroundColor:mist},
  input:{flex:1,minWidth:0,minHeight:50,fontFamily:sansFamily,fontSize:15,color:ink,paddingVertical:10},
  typed:{letterSpacing:5,fontSize:19},
  invitation:{gap:17,paddingTop:8},
  art:{width:'100%',aspectRatio:358/156,overflow:'hidden',borderRadius:23,backgroundColor:'#14234C'},
  artSmall:{width:48,height:48,overflow:'hidden',borderRadius:15},
  manage:{...row,minHeight:76,paddingTop:16,borderTopWidth:1,borderTopColor:'#E2E4EE'},
  dot:{width:9,height:9,borderRadius:5,backgroundColor:'#B74051'},
  touch:{alignItems:'center',justifyContent:'center',minHeight:46,minWidth:44},
  leave:{minHeight:44,minWidth:84,alignItems:'center',justifyContent:'center',backgroundColor:'#FFF0EE',borderRadius:23,paddingHorizontal:13},
  verse:{gap:8,minHeight:66},
  versePreview:{gap:8,padding:16,borderRadius:18,backgroundColor:'#F5F6FC',minHeight:66},
  audio:{...row,minHeight:69,paddingVertical:12,paddingHorizontal:17,borderRadius:18,backgroundColor:'#EDF6F1'},
  identity:{...row,minHeight:74,flexWrap:'wrap'},
  avatar:{width:60,height:60,borderRadius:30,alignItems:'center',justifyContent:'center',backgroundColor:'#E1F4EF'},
  code:{fontFamily:sansFamily,fontSize:15,lineHeight:22,letterSpacing:2,color:ink},
  quick:{...row,justifyContent:'space-evenly',borderTopColor:'#E2E4EE',borderTopWidth:1,paddingTop:19,gap:6,flexWrap:'wrap'},
  shortcut:{flex:1,minWidth:56,alignItems:'center',gap:8},
  circle:{height:50,width:50,borderRadius:25,backgroundColor:mist,alignItems:'center',justifyContent:'center'},
  spacer:{width:50},
  reader:{flex:1,backgroundColor:'#FFFFFF',padding:20,gap:16},
  passage:{flexGrow:1,paddingVertical:20,gap:23},
  highlight:{...row,alignItems:'flex-start',borderRadius:16,backgroundColor:'#E9EDFC',paddingVertical:22,paddingHorizontal:15},
  returnBar:{...row,backgroundColor:'#0C1433',padding:12,borderRadius:20,minHeight:70}
});
