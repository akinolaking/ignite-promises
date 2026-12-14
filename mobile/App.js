import React, {useState,useRef,useEffect} from 'react';
import {View,Text,TextInput,Pressable,ScrollView,StyleSheet,Linking,ActivityIndicator,
  AppState,Alert,KeyboardAvoidingView,Platform,Switch,BackHandler} from 'react-native';
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context';
import {StatusBar} from 'expo-status-bar';
import {useFonts} from 'expo-font';
import {DMSans_400Regular} from '@expo-google-fonts/dm-sans/400Regular';
import {DMSans_700Bold} from '@expo-google-fonts/dm-sans/700Bold';
import {Newsreader_500Medium} from '@expo-google-fonts/newsreader/500Medium';
import Feather from '@expo/vector-icons/Feather';
import {Accounts} from './Account';
import {Today} from './Today';
import {Landscape,CardStudio} from './Art';
import {Live} from './Live';
import {moods} from '../catalogue.mjs';
import {fallback} from '../matching.mjs';
import {chooseReading} from '../pairings.mjs';

const blue='#414FE7',ink='#121A34',mist='#F3F6FC',grey='#576580';
const tabs={today:'sun',journey:'book',listen:'music',you:'user'};
const plans={subscription:'Active subscription',included:'Included access',free:'Free plan',unavailable:'Plan unavailable'};
const iso=()=>{const d=new Date();return [d.getFullYear(),d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,'0')).join('-');};
const open=url=>Linking.openURL(url).catch(()=>Alert.alert('Couldn’t open this link.'));
const artistLink=m=>m.spotifyUrl||(m.trackId?'https://open.spotify.com/track/'+m.trackId:
  'https://open.spotify.com/search/'+encodeURIComponent(m.song+' '+m.artist));
