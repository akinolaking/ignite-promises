import {Artwork,artworkEnabled} from './artworkAssets';
import React,{useEffect,useRef,useState} from 'react';
import {Alert,AppState,Modal,Pressable,ScrollView,Share,StyleSheet,Switch,Text,TextInput,View} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import {randomUUID} from 'expo-crypto';
import {sansFamily} from './typography';
import {passage,defaultEdition,validEdition} from '../modules/scripture/index.mjs';
import {localDay,validDay} from './historyCalendar.mjs';
export const decisionV3=process.env.EXPO_PUBLIC_PROMISES_DECISION_V3==='true';
const blue='#4148E8',ink='#11162B';
const keyFor=user=>'promises.faith-decision.v1.'+(user||'device-guest');
const opts={keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY};
export async function eraseDecision(store,user){await store.deleteItemAsync(keyFor(user),opts);await store.deleteItemAsync('promises.board.draft.v1.'+user,opts);await store.deleteItemAsync('promises.board.reply.v1.'+user,opts);await store.deleteItemAsync('promises.ministry.resume.'+user,opts);}
const Note=({children})=><Text style={s.note}>{children}</Text>;
const Title=({children})=><Text accessibilityRole="header" style={s.title}>{children}</Text>;
function Button({label,onPress,quiet=false,disabled=false}){return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={[s.button,quiet&&s.secondary,disabled&&{opacity:.5}]}><Text style={[s.buttonText,quiet&&{color:blue}]}>{label}</Text></Pressable>;}
function Reading({edition,book,chapter,start,end}){const selected=passage(edition,{book,chapter,start,end});const ref=selected||passage('WEB',{book,chapter,start,end});return ref?<View style={s.panel}><Text style={s.label}>{ref.reference} · {ref.edition}</Text><Text selectable style={s.body}>{ref.text}</Text></View>:<Note>This passage is unavailable in the installed edition.</Note>;}
const encouragement=[['JHN',10,27,29],['ROM',8,38,39],['1JN',5,11,13],['JHN',13,34,35],['MAT',28,19,20]];
export function FaithDecision({account,offline,go,edition=defaultEdition,model,age,onClose,backRef,guardRef,onBusy,cohesive=false}){
 const uid=account.userId,credential=!!uid&&!account.paused&&!account.expired;
 const [entry,setEntry]=useState(null),[loaded,setLoaded]=useState(false),[step,setStep]=useState('choice'),[deep,setDeep]=useState(false);
 const [date,setDate]=useState(localDay()),[dateEnabled,setDateEnabled]=useState(true),[own,setOwn]=useState(''),[prayer,setPrayer]=useState('none');
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[remote,setRemote]=useState(null),[backup,setBackup]=useState(false);
 const [shareDate,setShareDate]=useState(false),[sharing,setSharing]=useState(false),[message,setMessage]=useState(''),[window,setWindow]=useState('Any'),[confirmed,setConfirmed]=useState(false),[followup,setFollowup]=useState(false);
 const requestID=useRef(randomUUID()),active=useRef(true),current=useRef(false),dateOrigin=useRef('first'),dateBaseline=useRef(null),localPending=useRef(false);
 const key=keyFor(uid),version=validEdition(edition)?edition:defaultEdition;
 useEffect(()=>{active.current=true;let live=true;setLoaded(false);setEntry(null);
  SecureStore.getItemAsync(key,opts).then(raw=>{if(live){const value=raw?JSON.parse(raw):null;setEntry(value?.recorded===true?value:null);setLoaded(true);}}).catch(()=>{if(live){setError('Could not read your private milestone.');setLoaded(true);}});
  return()=>{live=false;active.current=false;};},[key]);
 async function loadRemote(){if(!credential||offline)return;try{const result=await account.api('/api/prayerBoard','POST',{action:'decisionLoad'});if(active.current){setRemote(result);setBackup(result?.milestone?.recorded===true);}}catch{if(active.current)setError('Could not check private backup or follow-up.');}}
 useEffect(()=>{if(credential&&!offline)void loadRemote();},[uid,offline,credential]);
 useEffect(()=>{const sub=AppState.addEventListener('change',state=>{if(state!=='active'){setConfirmed(false);setSharing(false);setShareDate(false);}});return()=>sub.remove();},[]);
 function localBack(){
  if(busy||current.current||localPending.current)return true;
  if(deep){setDeep(false);return true;}
  if(sharing){setSharing(false);setShareDate(false);return true;}
  if(followup){
   const leave=()=>{setFollowup(false);setMessage('');setConfirmed(false);};
   if(message.trim())Alert.alert('Discard this message?','Your earlier decision stays unchanged.',[{text:'Keep editing',style:'cancel'},{text:'Discard',style:'destructive',onPress:leave}]);
   else leave();
   return true;
  }
  if(step==='first'){
   const leave=()=>{setOwn('');setPrayer('none');setStep('choice');};
   if(own.trim())Alert.alert('Discard these words?','Nothing has been recorded or shared.',[{text:'Keep writing',style:'cancel'},{text:'Discard',style:'destructive',onPress:leave}]);else leave();
   return true;
  }
  if(step==='date'){
   const leave=()=>{if(dateBaseline.current){setDate(dateBaseline.current.date);setDateEnabled(dateBaseline.current.enabled);}setStep(cohesive?dateOrigin.current:entry?'saved':'choice');};
   if(cohesive&&dateBaseline.current&&(date!==dateBaseline.current.date||dateEnabled!==dateBaseline.current.enabled))Alert.alert('Discard date changes?','Your earlier decision date will stay unchanged.',[{text:'Keep editing',style:'cancel'},{text:'Discard changes',style:'destructive',onPress:leave}]);else leave();
   return true;
  }
  if(step==='saved'){setStep('choice');return true;}
  return false;
 }
 useEffect(()=>{if(!backRef)return;backRef.current=localBack;return()=>{if(backRef.current===localBack)backRef.current=null;};});
 useEffect(()=>{onBusy?.(busy);return()=>onBusy?.(false);},[busy,onBusy]);
 useEffect(()=>{if(!guardRef)return;const value={busy:busy||current.current||localPending.current,dirty:followup&&!!message.trim()||step==='first'&&!!own.trim()||step==='date'&&!!dateBaseline.current&&(date!==dateBaseline.current.date||dateEnabled!==dateBaseline.current.enabled)};guardRef.current=value;return()=>{if(guardRef.current===value)guardRef.current=null;};});
 function openDate(origin,nextDate=date,enabled=dateEnabled){dateOrigin.current=origin;dateBaseline.current={date:nextDate,enabled};setDate(nextDate);setDateEnabled(enabled);setStep('date');}
 async function localSave(value){if(localPending.current)return false;localPending.current=true;setBusy(true);try{await SecureStore.setItemAsync(key,JSON.stringify(value),opts);if(active.current){setEntry(value);setOwn('');setNotice('Milestone saved privately on this phone.');setStep('saved');}return true;}catch{if(active.current)setError('Could not save on this phone.');return false;}finally{localPending.current=false;if(active.current)setBusy(false);}}
 function saveDate(){
  if(dateEnabled&&(!validDay(date)||date>localDay())){setError('Choose today or an actual past date.');return;}
  void localSave({recorded:true,date:dateEnabled?date:null});
 }
 async function run(body,after){if(!credential||offline||!active.current||current.current||AppState.currentState==='background')return;current.current=true;setBusy(true);setError('');
  try{const result=await account.api('/api/prayerBoard','POST',body);if(!result?.saved)throw Error();if(active.current){await loadRemote();await after?.(result);}}
  catch{if(active.current)setError('Could not confirm this change. Reconnect and try again.');}finally{current.current=false;if(active.current)setBusy(false);}}
 function deleteMilestone(){Alert.alert('Delete your private milestone?','This does not change your faith or any private prayer notes.',[{text:'Keep',style:'cancel'},{text:'Delete',style:'destructive',onPress:async()=>{
  try{if(backup){if(offline){setError('Reconnect to remove the optional account backup first.');return;}let removed=false;await run({action:'decisionDelete'},()=>{removed=true;});if(!removed)return;}
   await SecureStore.deleteItemAsync(key,opts);setEntry(null);setStep('choice');setNotice('Private milestone removed.');}catch{setError('Could not remove milestone.');}
 }}]);}
 const shareText='I’ve decided to follow Jesus.'+(shareDate&&entry?.date?' '+entry.date+'.':'')+' John 1:35–42';
 const rhythms=model?.data?.plans?.some(x=>x.remind&&!x.paused);
 return <View style={s.stack}>
  <Title>{cohesive&&followup?'Request a minister':step==='choice'?'Faith in Christ':step==='first'?'Follow Jesus':step==='date'?'Your private milestone':'My decision'}</Title>
  {!!error&&<Text style={s.problem} accessibilityRole="alert">{error}</Text>}{!!notice&&<Text style={s.success} accessibilityLiveRegion="polite">{notice}</Text>}
  {!(cohesive&&followup)&&(!loaded?<Note>Opening your private record…</Note>:step==='choice'?<>
   {artworkEnabled&&!entry&&!error&&<Artwork id="commit-to-christ" style={{width:132,height:132,borderRadius:20,alignSelf:'center'}}/>}
   {entry?<><Note>You have recorded your decision privately{entry.date?' · '+entry.date:''}.</Note><Button label="View or edit my milestone" quiet onPress={()=>setStep('saved')}/></>:<Button label="I want to give my life to Christ" onPress={()=>setStep('first')}/>}
   <Button label="I’ve already given my life to Christ" quiet onPress={()=>setDeep(true)}/>
   {remote?.milestone&&!entry&&<Button label="Restore my optional private backup" quiet onPress={()=>localSave(remote.milestone)}/>}
  </>:step==='first'?<>
   <Note>Following Jesus is an invitation to trust him, receive his grace and grow in a life of faith. Read how his first disciples came to him.</Note>
   <Reading edition={version} book="JHN" chapter={1} start={35} end={42}/>
   <Button label="Prayer of surrender" quiet onPress={()=>setPrayer(prayer==='guided'?'none':'guided')}/>
   {prayer==='guided'&&<Text selectable style={s.body}>Lord Jesus, I turn to you. Help me trust your grace, follow you and grow in love. Amen.</Text>}
   <Button label="Pray in my own words" quiet onPress={()=>setPrayer(prayer==='own'?'none':'own')}/>
   {prayer==='own'&&<TextInput accessibilityLabel="Your own prayer" value={own} onChangeText={setOwn} multiline maxLength={600} style={[s.input,{minHeight:100}]}/>}
   <Button label="I’ve decided to follow Jesus" onPress={()=>{if(!cohesive)setOwn('');openDate('first');}}/>
   <Button label="Not now" quiet onPress={()=>{setOwn('');setStep('choice');}}/>
  </>:step==='date'?<>
   <Note>Record the date privately if you wish. You can choose an earlier date or leave it blank.</Note>
   <View style={s.row}><Text style={[s.label,{flex:1}]}>Record the date</Text><Switch accessibilityLabel="Record the date" value={dateEnabled} onValueChange={setDateEnabled}/></View>
   {dateEnabled&&<TextInput accessibilityLabel="Decision date YYYY-MM-DD" value={date} onChangeText={setDate} maxLength={10} style={s.input}/>}
   <Button label="Save my private milestone" disabled={busy} onPress={saveDate}/>{!cohesive&&<Button label="Back" quiet onPress={()=>setStep(entry?'saved':'choice')}/>}
  </>:entry&&<>
   <View style={s.panel}><Text style={s.label}>My decision to follow Jesus</Text><Note>{entry.date||'Date not recorded'} · Private on this phone</Note></View>
   <Button label="Edit decision date" quiet onPress={()=>openDate('saved',entry.date||localDay(),!!entry.date)}/>
   {credential&&<><Note>Backup is optional. Your milestone is never part of your public profile.</Note><Button label={backup?'Update private account backup':'Back up privately to my account'} quiet disabled={offline||busy} onPress={()=>Alert.alert('Back up privately?','Only your recorded decision and optional date will be saved to your account.',[{text:'Cancel'},{text:'Back up',onPress:()=>run({action:'decisionSave',date:entry.date,confirmed:true},()=>setNotice('Private account backup saved.'))}])}/>
   {backup&&<Button label="Remove account backup" quiet disabled={offline||busy} onPress={()=>run({action:'decisionDelete'},()=>setNotice('Account backup removed.'))}/>}</>}
   <Button label="Share with a friend" quiet onPress={()=>setSharing(!sharing)}/>
   {sharing&&<><View style={s.row}><Text style={[s.label,{flex:1}]}>Include my date</Text><Switch accessibilityLabel="Include my date" value={shareDate} onValueChange={setShareDate}/></View><Text style={s.body}>{shareText}</Text><Button label="Share this preview" onPress={()=>Share.share({message:shareText}).catch(()=>setError('Could not open sharing.'))}/></>}
   <Button label="Delete private milestone" quiet onPress={deleteMilestone}/>
   <Button label="Deepen my commitment" onPress={()=>setDeep(true)}/>
   <Button label="Explore Faith" quiet onPress={()=>go('explore')}/><Button label="Read Scripture" quiet onPress={()=>go('psalm')}/>
  </>)}
  {(!cohesive||['choice','saved'].includes(step)&&!followup)&&<Button label="Request prayer support" quiet onPress={()=>go('prayerBoard')}/>}
  {(!cohesive||['choice','saved'].includes(step))&&(credential&&Number(age)>=18?<>{(!cohesive||!followup)&&<Button label="Request a minister to follow up" quiet onPress={()=>setFollowup(!followup)}/>}
   {followup&&<><Note>In-app messages only. A verified minister will be assigned when available. Phone callbacks are not offered here.</Note><TextInput accessibilityLabel="Message for minister" value={message} onChangeText={v=>{setMessage(v);setConfirmed(false);}} multiline maxLength={800} style={[s.input,{minHeight:100}]}/>
    <Text style={s.label}>Preferred reply window</Text><View style={s.wrap}>{['Any','Morning','Afternoon','Evening'].map(x=><Pressable key={x} accessibilityRole="radio" accessibilityState={{checked:window===x}} style={[s.chip,window===x&&s.selected]} onPress={()=>{setWindow(x);setConfirmed(false);}}><Text>{x}</Text></Pressable>)}</View>
    <View style={s.row}><Text style={[s.label,{flex:1}]}>Share this message and time window with a verified minister</Text><Switch accessibilityLabel="Consent to minister follow-up" value={confirmed} onValueChange={setConfirmed}/></View>
    <Button label="Submit follow-up request" disabled={busy||offline||!confirmed||!message.trim()} onPress={()=>run({action:'salvationFollowup',id:requestID.current,message,window,confirmed:true},()=>{setNotice('Your request is in the minister assignment queue.');setFollowup(false);setMessage('');setConfirmed(false);requestID.current=randomUUID();})}/>
   </>}
   {(!cohesive||!followup)&&remote?.followups?.map(r=><View key={r.id} style={s.panel}><Text style={s.label}>{r.status==='pending'?'Waiting for a minister':r.status==='assigned'?'Assigned · '+(r.caseStatus||'open'):'Withdrawn'}</Text>{r.status==='assigned'&&<Button label="Open your requests" quiet onPress={()=>go('requests')}/>}
    {r.status!=='withdrawn'&&<Button label="Withdraw follow-up" quiet disabled={busy||offline} onPress={()=>run({action:'withdrawFollowup',id:r.id},()=>setNotice('Follow-up withdrawn.'))}/>}</View>)}
  </>:<Note>{credential?'You can decide privately at any age permitted by the app. For direct pastoral support, talk to a trusted adult.':'You can record your decision without an account. Sign in later if you choose private backup or minister follow-up.'}</Note>)}
  {!cohesive&&<Button label="Close" quiet onPress={onClose}/>}
  {deep&&<Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={()=>setDeep(false)} transparent>
   <View style={s.overlay}><ScrollView style={s.sheet} contentContainerStyle={s.stack}>
    <Title>Deepen your commitment to Christ</Title>{artworkEnabled&&<Artwork id="deepen-commitment" style={{width:104,height:104,borderRadius:18,alignSelf:'center'}}/>}<Note>Continue growing in faith, love and service. Let these passages encourage you; your earlier decision remains yours.</Note>
    {encouragement.map(([book,chapter,start,end])=><Reading key={book+chapter} edition={version} book={book} chapter={chapter} start={start} end={end}/>)}
    {!entry&&<Button label="Record my earlier decision (optional)" quiet onPress={()=>{setDeep(false);openDate('choice',date,false);}}/>}
    {entry&&<Note>Your private decision date has not changed.</Note>}
    <Button label="Explore Faith" onPress={()=>{setDeep(false);go('explore');}}/><Button label={rhythms?'Manage Spiritual Rhythms':'Set up Spiritual Rhythms'} quiet onPress={()=>{setDeep(false);go('rhythms');}}/>
    <Button label="Request prayer" quiet onPress={()=>{setDeep(false);go('prayerBoard');}}/>
    <Button label="Share encouragement" quiet onPress={()=>Alert.alert('Share this encouragement?','Read John 10:27–29 for encouragement in following Jesus.',[{text:'Cancel'},{text:'Share',onPress:()=>Share.share({message:'Read John 10:27–29 for encouragement in following Jesus.'})}])}/>
    <Button label="Close" quiet onPress={()=>setDeep(false)}/>
   </ScrollView></View>
  </Modal>}
 </View>;
}
const s=StyleSheet.create({stack:{gap:14,paddingBottom:18},title:{fontSize:23,fontFamily:sansFamily,color:ink},label:{fontSize:15,fontFamily:sansFamily,color:ink},note:{fontSize:14,lineHeight:22,color:'#60677D'},body:{fontSize:16,lineHeight:25,color:ink},button:{backgroundColor:blue,borderRadius:14,minHeight:48,padding:13,alignItems:'center',justifyContent:'center'},secondary:{backgroundColor:'#EFF1FA'},buttonText:{fontSize:15,fontFamily:sansFamily,color:'white',textAlign:'center'},panel:{backgroundColor:'#F3F5FC',padding:14,borderRadius:14,gap:8},input:{borderWidth:1,borderColor:'#D8DCE8',borderRadius:12,padding:12,fontSize:16,color:ink},row:{flexDirection:'row',alignItems:'center',gap:12},wrap:{flexDirection:'row',flexWrap:'wrap',gap:8},chip:{padding:10,borderRadius:12,borderWidth:1,borderColor:'#D8DCE8'},selected:{backgroundColor:'#DFE5FF',borderColor:blue},problem:{color:'#9C2634'},success:{color:'#176C4C'},overlay:{flex:1,justifyContent:'flex-end',backgroundColor:'#0006'},sheet:{maxHeight:'88%',backgroundColor:'white',borderTopLeftRadius:24,borderTopRightRadius:24,padding:20}});
