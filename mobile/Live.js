import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking, Pressable, ScrollView, Share, Text, TextInput, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { toQR } from '../modules/live/index.mjs';
import { randomUUID } from 'expo-crypto';
import { moods } from '../modules/recommendations/index.mjs';
import { Landscape } from './Art';
import { sessionCode, sessionInvite, webRoom } from './release.mjs';
import { Action, blue, grey, styles } from './LiveControls';
import { ConsoleDesk, Gatherings, newPass, scheduledStart } from './LiveConsole';

const themes = { peace:'Peace', hope:'Hope', comfort:'Comfort', strength:'Strength', gratitude:'Gratitude', guidance:'Guidance' };
// Mount only after an explicit tap. The Expo hook owns teardown and releases
// the native player on leave, role changes, revocation and room closure.
function Playing({url,stop,report}) {
  const {useAudioPlayer,useAudioPlayerStatus}=require('expo-audio');
  const player=useAudioPlayer(url);
  const state=useAudioPlayerStatus(player);
  const [failed,setFailed]=useState(false);
  const [quiet,setQuiet]=useState(false);
  useEffect(()=>{
    try {player.play();}
    catch {setFailed(true);}
  },[player]);
  const stats=useRef({start:Date.now(),since:Date.now(),mode:'idle',metrics:{delay:null,stalls:0,stalled:0,heard:0,loss:0,reconnects:0}});
  const latest=useRef(report);latest.current=report;
  const ended=failed||state.didJustFinish||state.playbackState==='error';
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
    <Text accessibilityLiveRegion="polite" style={styles.note}>{ended?'Broadcast unavailable.':
      state.playing?'Listening to worship audio':'Connecting to the encoder…'}</Text>
    {!ended&&<Action label={quiet?'Restore volume':'Lower volume'} onPress={()=>{player.volume=quiet?1:.35;setQuiet(!quiet);}} subtle/>}
    <Action label={ended?'Close player':'Stop listening'} onPress={stop} subtle/>
  </>;
}

function DeviceAudio({playback,report}) {
  // A heartbeat renews the ticket for *new* connections. Never replace a
  // playing stream just because its short-lived start credential rotated.
  const [source,setSource]=useState(null);
  return source?<Playing url={source} report={report} stop={()=>setSource(null)}/>:
    <Action label="Listen to worship audio" onPress={()=>setSource(playback)}/>;
}

function RoomQR({invite}){
  const code=React.useMemo(()=>{
    const cells=toQR(invite,0),size=Math.sqrt(cells.length);
    let d='';
    for(let i=0;i<cells.length;i++)if(cells[i])d+='M'+(4+i%size)+' '+(4+Math.floor(i/size))+'h1v1h-1z';
    return {d,n:size+8};
  },[invite]);
  return <View accessible accessibilityLabel="Scan this code to join" style={{alignItems:'center'}}>
    <Svg width={188} height={188} viewBox={'0 0 '+code.n+' '+code.n}>
      <Rect x="0" y="0" width={code.n} height={code.n} fill="#fff"/>
      <Path d={code.d} fill="#101D40"/>
    </Svg>
  </View>;
}

function Display({ room }) {
  const verse = moods.find(m => m.id === room.moodId);
  const rows = Object.keys(themes).filter(k => room.counts[k] >= 3).sort((a,b)=>room.counts[b]-room.counts[a]);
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
        <Text style={[styles.bold,styles.white]}>{verse.ref} · WEB</Text>
      </>}
    </View>
    <View style={styles.section}>
      <Text style={styles.bold}>{room.total === 1 ? '1 response' : room.total+' responses'}</Text>
      {rows.length ? rows.map(k => <View key={k} style={styles.row}>
        <Text style={styles.themeLabel}>{themes[k]}</Text>
        <View style={styles.track}><View style={[styles.fill,{width:(100*room.counts[k]/room.total)+'%'}]}/></View>
        <Text style={styles.bold}>{room.counts[k]}</Text>
      </View>) : <Text style={styles.note}>A theme appears when three people choose it.</Text>}
    </View>
  </>;
}

