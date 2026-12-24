import {sansFamily} from './typography';
import React, {useState,useRef,useEffect,useCallback} from 'react';
import {View,Text,TextInput,Pressable,ScrollView,StyleSheet,Linking,ActivityIndicator,
  AppState,Alert,KeyboardAvoidingView,Modal,Platform,Switch,BackHandler,useWindowDimensions,Share} from 'react-native';
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context';
import {StatusBar} from 'expo-status-bar';
import {useFonts} from 'expo-font';
import {Inter_400Regular} from '@expo-google-fonts/inter/400Regular';

import {Fraunces_400Regular} from '@expo-google-fonts/fraunces/400Regular';
import Feather from '@expo/vector-icons/Feather';
import {SvgXml} from 'react-native-svg';
import {morning} from './readingArt.mjs';
import {dayLabel} from './historyCalendar.mjs';
import {Accounts,offlineGuest} from './Account';
import {Billing} from './Billing';
import {Today,FirstJourney} from './Today';
import {Glyph} from './Glyph';
import {bookmarkKey,withBookmark} from './bookmark.mjs';
import {firstJourneyEligible} from './recap.mjs';
import {dailyVerse,defaultVerse,savedMoment} from './moment.mjs';
import {Reminders,reconcileReminder} from './Reminders';
import {SettingsMenu} from './SettingsMenu';
import {ModelPack} from './ModelPack';
import {Landscape,CardStudio} from './Art';
import {Live} from './Live';
import {Partners} from './Partners';
import {Arrival,Registration} from './Arrival';
import {MemberProfile} from './MemberProfile';
import {Feelings} from './Feelings';
import {stopRoomMusic,useInstrumental} from './RoomMusic';
import {movements} from './roomMusic.mjs';
import {MiniPlayer,WorshipPlayer} from './WorshipPlayer';
import {Activity} from './AccountHome';
import {Explore} from './Explore';
import {ScriptureInvitation} from './ScriptureInvitation';
import {DeviceGate,ProtectionSettings,useDeviceVisible} from './DeviceGate';
import {MemberGate,MemberCentre,Notices,DeleteAccount} from './MemberCare';
import {MinisterConsole} from './MinisterConsole';
import {CaseReview} from './CaseReview';
import {Safeguarding} from './Safeguarding';
import {TechnicalSupport} from './TechnicalSupport';
import {Journey,exportJournal} from './Journal';
import {journeyPages,visibleHistory} from './journeyPages.mjs';
import {inviteCode} from './release.mjs';
import * as SecureStore from 'expo-secure-store';
import {addNetworkStateListener,getNetworkStateAsync} from 'expo-network';
import {moods,chooseReading,localMedia,resolveMedia,readerUrl,translations,readingReason,loadChapter,preparePrayer,songSuggestions} from '../modules/recommendations/index.mjs';
import {fallback, needsSupport, personaliseOptions} from '../modules/checkin/index.mjs';
import {feelingNames,toggleFeeling,snapshot,mergeEntry,saveEntry,savePreferences,clearEntries,journalLimit,characterCount} from '../modules/journey/index.mjs';

