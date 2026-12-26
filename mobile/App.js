import {sansFamily} from './typography';
import React, {useState,useRef,useEffect,useCallback} from 'react';
import {View,Text,TextInput,Pressable,ScrollView,StyleSheet,Linking,ActivityIndicator,
  AppState,Alert,KeyboardAvoidingView,Modal,Platform,Switch,BackHandler,useWindowDimensions} from 'react-native';
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context';
import {StatusBar} from 'expo-status-bar';
import {useFonts} from 'expo-font';
import {Inter_400Regular} from '@expo-google-fonts/inter/400Regular';

import {Fraunces_400Regular} from '@expo-google-fonts/fraunces/400Regular';
import Feather from './ScreenIcon';
import {SvgXml} from 'react-native-svg';
import {morning} from './readingArt.mjs';
import {dayLabel} from './historyCalendar.mjs';
import {isGoogleReturn} from './googleReturn.mjs';
import {readChapter} from './readChapter.mjs';
import {Accounts} from './Account';
import {Billing} from './Billing';
import {Today,FirstJourney} from './Today';
import {TodayCard,DevotionalReader,SavedToday} from './DailyDevotional';
import {Glyph} from './Glyph';
import {bookmarkKey,withBookmark} from './bookmark.mjs';
import {firstJourneyEligible} from './recap.mjs';
import {dailyVerse,defaultVerse,savedMoment} from './moment.mjs';
import {clearHomeWidgets,widgetDestination,updateMusicWidget,updateReminderWidget} from './HomeWidgets';
import {Reminders,reconcileReminder,observeReminders,listenForReminders,unifiedFlag} from './Reminders';
import {rhythmFlags,useSpiritualRhythms,reconcileSpiritualSignIn,useOptionalFocus,SpiritualLinks,FocusSettings,QuietTime,PrayerJourney,SpiritualRhythms,JourneyInsights,SpiritualSyncSettings,JourneyPrivacySettings} from './SpiritualRhythms';
import {SettingsMenu} from './SettingsMenu';
import {ModelPack} from './ModelPack';
import {Landscape,CardStudio} from './Art';
import {Live} from './Live';
import {Partners} from './Partners';
import {Arrival} from './Arrival';
import {MemberProfile} from './MemberProfile';
import {Feelings,MoodPair} from './Feelings';
import {artworkEnabled} from './artworkAssets';
import {stopRoomMusic,useInstrumental} from './RoomMusic';
import {movements} from './roomMusic.mjs';
import {forMoment} from './soundtrack.mjs';
import {useSoundtrack,stopSoundtrack} from './Soundtrack';
import {MiniPlayer,WorshipPlayer} from './WorshipPlayer';
import {Activity} from './AccountHome';
import {Feedback} from './Feedback';
import {Notifications,useNotifications} from './Notifications';
import {Explore,Wallpaper} from './Explore';
import {SplashFrame} from './Splash';
import {BibleReader} from './BibleReader';
import {ScriptureInvitation} from './ScriptureInvitation';
import {useOnlinePassage} from './OnlineScripture';
import {DeviceGate,ProtectionSettings,useDeviceVisible} from './DeviceGate';
import {MemberGate,MemberCentre,Notices,DeleteAccount} from './MemberCare';
import {MinisterConsole} from './MinisterConsole';
import {PrayerBoard,prayerBoardV3} from './PrayerBoard';
import {FaithDecision,decisionV3} from './FaithDecision';
import {CaseReview} from './CaseReview';
import {Safeguarding} from './Safeguarding';
import {TechnicalSupport} from './TechnicalSupport';
import {Journey,exportJournal} from './Journal';
import {journeyPages,visibleHistory} from './journeyPages.mjs';
import {inviteCode} from './release.mjs';
import * as SecureStore from 'expo-secure-store';
import {addNetworkStateListener,getNetworkStateAsync} from 'expo-network';
import {moods,chooseReading,localMedia,readerUrl,translations,readingReason,preparePrayer} from '../modules/recommendations/index.mjs';
import {matchFeeling,fallback, needsSupport} from '../modules/checkin/index.mjs';
import {feelingNames,toggleFeeling,snapshot,mergeEntry,saveEntry,savePreferences,clearEntries,journalLimit,characterCount} from '../modules/journey/index.mjs';

const blue='#4148E8',ink='#11162B',mist='#F1F3F9',grey='#60677D',surface='#FFFFFF';
const tabs={today:'House',psalm:'BookOpen',journey:'NotebookPen',you:'UserRound'};
const tabLabels={today:'Today',psalm:'Bible',journey:'Journey',you:'You',listen:'Music',player:'Music',history:'Journey'};
const moodArt=[
  {icon:'cloud',tone:'#E2E9FF'},{icon:'sun',tone:'#FCE8B6'},{icon:'wind',tone:'#D8F2EA'},
  {icon:'compass',tone:'#F4E2DE'},{icon:'moon',tone:'#ECE2F9'},{icon:'droplet',tone:'#DEF0FB'},
];
const experienceV3=process.env.EXPO_PUBLIC_PROMISES_EXPERIENCE_V3==='true';
const refinementV4=experienceV3&&process.env.EXPO_PUBLIC_PROMISES_REFINEMENT_V4==='true';
const feedbackV1=process.env.EXPO_PUBLIC_PROMISES_FEEDBACK_V1==='true';
const sectionNames={decision:'Faith in Christ',prayerBoard:'Prayer support',feedback:'Send feedback',quietTime:'Quiet Time',prayerJourney:'Prayer journey',rhythms:'Spiritual rhythms',journeyInsights:process.env.EXPO_PUBLIC_PROMISES_EXPERIENCE_V3==='true'?'Journey highlights':'Journey insights',reminders:rhythmFlags.quiet?'Reminders & Focus':'Reminders',ministryApplication:'Ministry application',protection:'App lock',storage:'Storage and offline use',settings:'Reading and display',activity:'Activity',notifications:'Notifications',plan:'Plan and billing',check:'Check in',type:'Your words',voice:'Voice check-in',gate:'Voice check-in',all:'All feelings',
  options:'Your check-in',reading:'Your Promise',loading:'Your Promise',reflection:'Reflection',live:'Ignite Live',
  host:'Host studio',ministry:'Minister inbox',staff:'Mobile Console',
  report:'Report a prayer',care:'Prayer and support',partners:'Prayer partners',requests:'Requests',notices:'Data choices',
  models:'Offline files',support:'Support',offlineDraft:'Offline draft'};
