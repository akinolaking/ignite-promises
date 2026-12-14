import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import Svg, { Path, Rect } from 'react-native-svg';
import { toQR } from '../modules/live/index.mjs';
import { randomUUID } from 'expo-crypto';
import { moods } from '../modules/recommendations/index.mjs';
import { Landscape } from './Art';
import { sessionCode, sessionInvite, webRoom, publicPage } from './release.mjs';

const themes = { peace:'Peace', hope:'Hope', comfort:'Comfort', strength:'Strength', gratitude:'Gratitude', guidance:'Guidance' };
const blue='#414FE7', ink='#121A34', grey='#576580', mist='#F3F6FC';

function Action({ label, onPress, subtle=false, disabled=false }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={({ pressed })=>[styles.action, subtle && styles.subtle, {opacity:disabled ? .45 : pressed ? .72 : 1}]}>
    <Text style={[styles.bold, {color:subtle ? blue : 'white'}]}>{label}</Text>
  </Pressable>;
}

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

const newPass=()=>randomUUID().replaceAll('-','').slice(0,12);
function HostDesk({account,room,keys,setSession}){
  const [visible,open]=useState(false),[requests,status]=useState(null),[message,notify]=useState('');
  const [verse,choose]=useState(room.moodId),[line,caption]=useState(room.caption||'');
  const [busy,pending]=useState(false),[display,reveal]=useState(false);
  const active=useRef(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  const code=room.code;
  async function change(action,values={}){
    if(active.current)return;
    const current=active.current=new AbortController();
    pending(true);notify('');
    try{
      const response=await account.api('/api/live','POST',{action,code,...values},current.signal);
      if(current.signal.aborted)return;
      if(action==='rotatePass'){
        keys.current.access={code,pass:values.pass};
        status(null);reveal(true);
        setSession(old=>old?.room.code===code?{...old,room:{...old.room,passUntil:response.until}}:old);
        notify('Pass replaced. Share it privately.');
      }else if(action==='cue'){
        notify('Shared with the room.');
        setSession(old=>old?.room.code===code?{...old,room:{...old.room,...values}}:old);
      }else status(response);
    }catch{
      if(!current.signal.aborted)notify('Couldn’t update the room. Refresh and try again.');
    }finally{if(!current.signal.aborted){active.current=null;pending(false);}}
  }
  const known=keys.current.access?.code===code&&Date.parse(room.passUntil)>Date.now();
  if(!visible)return <Action label="Manage gathering" subtle onPress={()=>{open(true);return change('roleInfo');}}/>;
  return <View style={styles.section}>
    <Action label="Close host controls" subtle onPress={()=>{open(false);reveal(false);}}/>
    {room.restricted&&<>
      <Text style={styles.bold}>Private gathering</Text>
      {known&&<Action label={display?'Hide pass':'Show private pass'} onPress={()=>reveal(!display)} subtle/>}
      {known&&display&&<Text selectable style={styles.bold}>{keys.current.access.pass}</Text>}
      <Text style={styles.note}>Send the pass separately. It expires at {new Date(room.passUntil).toLocaleString()}.</Text>
      <Action disabled={busy} label="Replace access pass" subtle onPress={()=>Alert.alert('Replace the pass?','Current requests will be cancelled. People already admitted can stay.',[
        {text:'Cancel',style:'cancel'},{text:'Replace',onPress:()=>change('rotatePass',{pass:newPass()})}
      ])}/>
    </>}
    <Action label="Refresh guest list" onPress={()=>change('roleInfo')} disabled={busy}/>
    {requests&&<>
      <Text accessibilityLiveRegion="polite" style={styles.note}>{requests.quality?.present||0} present · {requests.waiting||0} waiting</Text>
      <Action disabled={busy} label={requests.locked?'Reopen to guests':'Lock new admissions'} onPress={()=>change(requests.locked?'unlock':'lock')} subtle/>
      {!!requests.pending?.length&&<Text style={styles.note}>Confirm the guest number with the person before admitting them.</Text>}
      {requests.pending?.map(visitor=><View key={visitor} style={styles.section}>
        <Action disabled={busy||requests.locked} label={'Admit guest '+visitor.slice(0,6)} onPress={()=>change('approveGuest',{listener:visitor})}/>
        <Action disabled={busy} label={'Decline guest '+visitor.slice(0,6)} subtle onPress={()=>change('removeGuest',{listener:visitor})}/>
      </View>)}
    </>}
    <Text style={styles.bold}>Guide the room</Text>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.carousel}>
      {moods.map(m=><Pressable key={m.id} accessibilityRole="button" accessibilityState={{selected:m.id===verse}}
        style={[styles.card,m.id===verse&&styles.chosen]} onPress={()=>choose(verse===m.id?null:m.id)}>
        <Text style={styles.bold}>{m.ref}</Text><Text style={styles.note}>{m.verse}</Text>
      </Pressable>)}
    </ScrollView>
    <TextInput value={line} onChangeText={caption} accessibilityLabel="Public caption or prayer" maxLength={240}
      style={styles.input} placeholder="Public caption or prayer" placeholderTextColor={grey}/>
    <Action label="Share with everyone" disabled={busy} onPress={()=>change('cue',{moodId:verse??null,caption:line.trim()||null})}/>
    {!!message&&<Text style={styles.note} accessibilityLiveRegion="polite">{message}</Text>}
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
export function Live({ backRef, account, session, setSession, identifiers, onBusy, onCheck, onExit, exitLabel='Back to Today', initialCode, onCare }) {
  const [creating,setCreating] = useState(false);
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
  const consoleURL = publicPage(account.base, '/Console.html');
  const launch = url => Linking.openURL(url).catch(()=>Alert.alert('Couldn’t open your browser. Please try again.'));
  const post = useRef(null), poll = useRef(null), alive = useRef(true);
  const {api} = account;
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

  async function send(action) {
    if (!alive.current || post.current) return;
    const controller=post.current=new AbortController();
    poll.current?.abort();
    setBusy(true);onBusy(true);setMessage('');
    try {
      const nextCode=room?.code || code;
      let body,token;
      const ids=identifiers.current;
      if (action==='create') {
        const signature=JSON.stringify([title.trim(),moodId,restricted,hostLabel.trim()]);
        if (ids.pending?.signature!==signature) ids.pending = { signature, requestId:randomUUID(),pass:restricted?newPass():null };
        body={action,title:title.trim(),moodId,requestId:ids.pending.requestId,...(restricted?{pass:ids.pending.pass}:{}),
          ...(hostLabel.trim()?{hostLabel:hostLabel.trim()}:{})};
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
      }
      if(action==='requestAccess'&&next.needsPass)setMessage('Check the pass or ask the host for a new one.');
      if(!next.needsPass)setPass('');
      if (token) token.theme=body.theme;
      const newShared=ids.guests.get(next.code)?.theme || null;
      setSelection(newShared);
      setSession({room:next,host:!!host || action==='create' || action==='resume',shared:newShared});
      if (next.ended) ids.guests.delete(next.code);
    } catch (err) {
      if (!controller.signal.aborted) {
        if (room && [404,410].includes(err.status)) setSession({...session,room:{...room,ended:true}});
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

  const leave=()=>{setPass('');showQR(false);void depart();setSession(null);onExit();};
  useEffect(()=>{
    if(!backRef)return;
    backRef.current=()=>{
      if(busy)return;
      if(creating&&!room){setCreating(false);setMessage('');return;}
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
    <Text style={styles.note}>Live sessions aren’t available in this build yet.</Text>
    <Action label="Check in" onPress={onCheck}/>
  </>;
  if (room?.ended) return <>
    <Text accessibilityRole="header" style={styles.title}>This session has ended.</Text>
    <Action label="Check in" onPress={()=>{setSession(null);onCheck();}}/>
    <Action label="Done" subtle onPress={leave}/>
  </>;
  if(room&&!host&&room.needsPass)return <>
    <Text style={styles.title}>Private gathering</Text>
    <Text style={styles.note}>Ask the host for the 12-character pass.</Text>
    <TextInput style={styles.input} value={pass} secureTextEntry autoCorrect={false} autoCapitalize="none" maxLength={12}
      accessibilityLabel="Access pass" onChangeText={setPass}/>
    {error}
    <Action label="Request entry" disabled={busy||!/^[a-f0-9]{12}$/i.test(pass)} onPress={()=>send('requestAccess')}/>
    <Action label="Leave waiting room" subtle disabled={busy} onPress={leave}/>
  </>;
  if (room && !host && room.admissionRequired && !room.admitted) return <>
    <Text accessibilityRole="header" style={styles.title}>{room.title}</Text>
    <Text accessibilityLiveRegion="polite" style={styles.bold}>
      {room.pendingApproval?'Waiting for the host · guest '+room.visitor.slice(0,6):room.scheduled?'Starting '+new Date(room.startsAt).toLocaleString():room.locked?'Admissions paused':'You’re number '+room.position+' in the queue'}
    </Text>
    <Text style={styles.note}>We’ll let you in automatically when a place opens.</Text>
    {error}
    <Action label="Leave waiting room" subtle disabled={busy} onPress={leave}/>
  </>;
  if (room) return <>
    <Display room={room}/>
    {room.scheduled && <Text style={styles.note}>Scheduled for {new Date(room.startsAt).toLocaleString()}</Text>}
    {room.visitor && <Text style={styles.note}>Guest {room.visitor.slice(0,6)}</Text>}
    {error}
    {host && consoleURL && <Action label="Open host Console" disabled={busy} onPress={()=>launch(consoleURL+'#live='+room.code)}/>}
    {!host && room.admitted && room.playback?.startsWith('https://media.mypromises.xyz/v1/') &&
      <DeviceAudio key={room.playback.split('?')[0]} playback={room.playback} report={metrics=>
        api('/api/live','POST',{action:'quality',code:room.code,token:visitor(room.code).token,metrics}).catch(()=>{})}/>}
    {!host && browser && !room.playback && <Action label="Listen in browser" disabled={busy} onPress={openAudio}/>}
    {onCare && <Action subtle label="Give my life to Christ" disabled={busy} onPress={onCare}/>}
    {host ? <>
      <HostDesk key={room.code} account={account} room={room} keys={identifiers} setSession={setSession}/>
      {invite&&<Action label={qr?'Hide QR code':'Show QR code'} subtle onPress={()=>showQR(!qr)}/>}
      {invite&&qr&&<RoomQR invite={invite}/>}
      {invite && <Action label="Share invite"  disabled={busy} onPress={async ()=>{
        try { await Share.share({message:invite}); }
        catch { Alert.alert('Couldn’t share the link.', 'Share the session code instead.'); }
      }}/>}
      <Action label="End session" disabled={busy} onPress={()=>Alert.alert('End session?','Everyone will leave this session.',[
        {text:'Cancel',style:'cancel'},{text:'End session',style:'destructive',onPress:()=>send('end')}
      ])}/>
      <Action subtle label={exitLabel} disabled={busy} onPress={onExit}/>
    </> : <>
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
      <Text style={styles.bold}>Shared verse · optional</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.carousel}>
        {moods.map(m=><Pressable accessibilityRole="button" key={m.id} disabled={busy}
          accessibilityState={{selected:moodId===m.id}} style={[styles.card,moodId===m.id&&styles.chosen]}
          onPress={()=>setMoodId(moodId===m.id?null:m.id)}>
          <Text style={styles.bold}>{m.ref}</Text><Text style={styles.note}>{m.verse}</Text>
        </Pressable>)}
      </ScrollView>
      {error}
      <Action label="Start session" disabled={busy || !title.trim()} onPress={()=>send('create')}/>
      <Action label="Join instead" subtle disabled={busy} onPress={()=>{setCreating(false);setMessage('');}}/>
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
      </> : account.configured ? <Action label="Sign in to host" subtle disabled={busy} onPress={()=>account.signIn()}/> : null}
      {!!account.error && <Text style={styles.note}>{account.error}</Text>}
    </>}
  </>;
}

const styles=StyleSheet.create({
  title:{fontFamily:'Newsreader',fontSize:31,lineHeight:38,letterSpacing:-.3,color:ink,marginVertical:12},
  bold:{fontFamily:'DMBold',fontSize:16,lineHeight:23,color:ink},note:{fontFamily:'DMSans',fontSize:15,lineHeight:22,color:grey},
  input:{borderWidth:1,borderColor:'#7787AA',fontSize:18,padding:16,color:ink,fontFamily:'DMSans',borderRadius:16},
  action:{backgroundColor:blue,borderRadius:32,minHeight:55,padding:12,justifyContent:'center',alignItems:'center'},
  subtle:{backgroundColor:mist},hero:{borderRadius:26,overflow:'hidden',backgroundColor:'#0C1433',alignItems:'center',padding:24,gap:12},
  shade:{...StyleSheet.absoluteFill,backgroundColor:'#09143799'},white:{color:'white'},
  kicker:{fontFamily:'DMBold',fontSize:13,color:'white',letterSpacing:1},
  code:{fontFamily:'DMBold',fontSize:37,letterSpacing:3,fontVariant:['tabular-nums'],color:'white'},
  quote:{fontFamily:'Newsreader',fontSize:25,lineHeight:35,textAlign:'center',color:'white'},
  section:{gap:12,paddingVertical:4},row:{flexDirection:'row',alignItems:'center',gap:14},
  themeLabel:{fontFamily:'DMSans',fontSize:15,lineHeight:22,flexShrink:1,minWidth:78,color:ink},
  track:{flex:1,height:7,backgroundColor:'#DFE6FA',borderRadius:6},fill:{height:7,backgroundColor:blue,borderRadius:6},
  grid:{flexDirection:'row',justifyContent:'space-between',flexWrap:'wrap',rowGap:10},
  cell:{width:'48%',alignItems:'center',justifyContent:'center',backgroundColor:mist,borderRadius:16,
    minHeight:54,padding:10,borderWidth:2,borderColor:'transparent'},
  carousel:{gap:12},card:{backgroundColor:mist,width:216,padding:14,gap:8,borderRadius:18,borderWidth:2,borderColor:'transparent'},
  chosen:{borderColor:blue,backgroundColor:'#E9EEFF'}
});
