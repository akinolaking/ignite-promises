import {Artwork,artworkEnabled} from './artworkAssets';
import React,{useEffect,useRef,useState} from 'react';
import {Alert,AppState,Pressable,Share,StyleSheet,Switch,Text,TextInput,View} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import {randomUUID} from 'expo-crypto';
import {Glyph} from './Glyph';
import {sansFamily} from './typography';
import {GatheringPassagePicker} from './GatheringPassagePicker';
import {gatheringPassage} from '../modules/scripture/gathering.mjs';
import {addPrayer,changePrayer,recordPractice} from './spiritualRhythms.mjs';
import {localDay} from './historyCalendar.mjs';
export const prayerBoardV3=process.env.EXPO_PUBLIC_PROMISES_PRAYER_BOARD_V3==='true';
const categories=['general','health','family','faith','work','gratitude'];
const statusLabels={pending:'Pending review',correction:'Correction requested',approved:'Receiving prayer',withdrawn:'Withdrawn',closed:'Closed',expired:'Expired'};
const blue='#4148E8',ink='#11162B';
const Note=({children})=><Text style={s.note}>{children}</Text>;
function Row({label,detail,icon='ChevronRight',onPress,disabled=false}){
 return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} accessibilityState={{disabled}} onPress={onPress} style={s.listRow}>
  <View style={{flex:1,gap:3}}><Text style={s.label}>{label}</Text>{!!detail&&<Text style={s.note}>{detail}</Text>}</View><Glyph name={icon} color={blue} size={20}/>
 </Pressable>;
}
const Title=({children})=><Text accessibilityRole="header" style={s.title}>{children}</Text>;
function Button({label,onPress,disabled=false,quiet=false}){return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={[s.button,quiet&&s.secondary,disabled&&{opacity:.45}]}><Text style={[s.buttonText,quiet&&{color:blue}]}>{label}</Text></Pressable>;}
function Field({label,value,onChangeText,maxLength=800,multiline=true}){return <><Text style={s.label}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={onChangeText} maxLength={maxLength} multiline={multiline} style={[s.input,multiline&&{minHeight:90}]} textAlignVertical={multiline?'top':'center'}/></>;}
function Toggle({label,value,onChange}){return <View style={s.row}><Text style={[s.label,{flex:1}]}>{label}</Text><Switch accessibilityLabel={label} value={value} onValueChange={onChange}/></View>;}
function Scripture({id,open}){const verse=gatheringPassage(id);const [expanded,setExpanded]=useState(false);
 return <View style={s.panel}><Pressable accessibilityRole="button" accessibilityLabel={'Read '+(verse?.ref||id)} onPress={()=>setExpanded(!expanded)}><Text style={s.link}>{verse?.ref||id} · {verse?.edition||'Edition unavailable'}</Text></Pressable>
 {expanded&&<>{verse?<><Text selectable style={s.body}>{verse.verse}</Text>{open&&<Button label="Open Bible reader" quiet onPress={()=>open(id)}/>}</>:<Note>Reference saved; this edition is not available on this device.</Note>}</>}</View>;
}
const validBoard=x=>x&&Array.isArray(x.requests)&&typeof x.canRespond==='boolean';
const validList=x=>x&&Array.isArray(x.board)&&Array.isArray(x.replies);
export function PrayerBoard({account,offline,model,go,thread,openScripture,onPrivateCare,backRef,guardRef,onBusy,navigationRef,cohesive=false}){
 const uid=account.userId,allowed=!!uid&&!account.paused&&!account.expired;
 const restored=cohesive&&navigationRef?.current&&navigationRef.current.owner===uid?navigationRef.current:{};
 const [home,setHome]=useState(null),[list,setList]=useState(null),[mode,setMode]=useState(restored.mode||'home'),[selected,setSelected]=useState(thread||restored.selected||null);
 const [intention,setIntention]=useState(''),[category,setCategory]=useState('general'),[notify,setNotify]=useState(false),[confirmed,setConfirmed]=useState(false);
 const [replyDraft,setReplyDraft]=useState(null);
 const [prayer,setPrayer]=useState(''),[refs,setRefs]=useState([]),[picked,setPicked]=useState(null),[replyID,setReplyID]=useState(null);
 const [conduct,setConduct]=useState(false),[safeguarding,setSafeguarding]=useState(false),[draftReady,setDraftReady]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[receipt,setReceipt]=useState(''),[date,setDate]=useState(localDay()),[testimony,setTestimony]=useState(''),[close,setClose]=useState(false);
 const [filter,setFilter]=useState(restored.filter||'all'),[limit,setLimit]=useState(restored.limit||12),[boardLimit,setBoardLimit]=useState(restored.boardLimit||12),[boardTab,setBoardTab]=useState(restored.boardTab||'board');
 const [correctionText,setCorrectionText]=useState(''),[hidden,setHidden]=useState(AppState.currentState==='background');
 const composeOrigin=useRef('home'),loadedSelected=useRef(null),consumedThread=useRef(restored.selected===thread?thread:null),consentEpoch=useRef(0),localSaving=useRef(false);
 const [responseID,setResponseID]=useState(null),[note,setNote]=useState(''),[linkID,setLinkID]=useState(null);
 const draftID=useRef(randomUUID()),active=useRef(true),locked=useRef(false),generation=useRef(0),controller=useRef(null);
 const key=uid?'promises.board.draft.v1.'+uid:null,replyKey=uid?'promises.board.reply.v1.'+uid:null;
 const saved=home?.requests.find(x=>x.id===selected);
 const target=list?.board.find(x=>x.id===selected);
 const response=saved?.replies.find(x=>x.id===responseID);
 const editing=list?.replies.find(x=>x.id===replyID);
 const ready=allowed&&!offline&&!hidden&&!busy;
 useEffect(()=>{active.current=true;return()=>{active.current=false;consentEpoch.current++;generation.current++;controller.current?.abort();};},[uid]);
 useEffect(()=>{
  setDraftReady(false);if(!key)return;
  let current=true;SecureStore.getItemAsync(key).then(raw=>{if(!current)return;if(raw){const d=JSON.parse(raw);if(typeof d.id==='string'&&typeof d.intention==='string'&&categories.includes(d.category)){
   draftID.current=d.id;setIntention(d.intention);setCategory(d.category);setNotify(d.notify===true);
  }}setDraftReady(true);}).catch(()=>{if(current){setError('Could not load your private draft.');setDraftReady(true);}});
  SecureStore.getItemAsync(replyKey).then(raw=>{if(current&&raw){const value=JSON.parse(raw);if(typeof value.request==='string'&&typeof value.prayer==='string'&&Array.isArray(value.refs))setReplyDraft(value);}}).catch(()=>{});
  return()=>{current=false;};
 },[key]);
 useEffect(()=>{if(key&&draftReady&&mode==='compose')SecureStore.setItemAsync(key,JSON.stringify({id:draftID.current,intention,category,notify})).catch(()=>setError('Could not save your draft on this device.'));},[key,draftReady,mode,intention,category,notify]);
 useEffect(()=>{if(replyKey&&mode==='reply'&&selected)SecureStore.setItemAsync(replyKey,JSON.stringify({request:selected,replyID,prayer,refs})).catch(()=>setError('Could not save your prayer draft.'));},[replyKey,mode,selected,replyID,prayer,refs]);
 async function refresh(){if(!allowed||offline)return false;const rev=++generation.current;controller.current?.abort();const ctrl=controller.current=new AbortController();
  try{const value=await account.api('/api/prayerBoard','GET',undefined,ctrl.signal);if(!validBoard(value))throw Error();if(active.current&&rev===generation.current){setHome(value);if(!value.canRespond)setList(null);setError('');return true;}}catch{if(active.current&&rev===generation.current&&!ctrl.signal.aborted){setHome(null);setList(null);setError('Could not check prayer support. Try again when connected.');}}return false;
 }
 useEffect(()=>{if(!offline&&allowed)void refresh();else{setHome(null);setList(null);}const sub=AppState.addEventListener('change',state=>{setHidden(state!=='active');if(state==='active'&&!offline)void refresh();else{consentEpoch.current++;setConfirmed(false);generation.current++;controller.current?.abort();setHome(null);setList(null);}});
 return()=>sub.remove();},[uid,offline,allowed]);
 useEffect(()=>{if(!thread){consumedThread.current=null;return;}const item=home?.requests.find(r=>r.id===thread);if(item&&consumedThread.current!==thread){consumedThread.current=thread;openRequest(item);}},[thread,home]);
 async function command(body,after){
  if(!ready||!active.current||locked.current||AppState.currentState==='background')return false;
  locked.current=true;setBusy(true);setReceipt('');setError('');
  try{const value=await account.api('/api/prayerBoard','POST',body);
   if(!active.current)return false;
   if(body.action==='board'){if(!validList(value))throw Error();setList(value);setMode('board');}
   else{if(value?.saved!==true)throw Error();await refresh();if(!active.current)return false;if(after)await after(value);}
   return true;
  }catch{if(active.current)setError('Could not confirm this action. Check your connection and try again.');return false;}
  finally{locked.current=false;if(active.current)setBusy(false);}
 }
 function newRequest(){composeOrigin.current=mode;consentEpoch.current++;setConfirmed(false);setReceipt('');setMode('compose');}
 function openRequest(item){loadedSelected.current=item.id;setSelected(item.id);setResponseID(null);setDate(item.answered||localDay());setTestimony(item.testimony||'');setClose(false);setCorrectionText(item.intention);setReceipt('');setMode('detail');}
 const submit=()=>command({action:'submit',id:draftID.current,intention,category,confirmed:true,notify},async result=>{
  if(key)await SecureStore.deleteItemAsync(key).catch(()=>{});
  draftID.current=randomUUID();setIntention('');setConfirmed(false);setReceipt('Request submitted for review.');setSelected(result.id);setMode('detail');
 });
 function openReply(item){consentEpoch.current++;setSelected(item.id);setPrayer(replyDraft?.request===item.id?replyDraft.prayer:'');setRefs(replyDraft?.request===item.id?replyDraft.refs.filter(x=>!!gatheringPassage(x)).slice(0,5):[]);setPicked(null);setReplyID(replyDraft?.request===item.id?replyDraft.replyID:null);setConfirmed(false);setMode('reply');}
 function editReply(item){consentEpoch.current++;setSelected(item.request);setPrayer(item.prayer);setRefs(item.refs);setPicked(null);setReplyID(item.id);setConfirmed(false);setMode('reply');}
 function submitReply(){const id=replyID||randomUUID();if(!replyID)setReplyID(id);return command({action:editing?'reviseReply':'reply',id:editing?id:selected,...(!editing?{replyId:id}:{}),prayer,refs,confirmed:true},async()=>{if(replyKey)await SecureStore.deleteItemAsync(replyKey).catch(()=>{});setReplyDraft(null);setReceipt('Prayer submitted for review.');setMode(cohesive?'board':'home');if(cohesive)setList(null);setPrayer('');setRefs([]);setReplyID(null);});}
 async function finish(item){
  await command({action:'finish',id:item.id},async()=>{if(model?.change&&!await model.change(prev=>recordPractice(prev,'Prayer',localDay())))setError('Prayer finished; local practice could not be recorded.');setResponseID(item.id);setNote('');setLinkID(null);setMode('save');setReceipt('Prayer finished.');});
 }
 async function saveLink(){
  if(!response||!model?.data||!model.change||!ready||locked.current||localSaving.current)return;
  localSaving.current=true;
  const stable='board-'+response.id,id=response.linkedId||linkID||stable;
  const details=[note.trim(),...response.refs.map(ref=>{const v=gatheringPassage(ref);return v?v.ref+' ('+v.edition+')':ref;})].filter(Boolean).join('\n').slice(0,400);
  const title='Prayer received · '+saved.category;
  setBusy(true);
  let stored=false;try{stored=await model.change(prev=>{
   const found=prev.prayers.find(x=>x.id===id);
   if(!found)return addPrayer(prev,id,title,details,localDay());
   if(!details||found.body===details||found.updates.some(u=>u.text===details))return prev;
   return changePrayer(prev,id,{update:details},localDay());
  });}catch{}finally{setBusy(false);localSaving.current=false;}
  if(!stored){setError('Your prayer note could not be saved. Try again.');return;}
  // The local ID is deterministic on retries. Existing-note links are private;
  // responders never see their IDs, contents or answered status.
  if(!await command({action:'link',id:response.id,linkId:id},()=>{setReceipt('Saved to Prayer journey.');setMode('detail');}))setReceipt('Note saved on this phone. Reconnect to confirm its prayer link.');
 }
 async function answer(undo=false){
  await command(undo?{action:'undo',id:saved.id}:{action:'answered',id:saved.id,date,testimony,close},async()=>{
   const links=[...new Set(saved.replies.map(r=>r.linkedId).filter(Boolean))];
   const localOk=!model?.change||!links.length||await model.change(prev=>links.reduce((state,id)=>state.prayers.some(p=>p.id===id)?changePrayer(state,id,undo?{answered:false}:{answered:true,testimony},undo?localDay():date):state,prev));
   setReceipt(undo?'Answered status removed.':'Answered status saved.');if(!localOk)setError('The request was updated, but its linked private notes could not be updated on this phone.');setMode('detail');
  });
 }
 useEffect(()=>{if(!cohesive||!navigationRef)return;
  const stableMode=['detail','save','answered','correction'].includes(mode)?'detail':mode==='compose'?composeOrigin.current:mode==='reply'?'board':mode;
  navigationRef.current={owner:uid,mode:stableMode,selected,filter,limit,boardLimit,boardTab};
 },[cohesive,navigationRef,uid,mode,selected,filter,limit,boardLimit,boardTab]);
 useEffect(()=>{if(mode==='detail'&&saved&&loadedSelected.current!==saved.id){loadedSelected.current=saved.id;setDate(saved.answered||localDay());setTestimony(saved.testimony||'');setCorrectionText(saved.intention);setClose(false);}},[mode,saved?.id]);
 function localBack(){
  if(busy||locked.current||localSaving.current)return true;
  if(mode==='home')return false;
  consentEpoch.current++;setConfirmed(false);setReceipt('');setError('');
  if(mode==='detail'){setSelected(null);setMode(cohesive?'requests':'home');}
  else if(['save','answered','correction'].includes(mode)){
   if(mode==='save'&&note.trim()||mode==='answered'&&(testimony.trim()||date!==(saved?.answered||localDay())||close)||mode==='correction'&&correctionText!==saved?.intention){
    Alert.alert('Discard these edits?','Your saved prayer and request stay unchanged.',[{text:'Keep editing',style:'cancel'},{text:'Discard edits',style:'destructive',onPress:()=>{setNote('');setDate(saved?.answered||localDay());setTestimony(saved?.testimony||'');setCorrectionText(saved?.intention||'');setClose(false);setMode('detail');}}]);return true;
   }
   setMode('detail');
  }
  else if(mode==='reply'){setReplyDraft({request:selected,replyID,prayer,refs});setMode('board');if(!list&&ready&&home?.canRespond)void command({action:'board'});}
  else if(mode==='compose'){setMode(cohesive?composeOrigin.current:'home');}
  else{setSelected(null);setMode('home');}
  return true;
 }
 useEffect(()=>{if(!backRef)return;backRef.current=localBack;return()=>{if(backRef.current===localBack)backRef.current=null;};});
 useEffect(()=>{onBusy?.(busy);return()=>onBusy?.(false);},[busy,onBusy]);
 useEffect(()=>{if(!guardRef)return;const value={busy:busy||locked.current||localSaving.current,dirty:mode==='compose'&&!!intention.trim()||mode==='reply'&&(!!prayer.trim()||!!refs.length)||mode==='save'&&!!note.trim()||mode==='correction'&&correctionText!==saved?.intention||mode==='answered'&&(!!testimony.trim()||date!==(saved?.answered||localDay())||close)};guardRef.current=value;return()=>{if(guardRef.current===value)guardRef.current=null;};});
 function confirmSend(){
  const stamp=consentEpoch.current;
  Alert.alert('Send anonymously?',intention,[{text:'Keep draft',style:'cancel'},{text:'Send',onPress:()=>{if(active.current&&stamp===consentEpoch.current&&AppState.currentState==='active')void submit();}}]);
 }
 function resubmit(){
  const stamp=consentEpoch.current,corrected=correctionText.trim();
  Alert.alert('Resubmit anonymously?',corrected,[{text:'Cancel',style:'cancel'},{text:'Resubmit',onPress:()=>{if(active.current&&stamp===consentEpoch.current&&AppState.currentState==='active')void command({action:'revise',id:saved.id,intention:corrected,confirmed:true},()=>setMode('detail'));}}]);
 }
 const visibleRequests=(home?.requests||[]).filter(r=>filter==='all'||(filter==='answered'?!!r.answered:!r.answered&&['pending','correction','approved'].includes(r.status)));
 if(hidden)return <Note>Private</Note>;
 if(!allowed)return <View style={s.stack}><Title>Prayer support</Title><Note>Sign in to send a private request and receive replies securely.</Note><Button label="Private prayer and support" quiet onPress={onPrivateCare}/></View>;
 return <View style={s.stack}>
  <Title>{mode==='compose'?'Request prayer support':mode==='board'?'Prayer Board':mode==='reply'?'Write a prayer':mode==='save'?'Save your prayer':mode==='detail'?'Your prayer request':mode==='requests'?'My requests':mode==='service'?'Prayer Warrior':mode==='answered'?'Mark as answered':mode==='correction'?'Correct request':'Prayer support'}</Title>
  {!!receipt&&<Text accessibilityLiveRegion="polite" style={s.receipt}>{receipt}</Text>}{!!error&&<Text accessibilityRole="alert" style={s.problem}>{error}</Text>}{offline&&<Note>You’re offline. Drafts stay on this phone; reconnect to submit or receive prayer.</Note>}
  {cohesive&&mode==='home'&&<>
   <View style={s.hero}>{artworkEnabled&&<Artwork id="prayer-private" style={{height:90,width:90,borderRadius:16}}/>}<Text style={s.eyebrow}>PRAYER & SUPPORT</Text><Text style={s.heroTitle}>You don’t have to pray alone.</Text><Note>Choose how you would like to receive prayer.</Note></View>
   <Button label="Request prayer support" onPress={newRequest}/>
   <Row label="My requests" detail={home?home.requests.length?'View updates and received prayers':'No requests yet':'Check your requests'} onPress={()=>{setFilter('all');setLimit(12);setMode('requests');}}/>
   <Row label="Private minister or prayer partner support" detail="Speak to someone you trust" onPress={onPrivateCare}/>
   <Row label="My Prayer journey" detail="Your private notes and answered prayers" onPress={()=>go('prayerJourney')}/>
   {home?.canRespond?<Row label="Open Prayer Board" detail="Pray for moderated intentions" onPress={()=>command({action:'board'})} disabled={!ready}/>:null}
   {home&&<Row label="Serve as a Prayer Warrior" detail={home.warrior?.status==='pending'?'Application pending':home.warrior?.status==='approved'?'Manage your participation':home.warrior?.status==='revoked'?'Access revoked':'Apply to pray for others'} onPress={()=>setMode('service')}/>}
   {!home&&!offline&&<Button label="Refresh prayer support" quiet disabled={!ready} onPress={refresh}/>}
  </>}
  {cohesive&&mode==='requests'&&<>
   <Button label="Request prayer support" onPress={newRequest}/>
   <View style={s.wrap}>{[['all','All'],['open','Open'],['answered','Answered']].map(([id,label])=><Pressable key={id} accessibilityRole="button" accessibilityLabel={label+' requests'} accessibilityState={{selected:filter===id}} onPress={()=>{setFilter(id);setLimit(12);}} style={[s.chip,filter===id&&s.selected]}><Text style={s.label}>{label}</Text></Pressable>)}</View>
   {visibleRequests.slice(0,limit).map(item=><Pressable key={item.id} accessibilityRole="button" accessibilityLabel={'Open '+statusLabels[item.status]+' prayer request'} onPress={()=>openRequest(item)} style={s.listRow}><View style={{flex:1,gap:5}}><Text style={s.status}>{statusLabels[item.status]}{item.answered?' · Answered':''}</Text><Text numberOfLines={2} style={s.body}>{item.intention}</Text><Note>{item.replies.length} received {item.replies.length===1?'prayer':'prayers'}</Note></View><Glyph name="ChevronRight" color={blue} size={20}/></Pressable>)}
   {home&&!visibleRequests.length&&<>{artworkEnabled&&!home.requests.length&&!offline&&!error&&<Artwork id="empty-private-requests" style={{width:86,height:86,borderRadius:18,alignSelf:'center'}}/>}<Note>No {filter==='all'?'':filter+' '}requests yet.</Note></>}
   {!home&&<Button label="Refresh prayer support" quiet disabled={!ready} onPress={refresh}/>}
   {visibleRequests.length>limit&&<Button label="Show more requests" quiet onPress={()=>setLimit(n=>n+12)}/>}
   {!!home?.requests.length&&<Button label="Export my private prayer requests" quiet onPress={()=>Alert.alert('Export private requests?','Only your own requests and received prayers are included. Choose a trusted destination.',[{text:'Cancel'},{text:'Export',onPress:()=>Share.share({message:JSON.stringify(home.requests,null,2)})}])}/>}
  </>}
  {cohesive&&mode==='service'&&home&&<>
   <Note>Adults may apply to pray for anonymous, moderated intentions. No direct contact, ministry authority or personal data.</Note>
   {home.canRespond?<><Button label="Open Prayer Board" disabled={!ready} onPress={()=>command({action:'board'})}/>{home.warrior?.status==='approved'&&<Button label="Withdraw as Prayer Warrior" quiet disabled={!ready} onPress={()=>command({action:'withdrawWarrior'})}/>}</>:
    home.warrior?.status==='pending'?<><Note>Application pending review.</Note><Button label="Withdraw application" quiet disabled={!ready} onPress={()=>command({action:'withdrawWarrior'})}/></>:home.warrior?.status==='revoked'?<Note>Prayer Warrior access was revoked.</Note>:<>
    <Toggle label="I will respect conduct and privacy" value={conduct} onChange={setConduct}/><Toggle label="I understand adult safeguarding and no direct contact" value={safeguarding} onChange={setSafeguarding}/>
    <Button label="Apply as Prayer Warrior" disabled={!ready||!conduct||!safeguarding} onPress={()=>command({action:'applyWarrior',conduct:true,safeguarding:true},()=>setReceipt('Application received.'))}/>
   </>}
  </>}
  {!cohesive&&mode==='home'&&<>
   <Button label="Request prayer support" onPress={newRequest}/><Button label="Private minister or prayer partner support" quiet onPress={onPrivateCare}/>
   {!!home?.requests.length&&home.requests.map(item=><Pressable key={item.id} accessibilityRole="button" accessibilityLabel={'Open '+statusLabels[item.status]+' prayer request'} onPress={()=>openRequest(item)} style={s.panel}><Text style={s.label}>{statusLabels[item.status]}{item.answered?' · Answered':''}</Text><Text style={s.body}>{item.intention}</Text><Note>{item.replies.length} received {item.replies.length===1?'prayer':'prayers'}</Note></Pressable>)}
   {!home&&<Button label="Refresh prayer support" quiet disabled={!ready} onPress={refresh}/>}
   {home?.canRespond?<><Button label="Open Prayer Board" onPress={()=>command({action:'board'})} disabled={!ready}/>{home.warrior?.status==='approved'&&<Button label="Withdraw as Prayer Warrior" quiet disabled={!ready} onPress={()=>command({action:'withdrawWarrior'})}/>}</>:home&&<>
    <Title>Serve as a Prayer Warrior</Title>
    <Note>Adults may apply to pray for anonymous, moderated intentions. No direct contact, ministry authority or personal data.</Note>
    {home.warrior?.status==='pending'?<><Note>Application pending review.</Note><Button label="Withdraw application" quiet disabled={!ready} onPress={()=>command({action:'withdrawWarrior'})}/></>:home.warrior?.status==='revoked'?<Note>Prayer Warrior access was revoked.</Note>:<>
    <Toggle label="I will respect conduct and privacy" value={conduct} onChange={setConduct}/><Toggle label="I understand adult safeguarding and no direct contact" value={safeguarding} onChange={setSafeguarding}/>
    <Button label="Apply as Prayer Warrior" disabled={!ready||!conduct||!safeguarding} onPress={()=>command({action:'applyWarrior',conduct:true,safeguarding:true},()=>setReceipt('Application received.'))}/></>}
   </>}
  </>}
  {mode==='compose'&&<>
   <Field label="Prayer intention" value={intention} onChangeText={v=>{consentEpoch.current++;setIntention(v);setConfirmed(false);}}/>
   <Text style={s.label}>Category</Text><View style={s.wrap}>{categories.map(c=><Pressable key={c} accessibilityRole="radio" accessibilityState={{checked:category===c}} onPress={()=>{consentEpoch.current++;setCategory(c);setConfirmed(false);}} style={[s.chip,category===c&&s.selected]}><Text style={s.label}>{c}</Text></Pressable>)}</View>
   <Note>Send anonymously. Only the intention you approve is shared with authorized prayer volunteers after moderation. The service retains a private routing identifier. Avoid names, contact details or identifiable third parties.</Note>
   <Toggle label="Notify me when a prayer is received" value={notify} onChange={v=>{consentEpoch.current++;setNotify(v);setConfirmed(false);}}/><Toggle label="I consent to this anonymous moderated intention" value={confirmed} onChange={v=>{consentEpoch.current++;setConfirmed(v);}}/>
   <Button label="Submit for review" disabled={!ready||!confirmed||!intention.trim()||!draftReady} onPress={confirmSend}/>
  </>}
  {mode==='detail'&&saved&&<>
   <View style={s.panel}><Text style={s.label}>{statusLabels[saved.status]}{saved.answered?' · Answered '+saved.answered:''}</Text><Text selectable style={s.body}>{saved.intention}</Text>{saved.correction&&<Note>{saved.correction}</Note>}</View>
   {saved.status==='correction'&&(cohesive?<Row label="Correct your intention" detail="Review the moderator’s feedback" onPress={()=>setMode('correction')}/>:<><Field label="Correct your intention" value={correctionText} onChangeText={v=>{consentEpoch.current++;setCorrectionText(v);}}/><Button label="Resubmit corrected intention" disabled={!ready||!correctionText.trim()} onPress={resubmit}/></>)}
   {saved.replies.map(item=><View key={item.id} style={s.panel}><Text style={s.label}>Prayer received</Text><Text selectable style={s.body}>{item.prayer}</Text>{item.refs.map(id=><Scripture key={id} id={id} open={openScripture}/>)}
    {!item.finishedAt?<Button label="Finish prayer" disabled={!ready} onPress={()=>finish(item)}/>:<><Note>Prayer finished</Note><Button label={item.linkedId?'Open Prayer journey':'Save to prayer notes'} quiet disabled={!ready} onPress={()=>{if(item.linkedId)go('prayerJourney',cohesive?item.linkedId:undefined);else{setResponseID(item.id);setMode('save');}}}/></>}
    {!item.reported?<Button label="Report inappropriate prayer" quiet disabled={!ready} onPress={()=>Alert.alert('Report this prayer?','A moderator will review it.',[{text:'Cancel'},{text:'Report',onPress:()=>command({action:'report',id:item.id,reason:'Inappropriate or unsafe prayer'})}])}/>:<Note>Report received.</Note>}
   </View>)}
   {!saved.answered?(cohesive?<Row label="Mark as answered" detail="Record an answered prayer privately" onPress={()=>setMode('answered')} disabled={!ready}/>:<><Field label="Answered date (YYYY-MM-DD)" value={date} onChangeText={setDate} maxLength={10} multiline={false}/><Field label="Private reflection or testimony (optional)" value={testimony} onChangeText={setTestimony} maxLength={500}/><Toggle label="Also close the request to new prayers" value={close} onChange={setClose}/><Button label="Mark as answered" disabled={!ready} onPress={()=>answer()}/></>):<Button label="Undo answered status" quiet disabled={!ready} onPress={()=>answer(true)}/>}
   {['pending','correction','approved'].includes(saved.status)&&<><Button label="Close request" quiet disabled={!ready} onPress={()=>command({action:'close',id:saved.id})}/><Button label="Withdraw request" quiet disabled={!ready} onPress={()=>Alert.alert('Withdraw this request?','No further prayer responses will be delivered. Existing private notes remain yours.',[{text:'Keep',style:'cancel'},{text:'Withdraw',style:'destructive',onPress:()=>command({action:'withdraw',id:saved.id})}])}/></>}
  </>}
  {mode==='correction'&&saved&&<><Note>{saved.correction}</Note><Field label="Correct your intention" value={correctionText} onChangeText={v=>{consentEpoch.current++;setCorrectionText(v);}}/><Button label="Resubmit corrected intention" disabled={!ready||!correctionText.trim()} onPress={resubmit}/></>}
  {mode==='answered'&&saved&&<><Field label="Answered date (YYYY-MM-DD)" value={date} onChangeText={setDate} maxLength={10} multiline={false}/><Field label="Private reflection or testimony (optional)" value={testimony} onChangeText={setTestimony} maxLength={500}/><Toggle label="Also close the request to new prayers" value={close} onChange={setClose}/><Button label="Save answered status" disabled={!ready} onPress={()=>answer()}/></>}
  {['detail','answered','correction','save'].includes(mode)&&!saved&&<><Note>Your request is not available on this phone. Reconnect to check it.</Note><Button label="Refresh prayer support" quiet disabled={!ready} onPress={refresh}/></>}
  {mode==='board'&&list&&<>
   <Note>Anonymous intentions approved by a moderator. Replies are reviewed before private delivery.</Note>
   {cohesive&&<><Button label="Refresh Prayer Board" quiet disabled={!ready} onPress={()=>command({action:'board'})}/><View style={s.wrap}>{[['board','Intentions'],['replies','My replies']].map(([id,label])=><Pressable key={id} accessibilityRole="button" accessibilityState={{selected:boardTab===id}} onPress={()=>{setBoardTab(id);setBoardLimit(12);}} style={[s.chip,boardTab===id&&s.selected]}><Text style={s.label}>{label}</Text></Pressable>)}</View></>}
   {(!cohesive||boardTab==='board')&&list.board.slice(0,cohesive?boardLimit:undefined).map(item=><Pressable accessibilityRole="button" accessibilityLabel={'Write prayer for '+item.category+': '+item.intention} key={item.id} style={s.panel} onPress={()=>openReply(item)}><Text style={s.label}>{item.pinned?'Pinned · ':''}{item.category}</Text><Text style={s.body}>{item.intention}</Text><Text style={s.link}>Write a prayer</Text></Pressable>)}
   {(!cohesive||boardTab==='board')&&!list.board.length&&<>{artworkEnabled&&!offline&&!error&&!busy&&<Artwork id="ops-prayer-board" style={{width:86,height:86,borderRadius:18,alignSelf:'center'}}/>}<Note>No approved intentions at the moment.</Note></>}
   {(!cohesive||boardTab==='replies')&&list.replies.slice(0,cohesive?boardLimit:undefined).map(item=><View key={item.id} style={s.panel}><Text style={s.label}>{item.status}</Text><Text style={s.body}>{item.prayer}</Text>{item.correction&&<Note>{item.correction}</Note>}{item.status==='correction'&&<Button label="Revise prayer" quiet onPress={()=>editReply(item)}/>}</View>)}
  </>}
  {mode==='board'&&list&&cohesive&&(boardTab==='replies'?list.replies:list.board).length>boardLimit&&<Button label="Show more" quiet onPress={()=>setBoardLimit(n=>n+12)}/>}
  {mode==='board'&&!list&&<><Note>{home&&!home.canRespond?'Prayer Warrior access is unavailable.':'Reconnect to check the Prayer Board.'}</Note>{home?.canRespond&&<Button label="Refresh Prayer Board" quiet disabled={!ready} onPress={()=>command({action:'board'})}/>}</>}
  {mode==='reply'&&(target||editing)&&<>
   {target&&<Text selectable style={s.body}>{target.intention}</Text>}
   <Field label="Your prayer" value={prayer} maxLength={1600} onChangeText={v=>{setPrayer(v);setConfirmed(false);}}/>
   {refs.map((id,i)=><View key={id} style={s.panel}><Scripture id={id}/><View style={s.wrap}><Button label="Move up" quiet disabled={i===0} onPress={()=>{setConfirmed(false);setRefs(old=>{const next=[...old];[next[i-1],next[i]]=[next[i],next[i-1]];return next;});}}/><Button label="Remove passage" quiet onPress={()=>{setConfirmed(false);setRefs(old=>old.filter(x=>x!==id));}}/></View></View>)}
   {refs.length<5&&<><GatheringPassagePicker selected={picked} onSelect={setPicked} userId={uid} disabled={busy}/><Button label="Attach Scripture" quiet disabled={!picked||refs.includes(picked)} onPress={()=>{setRefs(old=>[...old,picked]);setPicked(null);setConfirmed(false);}}/></>}
   <Toggle label="I reviewed this prayer and references" value={confirmed} onChange={v=>{consentEpoch.current++;setConfirmed(v);}}/>
   <Button label="Submit prayer for review" disabled={!ready||!confirmed||!prayer.trim()} onPress={submitReply}/>
  </>}
  {mode==='reply'&&!target&&!editing&&<><Note>Reconnect to check this intention before sending a reply.</Note>{home?.canRespond&&<Button label="Refresh Prayer Board" quiet disabled={!ready} onPress={()=>command({action:'board'})}/>}</>}
  {mode==='save'&&response&&<>
   <Note>Save your private note and Scripture references in your existing Prayer journey, or link to an existing prayer. The received prayer stays in this private thread.</Note>
   <Field label="Your private note (optional)" value={note} onChangeText={setNote} maxLength={300}/>
   <Button label="Create linked prayer note" quiet onPress={()=>setLinkID(null)}/>
   {model?.data?.prayers.map(p=><Pressable key={p.id} accessibilityRole="radio" accessibilityState={{checked:linkID===p.id}} onPress={()=>setLinkID(p.id)} style={[s.chip,linkID===p.id&&s.selected]}><Text style={s.label}>{p.title}</Text></Pressable>)}
   <Button label="Save to Prayer journey" disabled={!ready||!model?.data} onPress={saveLink}/><Button label="Skip saving" quiet onPress={()=>setMode('detail')}/>
  </>}
  {!cohesive&&mode!=='home'&&<Button label="Back to prayer support" quiet onPress={()=>{setMode('home');setSelected(null);setReceipt('');}}/>}
  {!cohesive&&mode==='home'&&<><Button label="My Prayer journey" quiet onPress={()=>go('prayerJourney')}/>{!!home?.requests.length&&<Button label="Export my private prayer requests" quiet onPress={()=>Alert.alert('Export private requests?','Only your own requests and received prayers are included. Choose a trusted destination.',[{text:'Cancel'},{text:'Export',onPress:()=>Share.share({message:JSON.stringify(home.requests,null,2)})}])}/>}</>}
 </View>;
}
const s=StyleSheet.create({hero:{backgroundColor:'#EDF0FF',padding:20,borderRadius:22,gap:8},eyebrow:{fontSize:11,letterSpacing:1.4,color:blue,fontFamily:sansFamily},heroTitle:{fontSize:23,lineHeight:30,color:ink,fontFamily:'Newsreader'},listRow:{minHeight:60,flexDirection:'row',alignItems:'center',gap:12,borderBottomColor:'#E2E4EE',borderBottomWidth:1,paddingVertical:12},status:{color:'#186860',fontSize:13,fontFamily:sansFamily},stack:{gap:14,paddingBottom:16},title:{fontSize:22,fontFamily:sansFamily,color:ink},label:{fontSize:15,fontFamily:sansFamily,color:ink},body:{fontSize:16,color:ink,lineHeight:25},note:{fontSize:14,color:'#60677D',lineHeight:22},input:{borderWidth:1,borderColor:'#D6D9E6',borderRadius:12,padding:12,color:ink,fontSize:16},button:{backgroundColor:blue,borderRadius:14,minHeight:48,padding:13,alignItems:'center',justifyContent:'center'},secondary:{backgroundColor:'#EFF1FA'},buttonText:{color:'white',fontSize:15,fontFamily:sansFamily,textAlign:'center'},panel:{backgroundColor:'#F5F6FC',padding:14,gap:10,borderRadius:14},row:{flexDirection:'row',alignItems:'center',gap:12},wrap:{flexDirection:'row',flexWrap:'wrap',gap:8},chip:{padding:10,borderRadius:12,borderWidth:1,borderColor:'#D6D9E6'},selected:{backgroundColor:'#E2E6FF',borderColor:blue},receipt:{color:'#176C4C',fontSize:15},problem:{color:'#9C2634',fontSize:15},link:{color:blue,fontSize:15,fontFamily:sansFamily}});
