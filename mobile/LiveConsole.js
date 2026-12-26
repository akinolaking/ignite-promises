import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Platform, Pressable, ScrollView, Share, Text, TextInput, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import {nativeRelayTarget,relayMount} from '../modules/live/index.mjs';
import { moods } from '../modules/recommendations/index.mjs';
import { Action, grey, styles, refinementV4, RoomTile, RoomPerson, RoomSheet, RoomCover, roomLayout } from './LiveControls';
import {StudioV2} from './StudioV2';
import {useDeviceVisible} from './DeviceGate';
import {artworkEnabled} from './artworkAssets';
import { PhoneBroadcast } from './PhoneBroadcast';
import {GatheringPassagePicker,gatheringsV2} from './GatheringPassagePicker';
import { RoomMusic,stopRoomMusic } from './RoomMusic';
import {roomMicStatus,roomAudioLabel} from './liveRoomPresentation.mjs';

const roomCode=/^[A-Z0-9]{6}$/;
const uuid=/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
export const newPass=()=>randomUUID().replaceAll('-','').slice(0,12);

export function scheduledStart(day,time) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!/^\d{2}:\d{2}$/.test(time))return null;
  const [year,month,date]=day.split('-').map(Number),[hour,minute]=time.split(':').map(Number);
  const start=new Date(year,month-1,date,hour,minute);
  if(start.getFullYear()!==year||start.getMonth()!==month-1||start.getDate()!==date||
      start.getHours()!==hour||start.getMinutes()!==minute||start.getTime()<=Date.now()||
      start.getTime()>Date.now()+90*86400000)return null;
  return start.toISOString();
}

export function Gatherings({account,resume,create,back,exitLabel,busy}) {
  const [rooms,setRooms]=useState(null),[message,notify]=useState(''),[loading,setLoading]=useState(false);
  const request=useRef(null);
  const {api,userId}=account;
  async function load(){
    if(!userId||request.current)return;
    const task=request.current=new AbortController();
    setLoading(true);notify('');
    try {
      const response=await api('/api/live','POST',{action:'rooms'},task.signal);
      if(task.signal.aborted)return;
      if(!Array.isArray(response?.rooms))throw Error('Invalid gatherings');
      setRooms(response.rooms.filter(room=>typeof room?.code==='string'&&roomCode.test(room.code)&&typeof room.title==='string'));
    }catch(error){
      if(task.signal.aborted)return;
      if([401,403].includes(error.status))setRooms(null);
      notify('Couldn’t load your gatherings. Try again.');
    }finally{
      if(request.current===task){request.current=null;setLoading(false);}
    }
  }
  useEffect(()=>{
    setRooms(null);
    void load();
    return ()=>{request.current?.abort();request.current=null;};
  },[api,userId]);
  return <>
    <Text accessibilityRole="header" style={styles.title}>Your gatherings</Text>
    {userId ? <>
      <Action label="Host a session" onPress={create} disabled={busy}/>
      {rooms?.length===0&&<Text style={styles.note}>No recent gatherings.</Text>}
      {rooms?.map(room=><View style={styles.section} key={room.code}>
        {refinementV4&&artworkEnabled?<View style={styles.row}>
          <RoomCover room={room} size={58} testID="gathering-history-cover"/>
          <View style={{flex:1}}>
            <Text style={styles.bold}>{room.title}</Text>
            <Text style={styles.note}>{room.endedAt?'Ended':room.startsAt?'Starts '+new Date(room.startsAt).toLocaleString():room.restricted?'Private gathering':'Open gathering'}</Text>
          </View>
        </View>:<>
          <Text style={styles.bold}>{room.title}</Text>
          <Text style={styles.note}>{room.endedAt?'Ended':room.startsAt?'Starts '+new Date(room.startsAt).toLocaleString():room.restricted?'Private gathering':'Open gathering'}</Text>
        </>}
        {gatheringsV2&&room.endedAt&&<Text style={styles.note}>{Number.isFinite(room.released)?room.released+' visits':'Visits not reported'} · {Number.isFinite(room.played)?room.played+' playback starts':'Playback starts not reported'}</Text>}
        {!room.endedAt&&<Action subtle label={'Open '+room.title+' · '+room.code} disabled={busy} onPress={()=>resume(room.code)}/>}
      </View>)}
      <Action subtle label={loading?'Loading gatherings…':'Refresh gatherings'} onPress={load} disabled={loading||busy}/>
    </>: <Action label="Sign in to host" disabled={busy||!account.configured} onPress={account.signIn}/>}
    {!!message&&<Text accessibilityLiveRegion="polite" style={styles.note}>{message}</Text>}
    <Action subtle label={exitLabel} disabled={busy} onPress={back}/>
  </>;
}

