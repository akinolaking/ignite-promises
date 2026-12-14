import React, {useState,useRef,useEffect,useCallback} from 'react';
import {View,Text,TextInput,Pressable,ScrollView,StyleSheet,Linking,ActivityIndicator,
  AppState,Alert,KeyboardAvoidingView,Modal,Platform,Switch,BackHandler,useWindowDimensions,Share} from 'react-native';
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context';
import {StatusBar} from 'expo-status-bar';
import {useFonts} from 'expo-font';
import {DMSans_400Regular} from '@expo-google-fonts/dm-sans/400Regular';
import {DMSans_500Medium} from '@expo-google-fonts/dm-sans/500Medium';
import {Newsreader_400Regular} from '@expo-google-fonts/newsreader/400Regular';
import Feather from '@expo/vector-icons/Feather';
import {Accounts,offlineGuest} from './Account';
import {Billing} from './Billing';
import {Today} from './Today';
import {ModelPack} from './ModelPack';
import {Landscape,CardStudio} from './Art';
import {Live} from './Live';
import {Partners} from './Partners';
import {Welcome} from './Welcome';
import {MemberGate,MemberCentre,Notices,DeleteAccount} from './MemberCare';
import {MinisterConsole} from './MinisterConsole';
import {Journey,exportJournal} from './Journal';
import {journeyPages,visibleHistory} from './journeyPages.mjs';
import {inviteCode} from './release.mjs';
import * as SecureStore from 'expo-secure-store';
import {addNetworkStateListener,getNetworkStateAsync} from 'expo-network';
import {moods,chooseReading,localMedia,resolveMedia,readerUrl,translations,readingReason,loadChapter,preparePrayer,songSuggestions} from '../modules/recommendations/index.mjs';
import {fallback, needsSupport, personaliseOptions} from '../modules/checkin/index.mjs';
import {feelingNames,toggleFeeling,snapshot,mergeEntry,saveEntry,savePreferences,clearEntries,journalLimit,characterCount} from '../modules/journey/index.mjs';

const blue='#3445CC',ink='#121A34',mist='#EFF3FC',grey='#52607A',surface='#F8FAFF';
const tabs={today:'sun',journey:'book',listen:'music',you:'user'};
const tabLabels={today:'Today',journey:'Journey',listen:'Listen',you:'You'};
const moodArt=[
  {icon:'cloud',tone:'#E2E9FF'},{icon:'sun',tone:'#FCE8B6'},{icon:'wind',tone:'#D8F2EA'},
  {icon:'compass',tone:'#F4E2DE'},{icon:'moon',tone:'#ECE2F9'},{icon:'droplet',tone:'#DEF0FB'},
];
const sectionNames={check:'Check in',type:'Your words',voice:'Voice check-in',gate:'Voice check-in',all:'All feelings',
  options:'Your check-in',reading:'Your Promise',loading:'Your Promise',reflection:'Reflection',live:'Ignite Live',
  host:'Host studio',ministry:'Minister inbox',
  report:'Report a prayer',care:'Prayer and support',partners:'Prayer partners',requests:'Requests',notices:'Data choices',
  models:'Model settings',support:'Support',signup:'Create account',offlineDraft:'Offline draft'};
const plans={subscription:'Active subscription · Promises Pro',included:'Promises Pro · Included access',free:'Free plan',unavailable:'Plan unavailable'};
const iso=()=>{const d=new Date();return [d.getFullYear(),d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,'0')).join('-');};
const open=url=>Linking.openURL(url).catch(()=>Alert.alert('Couldn’t open this link.'));
const artistLink=m=>m.spotifyUrl||(m.trackId?'https://open.spotify.com/track/'+m.trackId:
  'https://open.spotify.com/search/'+encodeURIComponent(m.song+' '+m.artist));
function Btn({text,press,icon,light=false,flat=false,disabled=false}){
  const color=flat?blue:light?ink:'white';
  return <Pressable onPress={press} disabled={disabled} accessibilityRole="button"
    accessibilityState={{disabled}} android_ripple={{color:light||flat?'#DDE5FD':'#6879EC'}}
    style={({pressed})=>[s.btn,light&&s.soft,flat&&s.flat,{opacity:disabled?.45:pressed?.78:1}]}>
    {icon&&<Feather name={icon} size={20} color={color}/>}<Text style={[s.bold,{color,textAlign:'center',flexShrink:1}]}>{text}</Text>
  </Pressable>;
}
function Heading({children,white=false}){
  return <Text accessibilityRole="header" style={[s.h,white&&s.white]}>{children}</Text>;
}
function Song({m,available=true}){
  return <Pressable onPress={()=>open(artistLink(m))} accessibilityRole="link"
    disabled={!available} accessibilityState={{disabled:!available}} style={s.row}>
    <Feather name="music" size={24} color={blue}/><View style={s.grow}>
    <Text style={s.bold}>{m.song}</Text><Text style={s.note}>{m.artist} · Spotify</Text>
    {!!m.songReason&&<Text style={s.note}>{m.songReason}</Text>}</View>
    <Feather name="arrow-up-right" size={20} color={grey}/></Pressable>;
}
function MoreSongs({media,api,available}){
  const [songs,setSongs]=useState(()=>songSuggestions(media));
  useEffect(()=>{
    let current=true;
    const controller=new AbortController();
    const request=path=>api(path,'GET',undefined,controller.signal);
    const local=songSuggestions(media);
    setSongs(local);
    if(available)Promise.all(local.map(song=>resolveMedia(song,request).catch(()=>song))).then(results=>{
      if(current)setSongs(results.map((song,i)=>({...song,songReason:local[i].songReason})));
    });
    return ()=>{current=false;controller.abort();};
  },[media,api,available]);
  return songs.map(song=><Song key={song.key} m={song} available={available}/>);
}
function Versions({value,onSelect,disabled}) {
  return <View style={s.wrap} accessibilityRole="radiogroup" accessibilityLabel="Bible translation">
    {translations.map(version=><Pressable key={version} accessibilityRole="radio"
      accessibilityLabel={version==='AMP'?'AMP · Amplified Bible':version} accessibilityState={{checked:value===version,disabled}}
      onPress={()=>onSelect(version)} disabled={disabled} style={[s.chip,value===version&&s.selected]}>
      <Text style={[s.bold,{fontSize:15}]}>{version}</Text>
    </Pressable>)}
  </View>;
}