function Btn({text,press,icon,light=false,flat=false,disabled=false}){
  const color=flat?blue:light?ink:'white';
  return <Pressable onPress={press} disabled={disabled} accessibilityRole="button"
    style={({pressed})=>[s.btn,light&&s.soft,flat&&s.flat,{opacity:disabled?.45:pressed?.73:1}]}>
    {icon&&<Feather name={icon} size={20} color={color}/>}<Text style={[s.bold,{color,textAlign:'center'}]}>{text}</Text>
  </Pressable>;
}
function Heading({children,white=false}){
  return <Text accessibilityRole="header" style={[s.h,white&&s.white]}>{children}</Text>;
}
function Song({m}){
  return <Pressable onPress={()=>open(artistLink(m))} accessibilityRole="link" style={s.row}>
    <Feather name="music" size={24} color={blue}/><View style={s.grow}>
    <Text style={s.bold}>{m.song}</Text><Text style={s.note}>{m.artist} · Spotify</Text></View>
    <Feather name="arrow-up-right" size={20} color={grey}/></Pressable>;
}
function Screen({account:a}){
  const [page,setPage]=useState('today'), [profile,setProfile]=useState({name:a.name,scene:'blue',showScore:true,goal:5,...a.profile});
  const [entries,setEntries]=useState(a.history), [draft,setDraft]=useState(''), [voice,setVoice]=useState(false);
  const [options,setOptions]=useState([]), [choice,setChoice]=useState(null), [media,setMedia]=useState(null);
  const [day,setDay]=useState(null),[note,setNote]=useState(''),[prefs,setPrefs]=useState(profile);
  const [status,setStatus]=useState(''), [busy,setBusy]=useState(false);
  const [live,setLive]=useState(null), [refreshing,setRefreshing]=useState(false);
  const identifiers=useRef({guests:new Map(), pending:null});
  const mic=useRef(null),stop=useRef(null),generation=useRef(0),previous=useRef('today');
  const saved=entries.find(e=>e.day===day), dark=page==='voice'&&a.adFree;
  const cancel=()=>{mic.current?.abort();mic.current=null;stop.current=null;};
  function go(next){
    generation.current++;
    cancel();setStatus('');
    if(tabs[next]){
      setDraft('');setVoice(false);setChoice(null);setOptions([]);setMedia(null);setNote('');
      setPrefs(profile);
    }
    if(next==='check'||next==='all')setChoice(null);
    if(next==='voice'&&!a.adFree)next='gate';
    setPage(next);
  }
  function back(){
    if(busy)return;
    go(({reading:previous.current,loading:previous.current,studio:'reading',reflection:'reading',
      options:'type',all:'check',voice:'check',gate:'check',type:'check'})[page]||'today');
  }
  useEffect(()=>{
    const sub=BackHandler.addEventListener('hardwareBackPress',()=>{
      if(page==='today')return false;
      back();return true;
    });
    return ()=>sub.remove();
  });
  useEffect(()=>{
    const sub=AppState.addEventListener('change',state=>{
      if(state==='background'&&mic.current){cancel();setStatus('');}
    });
    return ()=>{sub.remove();cancel();generation.current++;};
  },[]);
  useEffect(()=>{
    if(page==='voice'&&!a.adFree)go('gate');
    if(page==='gate'&&a.adFree)go('voice');
  },[page,a.adFree]);
  async function refresh(){
    if(refreshing)return;
    const version=generation.current;
    setRefreshing(true);
    const access=await a.refreshAccess();
    setRefreshing(false);
    if(version===generation.current){
      if(!access||access==='unavailable')Alert.alert('Couldn’t verify your plan. Please try again.');
      else if(page!=='gate'||access==='free')Alert.alert('Access refreshed',plans[access]);
    }
  }
  function record(){
    if(!a.adFree||mic.current)return;
    const work=mic.current=new AbortController();
    setStatus('Getting ready…');
    const current=()=>mic.current===work&&!work.signal.aborted;
    const fail=err=>{if(current()){cancel();setStatus('');Alert.alert('Voice check-in',err?.message||'Please type instead.');}};
    // The speech module depends on a native build. Text and manual check-ins
    // can start without loading Whisper in Expo Go.
    let listen;
    try{({listen}=require('./speech'));}
    catch{fail(new Error('Voice is unavailable in this build. Please type instead.'));return;}
    listen({signal:work.signal,
      onProgress:text=>{if(current()){stop.current=null;setStatus(text||'Preparing voice…');}},
      onReady:finish=>{if(current()){stop.current=finish;setStatus('Listening…');}},
      onText:text=>{
        if(!current())return;
        if(!text?.trim()){fail(new Error('No words came through. Try again.'));return;}
        setVoice(true);setDraft(text.trim());go('type');
      },onError:fail
    }).catch(fail);
  }
  function finish(){
    const fn=stop.current;stop.current=null;setStatus('Writing it down…');
    Promise.resolve().then(()=>fn?.()).catch(()=>{cancel();setStatus('');});
  }
  function find(){
    const result=fallback(draft);
    if(result.source==='support'){setDraft('');setVoice(false);go('support');return;}
    setChoice(null);setOptions(result.options);go(result.options.length?'options':'all');
  }
  async function show(id,entry){
    const selected=chooseReading(id,entries,undefined,entry?.ref);
    if(!selected)return;
    previous.current=entry?'journey':'today';setDraft('');setVoice(false);setOptions([]);
    go('loading');const version=generation.current;
    const item={...selected,version:'WEB',attribution:'World English Bible · Public Domain',
      bibleUrl:'https://www.bible.com/bible/206/'+selected.chapter};
    try{
      const extra=await a.api('/api/media?id='+selected.key);
      if(extra.ref===item.ref&&extra.verse&&/^https:\/\/open\.spotify\.com\//.test(extra.spotifyUrl)
        &&/^https:\/\/www\.bible\.com\//.test(extra.bibleUrl)){
        for(const k of ['song','artist','spotifyUrl','verse','bibleUrl','version','attribution']){
          if(typeof extra[k]==='string')item[k]=extra[k];
        }
      }
    }catch{/* A missing provider is covered by the offline catalogue. */}
    if(generation.current!==version)return;
    const date=entry?.day||iso();
    setMedia(item);setDay(date);setNote(entries.find(e=>e.day===date)?.reflection||'');go('reading');
  }
  async function write(task){
    if(busy)return;
    setBusy(true);
    try{await task();}catch(err){if(!err.paused)Alert.alert('Couldn’t save your changes. Please try again.');}
    finally{setBusy(false);}
  }
  function save(){
    write(async()=>{
      const data={moodId:media.id,day,ref:media.ref};
      if(page==='reflection'&&note.trim())data.reflection=note.trim();
      const next=a.sync?await a.api('/api/entries','POST',data):{reflection:saved?.reflection||'',...data};
      setEntries([next,...entries.filter(e=>e.day!==day)].sort((x,y)=>y.day.localeCompare(x.day)));go('journey');
    });
  }
  function clear(){
    Alert.alert('Clear Journey?','This removes all saved days and reflections.',[
      {text:'Cancel',style:'cancel'},{text:'Delete all',style:'destructive',onPress:()=>write(async()=>{
        if(a.sync)await a.api('/api/entries','DELETE');setEntries([]);
      })}]);
  }
  function content(){
    switch(page){
      case 'today':return <Today {...profile} entries={entries} go={go} live={!!live}/>;
      case 'live':return <Live account={a} session={live} setSession={setLive} identifiers={identifiers}
        onBusy={setBusy} onExit={()=>go('today')} onCheck={()=>go('check')}/>;
      case 'check':return <>
        <Heading>How is your heart today?</Heading>
        <View style={s.grid}>{moods.slice(0,6).map((m,i)=>
          <Pressable key={m.id} accessibilityRole="button" accessibilityState={{selected:choice===m.id}}
            onPress={()=>setChoice(m.id)} style={[s.mood,choice===m.id&&s.selected]}>
            <View style={[s.fg,{backgroundColor:['#B9C8FF','#FFCF60','#86E6CD','#FFAD9F','#D6B1F9','#87CAFF'][i]}]}>
              <Feather name={['frown','smile','smile','meh','meh','frown'][i]} color={ink} size={31}/>
            </View><Text style={[s.bold,{fontSize:14}]}>{m.label}</Text>
          </Pressable>)}</View>
        <Btn text="Describe how I feel" light icon="edit-3" press={()=>go('type')}/>
        <Btn text="Use voice" icon="mic" light press={()=>go('voice')}/>
        <Btn text="More feelings" flat press={()=>go('all')}/>
        <Btn text="Continue" disabled={!choice} press={()=>show(choice)}/>
      </>;
      case 'type':return <>
        <Heading>{voice?'Does this sound right?':'What’s on your mind?'}</Heading>
        <TextInput style={s.input} accessibilityLabel="Your words" multiline textAlignVertical="top"
          placeholder="I’ve been thinking about…" placeholderTextColor={grey} maxLength={500} autoCorrect={false}
          spellCheck={false} value={draft} onChangeText={setDraft}/>
        <Text style={s.note}>{draft.length} / 500</Text>
        <Btn text="Find my feeling" disabled={!draft.trim()||draft.length>500} press={find}/>
        <Btn text={voice?'Record again':'Use my voice'} light icon="mic" press={()=>go('voice')}/>
        <Btn text="Choose a feeling myself" flat press={()=>go('check')}/>
      </>;
      case 'gate':return <>
        <Heading>{!a.userId&&a.configured?'Sign in to use voice.':'Voice isn’t available on this account.'}</Heading>
        {!a.userId&&a.configured&&<Btn text="Sign in" press={()=>a.signIn()}/>}
        {!!a.userId&&<Btn text={refreshing?'Checking…':'Refresh access'} disabled={refreshing} press={refresh}/>}
        {!!a.error&&<Text style={s.note}>{a.error}</Text>}
        <Btn text="Type instead" light press={()=>go('type')}/>
      </>;
      case 'voice':return <View style={s.voice}>
        <Heading white>{stop.current?'Listening…':status||'Take a breath.\nI’m here.'}</Heading>
        {!status&&<Text style={[s.text,s.white]}>Speak for up to a minute.</Text>}
        {(!status||stop.current)?<Pressable accessibilityLabel={stop.current?'Finish recording':'Tap to speak'}
          accessibilityRole="button" onPress={stop.current?finish:record} style={s.mic}>
          <Feather name={stop.current?'square':'mic'} size={36} color="white"/>
        </Pressable>:<ActivityIndicator size="large" color="white"/>}
        <Text style={[s.bold,s.white]}>{stop.current?'Finish':status?'':'Tap to speak'}</Text>
        {status?<Btn text="Cancel" light press={()=>go('voice')}/>:<Btn text="Type instead" light press={()=>go('type')}/>}
      </View>;
      case 'support':return <><Heading>You deserve support right now.</Heading><Text style={s.text}>If you may be in immediate danger, contact local emergency services now.</Text><Text style={s.text}>Can you reach someone you trust and ask them to stay with you?</Text><Btn text="Back to Today" press={()=>go('today')}/></>;
      case 'options':
      case 'all':return <>
        <Heading>What feels closest?</Heading>
        {(page==='all'?moods:options).map((m,i)=><Pressable key={m.id} onPress={()=>setChoice(m.id)}
          accessibilityRole="radio" accessibilityState={{checked:choice===m.id}} style={[s.option,choice===m.id&&s.selected]}>
          <View style={s.tile}><Landscape scene={['blue','purple','green','night'][i%4]}/></View>
          <View style={s.grow}><Text style={s.bold}>{m.label}</Text><Text style={s.note}>{m.hint}</Text></View>
          <Feather name={choice===m.id?'check-circle':'circle'} size={20} color={choice===m.id?blue:grey}/>
        </Pressable>)}
        {page==='options'&&<Btn text="None of these fit" flat press={()=>go('all')}/>}
        <Btn text="See my Promise" disabled={!choice} press={()=>show(choice)}/>
      </>;
      case 'loading':return <ActivityIndicator color={blue} size="large"/>;
      case 'reading':return <>
        <View style={s.reading}>
          <Landscape scene={profile.scene}/><View style={s.shade}/>
          <Text style={[s.bold,s.white]}>{media.label}</Text>
          <Text style={s.verse}>{media.verse}</Text>
          <Pressable accessibilityRole="link" onPress={()=>open(media.bibleUrl)}><Text style={[s.bold,s.white]}>{media.ref} · {media.version} ↗</Text></Pressable>
          <Btn text="Make a card" light press={()=>go('studio')}/>
        </View>
        <Text style={s.bold}>A prayer for today</Text><Text style={s.text}>{media.prayer}</Text><Song m={media}/>
        {saved?.ref===media.ref?<Btn text="View in Journey" press={()=>go('journey')}/>:
          <Btn text={saved?'Replace today’s Promise':a.sync?'Save to Journey':'Keep for this session'} press={save} disabled={busy}/>}
        <Btn text={saved?.reflection?'Read reflection':'Write a reflection'} flat press={()=>go('reflection')}/>
        <Text style={s.note}>{media.attribution}</Text>
      </>;
      case 'reflection':return <><Heading>What stands out?</Heading><Text style={s.bold}>{media.ref}</Text>
        <TextInput value={note} onChangeText={setNote} style={s.input} multiline textAlignVertical="top"
          maxLength={2000} autoCorrect={false} spellCheck={false} accessibilityLabel="Reflection"/>
        <Btn text={a.sync?'Save to Journey':'Keep for this session'} press={save} disabled={busy||!note.trim()}/></>;
      case 'journey':return <><Heading>Your days.</Heading>
        {!entries.length&&<><Text style={s.text}>Save a Promise to see it here.</Text><Btn text="Check in" press={()=>go('check')}/></>}
        {entries.map(e=><Pressable key={e.day} style={s.row} onPress={()=>show(e.moodId,e)} accessibilityRole="button">
          <View style={s.grow}><Text style={s.bold}>{moods.find(m=>m.id===e.moodId)?.label}</Text>
          <Text style={s.note}>{e.ref}</Text></View><Text style={s.note}>{e.day}</Text>
          <Feather name="chevron-right" color={blue} size={20}/></Pressable>)}
      </>;
      case 'listen':return <><Heading>Songs for today.</Heading>
        {[...new Set([...entries.map(e=>e.moodId),...moods.map(m=>m.id)])].map(id=>{
          const item=chooseReading(id,[],undefined,entries.find(e=>e.moodId===id)?.ref);
          return item?<Song key={item.key} m={item}/>:null;
        })}
      </>;
      case 'you':return <>
        <Heading>{profile.name||'Your space'}</Heading>
        {!a.userId&&a.configured&&<><Btn text="Sign in" press={()=>a.signIn()}/><Btn text="Sign up" light press={()=>a.signUp()}/></>}
        {!!a.userId&&<>
          <Text style={s.bold}>{plans[a.access]}</Text>
          <Btn text={refreshing?'Checking…':'Refresh access'} icon="refresh-cw" light disabled={busy||refreshing} press={refresh}/>
        </>}
        {!!a.error&&<Text style={s.note}>{a.error}</Text>}
        <Text style={s.bold}>Your first name</Text>
        <TextInput style={[s.input,{minHeight:54}]} accessibilityLabel="First name" maxLength={80} value={prefs.name}
          onChangeText={name=>setPrefs({...prefs,name})}/>
        <Text style={s.bold}>Weekly goal</Text>
        <View style={s.spread}>{[1,2,3,4,5,6,7].map(goal=><Pressable accessibilityRole="button"
          key={goal} onPress={()=>setPrefs({...prefs,goal})} accessibilityLabel={goal+' days'}
          style={[s.day,goal===prefs.goal&&s.selected]}><Text style={s.bold}>{goal}</Text></Pressable>)}</View>
        <View style={s.spread}><Text style={s.bold}>Show weekly score</Text><Switch value={prefs.showScore}
          onValueChange={showScore=>setPrefs({...prefs,showScore})} trackColor={{true:blue}}/></View>
        <Text style={s.bold}>Card background</Text>
        <View style={s.spread}>{['blue','green','purple','night'].map(scene=>
          <Pressable key={scene} accessibilityRole="button" accessibilityLabel={scene}
            accessibilityState={{selected:scene===prefs.scene}} onPress={()=>setPrefs({...prefs,scene})}
            style={[s.tile,{width:'22%'},scene===prefs.scene&&s.selected]}><Landscape scene={scene}/>
            {scene===prefs.scene&&<Feather name="check-circle" color="white" size={22} style={{margin:7}}/>}</Pressable>)}</View>
        <Btn text={a.sync?'Save settings':'Apply for this session'} disabled={busy} press={()=>write(async()=>{
          if(a.sync)await a.api('/api/me','PUT',{profile:prefs});
          setProfile(prefs);go('today');
        })}/>
        {!!entries.length&&<Btn text="Clear Journey" light press={clear} disabled={busy}/>}
        {!!a.userId&&<Btn text="Sign out" flat press={()=>a.signOut()} disabled={busy}/>}
      </>;
    }
  }
  if(a.paused)return <SafeAreaView style={s.loading}>
    <View style={s.main}>
      <Heading>Account access is paused.</Heading>
      <Btn text={refreshing?'Checking…':'Refresh access'} disabled={refreshing} press={refresh}/>
      <Btn text="Sign out" flat press={()=>a.signOut()}/>
    </View>
  </SafeAreaView>;
  return <SafeAreaView style={[s.grow,{backgroundColor:dark?'#0C1433':'white'}]}>
    <StatusBar style={dark?'light':'dark'}/>
    {page==='studio'?<CardStudio media={media} scene={profile.scene} name={profile.name} onBack={back}/>:
      <KeyboardAvoidingView style={s.grow} behavior={Platform.OS==='ios'?'padding':undefined}>
        {dark&&<><Landscape scene="night"/><View style={s.shade}/></>}
        <ScrollView key={page} keyboardShouldPersistTaps="handled" contentContainerStyle={s.main}>
          {!tabs[page]&&<Pressable accessibilityRole="button" accessibilityLabel="Back" style={[s.fg,dark&&{backgroundColor:'#FFFFFF22'}]}
            onPress={back}><Feather name="arrow-left" size={22} color={dark?'white':ink}/></Pressable>}
          {content()}
        </ScrollView>
        {!!tabs[page]&&<View style={s.tabs}>{Object.entries(tabs).map(([id,icon])=>
          <Pressable accessibilityRole="tab" accessibilityState={{selected:page===id}} onPress={()=>go(id)} key={id} style={s.tab}>
            <View style={[s.pill,id===page&&{backgroundColor:'#E9EEFF'}]}><Feather name={icon} size={22} color={id===page?blue:grey}/></View>
            <Text style={[s.bold,{fontSize:12,textTransform:'capitalize',color:id===page?blue:grey}]}>{id}</Text>
          </Pressable>)}</View>}
      </KeyboardAvoidingView>}
  </SafeAreaView>;
}
export default function App(){
  const [fonts,error]=useFonts({DMSans:DMSans_400Regular,DMBold:DMSans_700Bold,Newsreader:Newsreader_500Medium,...Feather.font});
  return <SafeAreaProvider><Accounts>{a=>a.ready&&(fonts||error)?<Screen account={a}/>:
    <View style={s.loading}><ActivityIndicator color={blue} size="large"/></View>}</Accounts></SafeAreaProvider>;
}
const s=StyleSheet.create({
  grow:{flex:1},loading:{flex:1,backgroundColor:'white',alignItems:'center',justifyContent:'center'},
  main:{flexGrow:1,gap:16,paddingHorizontal:24,paddingTop:16,paddingBottom:28,maxWidth:600,width:'100%',alignSelf:'center'},
  bold:{fontFamily:'DMBold',fontSize:16,color:ink},text:{fontFamily:'DMSans',fontSize:17,color:ink,lineHeight:26},
  note:{fontFamily:'DMSans',fontSize:14,color:grey,lineHeight:21},white:{color:'white'},
  h:{fontFamily:'Newsreader',fontSize:42,lineHeight:46,letterSpacing:-1.4,marginVertical:16,color:ink},
  btn:{flexDirection:'row',gap:10,minHeight:56,alignItems:'center',justifyContent:'center',backgroundColor:blue,
    paddingVertical:12,paddingHorizontal:20,borderRadius:32},
  soft:{backgroundColor:mist},flat:{backgroundColor:'transparent',minHeight:44},
  row:{flexDirection:'row',gap:16,paddingVertical:16,alignItems:'center',borderTopWidth:1,borderColor:'#E2E7F2'},
  grid:{flexDirection:'row',justifyContent:'space-between',flexWrap:'wrap',rowGap:12,marginBottom:10},
  mood:{width:'31%',minHeight:110,alignItems:'center',justifyContent:'center',backgroundColor:mist,
    borderRadius:20,gap:10,borderWidth:2,borderColor:'transparent'},
  fg:{width:44,height:44,backgroundColor:mist,borderRadius:22,alignItems:'center',justifyContent:'center'},
  option:{backgroundColor:mist,borderWidth:2,borderColor:'transparent',borderRadius:20,padding:12,
    alignItems:'center',flexDirection:'row',gap:12},
  tile:{width:58,height:76,borderRadius:14,overflow:'hidden'},
  input:{fontFamily:'DMSans',borderRadius:18,padding:16,minHeight:200,fontSize:17,borderWidth:1,borderColor:'#B9C8FF',color:ink},
  voice:{flex:1,justifyContent:'center',alignItems:'center',gap:32},
  mic:{width:100,height:100,alignItems:'center',justifyContent:'center',backgroundColor:blue,
    borderColor:'#CCD6FF',borderWidth:2,borderRadius:50,marginTop:26},
  reading:{overflow:'hidden',gap:28,borderRadius:24,padding:24,paddingVertical:44,backgroundColor:ink,
    alignItems:'center',justifyContent:'center',minHeight:434},
  verse:{fontFamily:'Newsreader',fontSize:32,lineHeight:38,letterSpacing:-.8,textAlign:'center',color:'white'},
  shade:{...StyleSheet.absoluteFillObject,backgroundColor:'#07133392'},
  spread:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  day:{alignItems:'center',justifyContent:'center',width:'13%',height:44,borderRadius:20,backgroundColor:mist},
  selected:{borderColor:blue,borderWidth:2,backgroundColor:'#E9EEFF'},
  tabs:{flexDirection:'row',padding:8,borderTopWidth:1,borderColor:'#E2E7F2'},
  tab:{flex:1,alignItems:'center',gap:4},pill:{borderRadius:20,paddingVertical:6,paddingHorizontal:16},
});