const plans={subscription:'Active subscription · Promises Pro',included:'Promises Pro · Included access',free:'Free plan',unavailable:'Plan unavailable'};
const iso=()=>{const d=new Date();return [d.getFullYear(),d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,'0')).join('-');};
const open=url=>Linking.openURL(url).catch(()=>Alert.alert('Couldn’t open this link.'));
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
function Song({track,onOpen}){
  return <Pressable onPress={()=>onOpen(track.key)} accessibilityRole="button" accessibilityLabel={'Listen to '+track.title} style={s.row}>
    <Feather name="music" size={24} color={blue}/><View style={s.grow}>
    <Text style={s.bold}>{track.title}</Text><Text style={s.note}>Promises · Instrumental</Text></View>
    <Feather name="play-circle" size={22} color={blue}/></Pressable>;
}
function MoreSongs({media,onOpen}){
  const songs=forMoment(media).slice(1,4);
  return songs.map(song=><Song key={song.key} track={song} onOpen={onOpen}/>);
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
function Chapter({media,api,offline}){
  const [result,setResult]=useState(null);
  const [busy,setBusy]=useState(false);
  const active=useRef(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  async function read(){
    if(result){setResult(null);return;}
    const job=active.current=new AbortController();
    setBusy(true);
    try{
      const chapter=media.scriptureEdition&&process.env.EXPO_PUBLIC_PROMISES_SCRIPTURE_V2==='true'?require('./scriptureMoment.mjs').localEditionChapter(media):await readChapter(media,'WEB',offline?null:path=>api(path,'GET',undefined,job.signal));
      if(job.signal.aborted)return;
      if(!chapter)throw Error('Unavailable');
      setResult(chapter);
    }catch{
      if(!job.signal.aborted)Alert.alert('Couldn’t open this chapter.', 'Try again or open the passage on Bible.com.');
    }finally{if(!job.signal.aborted)setBusy(false);}
  }
  return <>
    <Btn text={busy?'Opening…':result?'Close chapter':'Read chapter · '+(media.scriptureEdition||'WEB')} light icon="book" press={read} disabled={busy}/>
    {result&&<View style={{gap:12}}>
      <Text accessibilityRole="header" style={s.bold}>{result.title}</Text>
      <Text selectable style={s.text}>{result.text}</Text>
      {!media.scriptureEdition&&result.version==='NKJV'&&<Text style={s.note}>{result.attribution}</Text>}
      <Btn text="Back to prayer" flat press={read}/>
    </View>}
  </>;
}

const defaultDisplay={large:false,contrast:false,still:false};
const displayKey='promises.display.v1';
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
function Screen({account:a,home,setHome,invite,clearInvite,initialRoute,display,changeDisplay}){
  const deviceVisible=useDeviceVisible();
  useEffect(()=>{
    if(!a.userId||!a.adFree||a.paused||a.expired||a.unverified||process.env.EXPO_PUBLIC_BUILD_CHANNEL!=='production')return;
    let mounted=true,seen=false,installer;
    const check=state=>{
      if(!mounted)return;
      if(state?.type!=='WIFI'||!state.isConnected||state.isInternetReachable===false){
        installer?.pauseAutomaticVoice();return;
      }
      installer=require('./voiceInstall');
      installer.automaticVoice(SecureStore).catch(()=>{});
    };
    const watch=addNetworkStateListener(state=>{seen=true;check(state);});
    getNetworkStateAsync().then(state=>{if(!seen)check(state);}).catch(()=>{});
    return ()=>{mounted=false;watch.remove();installer?.pauseAutomaticVoice();};
  },[a.userId,a.adFree,a.paused,a.expired,a.unverified]);
  const openRoute=useRef(null);
  openRoute.current=route=>{
    if(!route||a.paused||a.expired||a.unverified||busy)return;
    const dispatch=()=>{if(route==='player')return openMusic(selected);if(['reminders','prayer','check','browseBible','rhythms','note'].includes(route))go(route);};
    if(refinementV4){
      const guard=[prayerJourneyGuard.current,boardGuard.current,decisionGuard.current,faithGuard.current,careGuard.current].find(g=>g?.busy||g?.dirty);
      if(guard?.busy)return Alert.alert('Please wait','Finish the current action before opening another screen.');
      if(guard?.dirty)return guard.confirmLeave?guard.confirmLeave(dispatch):Alert.alert('Leave your current screen?', 'Your unsaved changes will be discarded.',[{text:'Keep writing',style:'cancel'},{text:'Open',style:'destructive',onPress:dispatch}]);
    }
    dispatch();
  };
  useEffect(()=>{
    let active=true;
    const visit=url=>{if(active)openRoute.current(widgetDestination(url));};
    const sub=Linking.addEventListener('url',({url})=>visit(url));
    if(!initialRoute.at)Linking.getInitialURL().then(visit).catch(()=>{});
    const release=listenForReminders(route=>{if(active)openRoute.current(route);});
    return ()=>{active=false;sub.remove();release?.();};
  },[]);
  const scroll=useRef(null),prayerY=useRef(0);
  const playerQueue=useRef(null),journeyBack=useRef(null);
  const boardBack=useRef(null),decisionBack=useRef(null),prayerJourneyBack=useRef(null),journeyInsightsBack=useRef(null),devotionalBack=useRef(null);
  const boardGuard=useRef(null),decisionGuard=useRef(null),faithGuard=useRef(null),prayerJourneyGuard=useRef(null);
  const [prayerJourneyBusy,setPrayerJourneyBusy]=useState(false),[boardBusy,setBoardBusy]=useState(false),[decisionBusy,setDecisionBusy]=useState(false),[faithBusy,setFaithBusy]=useState(false);
  const prayerJourneyState=useRef(null),journeyInsightsState=useRef(null),faithHubState=useRef(null),boardState=useRef(null),careState=useRef(null),prayerJourneyScroll=useRef(0);
  const parentPage=useRef({models:'you',notices:'you',profileEdit:'today',offlineDraft:'journey',plan:'you'});
  const dailyDraftRef=useRef(null),playerBibleOrigin=useRef('today');
  const playerBack=useRef(null),playerFrom=useRef('today'),psalmFrom=useRef('today'),draftRef=useRef(null);
  const hostSource=useRef(initialRoute.audio||null),prayerFrom=useRef('today');
  const resumePiece=initialRoute.page==='host'&&initialRoute.audio==='music'&&
    Object.hasOwn(movements,initialRoute.piece)?initialRoute.piece:null;
  const [selected,setSelected]=useState(resumePiece||null),[musicHistory,setMusicHistory]=useState([]);
  const room=useInstrumental(),track=useSoundtrack();
  const {select:selectPiece}=room;
  const {key:piece,playing:hearing,title:songTitle}=track.key?track:room;
  useEffect(()=>{if(track.key)setSelected(track.key);},[track.key]);
  useEffect(()=>{
    if(!track.key)updateMusicWidget(room.playing||room.loading?{title:room.title,playing:room.playing}:null);
  },[room.title,room.playing,room.loading,track.key]);
  useEffect(()=>{if(room.playing&&track.key)stopSoundtrack();},[room.playing,track.key]);
  useEffect(()=>{if(resumePiece)selectPiece(resumePiece,60);},[resumePiece,selectPiece]);
  useEffect(()=>{
    if(!hearing)return;
    setSelected(piece);
    const row={day:iso(),key:piece,title:songTitle,artist:'Promises'};
    setMusicHistory(list=>[row,...list.filter(i=>i.day!==row.day||i.key!==row.key)].slice(0,60));
  },[piece,hearing,songTitle]);
  useEffect(()=>()=>{stopRoomMusic();stopSoundtrack();updateMusicWidget(null);},[a.userId]);
  useEffect(()=>{if(a.paused||a.expired){stopRoomMusic();stopSoundtrack();clearHomeWidgets();}},[a.paused,a.expired]);
  const [saveError,setSaveError]=useState('');
  const [keepOffline,setKeepOffline]=useState(!!a.cache&&a.cacheState?.enabled!==false);
  const [disconnected,setDisconnected]=useState(!!a.fromCache);
  const [offlineDraft,setOfflineDraft]=useState(a.cacheState?.draft||null);
  const [offlineError,setOfflineError]=useState('');
  const [accessDraft,setAccessDraft]=useState(display);
  const {width,fontScale}=useWindowDimensions();
  const narrow=width/fontScale<315;
  const largeTabs=width/fontScale<310;
  const [editing,setEditing]=useState(false),[prayerOptions,setPrayerOptions]=useState(false);
  const liveBack=useRef(null),studioBack=useRef(null),liveFrom=useRef(initialRoute.from||'today'),careGuard=useRef(null);
  const ministryBack=useRef(null),staffBack=useRef(null),ministryOrigin=useRef('you');
  const checkFrom=useRef('today'),typeFrom=useRef('check'),voiceFrom=useRef('check');
  const [page,setPage]=useState(initialRoute.page==='firstProfile'?'today':initialRoute.page), [profile,setProfile]=useState({name:a.name,scene:'blue',showScore:true,goal:5,...a.profile});
  // Elevated Scripture is independently opt-in. Keep large source packs out
  // of the legacy route's initial execution and preserve the external Bible.com
  // preference separately from the actual in-app reading edition.
  const elevatedScripture=process.env.EXPO_PUBLIC_PROMISES_SCRIPTURE_V2==='true';
  const scripture=elevatedScripture?require('./scriptureMoment.mjs'):null;
  const privateScripture=elevatedScripture?require('./scriptureState.mjs'):null;
  const [scriptureLocal,setScriptureLocal]=useState(null);
  const scriptureStore=useRef(null);
  const localStorage={get:k=>SecureStore.getItemAsync(k),set:(k,v)=>SecureStore.setItemAsync(k,v,{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY}),remove:k=>SecureStore.deleteItemAsync(k)};
  if(privateScripture&&a.userId&&!scriptureStore.current)scriptureStore.current=privateScripture.makeScriptureStore(a.userId,localStorage);
  function refreshScripture(){
    if(!scriptureStore.current)return Promise.resolve();
    return scriptureStore.current.load().then(value=>setScriptureLocal(value)).catch(()=>{});
  }
  useEffect(()=>{let active=true;if(scriptureStore.current)scriptureStore.current.load().then(value=>{if(active)setScriptureLocal(value);}).catch(()=>{});return()=>{active=false;};},[a.userId]);
  const scriptureEdition=scripture?(scriptureLocal?.editionChosen?scriptureLocal.edition:scripture.validEdition(profile.scriptureEdition)?profile.scriptureEdition:scriptureLocal?.edition||scripture.defaultEdition):null;
  const resolveNewScripture=media=>scripture?scripture.resolveScripture(media,scriptureEdition):media;
  const restoreScripture=entry=>{
    const original=savedMoment(entry);
    return scripture&&original&&entry?.context?.scriptureEdition?{...scripture.resolveScripture(original,entry.context.scriptureEdition,entry.context.scriptureRevision),savedScriptureEdition:entry.context.scriptureEdition,savedScriptureRevision:entry.context.scriptureRevision}:original;
  };
  const [rows,setEntries]=useState(a.history), [draft,setDraft]=useState(''), [voice,setVoice]=useState(false);
  const [before,setBefore]=useState(a.nextBefore), [locked,setLocked]=useState(a.lockedCount||0);
  const [inputCode,setInputCode]=useState(initialRoute.code||'');
  const [today,setToday]=useState(iso);
  const inbox=useNotifications({account:a,offline:disconnected,page,revision:rows.length});
  const [todayFeed,setTodayFeed]=useState(null),[todayError,setTodayError]=useState(false),[todayRetry,setTodayRetry]=useState(0);
  const [devotionalSnapshot,setDevotionalSnapshot]=useState(null);
  const [journalFilter,setJournalFilter]=useState('personal');
  const devotionalFrom=useRef('today'),todayEpoch=useRef(0),todayLoaded=useRef('');
  useEffect(()=>{
    if(!['today','journey','history','devotional'].includes(page))return;
    const requestedKey=[a.userId||'guest',today,todayRetry].join(':');
    if(todayLoaded.current===requestedKey)return;
    let active=true;const epoch=++todayEpoch.current;
    setTodayError(false);
    a.api(a.userId?'/api/today':'/api/today?scope=public').then(data=>{
      if(!Array.isArray(data?.slots)||data.slots.length!==7||!data.slots.some(slot=>slot.day===data.today))throw Error('Invalid Today response');
      if(active&&epoch===todayEpoch.current){
        todayLoaded.current=data.slots.some(slot=>slot.day===data.today&&slot.card)?requestedKey:'';
        setTodayFeed(data);setTodayError(false);
      }
    }).catch(()=>{if(active&&epoch===todayEpoch.current){todayLoaded.current='';setTodayError(true)}});
    return ()=>{active=false;};
  },[a.userId,today,page,todayRetry]);
  function openDevotional(card=null){devotionalFrom.current=page;setDevotionalSnapshot(card);go('devotional');}
  async function devotionalAction(action,id){
    const epoch=++todayEpoch.current;
    const result=await a.api('/api/today','POST',{action,id});
    if(!Array.isArray(result?.slots)||result.slots.length!==7||!Array.isArray(result.saved)||!Array.isArray(result.followed))throw Error('Today change was not confirmed.');
    const vote=result.votes?.find(v=>v.id===id)?.direction;
    const acknowledged=action==='save'?result.saved.some(c=>c.id===id):action==='unsave'?!result.saved.some(c=>c.id===id):
      action==='follow'?result.followed.includes(id):action==='unfollow'?!result.followed.includes(id):
      Array.isArray(result.votes)&&(action==='clearVote'?vote===undefined:vote===(action==='voteUp'?'up':'down'));
    if(!acknowledged)throw Error('Today change was not confirmed.');
    if(epoch===todayEpoch.current)setTodayFeed(result);
  }

  const entries=visibleHistory(rows,a.adFree,today);
  const oldAccess=useRef(a.adFree);
  const syncGeneration=useRef(0);
  const [listening,setListening]=useState(false);
  const [reader,setReader]=useState(profile.translation||'KJV');
  const [careSource,setCareSource]=useState('you');
  const [readingStep,setReadingStep]=useState('scripture'),[chooseCheckEdition,setChooseCheckEdition]=useState(false);
  const [boardThread,setBoardThread]=useState(null),[requestThread,setRequestThread]=useState(null);
  const [options,setOptions]=useState([]), [choices,setChoices]=useState([]), [media,setMedia]=useState(null);
  const [ownFeeling,setOwnFeeling]=useState(''), [edit,setEdit]=useState('');
  const [why,setWhy]=useState(false), [editionEdited,setEditionEdited]=useState(false);
  const onlineReading=useOnlinePassage({api:a.api,offline:disconnected,enabled:experienceV3&&elevatedScripture&&page==='reading'&&readingStep==='scripture'&&!media?.reopened&&!editionEdited,preferred:scriptureLocal?.onlinePreferred!==false,reference:media?.ref,userId:a.userId});
  const filters=useRef({search:'',year:'',period:'week'});
  const allFrom=useRef('check'), preferences=useRef({}), matchedWords=useRef(false);
  const [day,setDay]=useState(null),[note,setNote]=useState(''),[prefs,setPrefs]=useState(profile);
  const [status,setStatus]=useState(''), [busy,setBusy]=useState(false);
  const [live,setLive]=useState(null), [refreshing,setRefreshing]=useState(false);
  const identifiers=useRef({guests:new Map(), pending:null});
  const permissionTask=useRef(null),mic=useRef(null),stop=useRef(null),generation=useRef(0),previous=useRef('today');
  const saved=entries.find(e=>e.day===day), dark=page==='voice';
  const journeyApi=a.sync?a.api:undefined;
  const limit=journalLimit(a.adFree);
  const noteCount=characterCount(note.trim());
  const protectedEntry=!!saved?.reflection&&characterCount(saved.reflection)>limit;
  const versionLink=readerUrl(media,reader);
  const hasNewAPI=a.operations;
  const offlineEnabled=keepOffline&&a.sync&&a.entryRevisions;
  useEffect(()=>{
    if(!a.cache||!home?.version||home.consent?.version!==home.version||!a.sync)return;
    let live=true;
    a.cache.save({profile,rows,included:a.adFree&&a.access==='included'||a.fromCache&&a.cacheState?.included,proEnabled:a.proEnabled,draft:offlineDraft,enabled:keepOffline,version:home.version,
      issued:a.cacheIssued,entryRevisions:a.entryRevisions}).catch(()=>{
      if(live&&keepOffline)setOfflineError('Keep Promises open until you can save your draft online.');
    });
    return ()=>{live=false;};
  },[a.adFree,a.proEnabled,a.cache,a.cacheIssued,a.entryRevisions,a.sync,home?.version,home?.consent?.version,keepOffline,profile,rows,offlineDraft]);
  const offlineOutsidePlan=!!offlineDraft&&(characterCount(offlineDraft.data.reflection||'')>limit||
    !visibleHistory([offlineDraft.data],a.adFree,today).length);
  const canCare=!!home;
  useEffect(()=>{if(process.env.EXPO_PUBLIC_PROMISES_MINISTRY_APPLICATION_V3!=='true'||!a.userId||!a.operations||disconnected)return;let valid=true;const key='promises.ministry.resume.'+a.userId;SecureStore.getItemAsync(key).then(async value=>{if(valid&&value==='yes'){await SecureStore.deleteItemAsync(key);if(valid)go('ministryApplication');}}).catch(()=>{});return()=>{valid=false;};},[a.userId,a.operations,disconnected]);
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
  const [reading,setReading]=useState(null);
  const todayEntry=entries.find(row=>row.day===today);
  const todayMoment=React.useMemo(()=>restoreScripture(todayEntry),[todayEntry,elevatedScripture]);
  // Standalone readings and notes stay private to their own passage. A
  // saved day or an open check-in always wins over an earlier invitation.
  const inScripture=page==='psalm'||(['listen','player','songCard'].includes(page)&&playerFrom.current==='psalm')||
    (page==='prayer'&&prayerFrom.current==='player'&&playerFrom.current==='psalm');
  const explicit=inScripture&&reading?.invitation;
  const pendingMoment=React.useMemo(()=>offlineDraft?.data.day===today?restoreScripture(offlineDraft.data):null,[offlineDraft,today,elevatedScripture]);
  const currentPromise=explicit||media||pendingMoment||todayMoment||(reading?.day===today?reading.invitation:null);
  const rawPassage=currentPromise||defaultVerse;
  const passage=(rawPassage===dailyVerse||rawPassage===defaultVerse)?resolveNewScripture(rawPassage):rawPassage;
  const dailyPassage=resolveNewScripture(dailyVerse);
  const editingMoment=page==='prayer'&&rawPassage!==dailyVerse&&rawPassage!==defaultVerse;
  const passageDraft=rawPassage===dailyVerse?dailyDraftRef:draftRef;
  const privatePrayer=rawPassage===dailyVerse||rawPassage===defaultVerse?passageDraft.current?.editedPrayer:null;
  const [library,setLibrary]=useState(null);
  const spiritual=useSpiritualRhythms(a,go,disconnected);
  useOptionalFocus(library||page==='psalm'?'bible':['check','type','voice','options','all','loading','reading','reflection'].includes(page)?'check':
    page==='devotional'?'today':page==='prayer'?'prayer':null,spiritual.data,deviceVisible);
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
      if(version===verseRevision.current)Alert.alert('We couldn’t save this bookmark. It will reset when you close Promises.');
    });
  }
  // The legacy daily WEB star remains backed by its original preference.
  // Other editions have their own immutable verse reference in the private library.
  const dailyRef=scripture&&dailyPassage.scriptureEdition!=='WEB'?scripture.mediaReference(dailyPassage,dailyPassage.scriptureEdition):null;
  const dailyBookmarked=dailyRef?!!privateScripture.marksFor(scriptureLocal,dailyRef).saved:bookmarked;
  async function bookmarkDaily(){
    if(!dailyRef||!scriptureStore.current)return bookmark();
    try{
      const current=await scriptureStore.current.load();
      const next=privateScripture.updateMarks(current,[dailyRef],{saved:!privateScripture.marksFor(current,dailyRef).saved});
      if(next.error)throw Error(next.error);
      await scriptureStore.current.save(next.state);setScriptureLocal(next.state);
    }catch{Alert.alert('Could not update your saved Scripture.');}
  }
  function selectScriptureEdition(edition){
    if(!scripture?.validEdition(edition))return;
    setScriptureLocal(old=>({...old,edition,editionChosen:true}));
    setProfile(old=>({...old,scriptureEdition:edition}));
    if(journeyApi&&!disconnected&&hasNewAPI)savePreferences({scriptureEdition:edition},journeyApi).catch(()=>{
      Alert.alert('Default saved on this phone','Could not sync this edition to your account.');
    });
  }
  function changeOfflineDrafts(value){
    if(value||!offlineDraft)return setKeepOffline(value);
    Alert.alert('Discard your offline draft?', 'You haven’t saved this draft to Journey yet.',[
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
    const next=experienceV3?(choices.includes(id)?choices.filter(v=>v!==id):choices.length<4?[...choices,id]:choices):toggleFeeling(choices,id);
    if(next===choices)return Alert.alert('Unselect one feeling before choosing another.');
    setChoices(next);setMedia(null);
  }
  function choosePrimary(id){if(choices.includes(id))setChoices([id,...choices.filter(v=>v!==id)]);}
  function choiceHint(){
    const names=feelingNames({context:{ownFeeling:ownFeeling.trim(),moodIds:choices}},moodName);
    return <>
      <Text style={s.note}>{experienceV3?'Choose up to four feelings.':'Choose up to four. Your last choice leads the reading.'}</Text>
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
      if(active)setDisconnected(!!a.fromCache||state.isConnected===false||state.isInternetReachable===false);
    };
    const subscription=addNetworkStateListener(state=>{updated=true;apply(state);});
    getNetworkStateAsync().then(state=>{if(!updated)apply(state);}).catch(()=>{});
    return ()=>{active=false;subscription.remove();};
  },[a.fromCache]);
  useEffect(()=>{
    if(page==='voice'&&a.proEnabled&&!a.adFree)go('gate');
    if((page==='plan'||page==='gate')&&!a.proEnabled)go(page==='gate'?voiceFrom.current:'profile');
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
  },[a.adFree,a.proEnabled]);
  useEffect(()=>{
    if(!invite||busy||a.paused||refinementV4&&(prayerJourneyBusy||boardBusy||decisionBusy||faithBusy||[prayerJourneyGuard.current,boardGuard.current,decisionGuard.current,faithGuard.current,careGuard.current].some(g=>g?.busy)))return;
    const accept=()=>{
      clearCheckIn();
      setPrefs(profile);setAccessDraft(display);
      setLive(null);setInputCode(invite);go('live');
    };
    const edits=editing||((page==='you'||page==='settings')&&prefsChanged)||draft||choices.length||ownFeeling||media?.edited||editionEdited||
      (page==='reflection'&&note!==(saved?.reflection||''))||careGuard.current?.dirty||page==='ministry'||page==='ministryApplication'||refinementV4&&[prayerJourneyGuard.current,boardGuard.current,decisionGuard.current,faithGuard.current].some(g=>g?.dirty);
    if(['today','journey','listen'].includes(page)&&!live)accept();
    else Alert.alert('Open this session?', 'You have an invite for '+invite+'.'+(edits?' Opening it discards unsaved changes.':''), [
      {text:'Stay here',style:'cancel'},{text:'Open',onPress:accept}
    ]);
    clearInvite();
  },[invite,busy,a.paused,prayerJourneyBusy,boardBusy,decisionBusy,faithBusy]);
  const cancel=()=>{mic.current?.abort();mic.current=null;stop.current=null;};
  function go(next,verse,returning=false,parentReturn=false){
    const rememberParent=route=>{
      if(parentReturn||route===page)return;
      // Direct cross-links back to an ancestor are returns, not new parents.
      const seen=new Set();let ancestor=page;
      while(ancestor&&!seen.has(ancestor)){
        if(ancestor===route)return;
        seen.add(ancestor);ancestor=parentPage.current[ancestor];
      }
      parentPage.current[route]=page;
    };
    if(refinementV4&&['care','partners','requests','report','explore','prayerWallpaper'].includes(next))rememberParent(next);
    if(next==='prayerBoard'){if(!prayerBoardV3)return;if(!parentReturn){setBoardThread(typeof verse==='string'?verse:null);if(refinementV4)boardState.current=null;}rememberParent('prayerBoard');}
    if(refinementV4){setPrayerOptions(false);if(next==='requests'&&!parentReturn){setRequestThread(typeof verse==='string'?verse:null);careState.current=null;}}
    if(next==='decision'){if(!decisionV3)return;rememberParent('decision');}
    const rhythmRoute={quietTime:'quiet',prayerJourney:'prayer',rhythms:'rhythms',journeyInsights:'insights'}[next];
    if(rhythmRoute&&!rhythmFlags[rhythmRoute])return;
    if(rhythmRoute)rememberParent(next);
    if(refinementV4&&next==='prayerJourney'&&typeof verse==='string'&&verse)prayerJourneyState.current={owner:a.userId,selected:verse,tab:'mine',filter:'all',page:0};
    if(next==='savedVerses'||next==='browseBible')return setLibrary(next==='savedVerses'?'saved':'books');
    if(elevatedScripture&&next==='myDefaultBible')return setLibrary('editions');
    if(elevatedScripture&&next==='bibleLegal')return setLibrary('legal');
    if(next==='readBible')return setLibrary(elevatedScripture&&verse?.ref?{reference:verse.onlineChapter?verse.ref.split(':')[0]:verse.ref,fixedEdition:verse.reopened||verse.explicitEdition?(scripture.validEdition(verse.scriptureEdition)?verse.scriptureEdition:scripture.validEdition(verse.version)?verse.version:'WEB'):undefined}:'books');
    if(next==='boardScripture'&&elevatedScripture){const attached=require('../modules/scripture/gathering.mjs').gatheringPassage(verse);if(attached)return setLibrary({reference:attached.ref,fixedEdition:attached.edition});return;}
    setLibrary(null);
    generation.current++;setToday(iso());
    cancel();setStatus('');setSaveError('');
    const fromPlayer=page==='player'||page==='listen';
    if(['models','notices','profileEdit','feedback'].includes(next))rememberParent(next);
    if(next==='plan'&&!a.proEnabled)next='profile';
    if(['reminders','activity','notifications','partners','requests','staff','plan','storage'].includes(next)&&['today','you','profile','activity','notifications','gate','reading','quietTime','prayerJourney','decision','prayerBoard'].includes(page))rememberParent(next);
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
        const item=verse||rawPassage;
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
    if(next==='voice'&&a.proEnabled&&!a.adFree)next='gate';
    if((tabs[next]||next==='profile'||next==='history')&&next!=='psalm'){
      checkFrom.current='today';typeFrom.current='check';voiceFrom.current='check';
      clearCheckIn();
      if(next!=='you'||tabs[page]){setPrefs(profile);setAccessDraft(display);}
    }
    if(next==='all'&&['check','options','type'].includes(page))allFrom.current=page;
    if(next==='loading'){setWhy(false);setReadingStep('scripture');setChooseCheckEdition(false);}
    if(next!=='reading')setListening(false);

    setPage(next);
  }
  function back(){
    if(busy)return;
    if(editing)return closeEditor();
    if(['history','journey'].includes(page)&&journeyBack.current)return journeyBack.current();
    if(page==='devotional'){if(refinementV4&&devotionalBack.current?.())return;return go(devotionalFrom.current,undefined,false,true);}
    if(refinementV4){
      if(prayerOptions){setPrayerOptions(false);return;}
      if(page==='prayerBoard'&&boardBack.current?.())return;
      if(page==='decision'&&decisionBack.current?.())return;
      if(page==='prayerJourney'){
        if(prayerJourneyBack.current?.())return;
        prayerJourneyState.current=null;prayerJourneyScroll.current=0;
      }
      if(page==='journeyInsights'){
        if(journeyInsightsBack.current?.())return;
        journeyInsightsState.current=null;
      }
      if(['care','requests','report','notices'].includes(page)){
        if(careGuard.current?.busy)return;
        if(careGuard.current?.backToEditor){const handled=careGuard.current.backToEditor();if(handled!==false)return;}
        if(careGuard.current?.dirty){
          Alert.alert('Discard this message?', 'Your message hasn’t been sent.',[
            {text:'Keep writing',style:'cancel'},
            {text:'Discard',style:'destructive',onPress:()=>{careGuard.current=null;back();}}
          ]);return;
        }
      }
      if(page==='explore')faithHubState.current=null;
    }
    if(page==='history')return go('journey');
    if(page==='profile')return go('today');
    if(Object.hasOwn(parentPage.current,page))return go(parentPage.current[page],undefined,false,true);
    if(page==='reminders')return go('profile');
    if(page==='notifications')return go('today');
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
    if(experienceV3&&page==='reading'&&readingStep==='prayer'){setReadingStep('scripture');scroll.current?.scrollTo({y:0,animated:false});return;}
    if(page==='reading'&&media&&(media.reopened||refinementV4)&&(media.edited||editionEdited)){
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
      care:careSource,host:'you',ministry:'you',ministryApplication:'you',partners:media?'reading':'you',requests:'you',options:'type',all:allFrom.current,voice:voiceFrom.current,gate:voiceFrom.current,type:typeFrom.current})[page]||'today');
  }
  useEffect(()=>{
    const sub=BackHandler.addEventListener('hardwareBackPress',()=>{
      if(!deviceVisible)return true;
      if(['today','reviewer','profile','profileEdit','prayer','explore','note','prayerWallpaper'].includes(page))return false;
      back();return true;
    });
    return ()=>sub.remove();
  });
  useEffect(()=>{
    const sub=AppState.addEventListener('change',state=>{
      if(state==='active'){setToday(iso());setTodayRetry(v=>v+1);}
      if(state==='background'&&mic.current&&permissionTask.current!==mic.current){cancel();setStatus('');}
    });
    return ()=>{sub.remove();cancel();generation.current++;};
  },[]);
  async function refresh(){
    if(refreshing)return;
    const version=generation.current;
    setRefreshing(true);
    const access=await a.refreshAccess();
    setRefreshing(false);
    if(version===generation.current){
      if(!access||access==='unavailable')Alert.alert('Couldn’t verify your account. Please try again.');
      else if(!a.proEnabled)return;
      else if(page!=='gate'||access==='free')Alert.alert('Access refreshed',plans[access]);
    }
  }
  function record(){
    if(a.proEnabled&&!a.adFree)return go('gate');
    if(mic.current)return;
    if(room.broadcasting)return Alert.alert('End sharing before recording a check-in.');
    if(room.playing)room.pause();
    if(track.playing)track.pause();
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
      onPermission:pending=>{if(current())permissionTask.current=pending?work:null;},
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
    const result=matchFeeling(draft,a.sync&&profile.personalise===true?entries:[]);
    if(result.source==='support')return support();
    resetSelection();preferences.current=result.preferences||{};matchedWords.current=true;
    const ranked=result.options;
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
    const restored=restoreScripture(entry);
    const selected=entry?restored:chooseReading(id,entries,preferences.current[id],undefined,{draft:words,moodIds});
    if(!selected)return Alert.alert('This passage is unavailable.', 'Your saved entry is unchanged.');
    go('loading');const version=generation.current;
    const item=entry?restored:resolveNewScripture(localMedia(selected));
    if(generation.current!==version)return;
    const date=entry?.day||iso();
    setEditionEdited(false);setReader(context?.translation||profile.translation||'KJV');
    const next=restored?{...item,prayer:restored.prayer,prayerSource:restored.prayerSource,
      moodIds:restored.moodIds,ownFeeling:restored.ownFeeling,reopened:true,confirmedAt:null}:
      {...item,...preparePrayer(selected,words,{moodIds,recent:entries.slice(0,6).map(e=>e.context?.prayer)}),
        moodIds,ownFeeling:ownFeeling.trim(),reopened:false,confirmedAt:Date.now()};
    setMedia(next);
    setDay(date);setNote(entries.find(e=>e.day===date)?.reflection||'');
    if(route==='editPrayer'){setReadingStep('prayer');setEdit(next.prayer);setEditing(true);go('reading');}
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
    Alert.alert('Refresh Journey?', keepPending===true?'You’ll keep your offline draft.':'You’ll lose any changes you haven’t saved.',[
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
  function save(confirmReplace=true,stageOnly=false,skipReflection=false){
    if(page==='reflection'&&!skipReflection&&(protectedEntry||noteCount>limit||!note.trim()||note.length>32000))return;
    if(!media.reopened&&saved&&confirmReplace!==false){
      Alert.alert('Replace today’s saved Promise?', 'Your existing reflection stays unless you save a new one.',[
        {text:'Cancel',style:'cancel'}, {text:'Replace',style:'destructive',onPress:()=>save(false,stageOnly,skipReflection)}
      ]);return;
    }
    setSaveError('');
    const data={moodId:media.id,day,ref:media.ref};
    if(!journeyApi||hasNewAPI)data.context=snapshot(media,reader);
    if(page==='reflection'&&!skipReflection&&note.trim())data.reflection=note.trim();
    if(offlineEnabled&&(disconnected||stageOnly)){
      const stage=()=>{
        setOfflineDraft({data,base:saved?{day,revision:saved.revision}:null});
        setOfflineError('');
        if(checkFrom.current==='live'&&live?.room&&!live.room.ended&&!media.reopened){
          clearCheckIn();go('live');setStatus(a.cache?'Open Journey to review your offline draft.':'Offline draft kept for this session. Open Journey to review it.');
        }else go('offlineDraft');
      };
      if(offlineDraft)Alert.alert('Replace your offline draft?', 'You can keep one offline draft at a time.',[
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
      setStatus('Saved to Journey.');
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
  function openMusic(key){
    if(typeof key==='string'){
      if(room.broadcasting&&key!==room.key)return Alert.alert('End sharing before changing the music.');
      if(track.key&&key!==track.key)stopSoundtrack();
      if(!Object.hasOwn(movements,key)&&room.playing)room.stop();
      if(Object.hasOwn(movements,key)&&!selectPiece(key))return Alert.alert('Stop sharing before changing the music.');
      setSelected(key);
    }
    go(key?'player':'listen');
  }
  const miniPlayer=!selected&&!hearing?null:<MiniPlayer selected={selected} onOpen={openMusic}/>;
  function fromSong(source){
    if(disconnected||!a.connected)return Alert.alert('Live is unavailable','Return online to start a gathering.');
    stopSoundtrack();
    hostSource.current=source;
    go('host');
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
    if(experienceV3){clearCheckIn();setChoices([id]);go('check');return;}
    const selected=chooseReading(id,entries);
    if(!selected||busy)return;
    const moodIds=[id];
    const item={...(scripture?resolveNewScripture(localMedia(selected)):selected),...preparePrayer(selected,'',{moodIds}),moodIds};
    const data={moodId:id,day:date,ref:item.ref};
    if(!journeyApi||hasNewAPI)data.context=snapshot(item,profile.translation||'KJV');
    if(offlineEnabled&&disconnected){
      setOfflineDraft({data,base:null});setOfflineError('');go('offlineDraft');return;
    }
    write(async current=>{
      const next=await saveEntry(entries,data,journeyApi,a.entryRevisions);
      if(!current())return;
      ++syncGeneration.current;
      setEntries(next);setToday(date);setSaveError('');
      setStatus('Saved to Journey.');
    });
  }
  function continuePromise(route){
    if(!media)return todayEntry&&show(todayEntry.moodId,todayEntry,route);
    if(route==='editPrayer'){setReadingStep('prayer');setEdit(media.prayer);setEditing(true);go('reading');}
    else go(route);
  }
  const sharedToday={entries,today,busy,go,onQuickCheck:quickCheck,openEntry:entry=>show(entry.moodId,entry),
    bookmarked:dailyBookmarked,dailyPassage:elevatedScripture?dailyPassage:undefined,onReadPromise:()=>go('psalm',dailyVerse)};
  function prayerMenu(){
    if(!prayerOptions||!media||!deviceVisible)return null;
    const action=(text,press,icon)=> <Pressable key={text} accessibilityRole="button" style={s.optionRow} onPress={()=>{setPrayerOptions(false);press();}}><Feather name={icon||'chevron-right'} size={19} color={blue}/><Text style={[s.bold,s.grow]}>{text}</Text></Pressable>;
    return <Modal visible transparent animationType="none" onRequestClose={()=>setPrayerOptions(false)}>
      <View style={s.overlay}><Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={()=>setPrayerOptions(false)}/>
      <SafeAreaView edges={['left','right','bottom']} style={s.sheet} accessibilityViewIsModal onAccessibilityEscape={()=>setPrayerOptions(false)}>
        <View style={s.sheetHead}><Text accessibilityRole="header" style={[s.bold,s.grow]}>{readingStep==='prayer'?'Prayer options':'Promise options'}</Text><Pressable accessibilityRole="button" accessibilityLabel="Close options" style={s.fg} onPress={()=>setPrayerOptions(false)}><Feather name="x" size={21} color={ink}/></Pressable></View>
        <ScrollView contentContainerStyle={s.sheetContent} keyboardShouldPersistTaps="handled">
          {readingStep==='prayer'&&action('Another prayer',()=>renewPrayer(),'refresh-cw')}
          {readingStep==='prayer'&&!!media.prayerTopic&&action('Pray about the feeling alone',()=>renewPrayer(true),'heart')}
          {action('Music for this moment',()=>openMusic(forMoment(media)[0].key),'music')}
          {action('Open music queue',()=>go('listen'),'headphones')}
          {forMoment(media).slice(1,4).map(track=>action('Listen to '+track.title,()=>openMusic(track.key),'music'))}
          {canCare&&!media.reopened&&media.confirmedAt>0&&action('Share with my prayer partner',()=>go('partners'),'users')}
          {canCare&&action('Report prayer',()=>go('report'),'flag')}
          {(canCare||decisionV3)&&action('Give my life to Christ',()=>decisionV3?go('decision'):care('reading'),'heart')}
          {action('Make a card',()=>go('studio'),'image')}
          {feedbackV1&&action('Send feedback',()=>go('feedback'),'message-circle')}
          {offlineEnabled&&!disconnected&&action('Keep as offline draft',()=>save(true,true,true),'download')}
        </ScrollView>
      </SafeAreaView></View>
    </Modal>;
  }
  function prayerEditor(){
    if(!editing||!deviceVisible)return null;
    return <Modal visible animationType="none" onRequestClose={closeEditor}>
      <SafeAreaView style={[s.grow,{backgroundColor:surface}]} accessibilityViewIsModal>
        <View style={s.topbar}><Pressable accessibilityRole="button" accessibilityLabel="Back" style={s.fg} onPress={closeEditor}><Feather name="arrow-left" size={22} color={ink}/></Pressable><Text style={[s.navTitle,s.grow]}>Edit prayer</Text></View>
        <KeyboardAvoidingView style={s.grow} behavior={Platform.OS==='ios'?'padding':undefined}>
          <ScrollView contentContainerStyle={s.main} keyboardShouldPersistTaps="handled">
            <Text style={{color:blue,fontFamily:sansFamily}}>{media.ref}</Text>
            <TextInput style={[s.input,s.prayerInput]} autoFocus value={edit} multiline textAlignVertical="top" onChangeText={setEdit} accessibilityLabel="Edit this prayer" maxLength={700} autoCorrect={false} spellCheck={false}/>
            <Text style={s.note}>Your edits stay with this check-in.</Text>
            <Pressable accessibilityRole="button" style={s.optionRow} onPress={()=>setEdit('')}><Feather name="edit" size={17} color={blue}/><Text style={{color:blue}}>Pray in my own words</Text></Pressable>
            <Pressable accessibilityRole="button" style={s.optionRow} onPress={closeEditor}><Text style={{color:blue}}>Keep the original</Text></Pressable>
            <Text style={s.note}>{edit.length} / 700</Text>
            <Btn text="Use my words" disabled={!edit.trim()||edit.length>700} press={()=>{if(needsSupport(edit))return support();changePrayer({prayer:edit.trim(),prayerSource:'Your own words'});setEditing(false);}}/>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>;
  }
  function content(){
    switch(page){
      case 'today':return <Today {...profile} {...sharedToday} partner={canCare} staff={hasStaff&&!disconnected}
        hasDraft={!!offlineDraft} signedIn={!!a.userId} notificationEnabled={inbox.enabled} notificationCount={inbox.data.unread} before={before} lockedCount={locked}
        devotional={<TodayCard feed={todayFeed} error={todayError} open={()=>openDevotional()}/>} synced={a.sync} live={!!live} miniPlayer={miniPlayer} onGoLive={()=>go('live')}
        promise={todayMoment} reading={reading?.day===today&&(reading.invitation||reading.title===todayMoment?.ref.split(':')[0])?
          {...reading,onOpen:()=>go('psalm',reading.invitation||passage)}:null}
        onBookmark={bookmarkDaily} onEditProfile={a.userId?()=>go('profileEdit'):null}
        spiritualLinks={a.userId?<SpiritualLinks where="today" go={go} busy={busy} model={spiritual}/>:null}/>;
      case 'live':case 'host':return <>
        {!!status&&<Text accessibilityLiveRegion="polite" style={s.note}>{status}</Text>}
        <Live backRef={liveBack} account={a} session={live} setSession={setLive} identifiers={identifiers}
          key={page==='host'?'host':inputCode} initialCode={page==='live'?inputCode:''}
          initialConsole={page==='host'} miniPlayer={miniPlayer} audioSource={page==='host'?hostSource.current:null} onBusy={setBusy}
          exitLabel={page==='host'?(hostSource.current?'Back to music':'Back to You'):'Back to '+tabLabels[liveFrom.current]}
          onExit={()=>{if(page==='live')setInputCode('');go(page==='host'?(hostSource.current?'player':'you'):liveFrom.current);}}
          onCheck={()=>{clearCheckIn();go('check');}} onCare={decisionV3?()=>go('decision'):canCare?()=>care(page):null}/>
      </>;
      case 'ministry':case 'ministryApplication':
        if(!a.operations||page==='ministry'&&!granted('ministry'))return <Text style={s.note}>Minister access is unavailable.</Text>;
        return <MinisterConsole key={a.userId+page} account={a} backRef={ministryBack} onBusy={setBusy} onNotices={()=>go('notices')} onReauthenticate={async()=>{if(a.userId)await SecureStore.setItemAsync('promises.ministry.resume.'+a.userId,'yes');await a.signOut();}}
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
      case 'partners':return <Partners account={a} media={parentPage.current.partners==='reading'?media:null} onSkip={()=>go(parentPage.current.partners||'you',undefined,false,true)}/>;
      case 'notices':case 'requests':case 'care':case 'report':
        return <>{!canCare?<><Notices account={a}/>{page!=='notices'&&<Text style={s.note}>Reconnect to your account to check support requests.</Text>}</>:<MemberCentre guard={careGuard} key={page} mode={page} account={a} home={home} setHome={setHome} media={media}
          cohesive={refinementV4} navigationRef={refinementV4?careState:undefined} initialRequestId={requestThread} preferredEdition={scriptureEdition} onPrayerSupport={prayerBoardV3?()=>go('prayerBoard'):undefined} onPrivatePrayers={rhythmFlags.prayer?()=>go('prayerJourney'):undefined}
          onMode={(mode,id)=>mode==='care'?care(refinementV4?page:'requests'):go(mode,id)} onBack={back}/>}
          {page==='notices'&&unifiedFlag&&<SpiritualSyncSettings model={spiritual}/>}
          {page==='notices'&&refinementV4&&rhythmFlags.insights&&<JourneyPrivacySettings model={spiritual}/>}</>;
      case 'check':return <Feelings choices={choices} choose={choose} go={go} show={show} busy={busy}
        entries={entries} day={today} choosePrimary={choosePrimary} ownFeeling={ownFeeling} onSupport={canCare?()=>care('check'):()=>go('support')}/>;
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
      case 'gate':return <><Heading>Voice check-ins</Heading>
        {a.adFree||!a.proEnabled?<Btn text="Use my voice" press={()=>go('voice')}/>:<>
          <Text style={s.text}>Voice check-ins are a Pro feature.</Text>
          <Btn text="View Promises Pro" press={()=>go('plan')}/>
        </>}
        <Btn text="Type instead" light press={()=>go('type')}/>
      </>;
      case 'voice':return <View style={s.voice}>
        <Heading white>{stop.current?'Listening…':status||'Take a breath.\nSpeak when you’re ready.'}</Heading>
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
        <Heading>{page==='all'?'How are you feeling?':options.length===1?'Does this feel right?':'Which feelings fit?'}</Heading>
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
      case 'reading':return refinementV4&&readingStep==='prayer'?<>
        <View style={s.promiseCard}>
          <Text style={s.promiseMeta}>Today’s promise</Text>
          <Text selectable style={[s.promiseQuote,display.large&&{fontSize:26,lineHeight:37}]}>{media.verse}</Text>
          <Text style={s.promiseMeta}>{media.ref} · {media.version}</Text>
        </View>
        <View style={s.prayerBody}>
          <Text style={[s.note,{textAlign:'center',color:blue}]}>{media.prayerSource==='Your own words'?'My prayer':'A prayer for this moment'}</Text>
          <Text selectable accessibilityLiveRegion="polite" style={[s.prayerText,display.large&&s.largeVerse,display.contrast&&s.black]}>{media.prayer}</Text>
          {!/\bamen[.!]?\s*$/i.test(media.prayer||'')&&<Text style={s.amen}>Amen.</Text>}
        </View>
        <View style={s.prayerSecondary}>
          <Pressable accessibilityRole="button" style={s.prayerSmall} onPress={()=>go('reflection')}><Feather name="edit-3" size={17} color={blue}/><Text style={s.smallBlue}>{saved?.reflection?'Read note':'Write a note'}</Text></Pressable>
          <Pressable accessibilityRole="button" style={s.prayerSmall} onPress={()=>go('prayerWallpaper')}><Feather name="image" size={17} color={blue}/><Text style={s.smallBlue}>Wallpaper</Text></Pressable>
        </View>
        {hearing&&miniPlayer}

        {prayerEditor()}{prayerMenu()}
      </>:experienceV3&&readingStep==='scripture'?<>
         {refinementV4?<View style={s.promiseFeeling}>{artworkEnabled?<MoodPair ids={Array.isArray(media.moodIds)&&media.moodIds.length?media.moodIds:[media.id]} size={56}/>:<Feather name="heart" size={32} color={blue}/>}<Text style={[s.bold,{textAlign:'center',color:blue}]}>{feelingNames({context:media},moodName)}</Text></View>:<View style={{marginHorizontal:-20,aspectRatio:402/200}}><SvgXml width="100%" height="100%" xml={morning}/></View>}
        {!refinementV4&&<Text style={s.note}>Scripture · 1 of 3</Text>}
        <Heading>{media.ref}</Heading>
        <Text style={s.note}>{onlineReading?'NKJV':media.version}</Text>
        <Text selectable={!onlineReading} style={[s.verse,display.large&&s.largeVerse,display.contrast&&s.black]}>{onlineReading?.text||media.verse}</Text>
        {!!media.scriptureUnavailable&&<Text accessibilityRole="alert" style={s.note}>{media.scriptureUnavailable}</Text>}
        <Btn text="Read full chapter" light press={()=>go('readBible',{...media,explicitEdition:!onlineReading,onlineChapter:!!onlineReading})}/>
        {scripture&&!media.reopened&&<><Btn text="Change translation" flat press={()=>setChooseCheckEdition(v=>!v)}/>{chooseCheckEdition&&<View style={s.wrap}>
          {scripture.offlineEditions.map(edition=><Pressable key={edition} accessibilityRole="radio" accessibilityLabel={edition} accessibilityState={{checked:edition===media.scriptureEdition}} style={[s.chip,edition===media.scriptureEdition&&s.selected]} onPress={()=>{
            const {scriptureUnavailable,...source}=media;
            const next=scripture.resolveScripture(source,edition);
            if(next.scriptureUnavailable||next.scriptureEdition!==edition){Alert.alert('This passage is not available in that translation.');return;}
            setMedia(next);setEditionEdited(true);setChooseCheckEdition(false);
          }}><Text style={s.bold}>{edition}</Text></Pressable>)}
        </View>}</>}
        <Btn text={why?'Hide explanation':'Why this passage?'} flat press={()=>setWhy(!why)}/>
        {why&&<Text style={s.note}>{readingReason(media)}</Text>}
        {!!onlineReading&&<Text style={s.note}>{onlineReading.attribution}</Text>}
        {!!onlineReading&&<Text style={s.note}>Your Journey will save the {media.version} offline edition.</Text>}
        {refinementV4?<><View style={s.prayerSecondary}>
          <Pressable accessibilityRole="button" style={s.prayerSmall} onPress={()=>{setReadingStep('prayer');scroll.current?.scrollTo({y:0,animated:!display.still});}}><Feather name="heart" size={18} color={blue}/><Text style={s.smallBlue}>Pray</Text></Pressable>
          <Pressable accessibilityRole="button" style={s.prayerSmall} onPress={()=>go('reflection')}><Feather name="edit-3" size={18} color={blue}/><Text style={s.smallBlue}>Reflect</Text></Pressable>
        </View>{hearing&&miniPlayer}
        <Btn text={media.reopened&&!media.edited&&!editionEdited?'View in Journey':offlineEnabled&&disconnected?'Keep offline draft':media.reopened?'Save changes':saved?'Replace today’s Promise':'Save to Journey'} press={()=>media.reopened&&!media.edited&&!editionEdited?go('journey'):save(true,false,true)} disabled={busy}/>{prayerMenu()}</>:
        <Btn text="Continue to prayer" press={()=>{setReadingStep('prayer');scroll.current?.scrollTo({y:0,animated:!display.still});}}/>}
      </>:<>
        {!experienceV3&&<><View style={{marginHorizontal:-20,aspectRatio:402/259}}>
          <SvgXml width="100%" height="100%" xml={morning}/>
        </View>
        <View style={s.reading}>
          <Text style={[s.note,{color:'#5952B0'}]}>{feelingNames({context:media},moodName)}</Text>
          <Text style={[s.verse,display.large&&s.largeVerse,display.contrast&&s.black]} selectable>{media.verse}</Text>
          <Pressable style={{minHeight:44,justifyContent:'center'}} accessibilityRole="link" disabled={disconnected}
            accessibilityState={{disabled:disconnected}} onPress={()=>open(media.bibleUrl)}>
            <Text style={[s.bold,{color:blue}]}>{media.ref} · {media.version}{disconnected?'':' ↗'}</Text>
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
        {hearing?miniPlayer:<MiniPlayer selected={forMoment(media)[0].key} onOpen={openMusic}/>}
        {media.reopened&&!media.edited&&!editionEdited?<Btn text="View in Journey" press={()=>go('journey')}/>:
          <Btn text={offlineEnabled&&disconnected?'Keep offline draft':media.reopened?'Save changes':saved?'Replace today’s Promise':'Save to Journey'}
            press={save} disabled={busy}/>}
        {offlineEnabled&&!disconnected&&(!media.reopened||media.edited||editionEdited)&&
          <Btn text="Keep as offline draft" flat press={()=>save(true,true)} disabled={busy}/>}
        <Btn text={why?'Hide explanation':'Why this passage?'} flat press={()=>setWhy(!why)}/>
        {why&&<Text style={s.note}>{readingReason(media)}</Text>}
        {<Chapter media={media} api={a.api} offline={disconnected}/>}
        <Text style={s.bold}>Read in another translation</Text>
        <Versions value={reader} onSelect={choice=>{setReader(choice);if(choice!==reader)setEditionEdited(true);
          if(!journeyApi||!hasNewAPI){setProfile({...profile,translation:choice});return;}
          write(async current=>{
            await savePreferences({translation:choice},journeyApi);
            if(current())setProfile({...profile,translation:choice});
          });
        }} disabled={busy}/>
        {disconnected?<Text style={s.note}>Connect to open another translation.</Text>:versionLink?<Btn text={'Open '+reader+' on Bible.com'} light icon="external-link" press={()=>open(versionLink)}/>:
          <Text style={s.note}>This passage isn’t available in {reader}. Choose another version.</Text>}
        {media.scriptureUnavailable&&<Text accessibilityRole="alert" style={s.note}>{media.scriptureUnavailable}</Text>}{['NKJV','WEBUS'].includes(media.version)?<Text style={s.note}>{media.attribution}</Text>:media.version==='WEB'?<Text style={s.note}>World English Bible</Text>:null}</>}
        {experienceV3&&<><Text style={s.note}>Prayer · 2 of 3</Text><Btn text="Back to Scripture" flat press={()=>setReadingStep('scripture')}/></>}
        <Text accessibilityRole="header" onLayout={e=>{prayerY.current=e.nativeEvent.layout.y;}} style={s.section}>{day===today?'A prayer for today':'A prayer for this moment'}</Text>
        {!experienceV3&&<Text style={s.note}>{media.prayerSource}</Text>}
        <Text accessibilityLiveRegion="polite" style={[s.text,display.large&&s.largeText,display.contrast&&s.black]} selectable>{media.prayer}</Text>
        <Btn text="Edit prayer" light icon="edit-3" disabled={busy} press={()=>{setEdit(media.prayer);setEditing(true);}}/>
        {experienceV3&&<Btn text="Pray in my own words" light press={()=>{setEdit('');setEditing(true);}}/>}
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
        {experienceV3&&<><Btn text="Continue to reflection" press={()=>go('reflection')}/><Btn text="Skip reflection and save" light press={()=>save(true,false,true)} disabled={busy}/></>}
        <Btn text="Another prayer" light icon="refresh-cw" disabled={busy} press={()=>renewPrayer()}/>
        {!!media.prayerTopic&&<Btn text="Pray about the feeling alone" flat
          disabled={busy} press={()=>renewPrayer(true)}/>}
        <Text accessibilityRole="header" style={s.section}>Music for this moment</Text>
        <Song track={forMoment(media)[0]} onOpen={openMusic}/>
        <Btn text="Open music queue" light icon="headphones" press={()=>go('listen')}/>
        <Btn text={listening?'Fewer songs':'More songs for this moment'} flat press={()=>setListening(!listening)}/>
        {listening&&<MoreSongs media={media} onOpen={openMusic}/>}
        {canCare&&!media.reopened&&media.confirmedAt>0&&<Btn text="Share with my prayer partner" light press={()=>go('partners')}/>}
        {(canCare||decisionV3)&&<><Btn text="Give my life to Christ" flat press={()=>decisionV3?go('decision'):care('reading')}/>
          <Btn text="Report prayer" flat press={()=>go('report')}/></>}
        {experienceV3&&<Btn text="Make a card" flat press={()=>go('studio')}/>}
        {feedbackV1&&<Btn text="Send feedback" flat press={()=>go('feedback')}/>}
      </>;
      case 'reflection':return <>{experienceV3&&!refinementV4&&<Text style={s.note}>Reflection · 3 of 3</Text>}<View style={s.paper}>
        <View style={s.spread}><Text style={s.bold}>{dayLabel(day||today)}</Text><Feather name="book-open" color={blue} size={20}/></View>
        <Text style={[s.note,{color:blue}]}>{media.ref}</Text>
        <TextInput value={note} onChangeText={setNote} style={[s.paperInput,display.large&&s.largeText,display.contrast&&s.black]} placeholder="What stands out?" placeholderTextColor={grey} multiline textAlignVertical="top"
          editable={!busy&&!protectedEntry} autoCorrect={false} spellCheck={false} accessibilityLabel="Reflection"/>
        <View style={{flexDirection:'row',alignItems:'center',gap:6}}><Feather name="lock" color={grey} size={15}/><Text style={s.note}>Only you</Text></View></View>
        {experienceV3&&!refinementV4&&<Btn text="Skip reflection" flat disabled={busy} press={()=>save(true,false,true)}/>}
        {protectedEntry?<Text style={s.note}>{experienceV3?'Your longer reflection is preserved.':'This longer reflection is preserved. Editing it requires Pro.'}</Text>:<>
          <Text accessibilityLiveRegion="polite" style={[s.note,(noteCount>limit||note.length>32000)&&s.warning]}>
            {noteCount} / {limit} characters
          </Text>
          {noteCount>limit&&<Text style={s.warning}>Shorten your reflection by {noteCount-limit} characters to save.</Text>}
          {note.length>32000&&<Text style={s.warning}>Reduce repeated symbols to save.</Text>}
          <Btn text={offlineEnabled&&disconnected?'Keep offline draft':'Save to Journey'} press={save}
            disabled={busy||!note.trim()||noteCount>limit||note.length>32000}/>
          {offlineEnabled&&!disconnected&&<Btn text="Keep as offline draft" flat press={()=>save(true,true)}
            disabled={busy||!note.trim()||noteCount>limit||note.length>32000}/>}
        </>}{refinementV4&&<Btn text="Skip reflection and save" flat disabled={busy} press={()=>save(true,false,true)}/>}</>;
      case 'journey':case 'history':{
        const related=a.userId?<SpiritualLinks cohesive={refinementV4} where="journey" go={go} busy={busy}/>:null;
        return <>
        {!experienceV3&&related}
        {(todayFeed||experienceV3)&&<SavedToday feed={todayFeed} open={openDevotional} filter={journalFilter} setFilter={setJournalFilter} refined={experienceV3}/>}
        {(journalFilter==='personal'||!todayFeed)&&offlineDraft&&<Btn text="Review offline draft" light press={()=>go('offlineDraft')} disabled={busy}/>}
        {journalFilter==='today'&&todayFeed?null:page==='journey'&&firstJourneyEligible(entries,today,locked,before)?<>
          {!!status&&<Text style={s.note} accessibilityLiveRegion="polite">{status}</Text>}
          <FirstJourney {...sharedToday} onHistory={()=>go('history')} onReflect={entry=>show(entry.moodId,entry,'reflection')}/>
          {experienceV3&&<>
            <Btn text="My journal" light icon="book-open" press={()=>{filters.current={...filters.current,pane:'journal'};go('history');}} disabled={busy}/>
            {related}
          </>}
        </>:<Journey backRef={journeyBack} onBack={()=>go(page==='history'?'journey':'today')} confirmation={status} filters={filters} entries={entries} day={today} pro={a.adFree} lockedCount={locked} before={before}
          busy={busy} onListen={openMusic} musicHistory={musicHistory} load={older} open={show} check={()=>go('check')} refined={experienceV3} secondary={experienceV3?related:null}/>}
        {experienceV3&&status==='Saved to Journey.'&&<Btn text="Return to Today" light press={()=>go('today')}/>}
      </>;}
      case 'offlineDraft':return offlineDraft&&<>
        <Heading>Offline draft</Heading>
        <Text style={s.note}>{a.cache?'Save this draft before signing out.':'Closing the app or signing out clears this draft.'}</Text>
        <Text style={s.bold}>{offlineDraft.data.ref} · {offlineDraft.data.day}</Text>
        {!!offlineDraft.data.reflection&&<Text style={s.text} selectable>{offlineDraft.data.reflection}</Text>}
        {!!offlineDraft.data.context?.prayer&&<Text style={s.text} selectable>{offlineDraft.data.context.prayer}</Text>}
        <Text accessibilityLiveRegion="polite" style={s.note}>{offlineError||(offlineOutsidePlan?'This draft is outside your current plan. You can still select and copy its text.':
          disconnected?'Reconnect to save this draft to Journey.':'Save to Journey when you’re ready.')}</Text>
        {offlineDraft.conflict&&<Text style={s.note}>Select text to copy the draft before editing the saved entry.</Text>}
        <Btn text="Sync offline draft" disabled={busy||disconnected||offlineDraft.conflict||offlineOutsidePlan} press={syncOfflineDraft}/>
        {offlineDraft.conflict&&<Btn text="Refresh saved Journey" light disabled={busy||disconnected} press={()=>reloadJourney(true)}/>}
        <Btn text="Discard offline draft" flat disabled={busy} press={()=>Alert.alert('Discard your offline draft?',
          'You haven’t saved this draft to Journey yet.',[
            {text:'Keep draft',style:'cancel'},{text:'Discard',style:'destructive',onPress:()=>{
              setOfflineDraft(null);setOfflineError('');go('journey');
            }}
          ])}/>
      </>;
      case 'feedback':return feedbackV1?<Feedback key={a.userId||'guest'} account={a} offline={disconnected} origin={parentPage.current.feedback||'settings'} onSignIn={a.signIn}/>:null;
      case 'notifications':return inbox.enabled?<Notifications inbox={inbox} offline={disconnected} go={go}/>:null;
      case 'activity':return <Activity account={a} musicHistory={musicHistory} offline={disconnected}
        onListen={openMusic} onPlan={a.proEnabled?()=>go('plan'):undefined} onToday={()=>go('today')}/>;
      case 'plan':return !a.proEnabled?null:<>
        <Text style={s.bold}>{plans[a.access]}</Text>
        {deviceVisible&&<Billing account={a} refresh={refresh} refreshing={refreshing} busy={busy} onJourney={()=>chooseTab('journey')}/>}
      </>;
      case 'models':return <ModelPack/>;
      case 'reminders':return <><Reminders account={a} model={spiritual}/>{rhythmFlags.quiet&&<FocusSettings model={spiritual}/>}</>;
      case 'quietTime':return rhythmFlags.quiet?<QuietTime model={spiritual} passage={passage} onSettings={()=>go('reminders')} onDone={()=>go(parentPage.current.quietTime||'today')}/>:null;
      case 'decision':return decisionV3?<FaithDecision key={a.userId||'guest'} cohesive={refinementV4} backRef={refinementV4?decisionBack:undefined} guardRef={refinementV4?decisionGuard:undefined} onBusy={refinementV4?setDecisionBusy:undefined} account={a} offline={disconnected} go={go} edition={scriptureEdition} model={spiritual} age={profile.age} onClose={back}/>:null;
      case 'prayerBoard':return prayerBoardV3?<PrayerBoard key={a.userId||'guest'} cohesive={refinementV4} backRef={refinementV4?boardBack:undefined} navigationRef={refinementV4?boardState:undefined} guardRef={refinementV4?boardGuard:undefined} onBusy={refinementV4?setBoardBusy:undefined} account={a} offline={disconnected} model={spiritual} go={go} thread={boardThread} onPrivateCare={()=>care('prayerBoard')} openScripture={id=>go('boardScripture',id)}/>:null;
      case 'prayerJourney':return rhythmFlags.prayer?<>{prayerBoardV3&&!refinementV4&&<Btn text="Request prayer support" light press={()=>go('prayerBoard')}/>}<PrayerJourney key={a.userId} cohesive={refinementV4} backRef={refinementV4?prayerJourneyBack:undefined} guardRef={refinementV4?prayerJourneyGuard:undefined} onBusy={refinementV4?setPrayerJourneyBusy:undefined} navigationRef={refinementV4?prayerJourneyState:undefined} scrollRef={scroll} scrollOffsetRef={prayerJourneyScroll} model={spiritual} account={a} offline={disconnected} onPrayerSupport={refinementV4&&prayerBoardV3?()=>go('prayerBoard'):undefined} onPartners={()=>go('partners')}/></>:null;
      case 'rhythms':return rhythmFlags.rhythms?<SpiritualRhythms model={spiritual}/>:null;
      case 'journeyInsights':return rhythmFlags.insights?<JourneyInsights cohesive={refinementV4} backRef={refinementV4?journeyInsightsBack:undefined} navigationRef={refinementV4?journeyInsightsState:undefined} partialHistory={!!before||disconnected||locked>0} historyCursor={before} loadHistory={older} offline={disconnected} onPrivacy={refinementV4?()=>go('notices'):undefined} model={spiritual} entries={entries} today={today} openEntry={entry=>show(entry.moodId,entry)} onSavedVerses={()=>go('savedVerses')} loadSavedPassages={privateScripture?.savedPassageMetadata}/>:null;
      case 'protection':return <ProtectionSettings/>;
      case 'you':
        return <SettingsMenu workspaces={workspaces} rhythmFlags={rhythmFlags}
          onApplyMinistry={()=>{ministryOrigin.current='you';go('ministryApplication');}} go={go} account={a} profile={profile} busy={busy} disconnected={disconnected} canCare={canCare}
          onCare={()=>decisionV3?go('decision'):care('you')} decisionV3={decisionV3} prayerBoardV3={prayerBoardV3} onSignOut={()=>Alert.alert('Sign out on this phone?','Any draft you haven’t saved will be lost.',[
            {text:'Stay signed in',style:'cancel'},{text:'Sign out',style:'destructive',onPress:a.signOut}])}
          onPause={()=>Alert.alert('Pause your account?',
            'Your entries stay saved. All prayer partnerships end. Sign in again to resume. Sharing stays off.',[
              {text:'Cancel',style:'cancel'},{text:'Pause',style:'destructive',onPress:()=>changePause(true)}])} onHost={()=>chooseTab('host')}
          onMinistry={()=>{ministryOrigin.current='you';chooseTab('ministry');}}/>;
      case 'storage':case 'settings':return <>
        {page!=='storage'&&!refinementV4&&<Heading>{profile.name||'Your space'}</Heading>}
        {!!a.userId&&page==='settings'&&!refinementV4&&<ProtectionSettings/>}
        {!!a.error&&<Text style={s.note}>{a.error}</Text>}
        {a.sync&&a.entryRevisions&&(!refinementV4||page==='storage')&&<>
          <View style={s.spread}><Text style={[s.bold,s.grow]}>Keep drafts offline</Text>
            <Switch accessibilityLabel="Keep drafts offline" value={keepOffline} onValueChange={changeOfflineDrafts}
              disabled={busy} trackColor={{true:blue}}/></View>
          <Text style={s.note}>{a.cache?'Keep one draft and your seven most recent entries on this phone. Reconnect to save a draft to Journey.':'Keep one draft while you’re offline. Reconnect to save it to Journey before closing Promises.'}</Text>
          {offlineDraft&&<Btn text="Review offline draft" light press={()=>chooseTab('offlineDraft')} disabled={busy}/>}
        </>}
        {page!=='storage'&&<>
        {!refinementV4&&<><Text accessibilityRole="header" style={s.section}>Personal settings</Text>
        <Text style={s.bold}>Your first name</Text>
        <TextInput style={[s.input,{minHeight:54}]} editable={!busy} accessibilityLabel="First name" maxLength={80} value={prefs.name}
          onChangeText={name=>setPrefs({...prefs,name})}/></>}
        {elevatedScripture&&<><Text style={s.bold}>My default Bible</Text><Btn text={(scripture.offlineLabels[scriptureEdition]||scriptureEdition)+' · Offline'} light icon="book" press={()=>go('myDefaultBible')}/></>}
        {!elevatedScripture&&(!journeyApi||hasNewAPI)&&<><Text style={s.bold}>Bible.com translation</Text>
          <Versions value={prefs.translation||'KJV'} disabled={busy} onSelect={translation=>setPrefs({...prefs,translation})}/></>}
        <Text style={s.bold}>Weekly goal</Text>
        <View style={s.days} accessibilityRole="radiogroup" accessibilityLabel="Weekly goal">{[1,2,3,4,5,6,7].map(goal=><Pressable accessibilityRole="radio"
          disabled={busy} accessibilityState={{checked:goal===prefs.goal,disabled:busy}} key={goal} onPress={()=>setPrefs({...prefs,goal})} accessibilityLabel={goal+(goal===1?' day':' days')}
          style={[s.day,(width<380||narrow)&&{flexBasis:'21%'},goal===prefs.goal&&s.selected]}><Text style={s.bold}>{goal}</Text></Pressable>)}</View>
        <View style={s.spread}><Text style={[s.bold,s.grow]}>Show feeling history on Today</Text><Switch disabled={busy} accessibilityLabel="Show feeling history on Today" value={prefs.showScore}
          onValueChange={showScore=>setPrefs({...prefs,showScore})} trackColor={{true:blue}}/></View>
        {a.sync&&hasNewAPI&&<>
          <View style={s.spread}><Text style={[s.bold,s.grow]}>Personalise feeling suggestions</Text>
            <Switch disabled={busy} accessibilityLabel="Personalise feeling suggestions" value={prefs.personalise===true}
              onValueChange={personalise=>setPrefs({...prefs,personalise})} trackColor={{true:blue}}/></View>
          <Text style={s.note}>Suggest feelings based on your recent check-ins and the words you use.</Text>
        </>}
        <Text style={s.bold}>Card background</Text>
        <View style={s.spread}>{['blue','green','purple','night'].map(scene=>
          <Pressable key={scene} accessibilityRole="button" accessibilityLabel={scene}
            disabled={busy} accessibilityState={{selected:scene===prefs.scene,disabled:busy}} onPress={()=>setPrefs({...prefs,scene})}
            style={[s.tile,{width:'22%'},scene===prefs.scene&&s.selected]}><Landscape scene={scene}/>
            {scene===prefs.scene&&<Feather name="check-circle" color="white" size={22} style={{margin:7}}/>}</Pressable>)}</View>
        <DisplaySettings display={accessDraft} change={setAccessDraft}/>
        <Btn text={a.sync?'Save settings':'Apply for this session'} disabled={busy} press={()=>write(async current=>{
          const settings=Object.fromEntries(Object.entries(prefs).filter(([key])=>key!=='country'));
          const data=journeyApi&&process.env.EXPO_PUBLIC_PROMISES_PROFILE_SYNC_V2==='true'?
            Object.fromEntries(Object.entries(settings).filter(([key,value])=>value!==profile[key])):settings;
          const next=await savePreferences(data,journeyApi);
          if(!current())return;
          setProfile({...profile,...next});changeDisplay(accessDraft);go(refinementV4?'you':'today');
        })}/>
        {!refinementV4&&<><Text accessibilityRole="header" style={s.section}>Support and privacy</Text>
        {canCare?<><Btn text={a.adFree?'Prayer partner and Ghost Mode':'Prayer partners'} light press={()=>go('partners')}/>
          <Btn text="Your data choices" light press={()=>go('notices')}/>
          <Btn text="Your requests" light press={()=>go('requests')}/>
          <Btn text="Give my life to Christ" flat press={()=>decisionV3?go('decision'):care('you')}/></>:<Notices account={a}/>}</>}
        </>}
        {(!refinementV4||page==='storage')&&<><Text accessibilityRole="header" style={s.section}>Storage and account</Text>
        <Btn text="Offline files" light icon="hard-drive" press={()=>go('models')}/>
        {journeyApi&&hasNewAPI&&<Btn text="Export Journey" icon="download" light disabled={busy}
          press={()=>Alert.alert('Export all saved days?', 'Your profile and every reflection, including older days, will be in a JSON file. Choose a safe destination.',[
            {text:'Cancel',style:'cancel'},{text:'Export',onPress:()=>write(current=>exportJournal(journeyApi,current))}
          ])}/>}
        {(!!entries.length||!!locked)&&<Btn text="Clear Journey" light press={clear} disabled={busy}/>}
        {canCare&&<Btn text="Pause my account" flat disabled={busy} press={()=>Alert.alert('Pause your account?',
          'Your entries stay saved. All prayer partnerships end. Sign in again to resume. Sharing stays off.',[
            {text:'Cancel',style:'cancel'},{text:'Pause',style:'destructive',onPress:()=>changePause(true)}
          ])}/>}
        {!!a.userId&&<DeleteAccount account={a}/>}
        {!!a.userId&&<Btn text="Sign out" flat press={()=>a.signOut()} disabled={busy}/>}</>}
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
  if(library&&deviceVisible)return <BibleReader key={a.userId} userId={a.userId} initial={library} display={display}
    bookmarked={bookmarked} bookmark={bookmark} api={a.api} offline={disconnected} preferredEdition={scriptureLocal||profile.scriptureEdition?scriptureEdition:undefined} onPreferredEditionChange={elevatedScripture?selectScriptureEdition:undefined} close={()=>{setLibrary(null);if(elevatedScripture)refreshScripture();}}/>;
  if(['reviewer','safeguarding','technical'].includes(page)){
    if(!deviceVisible)return <View style={{flex:1,backgroundColor:surface}}/>;
    if(!a.userId||!a.operations||!granted(page)||disconnected)return <SafeAreaView style={[s.grow,{backgroundColor:surface}]}>
      <View style={s.main}><Text style={s.note}>Staff access is unavailable. Reconnect and sign in again.</Text>
      {refinementV4?<Pressable accessibilityRole="button" accessibilityLabel="Back" style={s.fg} onPress={()=>go('you')}><Feather name="arrow-left" size={22} color={ink}/></Pressable>:<Btn text="Back to You" press={()=>go('you')}/>}</View>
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
  if(page==='devotional'&&!devotionalSnapshot&&!todayFeed?.slots?.some(x=>x.day===todayFeed.today&&x.card)){
    return <SafeAreaView style={{flex:1,backgroundColor:'white',padding:24,justifyContent:'center'}}>
      <Text accessibilityRole="header" style={s.note}>{todayError?'Couldn’t load Today. Check your connection.':todayFeed?'Today’s reading is not available yet.':'Loading Today…'}</Text>
      <Btn text="Refresh Today" press={()=>setTodayRetry(v=>v+1)}/>
      {refinementV4?<Pressable accessibilityRole="button" accessibilityLabel="Back" style={s.fg} onPress={()=>go(devotionalFrom.current,undefined,false,true)}><Feather name="arrow-left" size={22} color={ink}/></Pressable>:<Btn text="Close Today" flat press={()=>go(devotionalFrom.current)}/>}
    </SafeAreaView>;
  }
  if(page==='devotional'&&todayFeed)return <SafeAreaView style={{flex:1,backgroundColor:'white'}}><StatusBar style="dark"/><DevotionalReader backRef={refinementV4?devotionalBack:undefined} feed={todayFeed} snapshot={devotionalSnapshot}
    signedIn={!!a.userId} onClose={()=>go(devotionalFrom.current)} onAction={devotionalAction} onSignIn={()=>go('you')} onReadBible={reference=>go('readBible',{ref:reference})}/></SafeAreaView>;
  if((page==='profile'||page==='profileEdit')&&a.userId)return <MemberProfile key={page}
    profile={profile} account={a} entries={entries} initialEdit={page==='profileEdit'} bottomNav={bottomNav}
    onSave={v=>{setProfile(v);setPrefs(v);if(page==='profileEdit')go('profile');}}
    openTool={go} canCare={canCare} staff={hasStaff&&!disconnected} onSettings={()=>go('you')} onJourney={()=>go('journey')} onRead={()=>go('psalm')} onToday={()=>go('today')}
    onReminders={()=>go('reminders')} onPrivacy={()=>go('notices')} onClose={()=>go(page==='profileEdit'?parentPage.current.profileEdit:'today')}/>;
  if(page==='player'||page==='listen')return <WorshipPlayer discover={profile.age>=18&&!live} selected={selected} select={setSelected} backRef={playerBack}
    api={a.api} queueRef={playerQueue} moment={currentPromise?.moodIds?currentPromise:playerFrom.current==='psalm'?passage:null} readingLabel={'Read '+passage.ref.split(':')[0]}
    initialQueue={page==='listen'} exit={()=>go(playerFrom.current,null,true)} onHost={fromSong} offline={disconnected}
    onPray={()=>go('prayer')} onCard={()=>go('songCard')} onRead={()=>go('psalm')}/>;
  if(page==='songCard')return <SafeAreaView style={s.grow}><CardStudio media={{verse:passage.verse,ref:passage.ref,version:passage.version,scriptureEdition:passage.scriptureEdition}}
    scene={profile.scene} name={profile.name} backRef={studioBack} onBack={()=>go('player')}/></SafeAreaView>;
  if(page==='psalm')return <ScriptureInvitation browse={()=>go('browseBible')} bottomNav={bottomNav} api={a.api} offline={disconnected} userId={a.userId}
    onlinePreferred={elevatedScripture&&scriptureLocal?.onlinePreferred!==false} onOpenBible={elevatedScripture?reference=>go('readBible',{...passage,ref:reference||passage.ref}):undefined}
    moment={{...passage,prayer:privatePrayer||passage.prayer,song:forMoment(passage)[0].title,artist:'Promises'}} display={display} onBack={back} onListen={()=>openMusic(forMoment(passage)[0].key)}
    miniPlayer={hearing?miniPlayer:null} visible={deviceVisible}/>;
  if(page==='explore'&&process.env.EXPO_PUBLIC_PROMISES_FAITH_V3==='true'){
    const {FaithHub}=require('./FaithHub');
    return <FaithHub key={a.userId||'guest'} cohesive={refinementV4} stateRef={refinementV4?faithHubState:undefined} guardRef={refinementV4?faithGuard:undefined} onBusy={refinementV4?setFaithBusy:undefined} onBack={back} account={a} offline={disconnected} model={spiritual} preferredEdition={scriptureEdition} go={go} onCare={canCare?()=>care('explore'):null} onReadBible={p=>p?.id&&refinementV4?go('boardScripture',p.id):setLibrary('search')} onDecision={decisionV3?()=>go('decision'):undefined} onPrayerSupport={prayerBoardV3?()=>go('prayerBoard'):undefined}/>;
  }
  if(refinementV4&&page==='prayerWallpaper')return <SafeAreaView style={[s.grow,{backgroundColor:surface}]}><ScrollView contentContainerStyle={s.main}><Wallpaper back={back}/></ScrollView></SafeAreaView>;
  if(['explore','prayer','note'].includes(page))return <Explore go={next=>go(page==='prayer'&&next==='today'?prayerFrom.current:next,page==='explore'?defaultVerse:null)} onCare={canCare?()=>care('explore'):null} onPrayerSupport={prayerBoardV3?()=>go('prayerBoard'):undefined} onDecision={decisionV3?()=>go('decision'):undefined}
    initialPrayer={page==='prayer'} initialNote={page==='note'} draftRef={page==='explore'?draftRef:passageDraft}
    moment={elevatedScripture?(page==='prayer'?passage:resolveNewScripture(defaultVerse)):page==='prayer'?currentPromise:null}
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
          <Text style={[s.navTitle,s.grow,dark&&s.white]}>{refinementV4&&page==='reading'&&readingStep==='prayer'?'Prayer':sectionNames[page]}</Text>
          {refinementV4&&page==='reading'&&readingStep==='prayer'&&!busy&&<Pressable accessibilityRole="button" accessibilityLabel="Edit prayer" style={s.fg} onPress={()=>{setEdit(media.prayer);setEditing(true);}}><Feather name="edit-3" size={21} color={blue}/></Pressable>}
          {refinementV4&&page==='reading'&&!busy&&<Pressable accessibilityRole="button" accessibilityLabel={readingStep==='prayer'?'Prayer options':'Promise options'} style={s.fg} onPress={()=>setPrayerOptions(true)}><Feather name="more-horizontal" size={22} color={blue}/></Pressable>}
          {page==='reading'&&!busy&&!experienceV3&&<Pressable accessibilityLabel="Make a card" accessibilityRole="button" style={s.fg} onPress={()=>go('studio')}>
            <Feather name="image" size={20} color={blue}/>
          </Pressable>}
          {busy&&<ActivityIndicator accessibilityLabel="Working"  color={blue}/>}
        </View>}
        <ScrollView key={page} ref={scroll} onScroll={refinementV4&&page==='prayerJourney'?e=>{prayerJourneyScroll.current=e.nativeEvent.contentOffset.y;}:undefined} scrollEventThrottle={refinementV4&&page==='prayerJourney'?16:undefined} style={[s.grow,page==='reflection'&&{backgroundColor:mist}]} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={[s.main,page==='today'?s.today:page==='reading'?{paddingTop:0}:null]}>
          {content()}
          {!!saveError&&<><Text accessibilityRole="alert" style={s.warning}>{saveError}</Text>
            <Btn text="Refresh saved Journey" light press={reloadJourney} disabled={busy}/></>}
        </ScrollView>
        {refinementV4&&page==='reading'&&readingStep==='prayer'&&<View style={s.prayerFooter}><Pressable accessibilityRole="button" style={s.finishPrayer} onPress={()=>go('reflection')} disabled={busy}><Text style={[s.bold,{color:'white',textAlign:'center'}]}>Finish prayer</Text></Pressable></View>}
        {choosing&&<View style={s.bottomAction}>
          <Btn text={experienceV3?'Review my feelings':page==='check'?'Continue':'See my Promise'} disabled={!choices.length||busy}
            press={()=>experienceV3?go('check'):show(choices[0])}/>
        </View>}
        {(!!tabs[page]||page==='history')&&!(page==='you'&&a.userId)&&bottomNav}
      </KeyboardAvoidingView>}
  </SafeAreaView>;
}
const firstOpen='promises.welcome.v1';
function Start({account,returnPage,initialLinkRead}) {
  const [initialRoute]=useState(()=>{
    const pending=returnPage.current;
    return account.userId&&pending&&Date.now()-pending.at<600000?pending:{page:'today'};
  });
  const [display,setDisplay]=useState(defaultDisplay);
  useEffect(()=>{
    reconcileSpiritualSignIn(account);
    if(!account.userId||account.paused||account.expired||account.unverified){
      clearHomeWidgets();
      void reconcileReminder(null);
      return;
    }
    void reconcileReminder(account.userId);
    const stop=observeReminders(({daily,prayer})=>updateReminderWidget({enabled:!!daily,time:daily,prayerTime:prayer}));
    return stop;
  },[account.userId,account.paused,account.expired,account.unverified]);
  useEffect(()=>{
    if(!account.userId)return;
    returnPage.current=null;
    if(initialRoute.at)SecureStore.setItemAsync(firstOpen,'done').catch(()=>{});
  },[account.userId,initialRoute.at]);
  const changeDisplay=value=>{
    setDisplay(value);
    SecureStore.setItemAsync(displayKey,JSON.stringify(value)).catch(()=>Alert.alert('Your reading preferences will reset when you close Promises.'));
  };
  const [welcome,setWelcome]=useState(null);
  const [invite,setInvite]=useState('');
  const [busy,setBusy]=useState(true);
  useEffect(()=>{
    let active=true;
    function receive({url},initial=false){
      if(initial&&active&&account.receiveGoogle&&isGoogleReturn(url)){
        account.receiveGoogle(url);setWelcome(false);return true;
      }
      const code=inviteCode(url,account.production);
      if(code&&active){
        initialLinkRead.current=true;
        if(!initial||code!==initialRoute.code)setInvite(code);
        setWelcome(false);
      }
      return !!code;
    }
    const sub=Linking.addEventListener('url',receive);
    Promise.all([SecureStore.getItemAsync(firstOpen).catch(()=>null),initialLinkRead.current?null:Linking.getInitialURL().catch(()=>null),SecureStore.getItemAsync(displayKey).catch(()=>null)])
      .then(([seen,url,settings])=>{
        if(active&&settings)try{
          const value=JSON.parse(settings);
          setDisplay({large:value?.large===true,contrast:value?.contrast===true,still:value?.still===true});
        }catch{}
        if(!active)return;
        const opened=!initialLinkRead.current&&receive({url},true);
        initialLinkRead.current=true;
        if(!opened)setWelcome(previous=>previous===false?false:!initialRoute.at&&seen!=='done');
        setBusy(false);
      });
    return ()=>{active=false;sub.remove();};
  },[account.production,initialRoute.code,initialRoute.at,initialLinkRead]);
  if(busy)return refinementV4?<SplashFrame/>:<View style={s.loading}><ActivityIndicator color={blue}/></View>;
  if(!account.userId)return <Arrival onSignInShown={()=>SecureStore.setItemAsync(firstOpen,'done').catch(()=>{})} initialPage={welcome?undefined:'login'} account={account}
    destination={invite?{page:'live',code:invite,from:'today'}:undefined} returnPage={returnPage}/>;
  return <DeviceGate userId={account.userId} onSignOut={account.signOut}><MemberGate account={account}>{(home,setHome,profile)=><Screen key={account.userId} account={profile?{...account,profile}:account} home={home} setHome={setHome}
    initialRoute={initialRoute} display={display} changeDisplay={changeDisplay} invite={invite}
    clearInvite={()=>setInvite('')}/>}</MemberGate></DeviceGate>;
}
export default function App(){
  const returnPage=useRef(null);
  const initialLinkRead=useRef(false);
  const [attempt,retry]=useState(0);
  const [fonts,error]=useFonts({
    ...(sansFamily==='sans-serif'?{}:{[sansFamily]:Inter_400Regular}),
    Newsreader:Fraunces_400Regular,
  });
  return <SafeAreaProvider>
    <Accounts key={attempt}>{account=>{
      if(account.configurationError)return <View style={[s.loading,{padding:24}]}>
        <Text style={s.h}>Sign-in is unavailable</Text>
        <Text style={s.text}>Update Promises to sign in.</Text>
      </View>;
      if(!account.ready||!(fonts||error))return <Connecting retry={()=>{retry(n=>n+1);}}/>;
      return <Start account={account} returnPage={returnPage} initialLinkRead={initialLinkRead}/>;
    }}</Accounts>
  </SafeAreaProvider>;
}

function Connecting({retry}){
  const [waiting,setWaiting]=useState(false);
  useEffect(()=>{
    const timer=setTimeout(()=>setWaiting(true),25000);
    return ()=>clearTimeout(timer);
  },[]);
  if(refinementV4&&!waiting)return <SplashFrame title="Welcome to Promises." label="Connecting to Promises"/>;
  return <View style={[s.loading,{padding:24}]}>
    <Text accessibilityRole="header" style={s.h}>Welcome to Promises.</Text>
    {waiting?<><Text style={[s.text,{textAlign:'center'}]}>We’re having trouble connecting. Check your connection and try again.</Text>
      <Btn text="Try again" flat press={retry}/></>:
      <ActivityIndicator accessibilityLabel="Connecting to Promises" color={blue} style={{marginVertical:14}}/>}
  </View>;
}
const s=StyleSheet.create({
  promiseCard:{backgroundColor:'#4141DA',borderRadius:24,padding:18,gap:14},
  promiseMeta:{color:'#F1F1FF',fontFamily:sansFamily,fontSize:13,lineHeight:19},
  promiseQuote:{color:'white',fontFamily:'Newsreader',fontSize:21,lineHeight:30},
  promiseFeeling:{backgroundColor:'#EEF0FF',borderRadius:22,padding:20,minHeight:112,alignItems:'center',justifyContent:'center',gap:10},
  prayerBody:{flexGrow:1,justifyContent:'center',paddingVertical:12,gap:16},
  prayerText:{fontFamily:'Newsreader',fontSize:23,lineHeight:33,color:ink,textAlign:'center'},
  amen:{fontFamily:'Newsreader',fontSize:23,lineHeight:32,color:'#386A5D',textAlign:'center'},
  prayerSecondary:{flexDirection:'row',flexWrap:'wrap',gap:10},
  prayerSmall:{flexGrow:1,flexBasis:110,minHeight:48,borderWidth:1,borderColor:'#E2E4EE',borderRadius:13,flexDirection:'row',alignItems:'center',justifyContent:'center',padding:10,gap:8},
  smallBlue:{color:blue,fontFamily:sansFamily,fontSize:14,flexShrink:1},
  prayerFooter:{backgroundColor:surface,paddingHorizontal:20,paddingBottom:10,maxWidth:600,width:'100%',alignSelf:'center'},
  finishPrayer:{backgroundColor:ink,padding:15,borderRadius:16,minHeight:53,justifyContent:'center',alignItems:'center',marginTop:6},
  prayerInput:{minHeight:180,fontSize:18,lineHeight:28,backgroundColor:'white',borderColor:'#E2E4EE'},
  optionRow:{minHeight:48,paddingVertical:10,flexDirection:'row',alignItems:'center',gap:12,borderBottomColor:'#E2E4EE',borderBottomWidth:1},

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