function Choice({label,value,onPress,disabled}) {
  return <Pressable accessibilityRole="checkbox" accessibilityState={{checked:value,disabled}} disabled={disabled}
    style={[styles.action,styles.subtle]} onPress={onPress}>
    <Text style={styles.bold}>{value?'✓ ':''}{label}</Text>
  </Pressable>;
}

function Cue({room,submit,busy,account,compact=false}) {
  const [verse,choose]=useState(room.moodId??null),[line,caption]=useState(room.caption||'');
  return <>
    <Text accessibilityRole="header" style={styles.bold}>Guide the room</Text>
    {(!compact||!gatheringsV2)&&<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.carousel}>
      {moods.map(m=><Pressable key={m.id} accessibilityRole="button" accessibilityState={{selected:m.id===verse}}
        style={[styles.card,m.id===verse&&styles.chosen]} onPress={()=>choose(verse===m.id?null:m.id)}>
        <Text style={styles.bold}>{m.ref}</Text><Text style={styles.note}>{m.verse}</Text>
      </Pressable>)}
    </ScrollView>}
    <GatheringPassagePicker selected={verse} onSelect={choose} disabled={busy} userId={account.userId} preferred={account.profile?.scriptureEdition||account.profile?.translation}/>
    <TextInput value={line} onChangeText={caption} accessibilityLabel="Public caption or prayer" maxLength={240}
      style={styles.input} placeholder="Public caption or prayer" placeholderTextColor={grey}/>
    <Action label="Share with everyone" disabled={busy} onPress={()=>submit('cue',{moodId:verse,caption:line.trim()||null})}/>
  </>;
}

function confirm(title,details,label,action){
  Alert.alert(title,details,[{text:'Cancel',style:'cancel'},{text:label,style:'destructive',onPress:action}]);
}
const roster = items => Array.isArray(items)?items.filter(id=>typeof id==='string'&&uuid.test(id)):[];