// Room state lives in Screen so the person can check in and then return.
// No journal history, actual check-in or recording is available here.
export function Live({ backRef, account, session, setSession, identifiers, onBusy, onCheck, onExit, exitLabel='Back to Today', initialCode, initialConsole=false, onCare }) {
  const [creating,setCreating] = useState(false);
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
  const [named,showName]=useState(false);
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
    showName(false);setHostLabel('');setScheduled(false);setDay('');setTime('');
  }
  function minimiseCreate(){setCreating(false);setMessage('');}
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
      if(studio==='room'&&!room?.ended){closeStudio();return;}
      if(studio==='gatherings'){onExit();return;}
      if(cohost){setCohost(false);return;}
      if(!room||host&&!room.ended){onExit();return;}
      if(room.ended){leave();return;}
      Alert.alert(room.admitted?'Leave this session?':room.admissionRequired?'Leave the queue?':'Leave this session?',
        room.admissionRequired?'Your place will be released. You can rejoin using the same code.':'You can rejoin using the same code.',[
          {text:'Stay',style:'cancel'},{text:'Leave',style:'destructive',onPress:leave}
        ]);
    };
    return ()=>{backRef.current=null;};
  });
  const error=message?<Text accessibilityLiveRegion="polite" style={styles.note}>{message}</Text>:null;
  if (!account.connected) return <>
    <Text style={styles.title}>Ignite Live</Text>
    <Text style={styles.note}>{account.offline?'Return online to join or host a live session.':'Live sessions aren’t available in this build yet.'}</Text>
    <Action label="Check in" onPress={onCheck}/>
  </>;
  if(studio==='gatherings'&&!creating)return <>
    {error}
    <Gatherings account={account} busy={busy} exitLabel={exitLabel} back={onExit}
      create={()=>{setCreating(true);setMessage('');}} resume={roomCode=>send('resume',roomCode)}/>
  </>;
  if (room?.ended&&!creating) return <>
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
    <Text accessibilityRole="header" style={styles.title}>{room.title}</Text>
    <Text accessibilityLiveRegion="polite" style={styles.bold}>
      {room.pendingApproval?'Waiting for the host · guest '+room.visitor.slice(0,6):room.scheduled?'Starting '+new Date(room.startsAt).toLocaleString():room.locked?'Admissions paused':'You’re number '+room.position+' in the queue'}
    </Text>
    <Text style={styles.note}>We’ll let you in automatically when a place opens.</Text>
    {error}
    <Action label="Leave waiting room" subtle disabled={busy} onPress={leave}/>
  </>;
  if (room&&!creating) return <>
    <Display room={room}/>
    {room.scheduled && <Text style={styles.note}>Scheduled for {new Date(room.startsAt).toLocaleString()}</Text>}
    {room.visitor && <Text style={styles.note}>Guest {room.visitor.slice(0,6)}</Text>}
    {error}
    {!host && room.admitted && room.playback?.startsWith('https://media.mypromises.xyz/v1/') &&
      <DeviceAudio key={room.playback.split('?')[0]} playback={room.playback} report={metrics=>
        api('/api/live','POST',{action:'quality',code:room.code,token:visitor(room.code).token,metrics}).catch(()=>{})}/>}
    {!host && browser && !room.playback && <Action label="Listen in browser" disabled={busy} onPress={openAudio}/>}
    {!host && onCare && <Action subtle label="Give my life to Christ" disabled={busy} onPress={onCare}/>}
    {host ? <>
      {studio==='room'?<ConsoleDesk key={room.code} host account={account} room={room} keys={identifiers} setSession={setSession} onBusy={deskBusy} onOwnerAccess={allowed=>denyOwner(allowed?null:room.code)} close={closeStudio}/>:<Action label="Manage gathering" subtle disabled={busy} onPress={()=>{studioBack.current=null;setStudio('room');}}/>}
      {invite&&<Action label={qr?'Hide QR code':'Show QR code'} subtle onPress={()=>showQR(!qr)}/>}
      {invite&&qr&&<RoomQR invite={invite}/>}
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
        seat={visitor(room.code).token} keys={identifiers} setSession={setSession} onBusy={deskBusy} close={()=>setCohost(false)}/>:<Action label="Co-host access" subtle disabled={busy} onPress={()=>setCohost(true)}/>)}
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
      <Action label="Check in on my own" subtle disabled={busy} onPress={onCheck}/>
      {room.admitted && <Action label="Report session" subtle disabled={busy}
        onPress={()=>Alert.alert('Report session','Choose a reason.',[
          {text:'Inappropriate content',onPress:()=>report('content')},
          {text:'Safety concern',onPress:()=>report('safety')},
          {text:'Audio problem',onPress:()=>report('sound')}
        ],{cancelable:true})}/>}
      <Action label="Leave session" subtle disabled={busy} onPress={leave}/>
    </>}
  </>;

  const valid=code.length===6;
  return <>
    <Text accessibilityRole="header" style={styles.title}>{creating?'Host a session':'Ignite Live'}</Text>
    {creating ? <>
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
      {error}
      <Action label={scheduled?'Schedule session':'Start session'} disabled={busy || !title.trim()} onPress={()=>send('create')}/>
      <Action label={studio==='gatherings'?'Back to gatherings':'Join instead'} subtle disabled={busy} onPress={minimiseCreate}/>
    </> : <>
      <Text style={styles.bold}>Session code</Text>
      <TextInput accessibilityLabel="Session code" autoCapitalize="characters" keyboardType="default"
        spellCheck={false} autoCorrect={false} value={code} placeholder={account.production?'Enter code or paste invite':'Enter six characters'} placeholderTextColor={grey}
        style={styles.input} editable={!busy} onChangeText={text=>setCode(sessionCode(text,account.production))}
        returnKeyType="go" onSubmitEditing={()=>{if(valid)send('join');}}/>
      {error}
      <Action label="Join session" disabled={busy || !valid} onPress={()=>send('join')}/>
      {account.userId ? <>
        {valid&&<Action label="Resume as host" subtle disabled={busy} onPress={()=>send('resume')}/>}
        <Action label="Host a session" subtle disabled={busy} onPress={()=>{setCreating(true);setMessage('');}}/>
      </> : account.configured ? <Action label="Sign in to host" subtle disabled={busy} onPress={()=>account.signIn(code)}/> : null}
      {!!account.error && <Text style={styles.note}>{account.error}</Text>}
    </>}
  </>;
}