const blue='#4148E8',ink='#11162B',mist='#F1F3F9',grey='#60677D',surface='#FFFFFF';
const tabs={today:'House',psalm:'BookOpen',journey:'NotebookPen',you:'UserRound'};
const tabLabels={today:'Today',psalm:'Bible',journey:'Journey',you:'You',listen:'Music',player:'Music',history:'Journey'};
const moodArt=[
  {icon:'cloud',tone:'#E2E9FF'},{icon:'sun',tone:'#FCE8B6'},{icon:'wind',tone:'#D8F2EA'},
  {icon:'compass',tone:'#F4E2DE'},{icon:'moon',tone:'#ECE2F9'},{icon:'droplet',tone:'#DEF0FB'},
];
const sectionNames={reminders:'Reminders',ministryApplication:'Ministry application',protection:'App lock',storage:'Storage and offline use',settings:'Reading and display',activity:'Activity',plan:'Plan and billing',check:'Check in',type:'Your words',voice:'Voice check-in',gate:'Voice check-in',all:'All feelings',
  options:'Your check-in',reading:'Your Promise',loading:'Your Promise',reflection:'Reflection',live:'Ignite Live',
  host:'Host studio',ministry:'Minister inbox',staff:'Mobile Console',
  report:'Report a prayer',care:'Prayer and support',partners:'Prayer partners',requests:'Requests',notices:'Data choices',
  models:'Offline files',support:'Support',signup:'Create account',offlineDraft:'Offline draft'};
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
  const deviceVisible=useDeviceVisible();
  const scroll=useRef(null),prayerY=useRef(0);
  const playerQueue=useRef(null),journeyBack=useRef(null);
  const parentPage=useRef({models:'you',notices:'you',profileEdit:'today',offlineDraft:'journey',plan:'you'});
  const dailyDraftRef=useRef(null),playerBibleOrigin=useRef('today');
  const playerBack=useRef(null),playerFrom=useRef('today'),psalmFrom=useRef('today'),draftRef=useRef(null);
  const hostSource=useRef(initialRoute.audio||null),prayerFrom=useRef('today');
  const resumePiece=initialRoute.page==='host'&&initialRoute.audio==='music'&&
    Object.hasOwn(movements,initialRoute.piece)?initialRoute.piece:null;
  const [selected,setSelected]=useState(resumePiece||'spotify:Still'),[musicHistory,setMusicHistory]=useState([]);
  const {key:piece,playing:hearing,title:songTitle,select:selectPiece}=useInstrumental();
  useEffect(()=>{if(resumePiece)selectPiece(resumePiece,60);},[resumePiece,selectPiece]);
  useEffect(()=>{
    if(!hearing)return;
    setSelected(piece);
    const row={day:iso(),key:piece,title:songTitle,artist:'Promises'};
    setMusicHistory(list=>[row,...list.filter(i=>i.day!==row.day||i.key!==row.key)].slice(0,60));
  },[piece,hearing,songTitle]);
  useEffect(()=>()=>stopRoomMusic(),[a.userId]);
  useEffect(()=>{if(a.paused||a.expired)stopRoomMusic();},[a.paused,a.expired]);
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
  const ministryBack=useRef(null),staffBack=useRef(null),ministryOrigin=useRef('you');
  const checkFrom=useRef('today'),typeFrom=useRef('check'),voiceFrom=useRef('check');
  const [page,setPage]=useState(initialRoute.page==='firstProfile'?'today':initialRoute.page), [profile,setProfile]=useState({name:a.name,scene:'blue',showScore:true,goal:5,...a.profile});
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
  const workspaces=Array.isArray(home?.workspaces)?home.workspaces:[];
  const granted=key=>workspaces.includes(key);
  const hasStaff=workspaces.some(scope=>['ministry','safeguarding','reviewer','technical'].includes(scope));
  async function refreshWorkspaces(){
    const version=generation.current;
    try{
      const next=await a.api('/api/operations','GET');
      if(version===generation.current&&next?.version)setHome(next);
    }catch{
      if(version===generation.current)setHome(previous=>({...previous,workspaces:[]}));
    }
  }
  const prefsChanged=['goal','scene','name','showScore','translation','personalise'].some(key=>prefs[key]!==profile[key])||
    Object.keys(defaultDisplay).some(k=>display[k]!==accessDraft[k]);
  const [authPage,setAuthPage]=useState(null);
  const [reading,setReading]=useState(null);
  const todayEntry=entries.find(row=>row.day===today);
  const todayMoment=React.useMemo(()=>savedMoment(todayEntry),[todayEntry]);
  // Standalone readings and notes stay private to their own passage. A
  // saved day or an open check-in always wins over an earlier invitation.
  const inScripture=page==='psalm'||(['listen','player','songCard'].includes(page)&&playerFrom.current==='psalm')||
    (page==='prayer'&&prayerFrom.current==='player'&&playerFrom.current==='psalm');
  const explicit=inScripture&&reading?.invitation;
  const currentPromise=explicit||media||todayMoment||(reading?.day===today?reading.invitation:null);
  const passage=currentPromise||defaultVerse;
  const editingMoment=page==='prayer'&&passage!==dailyVerse&&passage!==defaultVerse;
  const passageDraft=passage===dailyVerse?dailyDraftRef:draftRef;
  const privatePrayer=passage===dailyVerse||passage===defaultVerse?passageDraft.current?.editedPrayer:null;
  const guestWords=()=>[draftRef,dailyDraftRef].some(ref=>ref.current?.note||ref.current?.editedPrayer);
  const [bookmarked,setBookmarked]=useState(false);
  const verseKey=bookmarkKey(a.userId);
  const verseRevision=useRef(0);
  useEffect(()=>{
    const version=++verseRevision.current;
    if(verseKey)withBookmark(verseKey,k=>SecureStore.getItemAsync(k)).then(val=>{
      if(verseRevision.current===version)setBookmarked(val==='saved');
    }).catch(()=>{});
    return ()=>{verseRevision.current++;};
  },[verseKey]);
  function bookmark(){
    const next=!bookmarked;
    setBookmarked(next);
    const version=++verseRevision.current;
    if(!verseKey)return;
    withBookmark(verseKey,k=>SecureStore.setItemAsync(k,next?'saved':'',{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY})).catch(()=>{
      if(version===verseRevision.current)Alert.alert('This change will only last for this session.');
    });
  }
  function guestAuth(mode, destination='you', liveCode=''){
    const run=async()=>{
      if(returnPage.current)return;
      const intent={page:destination,at:Date.now()};
      if(destination==='host'){
        intent.audio=hostSource.current;
        if(intent.audio==='music'&&Object.hasOwn(movements,piece))intent.piece=piece;
      }
      if(destination==='live'){
        // Keep the public route only. The guest seat, pass and draft belong to
        // the prior session and must not follow the authenticated account.
        intent.code=/^[A-Z0-9]{6}$/.test(liveCode)?liveCode:inputCode;
        intent.from=liveFrom.current;
      }
      setAuthPage({mode:mode==='signup'?'signup':'login',destination:intent,from:page});
      go('signup');
    };
    if(entries.length||draft||guestWords()||prefsChanged){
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
    if(!entries.length&&!draft&&!guestWords()&&!prefsChanged)return chooseOffline(!a.offline);
    Alert.alert('Leave this guest session?', 'Guest check-ins, private notes and prayer edits will be cleared.',[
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
    if(page==='psalm'&&media&&(!media.reopened||media.edited||editionEdited)){
      Alert.alert('Leave this check-in?', 'Your changes haven’t been saved.',[
        {text:'Keep reading',style:'cancel'},{text:'Discard',style:'destructive',onPress:()=>go(next)}
      ]);return;
    }
    if((page==='you'||page==='settings')&&prefsChanged){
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
    let active=true,updated=false;
    const apply=state=>{
      if(active)setDisconnected(state.isConnected===false||state.isInternetReachable===false);
    };
    const subscription=addNetworkStateListener(state=>{updated=true;apply(state);});
    getNetworkStateAsync().then(state=>{if(!updated)apply(state);}).catch(()=>{});
    return ()=>{active=false;subscription.remove();};
  },[]);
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
    const edits=editing||((page==='you'||page==='settings')&&prefsChanged)||draft||choices.length||ownFeeling||media?.edited||editionEdited||
      (page==='reflection'&&note!==(saved?.reflection||''))||careGuard.current?.dirty||page==='ministry'||page==='ministryApplication';
    if(['today','journey','listen'].includes(page)&&!live)accept();
    else Alert.alert('Open this session?', 'You have an invite for '+invite+'.'+(edits?' Opening it discards unsaved changes.':''), [
      {text:'Stay here',style:'cancel'},{text:'Open',onPress:accept}
    ]);
    clearInvite();
  },[invite,busy,a.paused]);
  const cancel=()=>{mic.current?.abort();mic.current=null;stop.current=null;};
  function go(next,verse,returning=false){
    generation.current++;setToday(iso());
    cancel();setStatus('');setSaveError('');
    const fromPlayer=page==='player'||page==='listen';
    if(['models','notices','profileEdit'].includes(next))parentPage.current[next]=page;
    if(next==='plan'&&['activity','you'].includes(page))parentPage.current.plan=page;
    if(next==='offlineDraft'&&['journey','history','today','storage','settings','you'].includes(page))parentPage.current.offlineDraft=page;
    if(next==='offlineDraft'&&['reading','reflection'].includes(page))parentPage.current.offlineDraft='journey';
    if(next==='prayer'&&!['psalm','reading','loading'].includes(page))prayerFrom.current=fromPlayer?'player':'today';
    if(next==='reading'&&previous.current==='prayer'&&media&&playerFrom.current==='reading')prayerFrom.current='today';
    if(next==='psalm'){
      // Collapse a Bible → player → Bible loop without losing the original
      // destination. The player and its subpages share the current reading.
      if(returning)psalmFrom.current=playerBibleOrigin.current;
      else{
        if(fromPlayer&&playerFrom.current==='psalm')playerFrom.current=playerBibleOrigin.current;
        psalmFrom.current=fromPlayer?'player':page;
        const item=verse||passage;
        setReading({title:item.ref.split(':')[0],day:iso(),createdAt:new Date().toISOString(),
          invitation:item===dailyVerse||item===defaultVerse?item:null});
      }
    }
    if(['player','listen'].includes(next)&&!['listen','player','host','songCard','prayer'].includes(page)){
      const returningToPlayer=page==='psalm'&&(psalmFrom.current==='player'||
        psalmFrom.current==='prayer'&&prayerFrom.current==='player');
      if(!returningToPlayer){
        if(page==='psalm')playerBibleOrigin.current=psalmFrom.current;
        playerFrom.current=page;
      }
    }
    if(next==='host'&&page==='you')hostSource.current=null;
    if(next==='live'&&(tabs[page]||page==='history'))liveFrom.current=page;
    if(next==='check'&&(tabs[page]||page==='history'||page==='live'||page==='host'))checkFrom.current=page;
    if(next==='type'){
      if(['check','today'].includes(page))typeFrom.current=page;
      // When voice was entered from the existing editor, keep that editor's source.
      if(['voice','gate'].includes(page)&&voiceFrom.current!=='type')typeFrom.current=voiceFrom.current;
    }
    if(next==='voice'&&['check','type','today'].includes(page))voiceFrom.current=page;
    if((tabs[next]||next==='profile'||next==='history')&&next!=='psalm'){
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
    if(page==='signup')return go(authPage?.from||'you');
    if(['history','journey'].includes(page)&&journeyBack.current)return journeyBack.current();
    if(page==='history')return go('journey');
    if(page==='profile')return go('today');
    if(Object.hasOwn(parentPage.current,page))return go(parentPage.current[page]);
    if(page==='reminders')return go('profile');
    if(['activity','protection','storage'].includes(page))return go('you');
    if(page==='settings'||page==='staff')return chooseTab('you');
    if(['safeguarding','technical','reviewer'].includes(page))return staffBack.current?staffBack.current():go('staff');
    if(page==='psalm')return go(psalmFrom.current);
    if(page==='player'||page==='listen')return playerBack.current?.();
    if(page==='songCard')return studioBack.current?studioBack.current():go('player');
    if(page==='you')return chooseTab(a.userId?'profile':'today');
    if(['prayer','note','explore'].includes(page))return go(page==='prayer'?prayerFrom.current:'today');
    if((page==='live'||page==='host')&&liveBack.current)return liveBack.current();
    if((page==='ministry'||page==='ministryApplication')&&ministryBack.current)return ministryBack.current();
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
        {text:'Discard',style:'destructive',onPress:()=>{setMedia(null);setEditionEdited(false);go(previous.current);}}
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
      care:careSource,signup:'you',host:'you',ministry:'you',ministryApplication:'you',partners:media?'reading':'you',requests:'you',options:'type',all:allFrom.current,voice:voiceFrom.current,gate:voiceFrom.current,type:typeFrom.current})[page]||'today');
  }
  useEffect(()=>{
    const sub=BackHandler.addEventListener('hardwareBackPress',()=>{
      if(!deviceVisible)return true;
      if(['today','reviewer','profile','profileEdit','signup','prayer','explore','note'].includes(page))return false;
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
    catch{fail(new Error('Voice is unavailable. Please type instead.'));return;}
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
  async function show(id,entry,route='reading'){
    if(!entry&&[ownFeeling,draft].some(t=>t&&fallback(t).source==='support'))return support();
    if(busy)return;
    previous.current=page;
    if(!entry&&media&&media.id===id&&day===iso())return go('reading');
    // Choosing the same feelings on the same day reopens the saved moment.
    // An explicit edit, replacement or new text starts its own check-in.
    if(!entry&&todayMoment?.id===id&&!matchedWords.current&&
       ownFeeling.trim()===todayMoment.ownFeeling&&choices.join()===todayMoment.moodIds.join())entry=todayEntry;
    const context=entry?.context, moodIds=choices.length?choices:[id];
    const words=entry||!matchedWords.current?'':draft;
    const restored=savedMoment(entry);
    const selected=entry?restored:chooseReading(id,entries,preferences.current[id],undefined,{draft:words,moodIds});
    if(!selected)return Alert.alert('This passage is unavailable.', 'Your saved entry is unchanged.');
    go('loading');const version=generation.current;
    const item=localOnly?localMedia(selected):await resolveMedia(selected,a.api).catch(()=>localMedia(selected));
    if(generation.current!==version)return;
    const date=entry?.day||iso();
    setEditionEdited(false);setReader(context?.translation||profile.translation||'KJV');
    const next=restored?{...item,prayer:restored.prayer,prayerSource:restored.prayerSource,
      moodIds:restored.moodIds,ownFeeling:restored.ownFeeling,reopened:true,confirmedAt:null}:
      {...item,...preparePrayer(selected,words,{moodIds,recent:entries.slice(0,6).map(e=>e.context?.prayer)}),
        moodIds,ownFeeling:ownFeeling.trim(),reopened:false,confirmedAt:Date.now()};
    setMedia(next);
    setDay(date);setNote(entries.find(e=>e.day===date)?.reflection||'');
    if(route==='editPrayer'){setEdit(next.prayer);setEditing(true);go('reading');}
    else go(route);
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
      setEntries(stampGuest(next,data.day));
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
        if(current()){++syncGeneration.current;setEntries(next);setBefore(null);setLocked(0);setReading(null);filters.current={search:'',year:'',period:'week'};}
      })}]);
  }
  const liveAccount=a.userId?a:{...a,signIn:code=>guestAuth('signin','live',code)};
  function openMusic(key){
    if(typeof key==='string'){
      if(Object.hasOwn(movements,key)&&!selectPiece(key))return Alert.alert('Stop sharing before changing the music.');
      setSelected(key);
    }
    go(key?'player':'listen');
  }
  const miniPlayer=selected==='spotify:Still'&&!hearing?null:<MiniPlayer selected={selected} onOpen={openMusic}/>;
  function fromSong(source){
    if(disconnected||!a.connected)return Alert.alert('Live is unavailable','Return online to start a gathering.');
    if(!a.userId&&!a.configured)return Alert.alert('Sign in to host','Hosting needs a connected account.');
    hostSource.current=source;
    if(!a.userId)return guestAuth('signin','host');
    go('host');
  }
  function stampGuest(next,date){
    if(journeyApi)return next;
    return next.map(row=>row.day!==date||row.createdAt?row:{...row,createdAt:new Date().toISOString()});
  }
  function quickCheck(id){
    const date=iso();
    const old=entries.find(entry=>entry.day===date);
    if(old){
      if(old.moodId===id)return show(id,old);
      // Review the replacement in the existing editor before changing a saved day.
      setChoices([id]);go('check');return;
    }
    if(offlineDraft){go('offlineDraft');return;}
    const selected=chooseReading(id,entries);
    if(!selected||busy)return;
    const moodIds=[id];
    const item={...selected,...preparePrayer(selected,'',{moodIds}),moodIds};
    const data={moodId:id,day:date,ref:item.ref};
    if(!journeyApi||hasNewAPI)data.context=snapshot(item,profile.translation||'KJV');
    if(offlineEnabled&&disconnected){
      setOfflineDraft({data,base:null});setOfflineError('');go('offlineDraft');return;
    }
    write(async current=>{
      const next=await saveEntry(entries,data,journeyApi,a.entryRevisions);
      if(!current())return;
      ++syncGeneration.current;
      setEntries(stampGuest(next,date));setToday(date);setSaveError('');
      setStatus(a.sync?'Saved to Journey.':'Saved on this device until you close the app.');
    });
  }
  function continuePromise(route){
    if(!media)return todayEntry&&show(todayEntry.moodId,todayEntry,route);
    if(route==='editPrayer'){setEdit(media.prayer);setEditing(true);go('reading');}
    else go(route);
  }
  const sharedToday={entries,today,busy,go,onQuickCheck:quickCheck,openEntry:entry=>show(entry.moodId,entry),
    bookmarked,onReadPromise:()=>go('psalm',dailyVerse)};
  function content(){
    switch(page){
      case 'today':return <Today {...profile} {...sharedToday} before={before} lockedCount={locked}
        synced={a.sync} live={!!live} miniPlayer={miniPlayer} onGoLive={()=>go('live')}
        promise={todayMoment} reading={reading?.day===today&&(reading.invitation||reading.title===todayMoment?.ref.split(':')[0])?
          {...reading,onOpen:()=>go('psalm',reading.invitation||passage)}:null}
        onBookmark={bookmark} onEditProfile={a.userId?()=>go('profileEdit'):null}/>;
      case 'live':case 'host':return <>
        {!!status&&<Text accessibilityLiveRegion="polite" style={s.note}>{status}</Text>}
        <Live backRef={liveBack} account={liveAccount} session={live} setSession={setLive} identifiers={identifiers}
          key={page==='host'?'host':inputCode} initialCode={page==='live'?inputCode:''}
          initialConsole={page==='host'} miniPlayer={miniPlayer} audioSource={page==='host'?hostSource.current:null} onBusy={setBusy}
          exitLabel={page==='host'?(hostSource.current?'Back to music':'Back to You'):'Back to '+tabLabels[liveFrom.current]}
          onExit={()=>{if(page==='live')setInputCode('');go(page==='host'?(hostSource.current?'player':'you'):liveFrom.current);}}
          onCheck={()=>{clearCheckIn();go('check');}} onCare={canCare?()=>care(page):null}/>
      </>;
      case 'ministry':case 'ministryApplication':
        if(!a.operations||page==='ministry'&&!granted('ministry'))return <Text style={s.note}>Minister access is unavailable.</Text>;
        return <MinisterConsole key={a.userId+page} account={a} backRef={ministryBack} onBusy={setBusy}
          applicationOnly={page==='ministryApplication'} hasInvitation={home?.ministryInvitation===true}
          onAccessChange={refreshWorkspaces} onBack={()=>go(ministryOrigin.current)}/>;
      case 'staff':return <View style={{paddingTop:22,gap:14}}>
        <Text style={{fontFamily:sansFamily,fontSize:21,lineHeight:30,color:ink}}>Staff access</Text>
        <Text style={s.note}>Only your assigned role can open its workspace.</Text>
        {a.userId&&a.operations&&hasStaff&&!disconnected?<>{[
          ['Care and review',[['ministry','mail','Minister inbox'],['safeguarding','shield','Safeguarding'],['reviewer','user-check','Independent reviewer']]],
          ['Operations',[['technical','tool','Technical support']]]
        ].map(([name,rows])=>[name,rows.filter(([key])=>granted(key))]).filter(([,rows])=>rows.length).map(([name,rows])=><View key={name}>
          <Text style={[s.note,{backgroundColor:mist,marginHorizontal:-20,paddingHorizontal:22,paddingVertical:10}]}>{name}</Text>
          {rows.map(([key,icon,label])=><Pressable key={key} accessibilityLabel={label} accessibilityRole="button"
            onPress={()=>{if(key==='ministry')ministryOrigin.current='staff';go(key);}}
            style={({pressed})=>[{flexDirection:'row',alignItems:'center',gap:16,minHeight:60,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:'#E2E4EE'},pressed&&s.pressed]}>
            <Feather name={icon} size={19} color={blue}/><Text style={[s.bold,s.grow]}>{label}</Text>
            <Feather name="chevron-right" size={18} color={blue}/>
          </Pressable>)}
        </View>)}
        <Text style={[s.note,{marginTop:20}]}>Staff access needs two-step verification. Role changes are managed on the web.</Text>
        </>:<Text style={s.note}>Reconnect and sign in to check your access.</Text>}
      </View>;
      case 'partners':return <Partners account={a} media={media} onSkip={()=>go('reading')}/>;
      case 'notices':case 'requests':case 'care':case 'report':
        return !canCare?<><Notices account={a}/>{page!=='notices'&&<Text style={s.note}>Reconnect to your account to check support requests.</Text>}</>:<MemberCentre guard={careGuard} key={page} mode={page} account={a} home={home} setHome={setHome} media={media}
          onMode={mode=>mode==='care'?care('requests'):go(mode)} onBack={back}/>;
      case 'check':return <Feelings choices={choices} choose={choose} go={go} show={show} busy={busy}
        entries={entries} day={today} onSupport={canCare?()=>care('check'):()=>go('support')}/>;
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
        <View style={{marginHorizontal:-20,aspectRatio:402/259}}>
          <SvgXml width="100%" height="100%" xml={morning}/>
        </View>
        <View style={s.reading}>
          <Text style={[s.note,{color:'#5952B0'}]}>{feelingNames({context:media},moodName)}</Text>
          <Text style={[s.verse,display.large&&s.largeVerse,display.contrast&&s.black]} selectable>{media.verse}</Text>
          <Pressable style={{minHeight:44,justifyContent:'center'}} accessibilityRole="link" disabled={disconnected||a.offline}
            accessibilityState={{disabled:disconnected||a.offline}} onPress={()=>open(media.bibleUrl)}>
            <Text style={[s.bold,{color:blue}]}>{media.ref} · {media.version}{disconnected||a.offline?'':' ↗'}</Text>
          </Pressable>
        </View>
        <View style={s.reflectionLinks}>
          <Pressable accessibilityRole="button" onPress={()=>scroll.current?.scrollTo({y:Math.max(0,prayerY.current-16),animated:!display.still})} style={s.readingLink}>
            <Feather name="heart" size={20} color={blue}/><Text style={[s.bold,{color:blue}]}>Pray</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={saved?.reflection?'Read reflection':'Write a reflection'}
            disabled={busy} onPress={()=>go('reflection')} style={[s.readingLink,{borderLeftWidth:1,borderColor:'#E2E4EE'}]}>
            <Feather name="edit-3" size={20} color={blue}/><Text style={[s.bold,{color:blue}]}>{saved?.reflection?'Read reflection':'Write a reflection'}</Text>
          </Pressable>
        </View>
        {hearing?miniPlayer:<MiniPlayer selected={'spotify:'+media.song} onOpen={openMusic}/>}
        {!a.sync&&<Text style={s.note}>{guestMessage}</Text>}
        {media.reopened&&!media.edited&&!editionEdited?<Btn text="View in Journey" press={()=>go('journey')}/>:
          <Btn text={offlineEnabled&&disconnected?'Keep offline draft':media.reopened?'Save changes':saved?'Replace today’s Promise':a.sync?'Save to Journey':'Keep for this session'}
            press={save} disabled={busy}/>}
        {offlineEnabled&&!disconnected&&(!media.reopened||media.edited||editionEdited)&&
          <Btn text="Keep as offline draft" flat press={()=>save(true,true)} disabled={busy}/>}
        <Btn text={why?'Hide explanation':'Why this passage?'} flat press={()=>setWhy(!why)}/>
        {why&&<Text style={s.note}>{readingReason(media)}</Text>}
        {a.adFree&&!disconnected&&<Chapter media={media} api={a.api}/>}
        <Text style={s.bold}>Read in another translation</Text>
        <Versions value={reader} onSelect={choice=>{setReader(choice);if(choice!==reader)setEditionEdited(true);
          if(!journeyApi||!hasNewAPI){setProfile({...profile,translation:choice});return;}
          write(async current=>{
            await savePreferences({translation:choice},journeyApi);
            if(current())setProfile({...profile,translation:choice});
          });
        }} disabled={busy}/>
        {disconnected||a.offline?<Text style={s.note}>Connect to open another translation.</Text>:versionLink?<Btn text={'Open '+reader+' on Bible.com'} light icon="external-link" press={()=>open(versionLink)}/>:
          <Text style={s.note}>This passage isn’t available in {reader}. Choose another version.</Text>}
        <Text style={s.note}>{media.attribution}</Text>
        <Text accessibilityRole="header" onLayout={e=>{prayerY.current=e.nativeEvent.layout.y;}} style={s.section}>{day===today?'A prayer for today':'A prayer for this moment'}</Text>
        <Text style={s.note}>{media.prayerSource}</Text>
        <Text accessibilityLiveRegion="polite" style={[s.text,display.large&&s.largeText,display.contrast&&s.black]} selectable>{media.prayer}</Text>
        <Btn text="Edit prayer" light icon="edit-3" disabled={busy} press={()=>{setEdit(media.prayer);setEditing(true);}}/>
        {editing&&deviceVisible&&<Modal visible transparent animationType="none" onRequestClose={closeEditor}>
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
        {!!media.prayerTopic&&<Btn text="Pray about the feeling alone" flat
          disabled={busy} press={()=>renewPrayer(true)}/>}
        <Text accessibilityRole="header" style={s.section}>Music for this moment</Text>
        {(localOnly||disconnected)&&<Text style={s.note}>Spotify playback needs a connection.</Text>}
        <Song m={media} available={!localOnly&&!disconnected}/>
        <Btn text="Open music queue" light icon="headphones" press={()=>go('listen')}/>
        <Btn text={listening?'Fewer songs':'More songs for this moment'} flat press={()=>setListening(!listening)}/>
        {listening&&<MoreSongs media={media} api={a.api} available={!localOnly&&!disconnected}/>}
        {a.adFree&&canCare&&!media.reopened&&media.confirmedAt>0&&<Btn text="Share with my prayer partner" light press={()=>go('partners')}/>}
        {canCare&&<><Btn text="Give my life to Christ" flat press={()=>care('reading')}/>
          <Btn text="Report prayer" flat press={()=>go('report')}/></>}
      </>;
      case 'reflection':return <><View style={s.paper}>
        <View style={s.spread}><Text style={s.bold}>{dayLabel(day||today)}</Text><Feather name="book-open" color={blue} size={20}/></View>
        <Text style={[s.note,{color:blue}]}>{media.ref}</Text>
        <TextInput value={note} onChangeText={setNote} style={[s.paperInput,display.large&&s.largeText,display.contrast&&s.black]} placeholder="What stands out?" placeholderTextColor={grey} multiline textAlignVertical="top"
          editable={!busy&&!protectedEntry} autoCorrect={false} spellCheck={false} accessibilityLabel="Reflection"/>
        <View style={{flexDirection:'row',alignItems:'center',gap:6}}><Feather name="lock" color={grey} size={15}/><Text style={s.note}>Only you</Text></View></View>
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
      case 'journey':case 'history':return <>
        {offlineDraft&&<Btn text="Review offline draft" light press={()=>go('offlineDraft')} disabled={busy}/>}
        {page==='journey'&&firstJourneyEligible(entries,today,locked,before)?<>
          {!!status&&<Text style={s.note} accessibilityLiveRegion="polite">{status}</Text>}
          <FirstJourney {...sharedToday} onHistory={()=>go('history')} onReflect={entry=>show(entry.moodId,entry,'reflection')}/>
        </>:<Journey backRef={journeyBack} onBack={()=>go(page==='history'?'journey':'today')} confirmation={status} filters={filters} entries={entries} day={today} pro={a.adFree} lockedCount={locked} before={before}
          busy={busy} onListen={openMusic} musicHistory={musicHistory} load={older} open={show} check={()=>go('check')}/>}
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
      case 'activity':return <Activity account={a} musicHistory={musicHistory} offline={disconnected||a.offline}
        onListen={openMusic} onPlan={()=>go('plan')} onToday={()=>go('today')}/>;
      case 'plan':return <>
        <Text style={s.bold}>{plans[a.access]}</Text>
        {deviceVisible&&<Billing account={a} refresh={refresh} refreshing={refreshing} busy={busy} onJourney={()=>chooseTab('journey')}/>}
      </>;
      case 'models':return <ModelPack/>;
      case 'reminders':return <Reminders account={a}/>;
      case 'protection':return <ProtectionSettings/>;
      case 'you':
        if(a.userId)return <SettingsMenu workspaces={workspaces}
          onApplyMinistry={()=>{ministryOrigin.current='you';go('ministryApplication');}} go={go} account={a} profile={profile} busy={busy} disconnected={disconnected} canCare={canCare}
          onCare={()=>care('you')} onSignOut={()=>Alert.alert('Sign out on this phone?','Any draft you haven’t saved will be lost.',[
            {text:'Stay signed in',style:'cancel'},{text:'Sign out',style:'destructive',onPress:a.signOut}])}
          onPause={()=>Alert.alert('Pause your account?',
            'Your entries stay saved and subscriptions continue. All prayer partnerships end. Sign in again to resume. Sharing stays off.',[
              {text:'Cancel',style:'cancel'},{text:'Pause',style:'destructive',onPress:()=>changePause(true)}])} onHost={()=>chooseTab('host')}
          onMinistry={()=>{ministryOrigin.current='you';chooseTab('ministry');}}/>;
        // Guests have no server profile or subscription.
      case 'storage':case 'settings':return <>
        {page!=='storage'&&<Heading>{profile.name||'Your space'}</Heading>}
        {!a.userId&&<Btn text="Explore faith" light press={()=>go('explore')}/>}
        {!a.userId&&a.configured&&<><Btn text="Sign in" press={()=>guestAuth('signin')}/><Btn text="Sign up" light press={()=>guestAuth('signup')}/>
          <Btn text="Continue as guest" flat press={()=>chooseTab('today')}/></>}
        {!a.sync&&!!entries.length&&<>
          <Text style={s.note}>{guestMessage}</Text>
          <Btn text="Save a copy of this session" icon="download" light press={saveGuestCopy}/>
        </>}
        {!!a.userId&&page==='settings'&&<ProtectionSettings/>}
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
        {page!=='storage'&&<>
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
          <Text style={s.note}>Use recent Journey choices and custom labels on this device.</Text>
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
        </>}
        <Text accessibilityRole="header" style={s.section}>Storage and account</Text>
        <Btn text="Offline files" light icon="hard-drive" press={()=>go('models')}/>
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
  if(['reviewer','safeguarding','technical'].includes(page)){
    if(!deviceVisible)return <View style={{flex:1,backgroundColor:surface}}/>;
    if(!a.userId||!a.operations||!granted(page)||disconnected)return <SafeAreaView style={[s.grow,{backgroundColor:surface}]}>
      <View style={s.main}><Text style={s.note}>Staff access is unavailable. Reconnect and sign in again.</Text>
      <Btn text="Back to You" press={()=>go('you')}/></View>
    </SafeAreaView>;
    const Workspace={reviewer:CaseReview,safeguarding:Safeguarding,technical:TechnicalSupport}[page];
    return <Workspace key={a.userId} account={a} onBack={()=>go('staff')} backRef={staffBack}/>;
  }
  const selectedTab=page==='profile'?'you':page==='history'?'journey':page;
  const bottomNav=<View style={s.tabBar}><View style={s.tabs} accessibilityRole="tablist" accessibilityLabel="Main sections">
    {Object.entries(tabs).map(([id,icon])=>{
      const active=id===selectedTab;
      return <Pressable accessibilityRole="tab" accessibilityLabel={tabLabels[id]} accessibilityState={{selected:active,disabled:busy}}
        disabled={busy} onPress={()=>chooseTab(id==='you'&&a.userId?'profile':id)} key={id}
        style={({pressed})=>[s.tab,largeTabs&&s.wideTab,pressed&&s.pressed]}>
        {active&&<View style={s.activeTab}/>}
        <Glyph name={icon} size={22} strokeWidth={1.6} color={active?blue:grey}/>
        <Text style={[s.tabLabel,active&&s.activeTabLabel]}>{tabLabels[id]}</Text>
      </Pressable>;
    })}
  </View></View>;
  if(page==='signup')return <Registration account={a} returnPage={returnPage} mode={authPage?.mode}
    destination={authPage?.destination} busy={busy} setBusy={setBusy} back={back}/>;
  if((page==='profile'||page==='profileEdit')&&a.userId)return <MemberProfile key={page}
    profile={profile} account={a} entries={entries} initialEdit={page==='profileEdit'} bottomNav={bottomNav}
    onSave={v=>{setProfile(v);setPrefs(v);if(page==='profileEdit')go('profile');}}
    onSettings={()=>go('you')} onJourney={()=>go('journey')} onRead={()=>go('psalm')} onToday={()=>go('today')}
    onReminders={()=>go('reminders')} onPrivacy={()=>go('notices')} onClose={()=>go(page==='profileEdit'?parentPage.current.profileEdit:'today')}/>;
  if(page==='player'||page==='listen')return <WorshipPlayer selected={selected} select={setSelected} backRef={playerBack}
    api={a.api} queueRef={playerQueue} moment={currentPromise?.moodIds?currentPromise:null} readingLabel={'Read '+passage.ref.split(':')[0]}
    initialQueue={page==='listen'} exit={()=>go(playerFrom.current,null,true)} onHost={fromSong} offline={localOnly||disconnected}
    onPray={()=>go('prayer')} onCard={()=>go('songCard')} onRead={()=>go('psalm')}/>;
  if(page==='songCard')return <SafeAreaView style={s.grow}><CardStudio media={{verse:passage.verse,ref:passage.ref,version:passage.version}}
    scene={profile.scene} name={profile.name} backRef={studioBack} onBack={()=>go('player')}/></SafeAreaView>;
  if(page==='psalm')return <ScriptureInvitation bottomNav={bottomNav} api={a.api} pro={a.adFree} offline={localOnly||disconnected}
    moment={privatePrayer?{...passage,prayer:privatePrayer}:passage} display={display} onBack={back} onListen={()=>openMusic('spotify:'+passage.song)}
    miniPlayer={hearing?miniPlayer:null} visible={deviceVisible}/>;
  if(['explore','prayer','note'].includes(page))return <Explore go={next=>go(page==='prayer'&&next==='today'?prayerFrom.current:next,page==='explore'?defaultVerse:null)} onCare={canCare?()=>care('explore'):null}
    initialPrayer={page==='prayer'} initialNote={page==='note'} draftRef={page==='explore'?draftRef:passageDraft}
    moment={page==='prayer'?currentPromise:null}
    onEdit={editingMoment?()=>continuePromise('editPrayer'):null}
    onReflect={editingMoment?()=>continuePromise('reflection'):null}
    hasReflection={!!(media?saved:todayEntry)?.reflection}
    onFinish={page==='prayer'&&prayerFrom.current==='player'?()=>go('player'):null}/>;
  const choosing=['options','all'].includes(page);
  return <SafeAreaView style={[s.grow,{backgroundColor:dark?'#0C1433':surface}]}>
    <StatusBar style={dark?'light':'dark'}/>
    {page==='studio'?<CardStudio media={media} scene={profile.scene} name={profile.name}
      backRef={studioBack} onBack={()=>go('reading')}/>:
      <KeyboardAvoidingView style={s.grow} behavior={Platform.OS==='ios'?'padding':undefined}>
        {dark&&<><Landscape scene="night"/><View style={s.shade}/></>}
        {!tabs[page]&&page!=='history'&&<View style={s.topbar}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" accessibilityState={{disabled:busy}} disabled={busy}
            style={({pressed})=>[s.fg,dark&&{backgroundColor:'#FFFFFF22'},pressed&&s.pressed]} onPress={back}>
            <Feather name="arrow-left" size={22} color={dark?'white':ink}/>
          </Pressable>
          <Text style={[s.navTitle,s.grow,dark&&s.white]}>{sectionNames[page]}</Text>
          {page==='reading'&&!busy&&<Pressable accessibilityLabel="Make a card" accessibilityRole="button" style={s.fg} onPress={()=>go('studio')}>
            <Feather name="image" size={20} color={blue}/>
          </Pressable>}
          {busy&&<ActivityIndicator accessibilityLabel="Working"  color={blue}/>}
        </View>}
        <ScrollView key={page} ref={scroll} style={[s.grow,page==='reflection'&&{backgroundColor:mist}]} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={[s.main,page==='today'?s.today:page==='reading'?{paddingTop:0}:null]}>
          {a.offline&&tabs[page]&&<Text style={s.note}>Offline guest mode. Check-ins stay in this session. Live and Spotify playback need a connection.</Text>}
          {content()}
          {!!saveError&&<><Text accessibilityRole="alert" style={s.warning}>{saveError}</Text>
            <Btn text="Refresh saved Journey" light press={reloadJourney} disabled={busy}/></>}
        </ScrollView>
        {choosing&&<View style={s.bottomAction}>
          <Btn text={page==='check'?'Continue':'See my Promise'} disabled={!choices.length||busy}
            press={()=>show(choices[0])}/>
        </View>}
        {(!!tabs[page]||page==='history')&&!(page==='you'&&a.userId)&&bottomNav}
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
  useEffect(()=>{
    if(!account.offline)void reconcileReminder(account.paused||account.expired||account.unverified?null:account.userId||null);
  },[account.offline,account.userId,account.paused,account.expired,account.unverified]);
  useEffect(()=>{
    if(!account.userId)return;
    returnPage.current=null;
    if(initialRoute.at)SecureStore.setItemAsync(firstOpen,'done').catch(()=>{});
  },[account.userId,initialRoute.at]);
  const changeDisplay=value=>{
    setDisplay(value);
    SecureStore.setItemAsync(displayKey,JSON.stringify(value)).catch(()=>Alert.alert('Reading options will last for this session.'));
  };
  const [welcome,setWelcome]=useState(null);
  const [entered,setEntered]=useState(false);
  const [invite,setInvite]=useState('');
  const [busy,setBusy]=useState(true);
  const done=useCallback(destination=>{
    if(['you','check','listen','journey','live','type','psalm','player','today','note','prayer','explore'].includes(destination))setInitialRoute({page:destination});
    setEntered(true);setWelcome(false);
    SecureStore.setItemAsync(firstOpen,'done').catch(()=>{});
  },[]);
  useEffect(()=>{
    let active=true;
    function receive({url},initial=false){
      if(account.offline)return false;
      const code=inviteCode(url,account.production);
      if(code&&active){
        if(!initial||code!==initialRoute.code)setInvite(code);
        setEntered(true);setWelcome(false);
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
  if(!account.userId&&(welcome||(!entered&&!invite&&account.configured&&!account.offline&&initialRoute.page==='today')))return <Arrival initialPage={welcome?undefined:'login'} onOffline={()=>chooseOffline(true)} done={done} account={account} returnPage={returnPage} still={display.still}/>;
  return <DeviceGate userId={account.userId} onSignOut={account.signOut}><MemberGate account={account} onOffline={()=>chooseOffline(true)}>{(home,setHome,profile)=><Screen account={profile?{...account,profile}:account} home={home} setHome={setHome}
    initialRoute={initialRoute} returnPage={returnPage} display={display} changeDisplay={changeDisplay} invite={invite}
    clearInvite={()=>setInvite('')} chooseOffline={chooseOffline}/>}</MemberGate></DeviceGate>;
}
export default function App(){
  const returnPage=useRef(null);
  const [offline,setOffline]=useState(false);
  const [fonts,error]=useFonts({
    ...(sansFamily==='sans-serif'?{}:{[sansFamily]:Inter_400Regular}),
    Newsreader:Fraunces_400Regular,...Feather.font,
  });
  const chooseOffline=value=>{returnPage.current=null;setOffline(value);};
  return <SafeAreaProvider>{offline?<Start account={offlineGuest} returnPage={returnPage} chooseOffline={chooseOffline}/>:
    <Accounts>{a=>a.configurationError?<View style={[s.loading,{padding:24}]}><Text style={s.h}>Sign-in is unavailable</Text><Text style={s.text}>We couldn’t connect to your account. Update Promises or continue offline.</Text><Btn text="Continue offline as guest" flat press={()=>chooseOffline(true)}/></View>:a.ready&&(fonts||error)?<Start account={a} returnPage={returnPage} chooseOffline={chooseOffline}/>:
      <View style={[s.loading,{padding:24}]}>
        <Text accessibilityRole="header" style={s.h}>Welcome to Promises.</Text>
        <ActivityIndicator accessibilityLabel="Connecting to Promises" color={blue} style={{marginVertical:14}}/>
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
  navTitle:{fontFamily:sansFamily,fontSize:15,lineHeight:21,color:ink},
  section:{fontFamily:sansFamily,fontSize:18,lineHeight:25,color:ink,marginTop:20},
  pressed:{opacity:.68},
  wideMood:{width:'100%'},
  wrap:{flexDirection:'row',gap:6,flexWrap:'wrap'},chip:{minHeight:46,minWidth:46,justifyContent:'center',alignItems:'center',
    padding:10,borderWidth:2,borderColor:'transparent',borderRadius:24,backgroundColor:mist},
  warning:{fontFamily:sansFamily,fontSize:15,color:'#A02237'},
  grow:{flex:1},loading:{flex:1,backgroundColor:'white',alignItems:'center',justifyContent:'center'},
  today:{gap:12,paddingTop:12,paddingHorizontal:20,paddingBottom:24,backgroundColor:'#FFFFFF'},
  main:{flexGrow:1,gap:14,paddingHorizontal:20,paddingTop:14,paddingBottom:24,maxWidth:600,width:'100%',alignSelf:'center'},
  bold:{fontFamily:sansFamily,fontSize:16,lineHeight:23,color:ink},text:{fontFamily:sansFamily,fontSize:17,color:ink,lineHeight:26},
  note:{fontFamily:sansFamily,fontVariant:['tabular-nums'],fontSize:14,color:grey,lineHeight:21},white:{color:'white'},
  h:{fontFamily:sansFamily,fontSize:21,lineHeight:28,letterSpacing:-.35,marginVertical:4,color:ink},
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
  input:{fontFamily:sansFamily,borderRadius:16,padding:16,minHeight:200,fontSize:17,borderWidth:1,borderColor:'#7888A6',lineHeight:25,color:ink,backgroundColor:'#FFFFFF'},
  voice:{flex:1,justifyContent:'center',alignItems:'center',gap:32},
  mic:{width:100,height:100,alignItems:'center',justifyContent:'center',backgroundColor:blue,
    borderColor:'#CCD6FF',borderWidth:2,borderRadius:50,marginTop:26},
  reading:{gap:18,paddingHorizontal:4,alignItems:'center',justifyContent:'center'},
  reflectionLinks:{flexDirection:'row',borderTopWidth:1,borderColor:'#E2E4EE',paddingTop:10,marginTop:4},
  readingLink:{flex:1,minHeight:46,paddingHorizontal:6,gap:10,alignItems:'center',justifyContent:'center',flexDirection:'row',flexWrap:'wrap'},
  paper:{backgroundColor:surface,borderRadius:22,gap:10,paddingHorizontal:18,paddingTop:22,paddingBottom:18},
  paperInput:{fontFamily:sansFamily,fontSize:17,lineHeight:26,borderTopWidth:1,borderColor:'#E2E4EE',color:ink,paddingTop:18,minHeight:242},

  verse:{fontFamily:sansFamily,fontSize:21,lineHeight:31,letterSpacing:-.2,textAlign:'center',color:ink},
  shade:{...StyleSheet.absoluteFill,backgroundColor:'#071333AB'},
  spread:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  days:{flexDirection:'row',gap:4,flexWrap:'wrap'},
  day:{alignItems:'center',justifyContent:'center',minWidth:44,minHeight:48,padding:6,flexGrow:1,borderRadius:20,backgroundColor:mist},
  selected:{borderColor:blue,borderWidth:2,backgroundColor:'#E8EBFF'},
  bottomAction:{width:'100%',maxWidth:600,alignSelf:'center',paddingHorizontal:20,paddingVertical:8,
    borderTopWidth:1,borderColor:'#E2E7F2'},
  tabBar:{backgroundColor:'#FFFFFF',borderTopWidth:1,borderColor:'#E2E7F2'},
  tabs:{flexDirection:'row',flexWrap:'wrap',width:'100%',maxWidth:600,alignSelf:'center',paddingHorizontal:0,paddingVertical:0},
  wideTab:{width:'50%'},
  tab:{width:'25%',minHeight:64,alignItems:'center',justifyContent:'center',padding:5,paddingTop:12,gap:5},
  tabLabel:{fontFamily:sansFamily,fontSize:13,lineHeight:18,textAlign:'center',flexShrink:1,textTransform:'capitalize',color:grey},
  activeTab:{position:'absolute',top:0,width:32,height:3,borderRadius:2,backgroundColor:blue},activeTabLabel:{fontFamily:sansFamily,color:blue},
});