export function ConsoleDesk({account,room,host,seat,keys,setSession,onBusy,onOwnerAccess,close,presentation,compact=false,inviteOptions}) {
  const visible=useDeviceVisible();
  const [role,setRole]=useState(null),[message,notify]=useState(''),[busy,pending]=useState(false);
  const [input,setInput]=useState(''),[recipient,selectRecipient]=useState(null);
  const [mayCue,setMayCue]=useState(false),[mayEnd,setMayEnd]=useState(false);
  const [cohost,setCohost]=useState(null),[encoder,setEncoder]=useState(null),[licensed,setLicensed]=useState(false);
  const [passVisible,setPassVisible]=useState(false),[showSecrets,setShowSecrets]=useState(false);
  const taskRef=useRef(null), commandRef=useRef(null), confirmedRole=useRef(false);
  const [phone,setPhone]=useState('idle'),[phoneStop,setPhoneStop]=useState(0);
  const phoneMode=useRef('idle');
  const [music,setMusic]=useState('idle'),[monitor,setMonitor]=useState(false),[mic,setMic]=useState(null),[more,setMore]=useState(false),[peopleShown,setPeopleShown]=useState(false),[inviteShown,setInviteShown]=useState(false),[cueShown,setCueShown]=useState(false),[audioShown,setAudioShown]=useState(false);
  const code=room.code;
  const {api}=account;
  const relayTarget=nativeRelayTarget(account.base,process.env.EXPO_PUBLIC_BUILD_CHANNEL);

  function updateRoom(changes) {
    setSession(before=>before?.room.code===code?{...before,room:{...before.room,...changes}}:before);
  }
  function phoneStatus(value){phoneMode.current=value;setPhone(value);}
  async function phoneReleased(result){
    if(result?.cleared===true){updateRoom({relayActive:false});return;}
    try{
      const current=await api('/api/live','POST',{action:'resume',code});
      if(current?.code===code)updateRoom({relayActive:current.relayActive===true});
    }catch{/* Live refresh will check the room again. */}
  }
  function stopCommand(task){
    if(task&&commandRef.current===task){commandRef.current=null;onBusy(false);}
  }
  function cancelActive(){
    const task=taskRef.current;
    task?.abort();taskRef.current=null;stopCommand(task);
  }
  function loseAccess(quiet=false){
    confirmedRole.current=false;setRole(null);setCohost(null);setEncoder(null);
    setInput('');setPassVisible(false);setShowSecrets(false);selectRecipient(null);
    setMayCue(false);setMayEnd(false);setLicensed(false);setMore(false);setPeopleShown(false);setInviteShown(false);setCueShown(false);setAudioShown(false);
    if(host){
      if(keys.current.access?.code===code)keys.current.access=null;
      onOwnerAccess(false);
    }
    notify(!host&&quiet?'Co-host access has ended. You can still listen.':'Access changed. Check your account, invitation or gathering.');
  }
  async function act(action, values={}, quiet=false) {
    if(taskRef.current||host&&action!=='roleInfo'&&!confirmedRole.current)return;
    const task=taskRef.current=new AbortController();
    if(action!=='roleInfo'){commandRef.current=task;onBusy(true);}
    if(!quiet){pending(true);notify('');}
    try {
      const response=await api('/api/live','POST',{action,code,...(!host&&{seat}),...values},task.signal);
      if(task.signal.aborted)return;
      if(response?.ended){updateRoom({ended:true});return;}
      if(action==='rotatePass'){
        keys.current.access={code,pass:values.pass};
        updateRoom({passUntil:response.until});
        setRole(before=>before&&({...before,pending:[],waiting:0}));
        setPassVisible(true);notify('Pass replaced. Share it privately.');
      }else if(action==='cue'){
        updateRoom({...values,passage:response.passage??null});notify('Shared with the room.');
      }else if(action==='delegate'){
        setCohost(values.token);setShowSecrets(false);
        setRole(before=>before&&({...before,accepted:false}));
        notify('Co-host invitation ready.');
      }else if(action==='revokeRole'){
        setCohost(null);setRole(before=>before&&({...before,accepted:false}));notify('Co-host access removed.');
      }else if(action==='openRelay'){
        if(!relayMount(response?.url,code,'publish',relayTarget)||typeof response.password!=='string')throw Error('Invalid encoder');
        setEncoder(response);setShowSecrets(false);updateRoom({relayActive:true});notify('Encoder ready. Connect within 10 minutes.');
      }else if(action==='closeRelay'){
        setEncoder(null);updateRoom({relayActive:false});notify('External broadcast stopped.');
      }else{
        if(action==='acceptRole')setInput('');
        if(action==='haltAudio'){setEncoder(null);setShowSecrets(false);setPhoneStop(n=>n+1);updateRoom({relayActive:false});}
        if(response.accepted)setCohost(null);
        if(host&&action==='roleInfo'){confirmedRole.current=true;onOwnerAccess(true);}
        if(!host)confirmedRole.current=response.accepted===true;
        setRole(response);
      }
    }catch(error){
      if(task.signal.aborted)return;
      if([404,410].includes(error.status))updateRoom({ended:true});
      else if([401,403].includes(error.status))loseAccess(quiet);
      else notify(action==='openRelay'?'Couldn’t prepare the encoder. Check your plan and broadcast permissions.':'Couldn’t update the gathering. Try again.');
    }finally{
      if(taskRef.current===task){taskRef.current=null;pending(false);stopCommand(task);}
    }
  }
  useEffect(()=>{
    if(host)void act('roleInfo');
    return cancelActive;
  },[api,code,host,seat]);
  useEffect(()=>{
    const sub=AppState.addEventListener('change',state=>{
      if(state==='inactive'&&phoneMode.current==='permission')return;
      if(state!=='active'&&gatheringsV2&&phoneMode.current==='picker'){
        // The system document chooser is allowed to finish, but no private
        // pass, co-host token or encoder secret remains visible behind it.
        cancelActive();pending(false);setPassVisible(false);setShowSecrets(false);setEncoder(null);setCohost(null);setInput('');return;
      }
      if(state!=='active'){
        if(['permission','starting','live'].includes(phoneMode.current))notify('Microphone stopped while the app was away.');
        cancelActive();pending(false);
        setRole(null);selectRecipient(null);setMayCue(false);setMayEnd(false);setLicensed(false);
        if(host)confirmedRole.current=false;
        setCohost(null);setEncoder(null);setInput('');setPassVisible(false);setShowSecrets(false);setMore(false);setPeopleShown(false);setInviteShown(false);setCueShown(false);setAudioShown(false);
      }else if(host||confirmedRole.current)void act('roleInfo',{},true);
    });
    if(!host&&!role?.accepted)return ()=>sub.remove();
    const timer=setInterval(()=>{
      if(AppState.currentState==='active')void act('roleInfo',{},true);
    },12000);
    return ()=>{clearInterval(timer);sub.remove();};
  },[api,code,host,seat,role?.accepted]);
  useEffect(()=>{
    if(!cohost)return;
    const timer=setTimeout(()=>setCohost(null),600000);
    return ()=>clearTimeout(timer);
  },[cohost]);
  useEffect(()=>{
    if(!encoder)return;
    const timer=setTimeout(()=>{setEncoder(null);setShowSecrets(false);},600000);
    return ()=>clearTimeout(timer);
  },[encoder]);

  const guests=roster(role?.guests),listenerIds=roster(role?.listeners),requests=roster(role?.pending);
  const ownControls=host&&role!==null;
  const canManage=ownControls||!host&&role?.accepted===true;
  const phoneActive=(gatheringsV2?['permission','starting','live','test','local','picker','preview']:['permission','starting','live']).includes(phone);
  // Retire a paused local player's lock-screen controls before opening the
  // microphone. A headset button must never restart music behind a live mic.
  useEffect(()=>{if(phoneActive)stopRoomMusic();},[phoneActive]);
  const musicActive=music!=='idle';
  const phoneAvailable=room.phoneRelayAvailable===true&&['android','ios'].includes(Platform.OS);
  const hasStudio=gatheringsV2&&['android','ios'].includes(Platform.OS);
  const canShareMusic=phoneAvailable&&account.adFree===true&&!!account.userId;
  const knownPass=keys.current.access?.code===code&&Date.parse(room.passUntil)>Date.now();
  function closeMore(){setPassVisible(false);setShowSecrets(false);setMore(false);}
  function closeInvite(){setPassVisible(false);setInviteShown(false);}
  const status=roomMicStatus({scheduled:room.scheduled,phone,studio:hasStudio,mic});
  const roomHeader=<>
    <Text accessibilityRole="header" style={styles.title}>{host?'Manage gathering':'Co-host access'}</Text>
    <Action label={host?'Close host controls':'Close co-host controls'} subtle disabled={busy} onPress={close}/>
    {!host&&!canManage&&<>
      <Text style={styles.note}>Enter your host’s one-time code for this gathering.</Text>
      <TextInput value={input} onChangeText={setInput} accessibilityLabel="Co-host invitation code" maxLength={36}
        autoCapitalize="none" autoCorrect={false} secureTextEntry style={styles.input} placeholder="One-time invitation" placeholderTextColor={grey}/>
      <Action label="Accept and enter" disabled={busy||!uuid.test(input.trim())} onPress={()=>act('acceptRole',{token:input.trim()})}/>
    </>}
    <Action label={host?'Refresh guest list':'Refresh co-host controls'} onPress={()=>act('roleInfo')} disabled={busy} subtle/>
    {!!message&&<Text style={styles.note} accessibilityLiveRegion="polite">{message}</Text>}
  </>;
  const privateAccess=<>
    {ownControls&&room.restricted&&<>
      <Text style={styles.bold}>Private gathering</Text>
      {knownPass&&<Action label={passVisible?'Hide pass':'Show private pass'} onPress={()=>setPassVisible(!passVisible)} subtle/>}
      {knownPass&&passVisible&&<Text selectable style={styles.bold}>{keys.current.access.pass}</Text>}
      <Text style={styles.note}>Send the pass separately. It expires at {new Date(room.passUntil).toLocaleString()}.</Text>
      <Action disabled={busy} label="Replace access pass" subtle onPress={()=>confirm('Replace the pass?','This cancels current requests. Admitted guests can stay.','Replace',()=>act('rotatePass',{pass:newPass()}))}/>
    </>}
  </>;
  const diagnostics=<>
    {canManage&&role&&<>
      <Text accessibilityLiveRegion="polite" style={styles.note}>{role.quality?.present??guests.length} present{gatheringsV2&&Number.isFinite(room.guestLimit)?' of '+room.guestLimit:''} · {role.waiting||0} waiting</Text>
      {role.quality&&<Text style={styles.note}>Audio · {role.quality.started||0} playback starts · {role.quality.stalls||0} pauses reported</Text>}
      {gatheringsV2&&role.quality&&<Text style={styles.note}>{[[role.quality.withinFive,' started within five seconds'],[role.quality.waitingAudio,' waiting for audio'],[Number.isFinite(role.quality.stalled)?Math.round(role.quality.stalled/100)/10:NaN,'s stalled'],[role.quality.loss,' lost packets'],[role.quality.reconnects,' reconnections'],[Number.isFinite(role.quality.heard)?Math.round(role.quality.heard/1000):NaN,'s playback reported']].filter(([value])=>Number.isFinite(value)).map(([value,label])=>value+label).join(' · ')||'Detailed audio metrics not yet reported'}. Packet loss and reconnects are reported only by clients that measure them.</Text>}
    </>}
  </>;
  const peopleControls=<>
    {canManage&&role&&<>
      {host&&<Action disabled={busy} label={role.locked?'Reopen to guests':'Lock new admissions'} onPress={()=>act(role.locked?'unlock':'lock')} subtle/>}
      {host&&requests.length>0&&<Text style={styles.note}>Check each guest’s number before letting them in.</Text>}
      {host&&requests.map(visitor=><View key={visitor} style={styles.section}>
        <Action disabled={busy||role.locked} label={'Admit guest '+visitor.slice(0,6)} onPress={()=>act('approveGuest',{listener:visitor})}/>
        <Action disabled={busy} label={'Decline guest '+visitor.slice(0,6)} subtle onPress={()=>confirm('Decline this request?','The guest won’t be admitted.','Decline',()=>act('removeGuest',{listener:visitor}))}/>
      </View>)}
      {guests.map(visitor=><Action key={visitor} disabled={busy} label={'Remove guest '+visitor.slice(0,6)} subtle
        onPress={()=>confirm('Remove this guest?','Their session access and response will be removed.','Remove',()=>act('removeGuest',{listener:visitor}))}/>)}
      {listenerIds.map(listener=><Action key={listener} disabled={busy} label={'Disconnect listener '+listener.slice(0,6)} subtle
        onPress={()=>confirm('Disconnect this listener?','Their audio connection will end.','Disconnect',()=>act('removeListener',{listener}))}/>)}
      {role.onAir&&<Action disabled={busy} label="Stop audio for everyone" subtle
        onPress={()=>confirm('Stop audio for everyone?','People can stay in the gathering.','Stop audio',()=>act('haltAudio'))}/>}
      {!host&&role.mayEnd&&<Action disabled={busy} label="End session for everyone" subtle
        onPress={()=>confirm('End session?','Everyone will leave this session.','End session',()=>act('delegateEnd'))}/>}
    </>}
    {gatheringsV2&&!host&&canManage&&presentation}
  </>;
  const details=<>{privateAccess}{diagnostics}{peopleControls}</>;
  const cohostDetails=<>
    {ownControls&&<>
      <Text accessibilityRole="header" style={styles.bold}>Invite a co-host</Text>
      <Text style={styles.note}>{role?.accepted?'A co-host is active. A new invitation replaces their access.':'Choose a guest in the room. The invitation expires in 10 minutes.'}</Text>
      {guests.map(visitor=><Choice key={visitor} label={'Guest '+visitor.slice(0,6)} value={recipient===visitor} disabled={busy}
        onPress={()=>selectRecipient(recipient===visitor?null:visitor)}/>)}
      <Choice label="Allow updates to the reading and caption" value={mayCue} disabled={busy} onPress={()=>setMayCue(!mayCue)}/>
      <Choice label="Allow this co-host to end the session" value={mayEnd} disabled={busy} onPress={()=>setMayEnd(!mayEnd)}/>
      <Action label="Create co-host code" disabled={busy||!guests.includes(recipient)} onPress={()=>{
        const create=()=>act('delegate',{listener:recipient,token:randomUUID(),mayCue,mayEnd});
        return role.accepted||cohost?confirm('Replace co-host access?','The previous invitation or role will stop working.','Replace',create):create();
      }}/>
      {!!cohost&&<Action label="Share co-host code" subtle onPress={async()=>{
        try{await Share.share({message:`Promises co-host invitation for ${code}\n${cohost}`});}
        catch{notify('Couldn’t share the code. Try again.');}
      }}/>}
      {role&&<Action disabled={busy} label="Revoke co-host access" subtle
        onPress={()=>confirm('Revoke co-host access?','The invitation will expire and co-host access will end.','Revoke',()=>act('revokeRole'))}/>}
    </>}
  </>;
  const musicControls=<>
      {canShareMusic&&<RoomMusic compact={compact} host api={api} room={room} licensed={licensed} relayTarget={relayTarget}
        disabled={busy||phoneActive||!!room.relayActive&&!musicActive} stopVersion={phoneStop}
        onPlaying={setMonitor} onStatus={setMusic} onDenied={()=>loseAccess()} onReleased={phoneReleased}/>}
  </>;
  const microphone=<>
      {phoneAvailable&&monitor&&<Text style={styles.note}>Pause your music to use the microphone.</Text>}
      {hasStudio&&<StudioV2 compact={compact} onMicState={compact?setMic:undefined} api={api} room={room} licensed={licensed} relayTarget={relayTarget} disabled={busy||monitor||musicActive}
        stopVersion={phoneStop} onStatus={phoneStatus} onDenied={()=>loseAccess()} onReleased={phoneReleased}/>}
      {!hasStudio&&phoneAvailable&&<PhoneBroadcast compact={compact} api={api} room={room} licensed={licensed} relayTarget={relayTarget} disabled={busy||monitor||musicActive||room.relayActive&&!phoneActive}
        stopVersion={phoneStop} onStatus={phoneStatus} onDenied={()=>loseAccess()} onReleased={phoneReleased}/>}
  </>;
  const audio=<>
    {ownControls&&!phoneAvailable&&<Text style={styles.note}>
      {compact?'Live audio is unavailable.':gatheringsV2?'Broadcast sharing is currently unavailable for this gathering. Private playback and microphone check remain available.':account.adFree?'Music sharing is unavailable for this gathering. Your music stays on this phone.':'Sharing an instrumental with a gathering requires Pro.'}
    </Text>}
    {ownControls&&(room.relayAvailable||room.relayActive||phoneAvailable||hasStudio)&&<>
      <Text accessibilityRole="header" style={styles.bold}>Share audio</Text>
      {!compact&&<Text style={styles.note}>{phoneAvailable?'Share an original instrumental, use your microphone or connect an encoder.':
        'Connect an Icecast 2 encoder to broadcast MP3 audio over HTTPS.'}</Text>}
      {(room.relayAvailable||phoneAvailable)&&<Choice label="I have permission to broadcast this audio" value={licensed}
        disabled={busy||phoneActive||musicActive} onPress={()=>setLicensed(!licensed)}/>}
      {phoneAvailable&&!canShareMusic&&<Text style={styles.note}>{gatheringsV2?'Refresh account access to share audio.':'A Pro account is required to share music.'}</Text>}
      {compact?<>{microphone}{musicControls}</>:<>{musicControls}{microphone}</>}
    </>}
  </>;
  const encoderControls=<>
    {ownControls&&(room.relayAvailable||room.relayActive)&&<>
      {room.relayAvailable&&<>
        <Action label={room.relayActive?'Replace encoder key':'Prepare external encoder'} disabled={busy||!licensed||phoneActive||musicActive} onPress={()=>{
          const open=()=>act('openRelay',{licensed:true});
          return room.relayActive?confirm('Replace encoder key?','This disconnects the current encoder.','Replace',open):open();
        }}/>
      </>}
      {room.relayActive&&!phoneActive&&!musicActive&&<Action disabled={busy} label="Stop external broadcast" subtle onPress={()=>confirm('Stop the external broadcast?','People can stay in the gathering.','Stop broadcast',()=>act('closeRelay'))}/>}
      {!!encoder&&<>
        <Text selectable style={styles.note}>{encoder.url}</Text>
        <Text style={styles.note}>Username · source</Text>
        <Action label={showSecrets?'Hide encoder password':'Show encoder password'} subtle onPress={()=>setShowSecrets(!showSecrets)}/>
        {showSecrets&&<Text selectable style={styles.bold}>{encoder.password}</Text>}
      </>}
    </>}
  </>;
  const mayCueNow=ownControls||role?.mayCue&&canManage;
  if(!compact)return <View style={styles.section}>{roomHeader}{details}{mayCueNow&&<Cue room={room} submit={act} busy={busy} account={account}/>} {cohostDetails}{audio}{encoderControls}</View>;
  if(!refinementV4)return <View style={styles.section}>
    {!host&&!canManage?roomHeader:<>
      {!host&&<Action subtle label="Close co-host controls" disabled={busy} onPress={close}/>}
      <View style={roomLayout.stage}>
        <Text style={roomLayout.label}>{host?roomAudioLabel(room,{phone,music}):'Co-host active'}</Text>
        <View style={roomLayout.people}>
          <RoomPerson name={host?'You · Host':'You · Co-host'} status={host?status.label:'Mic off'} mic active={host&&status.active}/>
          {guests.slice(0,5).map(id=><RoomPerson key={id} name={'Guest '+id.slice(0,6)} status="Listener"/>)}
        </View>
        {role&&<Text style={styles.note} accessibilityLiveRegion="polite">{role.quality?.present??guests.length} present{Number.isFinite(room.guestLimit)?' of '+room.guestLimit:''}{role.waiting?' · '+role.waiting+' waiting':''}</Text>}
        {!role&&<Text style={styles.note}>Checking host access…</Text>}
      </View>
      {!!message&&<Text accessibilityLiveRegion="polite" style={styles.note}>{message}</Text>}
      {!!mayCueNow&&<RoomTile title="Scripture" detail={room.passage?.ref||moods.find(m=>m.id===room.moodId)?.ref||'Share a passage'} icon="BookOpen" disabled={busy} onPress={()=>setCueShown(true)}/>}
      {host&&audio}
      {canManage&&<RoomTile title="More controls" detail={role?.waiting?role.waiting+' waiting for entry':host?'Guests, co-host and audio options':'Delegated room controls'} icon="Ellipsis" disabled={busy} onPress={()=>setMore(true)}/>}
      {!role&&<Action label="Refresh access" subtle disabled={busy} onPress={()=>act('roleInfo')}/>}
      {!host&&role?.mayEnd&&<Action label="End session for everyone" subtle disabled={busy} onPress={()=>confirm('End session?','Everyone will leave this session.','End session',()=>act('delegateEnd'))}/>}
    </>}
    <RoomSheet shown={visible&&more&&canManage} title="More controls" close={closeMore}>
      <Action label="Refresh guest list" subtle disabled={busy} onPress={()=>act('roleInfo')}/>
      {!!message&&<Text accessibilityLiveRegion="polite" style={styles.note}>{message}</Text>}
      {inviteOptions}{details}{cohostDetails}{encoderControls}
    </RoomSheet>
    <RoomSheet shown={visible&&cueShown&&mayCueNow} title="Scripture" close={()=>setCueShown(false)}>
      <Cue compact room={room} submit={act} busy={busy} account={account}/>
      {!!message&&<Text accessibilityLiveRegion="polite" style={styles.note}>{message}</Text>}
    </RoomSheet>
  </View>;
  return <View style={styles.section}>
    {!host&&!canManage?roomHeader:<>
      {!host&&<Action subtle label="Close co-host controls" disabled={busy} onPress={close}/>}
      <View style={roomLayout.stage}>
        <Text style={roomLayout.label}>{host?roomAudioLabel(room,{phone,music}):'Co-host active'}</Text>
        <View style={roomLayout.people}>
          <RoomPerson name={host?'You · Host':'You · Co-host'} status={host?status.label:'Mic off'} mic active={host&&status.active}/>
          {guests.slice(0,5).map(id=><RoomPerson key={id} name={'Guest '+id.slice(0,6)} status="Listener"/>)}
        </View>
        {role&&<Text style={styles.note} accessibilityLiveRegion="polite">{role.quality?.present??guests.length} present{Number.isFinite(room.guestLimit)?' of '+room.guestLimit:''}{role.waiting?' · '+role.waiting+' waiting':''}</Text>}
        {!role&&<Text style={styles.note}>Checking host access…</Text>}
      </View>
      {!!message&&<Text accessibilityLiveRegion="polite" style={styles.note}>{message}</Text>}
      {!!mayCueNow&&<RoomTile title="Share Scripture" detail={room.passage?.ref||moods.find(m=>m.id===room.moodId)?.ref||'Share a passage'} icon="BookOpen" disabled={busy} onPress={()=>setCueShown(true)}/>}
      {canManage&&<RoomTile title="People" detail={role?.waiting?role.waiting+' waiting for entry':'Guests and co-host'} icon="UserRound" disabled={busy} onPress={()=>setPeopleShown(true)}/>}
      {ownControls&&<RoomTile title="Invite" detail={room.restricted?'Invite and private pass':'Link and QR code'} icon="Share2" disabled={busy} onPress={()=>setInviteShown(true)}/>}
      {ownControls&&<RoomTile title={audioShown?'Hide audio':'Audio'} detail={roomAudioLabel(room,{phone,music})+' · '+status.label} icon="AudioLines" disabled={busy} onPress={()=>setAudioShown(value=>!value)}/>}
      {/* Keep the audio components mounted. Collapsing the visual panel must not release a publisher, a microphone or a private audio deck. */}
      {host&&<View style={!audioShown&&{display:'none'}} pointerEvents={audioShown?'auto':'none'} accessibilityElementsHidden={!audioShown} importantForAccessibility={audioShown?'auto':'no-hide-descendants'}>{audio}</View>}
      {canManage&&<RoomTile title="More controls" detail={host?'Audio diagnostics and encoder':'Audio diagnostics'} icon="Ellipsis" disabled={busy} onPress={()=>setMore(true)}/>}
      {!role&&<Action label="Refresh access" subtle disabled={busy} onPress={()=>act('roleInfo')}/>}
    </>}
    <RoomSheet shown={visible&&more&&canManage} title="More controls" close={closeMore}>
      <Action label="Refresh guest list" subtle disabled={busy} onPress={()=>act('roleInfo')}/>
      {!!message&&<Text accessibilityLiveRegion="polite" style={styles.note}>{message}</Text>}
      {diagnostics}{encoderControls}
    </RoomSheet>
    <RoomSheet shown={visible&&peopleShown&&canManage} title="People" close={()=>setPeopleShown(false)}>
      <Action label="Refresh guest list" subtle disabled={busy} onPress={()=>act('roleInfo')}/>
      {!!message&&<Text accessibilityLiveRegion="polite" style={styles.note}>{message}</Text>}
      {peopleControls}{cohostDetails}
    </RoomSheet>
    <RoomSheet shown={visible&&inviteShown&&ownControls} title="Invite" close={closeInvite}>
      {inviteOptions}{privateAccess}
    </RoomSheet>
    <RoomSheet shown={visible&&cueShown&&mayCueNow} title="Scripture" close={()=>setCueShown(false)}>
      <Cue compact room={room} submit={act} busy={busy} account={account}/>
      {!!message&&<Text accessibilityLiveRegion="polite" style={styles.note}>{message}</Text>}
    </RoomSheet>
  </View>;
}
