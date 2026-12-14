import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { randomUUID } from 'expo-crypto';
import { moods } from '../modules/recommendations/index.mjs';
import { Landscape } from './Art';
import { sessionCode, webInvite, webRoom, publicPage } from './release.mjs';

const themes = { peace:'Peace', hope:'Hope', comfort:'Comfort', strength:'Strength', gratitude:'Gratitude', guidance:'Guidance' };
const blue='#414FE7', ink='#121A34', grey='#576580', mist='#F3F6FC';

function Action({ label, onPress, subtle=false, disabled=false }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={({ pressed })=>[styles.action, subtle && styles.subtle, {opacity:disabled ? .45 : pressed ? .72 : 1}]}>
    <Text style={[styles.bold, {color:subtle ? blue : 'white'}]}>{label}</Text>
  </Pressable>;
}

function Display({ room }) {
  const verse = moods.find(m => m.id === room.moodId);
  const rows = Object.keys(themes).filter(k => room.counts[k] >= 3).sort((a,b)=>room.counts[b]-room.counts[a]);
  return <>
    <Text accessibilityRole="header" style={styles.title}>{room.title}</Text>
    <View style={styles.hero}>
      <Landscape scene="night"/>
      <View style={styles.shade}/>
      <Text style={styles.kicker}>SESSION CODE</Text>
      <Text selectable style={styles.code} adjustsFontSizeToFit numberOfLines={1}>{room.code}</Text>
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
export function Live({ account, session, setSession, identifiers, onBusy, onCheck, onExit, initialCode, onCare }) {
  const [creating,setCreating] = useState(false);
  const [code,setCode] = useState(initialCode || '');
  const [title,setTitle] = useState('');
  const [moodId,setMoodId] = useState(null);
  const [selection,setSelection] = useState(session?.shared || null);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const {room,host,shared} = session || {};
  const browser = !room?.ended && webRoom(account.base, room?.code);
  const invite = host && !room?.ended && (webInvite(account.production, room?.code) || browser);
  const consoleURL = publicPage(account.base, '/Console.html');
  const launch = url => Linking.openURL(url).catch(()=>Alert.alert('Couldn’t open your browser. Please try again.'));
  const post = useRef(null), poll = useRef(null), alive = useRef(true);
  const {api} = account;

  useEffect(()=>{
    alive.current = true;
    return ()=>{
      alive.current = false;
      post.current?.abort();
      poll.current?.abort();
    };
  },[]);

  useEffect(()=>{
    if (!room || room.ended) return;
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
        const updated = await api('/api/live?code='+checkCode,'GET',undefined,task.signal);
        if (!closed && !task.signal.aborted && updated?.code===checkCode) {
          setSession(prev=>prev?.room.code===checkCode ? {...prev,room:updated} : prev);
          setMessage(old=>old==='Reconnecting…' ? '' : old);
        }
      } catch (err) {
        if (!closed && !task.signal.aborted) {
          if ([404,410].includes(err.status)) {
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
  }, [room?.code,room?.ended,api,setSession]);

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
        const signature=JSON.stringify([title.trim(),moodId]);
        if (ids.pending?.signature!==signature) ids.pending = { signature, requestId:randomUUID() };
        body={action,title:title.trim(),moodId,requestId:ids.pending.requestId};
      } else if (action==='share' || action==='withdraw') {
        // Reuse one token across retries, changes and rejoining in this app session.
        if (!ids.guests.has(nextCode)) ids.guests.set(nextCode,{token:randomUUID(),theme:null});
        token=ids.guests.get(nextCode);
        body={action:'share',code:nextCode,token:token.token,theme:action==='withdraw'?null:selection};
      } else if (action!=='join') body={action,code:nextCode};
      const next=await api(body?'/api/live':'/api/live?code='+nextCode,body?'POST':'GET',body,controller.signal);
      if (controller.signal.aborted) return;
      if (!next || !/^[A-Z0-9]{6}$/.test(next.code) || (action!=='create' && next.code!==nextCode) ||
          !Number.isFinite(next.total) || !next.counts) throw new Error('Invalid session');
      if (action==='create') ids.pending=null;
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
          403:'Only the host can manage this session.',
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

  const leave=()=>{setSession(null);onExit();};
  const error=message?<Text accessibilityLiveRegion="polite" style={styles.note}>{message}</Text>:null;
  if (!account.connected) return <>
    <Text style={styles.title}>Ignite Live</Text>
    <Text style={styles.note}>Live sessions aren’t available in this build yet.</Text>
    <Action label="Check in" onPress={onCheck}/>
  </>;
  if (room?.ended) return <>
    <Text style={styles.title}>This session has ended.</Text>
    <Action label="Check in" onPress={()=>{setSession(null);onCheck();}}/>
    <Action label="Done" subtle onPress={leave}/>
  </>;
  if (room) return <>
    <Display room={room}/>
    {error}
    {host && consoleURL && <Action label="Open host Console" disabled={busy} onPress={()=>launch(consoleURL+'#live='+room.code)}/>}
    {!host && browser && <Action label="Listen in browser" disabled={busy} onPress={()=>launch(browser)}/>}
    {onCare && <Action subtle label="Give my life to Christ" disabled={busy} onPress={onCare}/>}
    {host ? <>
      {invite && <Action label="Share invite" disabled={busy} onPress={async ()=>{
        try { await Share.share({message:invite}); }
        catch { Alert.alert('Couldn’t share the link.', 'Share the session code instead.'); }
      }}/>}
      <Action label="End session" disabled={busy} onPress={()=>Alert.alert('End session?','Everyone will leave this session.',[
        {text:'Cancel',style:'cancel'},{text:'End session',style:'destructive',onPress:()=>send('end')}
      ])}/>
      <Action subtle label="Back to Today" disabled={busy} onPress={onExit}/>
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
      <Action label="Leave session" subtle disabled={busy} onPress={leave}/>
    </>}
  </>;

  const valid=code.length===6;
  return <>
    <Text style={styles.title}>{creating?'Host a session':'Ignite Live'}</Text>
    {creating ? <>
      <Text style={styles.bold}>Session name</Text>
      <TextInput value={title} accessibilityLabel="Session name" maxLength={80} editable={!busy} style={styles.input}
        placeholder="Sunday service" placeholderTextColor={grey} onChangeText={setTitle}/>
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
  title:{fontFamily:'Newsreader',fontSize:36,lineHeight:41,letterSpacing:-.7,color:ink,marginVertical:12},
  bold:{fontFamily:'DMBold',fontSize:16,color:ink},note:{fontFamily:'DMSans',fontSize:15,lineHeight:22,color:grey},
  input:{borderWidth:1,borderColor:'#BCC7E8',fontSize:18,padding:16,color:ink,fontFamily:'DMSans',borderRadius:16},
  action:{backgroundColor:blue,borderRadius:32,minHeight:55,padding:12,justifyContent:'center',alignItems:'center'},
  subtle:{backgroundColor:mist},hero:{borderRadius:26,overflow:'hidden',backgroundColor:'#0C1433',alignItems:'center',padding:24,gap:12},
  shade:{...StyleSheet.absoluteFillObject,backgroundColor:'#09143799'},white:{color:'white'},
  kicker:{fontFamily:'DMBold',fontSize:12,color:'white',letterSpacing:2},
  code:{fontFamily:'DMBold',fontSize:42,letterSpacing:4,color:'white'},
  quote:{fontFamily:'Newsreader',fontSize:25,lineHeight:31,textAlign:'center',color:'white'},
  section:{gap:12,paddingVertical:4},row:{flexDirection:'row',alignItems:'center',gap:14},
  themeLabel:{fontFamily:'DMSans',fontSize:15,width:83,color:ink},
  track:{flex:1,height:7,backgroundColor:'#DFE6FA',borderRadius:6},fill:{height:7,backgroundColor:blue,borderRadius:6},
  grid:{flexDirection:'row',justifyContent:'space-between',flexWrap:'wrap',rowGap:10},
  cell:{width:'48%',alignItems:'center',justifyContent:'center',backgroundColor:mist,borderRadius:16,
    minHeight:54,padding:10,borderWidth:2,borderColor:'transparent'},
  carousel:{gap:12},card:{backgroundColor:mist,width:216,padding:14,gap:8,borderRadius:18,borderWidth:2,borderColor:'transparent'},
  chosen:{borderColor:blue,backgroundColor:'#E9EEFF'}
});