const moodName = id => moods.find(item=>item.id===id)?.label;
function Chapter({media,api}){
  const [result,setResult]=useState(null);
  const [busy,setBusy]=useState(false);
  const active=useRef(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  async function read(){
    if(result){setResult(null);return;}
    const job=active.current=new AbortController();
    setBusy(true);
    try{
      const chapter=await loadChapter(media,'WEB',path=>api(path,'GET',undefined,job.signal));
      if(job.signal.aborted)return;
      if(!chapter)throw Error('Unavailable');
      setResult(chapter);
    }catch{
      if(!job.signal.aborted)Alert.alert('Couldn’t open this chapter.', 'Try again or open the passage on Bible.com.');
    }finally{if(!job.signal.aborted)setBusy(false);}
  }
  return <>
    <Btn text={busy?'Opening…':result?'Close chapter':'Read chapter · WEB'} light icon="book" press={read} disabled={busy}/>
    {result&&<View style={{gap:12}}>
      <Text accessibilityRole="header" style={s.bold}>{result.title}</Text>
      <Text selectable style={s.text}>{result.text}</Text>
      <Text style={s.note}>{result.attribution}</Text>
      <Btn text="Back to prayer" flat press={read}/>
    </View>}
  </>;
}

const defaultDisplay={large:false,contrast:false,still:false};
const displayKey='promises.display.v1';
const guestMessage='Only for this session. Closing the app or signing in clears guest entries.';
function DisplaySettings({display,change}){
  return <View style={{gap:12}}>
    <Text accessibilityRole="header" style={s.section}>Reading and display</Text>
    <Text style={s.note}>On this device</Text>
    {[['large','Larger reading text'],['contrast','Stronger contrast'],['still','Reduce motion']].map(([key,label])=>
      <View key={key} style={s.spread}><Text style={[s.bold,s.grow]}>{label}</Text>
      <Switch accessibilityLabel={label} value={display[key]} onValueChange={value=>change({...display,[key]:value})} trackColor={{true:blue}}/></View>)}
    <View style={[s.sample,display.contrast&&{backgroundColor:ink}]}>
      <Text style={[s.text,display.large&&s.largeText,display.contrast&&s.white]}>God is our refuge and strength, a very present help in trouble.</Text>
      <Text style={[s.note,display.contrast&&s.white]}>Psalm 46:1 · WEB</Text>
    </View>
    <Btn text="Reset reading options" flat press={()=>change(defaultDisplay)}/>
  </View>;
}
function Screen({account:a,home,setHome,invite,clearInvite,initialRoute,returnPage,display,changeDisplay,chooseOffline}){
  const [accepted,setAccepted]=useState(false);
  const [saveError,setSaveError]=useState('');
  const [keepOffline,setKeepOffline]=useState(false);
  const [disconnected,setDisconnected]=useState(false);
  const [offlineDraft,setOfflineDraft]=useState(null);
  const [offlineError,setOfflineError]=useState('');
  const [accessDraft,setAccessDraft]=useState(display);
  const {width,fontScale}=useWindowDimensions();
  const narrow=width/fontScale<315;
  const largeTabs=width/fontScale<310;
  const [editing,setEditing]=useState(false);
  const liveBack=useRef(null),studioBack=useRef(null),liveFrom=useRef(initialRoute.from||'today'),careGuard=useRef(null);
  const ministryBack=useRef(null);
  const checkFrom=useRef('today'),typeFrom=useRef('check'),voiceFrom=useRef('check');
  const [page,setPage]=useState(initialRoute.page), [profile,setProfile]=useState({name:a.name,scene:'blue',showScore:true,goal:5,...a.profile});
  const [rows,setEntries]=useState(a.history), [draft,setDraft]=useState(''), [voice,setVoice]=useState(false);
  const [before,setBefore]=useState(a.nextBefore), [locked,setLocked]=useState(a.lockedCount||0);
  const [inputCode,setInputCode]=useState(initialRoute.code||'');
  const [today,setToday]=useState(iso);
  const entries=visibleHistory(rows,a.adFree,today);
  const oldAccess=useRef(a.adFree);
  const syncGeneration=useRef(0);
  const [listening,setListening]=useState(false);
  const [reader,setReader]=useState(profile.translation||'KJV');
  const [careSource,setCareSource]=useState('you');
  const [options,setOptions]=useState([]), [choices,setChoices]=useState([]), [media,setMedia]=useState(null);
  const [ownFeeling,setOwnFeeling]=useState(''), [edit,setEdit]=useState('');
  const [why,setWhy]=useState(false), [editionEdited,setEditionEdited]=useState(false);
  const filters=useRef({search:'',year:'',period:'week'});
  const allFrom=useRef('check'), preferences=useRef({}), matchedWords=useRef(false);
  const [day,setDay]=useState(null),[note,setNote]=useState(''),[prefs,setPrefs]=useState(profile);
  const [status,setStatus]=useState(''), [busy,setBusy]=useState(false);
  const [live,setLive]=useState(null), [refreshing,setRefreshing]=useState(false);
  const identifiers=useRef({guests:new Map(), pending:null});
  const mic=useRef(null),stop=useRef(null),generation=useRef(0),previous=useRef('today');
  const saved=entries.find(e=>e.day===day), dark=page==='voice'&&a.adFree;
  const journeyApi=a.sync?a.api:undefined;
  const limit=journalLimit(a.adFree);
  const noteCount=characterCount(note.trim());
  const protectedEntry=!!saved?.reflection&&characterCount(saved.reflection)>limit;
  const versionLink=readerUrl(media,reader);
  const hasNewAPI=a.operations;
  const offlineEnabled=keepOffline&&a.sync&&a.entryRevisions;
  const localOnly=a.offline||(offlineEnabled&&disconnected);
  const offlineOutsidePlan=!!offlineDraft&&(characterCount(offlineDraft.data.reflection||'')>limit||
    !visibleHistory([offlineDraft.data],a.adFree,today).length);
  const canCare=!!home;
  const prefsChanged=['goal','scene','name','showScore','translation','personalise'].some(key=>prefs[key]!==profile[key])||
    Object.keys(defaultDisplay).some(k=>display[k]!==accessDraft[k]);
  function guestAuth(mode, destination='you', liveCode=''){
    const run=async()=>{
      if(mode==='signup'){setAccepted(false);go('signup');return;}
      const intent={page:destination,at:Date.now()};
      if(destination==='live'){
        // Keep the public route only. The guest seat, pass and draft belong to
        // the prior session and must not follow the authenticated account.
        intent.code=/^[A-Z0-9]{6}$/.test(liveCode)?liveCode:inputCode;
        intent.from=liveFrom.current;
      }
      returnPage.current=intent;
      const ok=mode==='register'?await a.signUp():await a.signIn();
      if(!ok&&returnPage.current===intent)returnPage.current=null;
    };
    if(mode!=='register'&&(entries.length||draft||prefsChanged)){
      Alert.alert('Continue to your account?', 'Signing in clears guest entries and unfinished words. Cancel to keep editing or save your guest entries from You.',[
        {text:'Cancel',style:'cancel'}, {text:'Continue',onPress:run}
      ]);return;
    }
    return run();
  }
  function saveGuestCopy(){
    if(a.sync||!entries.length)return;
    const message=entries.map(e=>[e.day+' · '+e.ref,e.context?.prayer,e.reflection].filter(Boolean).join('\n')).join('\n\n');
    Alert.alert('Save a guest copy?', 'This includes your guest prayers and reflections. Choose a private destination.',[
      {text:'Cancel',style:'cancel'},{text:'Choose destination',onPress:async()=>{
        try{await Share.share({message});}catch{Alert.alert('Unable to open sharing. Your guest entries are still here.');}
      }}
    ]);
  }
  function switchOffline(){
    if(!entries.length&&!draft&&!prefsChanged)return chooseOffline(!a.offline);
    Alert.alert('Leave this guest session?', 'Guest check-ins and unfinished words will be cleared.',[
      {text:'Stay here',style:'cancel'},{text:'Leave',style:'destructive',onPress:()=>chooseOffline(!a.offline)}
    ]);
  }
  function changeOfflineDrafts(value){
    if(value||!offlineDraft)return setKeepOffline(value);
    Alert.alert('Discard your offline draft?', 'This draft hasn’t been confirmed in Journey.',[
      {text:'Keep draft',style:'cancel'},{text:'Discard',style:'destructive',onPress:()=>{
        setOfflineDraft(null);setOfflineError('');setKeepOffline(false);
      }}
    ]);
  }
  function chooseTab(next){
    if(next===page||busy)return;
    if(page==='you'&&prefsChanged){
      Alert.alert('Leave settings?', 'Your changes haven’t been saved.',[
        {text:'Keep editing',style:'cancel'},
        {text:'Discard',style:'destructive',onPress:()=>{
          setPrefs(profile);setAccessDraft(display);go(next);
        }}
      ]);
    }else go(next);
  }
  function closeEditor(){
    if(edit===media.prayer)return setEditing(false);
    Alert.alert('Discard prayer edits?', 'Your previous prayer will stay in place.',[
      {text:'Keep editing',style:'cancel'},
      {text:'Discard',style:'destructive',onPress:()=>setEditing(false)}
    ]);
  }
  function resetSelection(){
    setChoices([]);setOwnFeeling('');setOptions([]);setMedia(null);setEdit('');setEditing(false);preferences.current={};matchedWords.current=false;
  }
  function clearCheckIn(){
    setDraft('');setVoice(false);resetSelection();setNote('');setDay(null);setEditionEdited(false);
  }
  function choose(id){
    const next=toggleFeeling(choices,id);
    if(next===choices)return Alert.alert('Unselect one feeling before choosing another.');
    setChoices(next);setMedia(null);
  }
  function choiceHint(){
    const names=feelingNames({context:{ownFeeling:ownFeeling.trim(),moodIds:choices}},moodName);
    return <>
      <Text style={s.note}>Choose up to four. Your last choice leads the reading.</Text>
      {!!names&&<Text accessibilityLiveRegion="polite" style={s.bold}>{names}</Text>}
    </>;
  }
  function changePrayer(next){
    setMedia({...media,...next,edited:true});
  }
  function renewPrayer(clearTopic=false){
    const replace=()=>changePrayer(preparePrayer(media,'',{previous:media.prayer,moodIds:media.moodIds,clearTopic}));
    if(media.prayerSource!=='Your own words')return replace();
    Alert.alert('Replace your words?', 'The new prayer will replace your edits in this check-in.',[
      {text:'Keep my words',style:'cancel'},{text:'Replace',style:'destructive',onPress:replace}
    ]);
  }
  function care(source){setCareSource(source);go('care');}
  async function older(from){
    if(busy||!journeyApi||!a.adFree||!before)return false;
    const version=generation.current, load=syncGeneration.current;
    const current=()=>version===generation.current&&load===syncGeneration.current;
    setBusy(true);
    try{
      const result=await journeyPages(entries,before,journeyApi,from,current);
      if(!current())return false;
      setEntries(result.rows);setBefore(result.nextBefore);
      return true;
    }catch{if(current())Alert.alert('Couldn’t load earlier days. Please try again.');return false;}
    finally{setBusy(false);}
  }
  useEffect(()=>{
    if(!offlineEnabled)return;
    let active=true,updated=false;
    const apply=state=>{
      if(active)setDisconnected(state.isConnected===false||state.isInternetReachable===false);
    };
    const subscription=addNetworkStateListener(state=>{updated=true;apply(state);});
    getNetworkStateAsync().then(state=>{if(!updated)apply(state);}).catch(()=>{});
    return ()=>{active=false;subscription.remove();};
  },[offlineEnabled]);
  useEffect(()=>{
    if(a.adFree===oldAccess.current)return;
    oldAccess.current=a.adFree;
    const id=++syncGeneration.current;
    if(!a.adFree){
      filters.current={search:'',year:'',period:'week'};
      setEntries(old=>visibleHistory(old,false,iso()));setBefore(null);
      if(day && !visibleHistory([{day}],false,iso()).length)go('journey');
    }
    if(!journeyApi||!hasNewAPI)return;
    const controller=new AbortController();
    journeyApi('/api/me','GET',undefined,controller.signal).then(fresh=>{
      if(!controller.signal.aborted && fresh?.sync && id===syncGeneration.current){
        setEntries(fresh.history);setBefore(fresh.nextBefore);setLocked(fresh.lockedCount||0);
      }
    }).catch(()=>{});
    return ()=>controller.abort();
  },[a.adFree]);
  useEffect(()=>{
    if(!invite||busy||a.paused)return;
    const accept=()=>{
      clearCheckIn();
      setPrefs(profile);setAccessDraft(display);
      setLive(null);setInputCode(invite);go('live');
    };
    const edits=editing||(page==='you'&&prefsChanged)||draft||choices.length||ownFeeling||media?.edited||editionEdited||
      (page==='reflection'&&note!==(saved?.reflection||''))||careGuard.current?.dirty||page==='ministry';
    if(['today','journey','listen'].includes(page)&&!live)accept();
    else Alert.alert('Open this session?', 'You have an invite for '+invite+'.'+(edits?' Opening it discards unsaved changes.':''), [
      {text:'Stay here',style:'cancel'},{text:'Open',onPress:accept}
    ]);
    clearInvite();
  },[invite,busy,a.paused]);
  const cancel=()=>{mic.current?.abort();mic.current=null;stop.current=null;};
  function go(next){
    generation.current++;setToday(iso());
    cancel();setStatus('');setSaveError('');
    if(next==='live'&&tabs[page])liveFrom.current=page;
    if(next==='check'&&(tabs[page]||page==='live'||page==='host'))checkFrom.current=page;
    if(next==='type'){
      if(['check','today'].includes(page))typeFrom.current=page;
      // When voice was entered from the existing editor, keep that editor's source.
      if(['voice','gate'].includes(page)&&voiceFrom.current!=='type')typeFrom.current=voiceFrom.current;
    }
    if(next==='voice'&&['check','type','today'].includes(page))voiceFrom.current=page;
    if(tabs[next]){
      checkFrom.current='today';typeFrom.current='check';voiceFrom.current='check';
      clearCheckIn();
      if(next!=='you'||tabs[page]){setPrefs(profile);setAccessDraft(display);}
    }
    if(next==='all'&&['check','options','type'].includes(page))allFrom.current=page;
    if(next==='loading')setWhy(false);
    if(next!=='reading')setListening(false);
    if(next==='voice'&&!a.adFree)next='gate';
    setPage(next);
  }
  function back(){
    if(busy)return;
    if(editing)return closeEditor();
    if(page==='you')return chooseTab('today');
    if((page==='live'||page==='host')&&liveBack.current)return liveBack.current();
    if(page==='ministry'&&ministryBack.current)return ministryBack.current();
    if(page==='studio'&&studioBack.current)return studioBack.current();
    if(careGuard.current?.busy)return;
    if(careGuard.current?.backToEditor)return careGuard.current.backToEditor();
    if(careGuard.current?.dirty){
      Alert.alert('Discard this message?', 'Your message hasn’t been sent.',[
        {text:'Keep writing',style:'cancel'},
        {text:'Discard',style:'destructive',onPress:()=>{careGuard.current=null;back();}}
      ]);return;
    }
    if((page==='check'||(page==='type'&&typeFrom.current==='today'))&&(choices.length||ownFeeling||draft)){
      Alert.alert('Discard this check-in?', 'Your words and choices are still here.',[
        {text:'Keep editing',style:'cancel'},{text:'Discard',style:'destructive',onPress:()=>{
          const destination=page==='type'?typeFrom.current:checkFrom.current;
          clearCheckIn();go(destination);
        }}
      ]);return;
    }
    if(page==='reading'&&media.reopened&&(media.edited||editionEdited)){
      Alert.alert('Discard changes?', 'You haven’t saved these changes yet.',[
        {text:'Keep editing',style:'cancel'},
        {text:'Discard',style:'destructive',onPress:()=>go(previous.current)}
      ]);return;
    }
    if(page==='reflection'&&note!==(saved?.reflection||'')){
      Alert.alert('Discard your edits?', 'You haven’t saved this reflection yet.',[
        {text:'Keep writing',style:'cancel'},
        {text:'Discard',style:'destructive',onPress:()=>{setNote(saved?.reflection||'');go('reading');}}
      ]);
      return;
    }
    go(({reading:previous.current,loading:previous.current,studio:'reading',check:checkFrom.current,reflection:'reading',report:'reading',
      care:careSource,signup:'you',host:'you',ministry:'you',partners:media?'reading':'you',requests:'you',models:'you',notices:'you',options:'type',all:allFrom.current,voice:voiceFrom.current,gate:voiceFrom.current,type:typeFrom.current,offlineDraft:'journey'})[page]||'today');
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
      if(state==='active')setToday(iso());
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
        resetSelection();setVoice(true);setDraft(text.trim());go('type');
      },onError:fail
    }).catch(fail);
  }
  function finish(){
    const fn=stop.current;stop.current=null;setStatus('Writing it down…');
    Promise.resolve().then(()=>fn?.()).catch(()=>{cancel();setStatus('');});
  }
  function support(){
    resetSelection();setDraft('');setVoice(false);go('support');
  }
  function find(){
    const result=fallback(draft);
    if(result.source==='support')return support();
    resetSelection();preferences.current=result.preferences||{};matchedWords.current=true;
    const ranked=personaliseOptions(result,draft,entries,a.sync&&profile.personalise===true);
    setOptions(ranked);go(ranked.length?'options':'all');
  }
  async function show(id,entry){
    if(!entry&&[ownFeeling,draft].some(t=>t&&fallback(t).source==='support'))return support();
    previous.current=page;
    if(!entry&&media&&day===iso())return go('reading');
    const context=entry?.context, moodIds=context?.moodIds || (entry?[entry.moodId]:choices);
    const words=entry||!matchedWords.current?'':draft;
    const selected=chooseReading(id,entries,preferences.current[id],entry?.ref,{draft:words,moodIds});
    if(!selected)return;
    go('loading');const version=generation.current;
    const item=localOnly?localMedia(selected):await resolveMedia(selected,a.api).catch(()=>localMedia(selected));
    if(generation.current!==version)return;
    const date=entry?.day||iso();
    setEditionEdited(false);setReader(context?.translation||profile.translation||'KJV');
    const prayer=preparePrayer(selected,words,{moodIds,recent:entries.slice(0,6).map(e=>e.context?.prayer)});
    if(context?.prayer)Object.assign(prayer,{prayer:context.prayer,prayerSource:context.source});
    setMedia({...item,...prayer,moodIds,ownFeeling:entry?context?.ownFeeling||'':ownFeeling.trim(),reopened:!!entry,confirmedAt:entry?null:Date.now()});
    setDay(date);setNote(entries.find(e=>e.day===date)?.reflection||'');go('reading');
  }
  async function write(task){
    if(busy)return;
    const version=generation.current;
    const current=()=>generation.current===version;
    setBusy(true);
    try{await task(current);}catch(err){
      if(current()&&!err.paused&&!(err.authenticated&&err.status===401)){
        if(err.code==='entry_changed'||err.code==='reflection_locked'){
          setSaveError(err.code==='entry_changed'?'Another device changed this day. Copy your edits before refreshing.':'A longer reflection is protected. Your edits are still here.');
        }else Alert.alert('Couldn’t save your changes. Please try again.', 'Your edits are still here. Check your connection and retry.');
      }
    }
    finally{setBusy(false);}
  }
  function reloadJourney(keepPending=false){
    Alert.alert('Refresh Journey?', keepPending===true?'Your offline draft stays in this session.':'This discards unsaved edits on this device.',[
      {text:'Keep editing',style:'cancel'},
      {text:'Refresh',style:'destructive',onPress:()=>write(async current=>{
        const result=await journeyApi('/api/me');
        if(!current())return;
        if(!result?.sync||!Array.isArray(result.history))throw Error();
        ++syncGeneration.current;
        setEntries(visibleHistory(result.history,a.adFree&&result.adFree,iso()));
        setBefore(result.nextBefore);setLocked(result.lockedCount||0);
        filters.current={search:'',year:'',period:'week'};
        go('journey');
      })}
    ]);
  }
  async function syncOfflineDraft(){
    if(!offlineDraft||!offlineEnabled||offlineDraft.conflict||offlineOutsidePlan||disconnected)return;
    const pending=offlineDraft;
    setOfflineError('');
    await write(async current=>{
      try{
        // Always retry against the original revision, even after refreshing
        // Journey. The identical-response replay can acknowledge a lost write.
        const [entry]=await saveEntry(pending.base?[pending.base]:[],pending.data,journeyApi,true);
        if(!current())return;
        ++syncGeneration.current;
        setEntries(old=>mergeEntry(old,entry));
        setOfflineDraft(null);go('journey');setStatus('Saved to Journey.');
      }catch(err){
        if(!current()||err.paused||err.status===401)return;
        const conflict=['entry_changed','reflection_locked'].includes(err.code);
        if(conflict)setOfflineDraft({...pending,conflict:true});
        setOfflineError(conflict?'Journey changed on another device. This draft is still here. Refresh Journey to review the saved version.':
          'Couldn’t confirm this draft. It is still here. Reconnect and try again.');
      }
    });
  }
  function save(confirmReplace=true,stageOnly=false){
    if(page==='reflection'&&(protectedEntry||noteCount>limit||!note.trim()||note.length>32000))return;
    if(!media.reopened&&saved&&confirmReplace!==false){
      Alert.alert('Replace today’s saved Promise?', 'Your existing reflection stays unless you save a new one.',[
        {text:'Cancel',style:'cancel'}, {text:'Replace',style:'destructive',onPress:()=>save(false,stageOnly)}
      ]);return;
    }
    setSaveError('');
    const data={moodId:media.id,day,ref:media.ref};
    if(!journeyApi||hasNewAPI)data.context=snapshot(media,reader);
    if(page==='reflection'&&note.trim())data.reflection=note.trim();
    if(offlineEnabled&&(disconnected||stageOnly)){
      const stage=()=>{
        setOfflineDraft({data,base:saved?{day,revision:saved.revision}:null});
        setOfflineError('');
        if(checkFrom.current==='live'&&live?.room&&!live.room.ended&&!media.reopened){
          clearCheckIn();go('live');setStatus('Offline draft kept for this session. Open Journey to review it.');
        }else go('offlineDraft');
      };
      if(offlineDraft)Alert.alert('Replace your offline draft?', 'Only one offline draft is kept in this session.',[
        {text:'Keep previous draft',style:'cancel'},{text:'Replace draft',style:'destructive',onPress:stage}
      ]);else stage();
      return;
    }
    write(async current=>{
      const next=await saveEntry(entries,data,journeyApi,a.entryRevisions);
      if(!current())return;
      ++syncGeneration.current;
      setEntries(next);
      if(checkFrom.current==='live'&&live?.room&&!live.room.ended&&!media.reopened){
        clearCheckIn();go('live');
      }else{
        filters.current={search:'',year:'',period:'week'};
        go('journey');
      }
      setStatus(a.sync?'Saved to Journey.':'Saved on this device until you close the app.');
    });
  }
  async function changePause(pause){
    if(busy)return;
    setBusy(true);
    try {
      if(!await a.changePause(pause))Alert.alert('Account status could not be confirmed.',pause?'Refresh and try again.':'Sign out, sign in again and retry.');
      else if(pause)await a.signOut();
    }
    finally {setBusy(false);}
  }
  function clear(){
    Alert.alert('Clear Journey?','This removes all saved days and reflections.',[
      {text:'Cancel',style:'cancel'},{text:'Delete all',style:'destructive',onPress:()=>write(async current=>{
        const next=await clearEntries(journeyApi);
        if(current()){++syncGeneration.current;setEntries(next);setBefore(null);setLocked(0);filters.current={search:'',year:'',period:'week'};}
      })}]);
  }
  const liveAccount=a.userId?a:{...a,signIn:code=>guestAuth('signin','live',code)};
  function content(){
    switch(page){
      case 'today':return <Today {...profile} entries={entries} go={go} live={!!live} open={show}/>;
      case 'live':case 'host':return <>
        {!!status&&<Text accessibilityLiveRegion="polite" style={s.note}>{status}</Text>}
        <Live backRef={liveBack} account={liveAccount} session={live} setSession={setLive} identifiers={identifiers}
          key={page==='host'?'host':inputCode} initialCode={page==='live'?inputCode:''}
          initialConsole={page==='host'} onBusy={setBusy}
          exitLabel={page==='host'?'Back to You':'Back to '+tabLabels[liveFrom.current]}
          onExit={()=>{if(page==='live')setInputCode('');go(page==='host'?'you':liveFrom.current);}}
          onCheck={()=>{clearCheckIn();go('check');}} onCare={canCare?()=>care(page):null}/>
      </>;
      case 'ministry':return <MinisterConsole key={a.userId} account={a} backRef={ministryBack} onBusy={setBusy}
        onBack={()=>go('you')}/>;
      case 'partners':return <Partners account={a} media={media} onSkip={()=>go('reading')}/>;
      case 'notices':case 'requests':case 'care':case 'report':
        return canCare?<MemberCentre guard={careGuard} key={page} mode={page} account={a} home={home} setHome={setHome} media={media}
          onMode={mode=>mode==='care'?care('requests'):go(mode)} onBack={back}/>:null;
      case 'check':return <>
        <Heading>How is your heart today?</Heading>{choiceHint()}
        <View style={s.grid}>{moods.slice(0,6).map((m,i)=>{
          const checked=choices.includes(m.id), art=moodArt[i];
          return <Pressable key={m.id} accessibilityRole="checkbox" accessibilityLabel={m.label}
            accessibilityState={{checked}} onPress={()=>choose(m.id)} android_ripple={{color:'#DDE5FD'}}
            style={({pressed})=>[s.mood,narrow&&s.wideMood,checked&&s.selected,pressed&&s.pressed]}>
            <View style={s.moodIcons} accessible={false} importantForAccessibility="no-hide-descendants">
              <View style={[s.moodIcon,{backgroundColor:art.tone}]}>
                <Feather name={art.icon} color={ink} size={20}/>
              </View>
              <Feather name={checked?'check-circle':'circle'} color={checked?blue:grey} size={19}/>
            </View>
            <Text style={s.bold}>{m.label}</Text>
          </Pressable>;
        })}</View>
        <Btn text="Describe how I feel" light icon="edit-3" press={()=>go('type')}/>
        <Btn text="Use voice" icon="mic" light press={()=>go('voice')}/>
        <Btn text="More feelings" flat press={()=>go('all')}/>
      </>;
      case 'type':return <>
        <Heading>{voice?'Does this sound right?':'What’s on your mind?'}</Heading>
        <TextInput style={s.input} accessibilityLabel="Your words" multiline textAlignVertical="top"
          placeholder="I’ve been thinking about…" placeholderTextColor={grey} maxLength={500} autoCorrect={false}
          spellCheck={false} value={draft} onChangeText={text=>{setDraft(text);resetSelection();}}/>
        <Text style={s.note}>{draft.length} / 500</Text>
        <Btn text="Find my feeling" disabled={!draft.trim()||draft.length>500} press={find}/>
        <Btn text={voice?'Record again':'Use my voice'} light icon="mic" press={()=>go('voice')}/>
        <Btn text="Choose a feeling myself" flat press={()=>{resetSelection();go('check');}}/>
        {!!draft&&<Btn text="Discard my words" flat press={()=>{setDraft('');setVoice(false);resetSelection();go('check');}}/>}
      </>;
      case 'gate':return <>
        <Heading>{!a.userId&&a.configured?'Sign in to use voice.':'Voice isn’t available on this account.'}</Heading>
        {!a.userId&&a.configured&&<Btn text="Sign in" press={()=>guestAuth('signin','gate')}/>}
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
      case 'support':return <><Heading>You deserve support right now.</Heading><Text style={s.text}>If you may be in immediate danger, contact local emergency services now.</Text><Text style={s.text}>If it is safe, reach out to someone you trust who can stay with you. If someone is hurting you, choose someone outside that situation.</Text><Text style={s.text}>This app has not notified anyone. Please do not wait for a reply here.</Text><Btn text="Back to Today" press={()=>go('today')}/></>;
      case 'options':
      case 'all':return <>
        <Heading>What feels closest?</Heading>
        {page==='all'&&<>
          <Text style={s.bold}>Name it in your words</Text>
          <TextInput value={ownFeeling} accessibilityLabel="Name your feeling" placeholder="e.g. homesick" placeholderTextColor={grey}
            maxLength={60} style={[s.input,{minHeight:54}]} autoCorrect={false} spellCheck={false}
            onChangeText={value=>{setOwnFeeling(value);setMedia(null);}}/>
          <Text style={s.note}>Choose the closest theme below for your reading.</Text>
        </>}
        {choiceHint()}
        {(page==='all'?moods:options).map((m,i)=><Pressable key={m.id} onPress={()=>choose(m.id)}
          accessibilityRole="checkbox" accessibilityLabel={m.label+'. '+m.hint}
          accessibilityState={{checked:choices.includes(m.id)}} android_ripple={{color:'#DDE5FD'}}
          style={({pressed})=>[s.option,choices.includes(m.id)&&s.selected,pressed&&s.pressed]}>
          <View style={s.tile}><Landscape scene={['blue','purple','green','night'][i%4]}/></View>
          <View style={s.grow}><Text style={s.bold}>{m.label}</Text><Text style={s.note}>{m.hint}</Text></View>
          <Feather name={choices.includes(m.id)?'check-circle':'circle'} size={20} color={choices.includes(m.id)?blue:grey}/>
        </Pressable>)}
        {page==='options'&&<Btn text="None of these fit" flat press={()=>go('all')}/>}
        <Btn text="Edit my words" flat press={()=>go('type')}/>
        <Btn text="Check in manually" flat press={()=>{resetSelection();go('check');}}/>
      </>;
      case 'loading':return <ActivityIndicator accessibilityLabel="Opening your Promise" color={blue} size="large"/>;
      case 'reading':return <>
        <View style={s.reading}>
          <Landscape scene={profile.scene}/><View style={display.contrast?s.contrastShade:s.shade}/>
          <Text style={[s.bold,s.white]}>{feelingNames({context:media},moodName)}</Text>
          <Text style={[s.verse,display.large&&s.largeVerse]} selectable>{media.verse}</Text>
          <Pressable style={{minHeight:44,justifyContent:'center'}} accessibilityRole="link" onPress={()=>open(media.bibleUrl)}><Text style={[s.bold,s.white]}>{media.ref} · {media.version} ↗</Text></Pressable>
          <Btn text="Make a card" light press={()=>go('studio')}/>
        </View>
        <Btn text={why?'Hide explanation':'Why this passage?'} flat press={()=>setWhy(!why)}/>
        {why&&<Text style={s.note}>{readingReason(media)}</Text>}
        {a.adFree&&<Chapter media={media} api={a.api}/>}
        <Text style={s.bold}>Read in another translation</Text>
        <Versions value={reader} onSelect={choice=>{setReader(choice);if(choice!==reader)setEditionEdited(true);
          if(!journeyApi||!hasNewAPI){setProfile({...profile,translation:choice});return;}
          write(async current=>{
            await savePreferences({translation:choice},journeyApi);
            if(current())setProfile({...profile,translation:choice});
          });
        }} disabled={busy}/>
        {versionLink?<Btn text={'Open '+reader+' on Bible.com'} light icon="external-link" press={()=>open(versionLink)}/>:
          <Text style={s.note}>This passage isn’t available in {reader}. Choose another version.</Text>}
        <Text style={s.note}>{media.attribution}</Text>
        <Text accessibilityRole="header" style={s.section}>A prayer for today</Text>
        <Text style={s.note}>{media.prayerSource}{media.prayerSource!=='Your own words'&&media.prayerPattern?' · '+media.prayerPattern:''}</Text>
        <Text accessibilityLiveRegion="polite" style={[s.text,display.large&&s.largeText,display.contrast&&s.black]} selectable>{media.prayer}</Text>
        <Btn text="Edit prayer" light icon="edit-3" disabled={busy} press={()=>{setEdit(media.prayer);setEditing(true);}}/>
        {editing&&<Modal visible transparent animationType="none" onRequestClose={closeEditor}>
          <KeyboardAvoidingView style={s.overlay} behavior={Platform.OS==='ios'?'padding':undefined}>
            <Pressable style={StyleSheet.absoluteFill} accessible={false} onPress={closeEditor}/>
            <SafeAreaView edges={['bottom','left','right']} style={s.sheet} accessibilityViewIsModal onAccessibilityEscape={closeEditor}>
              <View style={s.sheetHead}>
                <Text style={[s.bold,s.grow]} accessibilityRole="header">Edit your prayer</Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Close editor" style={s.fg} onPress={closeEditor}>
                  <Feather name="x" size={21} color={ink}/>
                </Pressable>
              </View>
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.sheetContent}>
                <TextInput style={[s.input,{minHeight:144}]} autoFocus value={edit} multiline textAlignVertical="top" onChangeText={setEdit}
                  accessibilityLabel="Edit this prayer" maxLength={700} autoCorrect={false} spellCheck={false}/>
                <Text style={s.note}>{edit.length} / 700 · Save the Promise to keep your edits.</Text>
                <Btn text="Use my words" disabled={!edit.trim()||edit.length>700}
                  press={()=>{if(needsSupport(edit))return support();changePrayer({prayer:edit.trim(),prayerSource:'Your own words'});setEditing(false);}}/>
                <Btn text="Cancel" flat press={closeEditor}/>
              </ScrollView>
            </SafeAreaView>
          </KeyboardAvoidingView>
        </Modal>}
        <Btn text="Another prayer" light icon="refresh-cw" disabled={busy} press={()=>renewPrayer()}/>
        {!!media.prayerTopic&&<Btn text="Remove the suggested context" flat
          disabled={busy} press={()=>renewPrayer(true)}/>}
        <Text accessibilityRole="header" style={s.section}>Music for this moment</Text>
        {localOnly&&<Text style={s.note}>Spotify playback needs a connection.</Text>}
        <Song m={media} available={!localOnly}/>
        <Btn text={listening?'Fewer songs':'More songs for this moment'} flat press={()=>setListening(!listening)}/>
        {listening&&<MoreSongs media={media} api={a.api} available={!localOnly}/>}
        {!a.sync&&<Text style={s.note}>{guestMessage}</Text>}
        {media.reopened&&!media.edited&&!editionEdited?<Btn text="View in Journey" press={()=>go('journey')}/>:
          <Btn text={offlineEnabled&&disconnected?'Keep offline draft':media.reopened?'Save changes':saved?'Replace today’s Promise':a.sync?'Save to Journey':'Keep for this session'}
            press={save} disabled={busy}/>}
        {offlineEnabled&&!disconnected&&(!media.reopened||media.edited||editionEdited)&&
          <Btn text="Keep as offline draft" flat press={()=>save(true,true)} disabled={busy}/>}
        <Btn text={saved?.reflection?'Read reflection':'Write a reflection'} disabled={busy} flat press={()=>go('reflection')}/>
        {a.adFree&&canCare&&!media.reopened&&media.confirmedAt>0&&<Btn text="Share with my prayer partner" light press={()=>go('partners')}/>}
        {canCare&&<><Btn text="Give my life to Christ" flat press={()=>care('reading')}/>
          <Btn text="Report prayer" flat press={()=>go('report')}/></>}
      </>;
      case 'reflection':return <><Heading>What stands out?</Heading><Text style={s.bold}>{media.ref}</Text>
        <TextInput value={note} onChangeText={setNote} style={[s.input,display.large&&s.largeText,display.contrast&&s.black]} multiline textAlignVertical="top"
          editable={!busy&&!protectedEntry} autoCorrect={false} spellCheck={false} accessibilityLabel="Reflection"/>
        {protectedEntry?<Text style={s.note}>This longer reflection is preserved. Editing it requires Pro.</Text>:<>
          <Text accessibilityLiveRegion="polite" style={[s.note,(noteCount>limit||note.length>32000)&&s.warning]}>
            {noteCount} / {limit} characters
          </Text>
          {noteCount>limit&&<Text style={s.warning}>Shorten your reflection by {noteCount-limit} characters to save.</Text>}
          {note.length>32000&&<Text style={s.warning}>Reduce repeated symbols to save.</Text>}
          {!a.sync&&<Text style={s.note}>{guestMessage}</Text>}
          <Btn text={offlineEnabled&&disconnected?'Keep offline draft':a.sync?'Save to Journey':'Keep for this session'} press={save}
            disabled={busy||!note.trim()||noteCount>limit||note.length>32000}/>
          {offlineEnabled&&!disconnected&&<Btn text="Keep as offline draft" flat press={()=>save(true,true)}
            disabled={busy||!note.trim()||noteCount>limit||note.length>32000}/>}
        </>}</>;
      case 'journey':return <>
        {offlineDraft&&<Btn text="Review offline draft" light press={()=>go('offlineDraft')} disabled={busy}/>}
        <Journey confirmation={status} filters={filters} entries={entries} day={today} pro={a.adFree} lockedCount={locked} before={before}
          busy={busy} load={older} open={show} check={()=>go('check')}/>
      </>;
      case 'offlineDraft':return offlineDraft&&<>
        <Heading>Offline draft</Heading>
        <Text style={s.note}>Kept in this session. Closing the app or signing out clears this draft.</Text>
        <Text style={s.bold}>{offlineDraft.data.ref} · {offlineDraft.data.day}</Text>
        {!!offlineDraft.data.reflection&&<Text style={s.text} selectable>{offlineDraft.data.reflection}</Text>}
        {!!offlineDraft.data.context?.prayer&&<Text style={s.text} selectable>{offlineDraft.data.context.prayer}</Text>}
        <Text accessibilityLiveRegion="polite" style={s.note}>{offlineError||(offlineOutsidePlan?'This draft is outside your current plan. You can still select and copy its text.':
          disconnected?'Reconnect to save this draft to Journey.':'Save to Journey when you’re ready.')}</Text>
        {offlineDraft.conflict&&<Text style={s.note}>Select text to copy the draft before editing the saved entry.</Text>}
        <Btn text="Sync offline draft" disabled={busy||disconnected||offlineDraft.conflict||offlineOutsidePlan} press={syncOfflineDraft}/>
        {offlineDraft.conflict&&<Btn text="Refresh saved Journey" light disabled={busy||disconnected} press={()=>reloadJourney(true)}/>}
        <Btn text="Discard offline draft" flat disabled={busy} press={()=>Alert.alert('Discard your offline draft?',
          'This draft hasn’t been confirmed in Journey.',[
            {text:'Keep draft',style:'cancel'},{text:'Discard',style:'destructive',onPress:()=>{
              setOfflineDraft(null);setOfflineError('');go('journey');
            }}
          ])}/>
      </>;
      case 'listen':return <><Heading>Songs for today.</Heading>
        {localOnly&&<Text style={s.note}>Spotify playback needs a connection.</Text>}
        {[...new Set([...entries.map(e=>e.moodId),...moods.map(m=>m.id)])].map(id=>{
          const item=chooseReading(id,[],undefined,entries.find(e=>e.moodId===id)?.ref);
          return item?<Song key={item.key} m={item} available={!localOnly}/>:null;
        })}
      </>;
      case 'models':return <ModelPack/>;
      case 'signup':return <>
        <Heading>Before you begin.</Heading>
        <Text style={s.text}>Review how Promises handles your entries and uses AI. Sharing examples for training is optional and starts off.</Text>
        <Notices account={a}/>
        <Pressable style={s.row} accessibilityRole="checkbox" accessibilityLabel="I agree to the terms and acknowledge the privacy notice" accessibilityState={{checked:accepted}} onPress={()=>setAccepted(!accepted)}>
          <Feather name={accepted?'check-square':'square'} size={24} color={blue}/>
          <Text style={[s.text,s.grow]}>I agree to the terms and acknowledge the privacy notice.</Text>
        </Pressable>
        {!!a.error&&<Text accessibilityRole="alert" style={s.warning}>{a.error}</Text>}
        <Btn text="Continue to sign up" disabled={!accepted} press={()=>guestAuth('register')}/>
        <Btn text="Cancel" flat press={back}/>
      </>;
      case 'you':return <>
        <Heading>{profile.name||'Your space'}</Heading>
        {!a.userId&&a.configured&&<><Btn text="Sign in" press={()=>guestAuth('signin')}/><Btn text="Sign up" light press={()=>guestAuth('signup')}/>
          <Btn text="Continue as guest" flat press={()=>chooseTab('today')}/></>}
        {!a.sync&&!!entries.length&&<>
          <Text style={s.note}>{guestMessage}</Text>
          <Btn text="Save a copy of this session" icon="download" light press={saveGuestCopy}/>
        </>}
        {!!a.userId&&<>
          <Text style={s.bold}>{plans[a.access]}</Text>
          <Billing account={a} refresh={refresh} refreshing={refreshing} busy={busy}/>
          <Text accessibilityRole="header" style={s.section}>Console</Text>
          <Btn text="Host studio" light icon="mic" disabled={busy} press={()=>chooseTab('host')}/>
          {a.operations&&<Btn text="Minister inbox" light icon="inbox" disabled={busy} press={()=>chooseTab('ministry')}/>}
        </>}
        {!!a.error&&<Text style={s.note}>{a.error}</Text>}
        {(a.offline||!a.userId&&a.configured||a.userId&&!a.sync&&a.access==='unavailable')&&
          <Btn text={a.offline?'Return online':'Use offline guest mode'} light press={switchOffline}/>}
        {a.sync&&a.entryRevisions&&<>
          <View style={s.spread}><Text style={[s.bold,s.grow]}>Keep drafts offline</Text>
            <Switch accessibilityLabel="Keep drafts offline" value={keepOffline} onValueChange={changeOfflineDrafts}
              disabled={busy} trackColor={{true:blue}}/></View>
          <Text style={s.note}>One unsynced draft can stay in this session. Saving to Journey needs a connection.</Text>
          {offlineDraft&&<Btn text="Review offline draft" light press={()=>chooseTab('offlineDraft')} disabled={busy}/>}
        </>}
        <Text accessibilityRole="header" style={s.section}>Personal settings</Text>
        <Text style={s.bold}>Your first name</Text>
        <TextInput style={[s.input,{minHeight:54}]} editable={!busy} accessibilityLabel="First name" maxLength={80} value={prefs.name}
          onChangeText={name=>setPrefs({...prefs,name})}/>
        {(!journeyApi||hasNewAPI)&&<><Text style={s.bold}>Bible.com translation</Text>
          <Versions value={prefs.translation||'KJV'} disabled={busy} onSelect={translation=>setPrefs({...prefs,translation})}/></>}
        <Text style={s.bold}>Weekly goal</Text>
        <View style={s.days} accessibilityRole="radiogroup" accessibilityLabel="Weekly goal">{[1,2,3,4,5,6,7].map(goal=><Pressable accessibilityRole="radio"
          disabled={busy} accessibilityState={{checked:goal===prefs.goal,disabled:busy}} key={goal} onPress={()=>setPrefs({...prefs,goal})} accessibilityLabel={goal+(goal===1?' day':' days')}
          style={[s.day,(width<380||narrow)&&{flexBasis:'21%'},goal===prefs.goal&&s.selected]}><Text style={s.bold}>{goal}</Text></Pressable>)}</View>
        <View style={s.spread}><Text style={[s.bold,s.grow]}>Show weekly score</Text><Switch disabled={busy} accessibilityLabel="Show weekly score" value={prefs.showScore}
          onValueChange={showScore=>setPrefs({...prefs,showScore})} trackColor={{true:blue}}/></View>
        {a.sync&&hasNewAPI&&<>
          <View style={s.spread}><Text style={[s.bold,s.grow]}>Personalise feeling suggestions</Text>
            <Switch disabled={busy} accessibilityLabel="Personalise feeling suggestions" value={prefs.personalise===true}
              onValueChange={personalise=>setPrefs({...prefs,personalise})} trackColor={{true:blue}}/></View>
          <Text style={s.note}>Use recent Journey choices and custom labels on this device. This is separate from training.</Text>
        </>}
        <Text style={s.bold}>Card background</Text>
        <View style={s.spread}>{['blue','green','purple','night'].map(scene=>
          <Pressable key={scene} accessibilityRole="button" accessibilityLabel={scene}
            disabled={busy} accessibilityState={{selected:scene===prefs.scene,disabled:busy}} onPress={()=>setPrefs({...prefs,scene})}
            style={[s.tile,{width:'22%'},scene===prefs.scene&&s.selected]}><Landscape scene={scene}/>
            {scene===prefs.scene&&<Feather name="check-circle" color="white" size={22} style={{margin:7}}/>}</Pressable>)}</View>
        <DisplaySettings display={accessDraft} change={setAccessDraft}/>
        <Btn text={a.sync?'Save settings':'Apply for this session'} disabled={busy} press={()=>write(async current=>{
          const next=await savePreferences(prefs,journeyApi);
          if(!current())return;
          setProfile(next);changeDisplay(accessDraft);go('today');
        })}/>
        <Text accessibilityRole="header" style={s.section}>Support and privacy</Text>
        {canCare?<><Btn text={a.adFree?'Prayer partner and Ghost Mode':'Prayer partners'} light press={()=>go('partners')}/>
          <Btn text="Your data choices" light press={()=>go('notices')}/>
          <Btn text="Your requests" light press={()=>go('requests')}/>
          <Btn text="Give my life to Christ" flat press={()=>care('you')}/></>:<Notices account={a}/>}
        <Text accessibilityRole="header" style={s.section}>Storage and account</Text>
        <Btn text="On-device models" light icon="hard-drive" press={()=>go('models')}/>
        {journeyApi&&hasNewAPI&&<Btn text="Export Journey" icon="download" light disabled={busy}
          press={()=>Alert.alert('Export all saved days?', 'Your profile and every reflection, including older days, will be in a JSON file. Choose a safe destination.',[
            {text:'Cancel',style:'cancel'},{text:'Export',onPress:()=>write(current=>exportJournal(journeyApi,current))}
          ])}/>}
        {(!!entries.length||!!locked)&&<Btn text="Clear Journey" light press={clear} disabled={busy}/>}
        {canCare&&<Btn text="Pause my account" flat disabled={busy} press={()=>Alert.alert('Pause your account?',
          'Your entries stay saved and subscriptions continue. All prayer partnerships end. Sign in again to resume. Sharing stays off.',[
            {text:'Cancel',style:'cancel'},{text:'Pause',style:'destructive',onPress:()=>changePause(true)}
          ])}/>}
        {!!a.userId&&<DeleteAccount account={a}/>}
        {!!a.userId&&<Btn text="Sign out" flat press={()=>a.signOut()} disabled={busy}/>}
      </>;
    }
  }
  if(a.paused||a.expired)return <SafeAreaView style={s.grow}>
    <KeyboardAvoidingView style={s.grow} behavior={Platform.OS==='ios'?'padding':undefined}>
    <ScrollView contentContainerStyle={s.main} keyboardShouldPersistTaps="handled">
      <Heading>{a.expired?'Your session has ended.':'Account access is paused.'}</Heading>
      {a.selfPaused&&<Btn text="Resume account" disabled={busy} press={()=>changePause(false)}/>}
      <Btn text={refreshing?'Checking…':'Refresh access'} disabled={refreshing} press={refresh}/>
      {a.selfPaused&&<DeleteAccount account={a}/>}
      <Btn text="Sign out" flat press={()=>a.signOut()}/>
    </ScrollView></KeyboardAvoidingView>
  </SafeAreaView>;
  const choosing=['check','options','all'].includes(page);
  return <SafeAreaView style={[s.grow,{backgroundColor:dark?'#0C1433':surface}]}>
    <StatusBar style={dark?'light':'dark'}/>
    {page==='studio'?<CardStudio media={media} scene={profile.scene} name={profile.name}
      backRef={studioBack} onBack={()=>go('reading')}/>:
      <KeyboardAvoidingView style={s.grow} behavior={Platform.OS==='ios'?'padding':undefined}>
        {dark&&<><Landscape scene="night"/><View style={s.shade}/></>}
        {!tabs[page]&&<View style={s.topbar}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" accessibilityState={{disabled:busy}} disabled={busy}
            style={({pressed})=>[s.fg,dark&&{backgroundColor:'#FFFFFF22'},pressed&&s.pressed]} onPress={back}>
            <Feather name="arrow-left" size={22} color={dark?'white':ink}/>
          </Pressable>
          <Text style={[s.navTitle,s.grow,dark&&s.white]}>{sectionNames[page]}</Text>
          {busy&&<ActivityIndicator accessibilityLabel="Working" color={blue}/>}
        </View>}
        <ScrollView key={page} style={s.grow} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={[s.main,page==='today'&&s.today]}>
          {a.offline&&tabs[page]&&<Text style={s.note}>Offline guest mode. Check-ins stay in this session. Live and Spotify playback need a connection.</Text>}
          {content()}
          {!!saveError&&<><Text accessibilityRole="alert" style={s.warning}>{saveError}</Text>
            <Btn text="Refresh saved Journey" light press={reloadJourney} disabled={busy}/></>}
        </ScrollView>
        {choosing&&<View style={s.bottomAction}>
          <Btn text={page==='check'?'Continue':'See my Promise'} disabled={!choices.length||busy}
            press={()=>show(choices[0])}/>
        </View>}
        {!!tabs[page]&&<View style={s.tabBar}><View style={s.tabs} accessibilityRole="tablist" accessibilityLabel="Main sections">
          {Object.entries(tabs).map(([id,icon])=>
            <Pressable accessibilityRole="tab" accessibilityLabel={tabLabels[id]} accessibilityState={{selected:page===id,disabled:busy}}
              disabled={busy} onPress={()=>chooseTab(id)}
              android_ripple={{color:'#DDE5FD'}} key={id}
              style={({pressed})=>[s.tab,largeTabs&&s.wideTab,page===id&&s.activeTab,pressed&&s.pressed]}>
              <Feather name={icon} size={22} color={id===page?blue:grey}/>
              <Text style={[s.tabLabel,page===id&&s.activeTabLabel]}>{tabLabels[id]}</Text>
            </Pressable>)}
        </View></View>}
      </KeyboardAvoidingView>}
  </SafeAreaView>;
}
const firstOpen='promises.welcome.v1';
function Start({account,returnPage,chooseOffline}) {
  const [initialRoute,setInitialRoute]=useState(()=>{
    const pending=returnPage.current;
    return account.userId&&pending&&Date.now()-pending.at<600000?pending:{page:'today'};
  });
  const [display,setDisplay]=useState(defaultDisplay);
  useEffect(()=>{if(account.userId)returnPage.current=null;},[account.userId]);
  const changeDisplay=value=>{
    setDisplay(value);
    SecureStore.setItemAsync(displayKey,JSON.stringify(value)).catch(()=>Alert.alert('Reading options will last for this session.'));
  };
  const [welcome,setWelcome]=useState(null);
  const [invite,setInvite]=useState('');
  const [busy,setBusy]=useState(true);
  const done=useCallback(destination=>{
    if(destination==='you')setInitialRoute({page:'you'});
    setWelcome(false);
    SecureStore.setItemAsync(firstOpen,'done').catch(()=>{});
  },[]);
  useEffect(()=>{
    let active=true;
    function receive({url},initial=false){
      if(account.offline)return false;
      const code=inviteCode(url,account.production);
      if(code&&active){
        if(!initial||code!==initialRoute.code)setInvite(code);
        setWelcome(false);
      }
      return !!code;
    }
    const sub=Linking.addEventListener('url',receive);
    Promise.all([SecureStore.getItemAsync(firstOpen).catch(()=>null),Linking.getInitialURL().catch(()=>null),SecureStore.getItemAsync(displayKey).catch(()=>null)])
      .then(([seen,url,settings])=>{
        if(active&&settings)try{
          const value=JSON.parse(settings);
          setDisplay({large:value?.large===true,contrast:value?.contrast===true,still:value?.still===true});
        }catch{}
        if(!active)return;
        if(account.offline)setWelcome(false);
        else if(!receive({url},true))setWelcome(previous=>previous===false?false:!initialRoute.at&&seen!=='done');
        setBusy(false);
      });
    return ()=>{active=false;sub.remove();};
  },[account.production,account.offline,initialRoute.code,initialRoute.at]);
  if(busy)return <View style={s.loading}><ActivityIndicator color={blue}/></View>;
  if(welcome)return <Welcome done={done} options={!account.userId&&account.configured} still={display.still}/>;
  return <MemberGate account={account} onOffline={()=>chooseOffline(true)}>{(home,setHome)=><Screen account={account} home={home} setHome={setHome}
    initialRoute={initialRoute} returnPage={returnPage} display={display} changeDisplay={changeDisplay} invite={invite}
    clearInvite={()=>setInvite('')} chooseOffline={chooseOffline}/>}</MemberGate>;
}
export default function App(){
  const returnPage=useRef(null);
  const [offline,setOffline]=useState(false);
  const [fonts,error]=useFonts({DMSans:DMSans_400Regular,DMBold:DMSans_500Medium,Newsreader:Newsreader_400Regular,...Feather.font});
  const chooseOffline=value=>{returnPage.current=null;setOffline(value);};
  return <SafeAreaProvider>{offline?<Start account={offlineGuest} returnPage={returnPage} chooseOffline={chooseOffline}/>:
    <Accounts>{a=>a.ready&&(fonts||error)?<Start account={a} returnPage={returnPage} chooseOffline={chooseOffline}/>:
      <View style={s.loading}><ActivityIndicator color={blue} size="large"/>
        <Btn text="Continue offline as guest" flat press={()=>chooseOffline(true)}/>
      </View>}</Accounts>}</SafeAreaProvider>;
}
const s=StyleSheet.create({
  sample:{padding:20,borderRadius:18,backgroundColor:mist,gap:12},
  contrastShade:{...StyleSheet.absoluteFill,backgroundColor:'#030A22DB'},
  black:{color:'#050816'},largeText:{fontSize:22,lineHeight:34},largeVerse:{fontSize:35,lineHeight:48},
  sheet:{width:'100%',maxWidth:600,maxHeight:'92%',alignSelf:'center',backgroundColor:surface,borderTopLeftRadius:26,borderTopRightRadius:26},
  overlay:{flex:1,justifyContent:'flex-end',backgroundColor:'#07133399'},
  sheetHead:{flexDirection:'row',paddingHorizontal:22,paddingTop:14,alignItems:'center',gap:12},
  sheetContent:{padding:22,gap:14},
  topbar:{width:'100%',maxWidth:600,alignSelf:'center',paddingHorizontal:20,paddingVertical:6,gap:12,flexDirection:'row',alignItems:'center'},
  navTitle:{fontFamily:'DMBold',fontSize:15,lineHeight:21,color:ink},
  section:{fontFamily:'Newsreader',fontSize:22,lineHeight:29,color:ink,marginTop:20},
  pressed:{opacity:.68},
  wideMood:{width:'100%'},
  wrap:{flexDirection:'row',gap:6,flexWrap:'wrap'},chip:{minHeight:46,minWidth:46,justifyContent:'center',alignItems:'center',
    padding:10,borderWidth:2,borderColor:'transparent',borderRadius:24,backgroundColor:mist},
  warning:{fontFamily:'DMBold',fontSize:15,color:'#A02237'},
  grow:{flex:1},loading:{flex:1,backgroundColor:'white',alignItems:'center',justifyContent:'center'},
  today:{gap:12,paddingTop:12,paddingBottom:24},
  main:{flexGrow:1,gap:14,paddingHorizontal:20,paddingTop:14,paddingBottom:24,maxWidth:600,width:'100%',alignSelf:'center'},
  bold:{fontFamily:'DMBold',fontSize:16,lineHeight:23,color:ink},text:{fontFamily:'DMSans',fontSize:17,color:ink,lineHeight:26},
  note:{fontFamily:'DMSans',fontVariant:['tabular-nums'],fontSize:14,color:grey,lineHeight:21},white:{color:'white'},
  h:{fontFamily:'Newsreader',fontSize:25,lineHeight:32,letterSpacing:-.35,marginVertical:4,color:ink},
  btn:{flexDirection:'row',gap:10,minHeight:56,alignItems:'center',justifyContent:'center',backgroundColor:blue,
    paddingVertical:12,paddingHorizontal:20,borderRadius:16,overflow:'hidden'},
  soft:{backgroundColor:mist},flat:{backgroundColor:'transparent',minHeight:44},
  row:{flexDirection:'row',gap:16,paddingVertical:16,alignItems:'center',borderTopWidth:1,borderColor:'#E2E7F2'},
  grid:{flexDirection:'row',justifyContent:'space-between',flexWrap:'wrap',rowGap:8,marginBottom:2},
  mood:{width:'49%',minHeight:85,justifyContent:'center',backgroundColor:'#FFFFFF',padding:10,
    borderRadius:16,gap:6,borderWidth:2,borderColor:'#E1E8F5',overflow:'hidden'},
  moodIcons:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},
  moodIcon:{width:32,height:32,borderRadius:11,justifyContent:'center',alignItems:'center'},
  fg:{width:48,height:48,backgroundColor:mist,borderRadius:17,alignItems:'center',justifyContent:'center'},
  option:{backgroundColor:'#FFFFFF',borderWidth:2,borderColor:'#E1E8F5',borderRadius:16,padding:10,
    alignItems:'center',flexDirection:'row',gap:12,overflow:'hidden'},
  tile:{width:58,height:76,borderRadius:14,overflow:'hidden'},
  input:{fontFamily:'DMSans',borderRadius:16,padding:16,minHeight:200,fontSize:17,borderWidth:1,borderColor:'#7888A6',lineHeight:25,color:ink,backgroundColor:'#FFFFFF'},
  voice:{flex:1,justifyContent:'center',alignItems:'center',gap:32},
  mic:{width:100,height:100,alignItems:'center',justifyContent:'center',backgroundColor:blue,
    borderColor:'#CCD6FF',borderWidth:2,borderRadius:50,marginTop:26},
  reading:{overflow:'hidden',gap:22,borderRadius:24,padding:22,paddingVertical:36,backgroundColor:ink,
    alignItems:'center',justifyContent:'center',minHeight:360},
  verse:{fontFamily:'Newsreader',fontSize:28,lineHeight:39,letterSpacing:-.3,textAlign:'center',color:'white'},
  shade:{...StyleSheet.absoluteFill,backgroundColor:'#071333AB'},
  spread:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  days:{flexDirection:'row',gap:4,flexWrap:'wrap'},
  day:{alignItems:'center',justifyContent:'center',minWidth:44,minHeight:48,padding:6,flexGrow:1,borderRadius:20,backgroundColor:mist},
  selected:{borderColor:blue,borderWidth:2,backgroundColor:'#E9EEFF'},
  bottomAction:{width:'100%',maxWidth:600,alignSelf:'center',paddingHorizontal:20,paddingVertical:8,
    borderTopWidth:1,borderColor:'#E2E7F2'},
  tabBar:{backgroundColor:'#FFFFFF',borderTopWidth:1,borderColor:'#E2E7F2'},
  tabs:{flexDirection:'row',flexWrap:'wrap',width:'100%',maxWidth:600,alignSelf:'center',paddingHorizontal:12,paddingVertical:7},
  wideTab:{width:'50%',flexDirection:'row'},
  tab:{width:'25%',minHeight:56,alignItems:'center',justifyContent:'center',padding:5,gap:4,borderRadius:15,overflow:'hidden'},
  tabLabel:{fontFamily:'DMSans',fontSize:13,lineHeight:18,textAlign:'center',flexShrink:1,textTransform:'capitalize',color:grey},
  activeTab:{backgroundColor:'#E9EEFF'},activeTabLabel:{fontFamily:'DMBold',color:blue},
});
