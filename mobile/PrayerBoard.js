import React,{useEffect,useRef,useState} from 'react';
import {Alert,AppState,Pressable,Share,StyleSheet,Switch,Text,TextInput,View} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import {randomUUID} from 'expo-crypto';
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
const Title=({children})=><Text accessibilityRole="header" style={s.title}>{children}</Text>;
function Button({label,onPress,disabled=false,quiet=false}){return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={[s.button,quiet&&s.secondary,disabled&&{opacity:.45}]}><Text style={[s.buttonText,quiet&&{color:blue}]}>{label}</Text></Pressable>;}
function Field({label,value,onChangeText,maxLength=800,multiline=true}){return <><Text style={s.label}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={onChangeText} maxLength={maxLength} multiline={multiline} style={[s.input,multiline&&{minHeight:90}]} textAlignVertical={multiline?'top':'center'}/></>;}
function Toggle({label,value,onChange}){return <View style={s.row}><Text style={[s.label,{flex:1}]}>{label}</Text><Switch accessibilityLabel={label} value={value} onValueChange={onChange}/></View>;}
function Scripture({id,open}){const verse=gatheringPassage(id);const [expanded,setExpanded]=useState(false);
 return <View style={s.panel}><Pressable accessibilityRole="button" accessibilityLabel={'Read '+(verse?.ref||id)} onPress={()=>setExpanded(!expanded)}><Text style={s.link}>{verse?.ref||id} · {verse?.edition||'Edition unavailable'}</Text></Pressable>
 {expanded&&<>{verse?<><Text selectable style={s.body}>{verse.verse}</Text><Note>{verse.attribution}</Note>{open&&<Button label="Open Bible reader" quiet onPress={()=>open(id)}/>}</>:<Note>Reference saved; this edition is not available on this device.</Note>}</>}</View>;
}
const validBoard=x=>x&&Array.isArray(x.requests)&&typeof x.canRespond==='boolean';
const validList=x=>x&&Array.isArray(x.board)&&Array.isArray(x.replies);
export function PrayerBoard({account,offline,model,go,thread,openScripture,onPrivateCare}){
 const uid=account.userId,allowed=!!uid&&!account.paused&&!account.expired;
 const [home,setHome]=useState(null),[list,setList]=useState(null),[mode,setMode]=useState('home'),[selected,setSelected]=useState(thread||null);
 const [intention,setIntention]=useState(''),[category,setCategory]=useState('general'),[notify,setNotify]=useState(false),[confirmed,setConfirmed]=useState(false);
 const [replyDraft,setReplyDraft]=useState(null);
 const [prayer,setPrayer]=useState(''),[refs,setRefs]=useState([]),[picked,setPicked]=useState(null),[replyID,setReplyID]=useState(null);
 const [conduct,setConduct]=useState(false),[safeguarding,setSafeguarding]=useState(false),[draftReady,setDraftReady]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[receipt,setReceipt]=useState(''),[date,setDate]=useState(localDay()),[testimony,setTestimony]=useState(''),[close,setClose]=useState(false);
 const [responseID,setResponseID]=useState(null),[note,setNote]=useState(''),[linkID,setLinkID]=useState(null);
 const draftID=useRef(randomUUID()),active=useRef(true),locked=useRef(false),generation=useRef(0),controller=useRef(null);
 const key=uid?'promises.board.draft.v1.'+uid:null,replyKey=uid?'promises.board.reply.v1.'+uid:null;
 const saved=home?.requests.find(x=>x.id===selected);
 const target=list?.board.find(x=>x.id===selected);
 const response=saved?.replies.find(x=>x.id===responseID);
 const editing=list?.replies.find(x=>x.id===replyID);
 const ready=allowed&&!offline&&!busy;
 useEffect(()=>{active.current=true;return()=>{active.current=false;generation.current++;controller.current?.abort();};},[uid]);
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
  try{const value=await account.api('/api/prayerBoard','GET',undefined,ctrl.signal);if(!validBoard(value))throw Error();if(active.current&&rev===generation.current){setHome(value);setError('');return true;}}catch{if(active.current&&rev===generation.current&&!ctrl.signal.aborted){setHome(null);setList(null);setError('Could not check prayer support. Try again when connected.');}}return false;
 }
 useEffect(()=>{if(!offline&&allowed)void refresh();else{setHome(null);setList(null);}const sub=AppState.addEventListener('change',state=>{if(state==='active'&&!offline)void refresh();else{generation.current++;controller.current?.abort();setHome(null);setList(null);}});
 return()=>sub.remove();},[uid,offline,allowed]);
 useEffect(()=>{if(thread&&home?.requests.some(r=>r.id===thread)){setSelected(thread);setMode('detail');}},[thread,home]);
 async function command(body,after){
  if(!ready||locked.current)return false;
  locked.current=true;setBusy(true);setReceipt('');setError('');
  try{const value=await account.api('/api/prayerBoard','POST',body);
   if(!active.current)return false;
   if(body.action==='board'){if(!validList(value))throw Error();setList(value);setMode('board');}
   else{if(value?.saved!==true)throw Error();await refresh();if(after)await after(value);}
   return true;
  }catch{if(active.current)setError('Could not confirm this action. Check your connection and try again.');return false;}
  finally{locked.current=false;if(active.current)setBusy(false);}
 }
 function newRequest(){setConfirmed(false);setMode('compose');}
 function openRequest(item){setSelected(item.id);setResponseID(null);setDate(item.answered||localDay());setTestimony(item.testimony||'');setClose(false);setMode('detail');}
 const submit=()=>command({action:'submit',id:draftID.current,intention,category,confirmed:true,notify},async result=>{
  if(key)await SecureStore.deleteItemAsync(key).catch(()=>{});
  draftID.current=randomUUID();setIntention('');setConfirmed(false);setReceipt('Request submitted for review.');setSelected(result.id);setMode('detail');
 });
 function openReply(item){setSelected(item.id);setPrayer(replyDraft?.request===item.id?replyDraft.prayer:'');setRefs(replyDraft?.request===item.id?replyDraft.refs.filter(x=>!!gatheringPassage(x)).slice(0,5):[]);setPicked(null);setReplyID(replyDraft?.request===item.id?replyDraft.replyID:null);setConfirmed(false);setMode('reply');}
 function editReply(item){setSelected(item.request);setPrayer(item.prayer);setRefs(item.refs);setPicked(null);setReplyID(item.id);setConfirmed(false);setMode('reply');}
 function submitReply(){const id=replyID||randomUUID();if(!replyID)setReplyID(id);return command({action:editing?'reviseReply':'reply',id:editing?id:selected,...(!editing?{replyId:id}:{}),prayer,refs,confirmed:true},async()=>{if(replyKey)await SecureStore.deleteItemAsync(replyKey).catch(()=>{});setReplyDraft(null);setReceipt('Prayer submitted for review.');setMode('home');setPrayer('');setRefs([]);setReplyID(null);});}
 async function finish(item){
  await command({action:'finish',id:item.id},async()=>{if(model?.change&&!await model.change(prev=>recordPractice(prev,'Prayer',localDay())))setError('Prayer finished; local practice could not be recorded.');setResponseID(item.id);setNote('');setLinkID(null);setMode('save');setReceipt('Prayer finished.');});
 }
 async function saveLink(){
  if(!response||!model?.data||!model.change||!ready||locked.current)return;
  const stable='board-'+response.id,id=response.linkedId||linkID||stable;
  const details=[note.trim(),...response.refs.map(ref=>{const v=gatheringPassage(ref);return v?v.ref+' ('+v.edition+')':ref;})].filter(Boolean).join('\n').slice(0,400);
  const title='Prayer received · '+saved.category;
  setBusy(true);
  const stored=await model.change(prev=>{
   const found=prev.prayers.find(x=>x.id===id);
   if(!found)return addPrayer(prev,id,title,details,localDay());
   if(!details||found.body===details||found.updates.some(u=>u.text===details))return prev;
   return changePrayer(prev,id,{update:details},localDay());
  });setBusy(false);
  if(!stored){setError('Your prayer note could not be saved. Try again.');return;}
  // The local ID is deterministic on retries. Existing-note links are private;
  // responders never see their IDs, contents or answered status.
  if(!await command({action:'link',id:response.id,linkId:id},()=>{setReceipt('Saved to Prayer journey.');setMode('detail');}))setReceipt('Note saved on this phone. Reconnect to confirm its prayer link.');
 }
 async function answer(undo=false){
  await command(undo?{action:'undo',id:saved.id}:{action:'answered',id:saved.id,date,testimony,close},async()=>{
   const links=[...new Set(saved.replies.map(r=>r.linkedId).filter(Boolean))];
   if(model?.change&&links.length)await model.change(prev=>links.reduce((state,id)=>state.prayers.some(p=>p.id===id)?changePrayer(state,id,undo?{answered:false}:{answered:true,testimony},undo?localDay():date):state,prev));
   setReceipt(undo?'Answered status removed.':'Answered status saved.');
  });
 }
 if(!allowed)return <View style={s.stack}><Title>Prayer support</Title><Note>Sign in to send a private request and receive replies securely.</Note><Button label="Private prayer and support" quiet onPress={onPrivateCare}/></View>;
 return <View style={s.stack}>
  <Title>{mode==='compose'?'Request prayer support':mode==='board'?'Prayer Board':mode==='reply'?'Write a prayer':mode==='save'?'Save your prayer':mode==='detail'?'Your prayer request':'Prayer support'}</Title>
  {!!receipt&&<Text accessibilityLiveRegion="polite" style={s.receipt}>{receipt}</Text>}{!!error&&<Text accessibilityRole="alert" style={s.problem}>{error}</Text>}{offline&&<Note>You’re offline. Drafts stay on this phone; reconnect to submit or receive prayer.</Note>}
  {mode==='home'&&<>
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
   <Field label="Prayer intention" value={intention} onChangeText={v=>{setIntention(v);setConfirmed(false);}}/>
   <Text style={s.label}>Category</Text><View style={s.wrap}>{categories.map(c=><Pressable key={c} accessibilityRole="radio" accessibilityState={{checked:category===c}} onPress={()=>setCategory(c)} style={[s.chip,category===c&&s.selected]}><Text style={s.label}>{c}</Text></Pressable>)}</View>
   <Note>Send anonymously. Only the intention you approve is shared with authorized prayer volunteers after moderation. The service retains a private routing identifier. Avoid names, contact details or identifiable third parties.</Note>
   <Toggle label="Notify me when a prayer is received" value={notify} onChange={setNotify}/><Toggle label="I consent to this anonymous moderated intention" value={confirmed} onChange={setConfirmed}/>
   <Button label="Submit for review" disabled={!ready||!confirmed||!intention.trim()||!draftReady} onPress={()=>Alert.alert('Send anonymously?',intention,[{text:'Keep draft',style:'cancel'},{text:'Send',onPress:submit}])}/>
  </>}
  {mode==='detail'&&saved&&<>
   <View style={s.panel}><Text style={s.label}>{statusLabels[saved.status]}{saved.answered?' · Answered '+saved.answered:''}</Text><Text selectable style={s.body}>{saved.intention}</Text>{saved.correction&&<Note>{saved.correction}</Note>}</View>
   {saved.status==='correction'&&<><Field label="Correct your intention" value={intention||saved.intention} onChangeText={setIntention}/><Button label="Resubmit corrected intention" disabled={!ready} onPress={()=>Alert.alert('Resubmit anonymously?',intention||saved.intention,[{text:'Cancel'},{text:'Resubmit',onPress:()=>command({action:'revise',id:saved.id,intention:intention||saved.intention,confirmed:true})}])}/></>}
   {saved.replies.map(item=><View key={item.id} style={s.panel}><Text style={s.label}>Prayer received</Text><Text selectable style={s.body}>{item.prayer}</Text>{item.refs.map(id=><Scripture key={id} id={id} open={openScripture}/>)}
    {!item.finishedAt?<Button label="Finish prayer" disabled={!ready} onPress={()=>finish(item)}/>:<><Note>Prayer finished</Note><Button label={item.linkedId?'Open Prayer journey':'Save to prayer notes'} quiet disabled={!ready} onPress={()=>{if(item.linkedId)go('prayerJourney');else{setResponseID(item.id);setMode('save');}}}/></>}
    {!item.reported?<Button label="Report inappropriate prayer" quiet disabled={!ready} onPress={()=>Alert.alert('Report this prayer?','A moderator will review it.',[{text:'Cancel'},{text:'Report',onPress:()=>command({action:'report',id:item.id,reason:'Inappropriate or unsafe prayer'})}])}/>:<Note>Report received.</Note>}
   </View>)}
   {!saved.answered?<><Field label="Answered date (YYYY-MM-DD)" value={date} onChangeText={setDate} maxLength={10} multiline={false}/><Field label="Private reflection or testimony (optional)" value={testimony} onChangeText={setTestimony} maxLength={500}/><Toggle label="Also close the request to new prayers" value={close} onChange={setClose}/><Button label="Mark as answered" disabled={!ready} onPress={()=>answer()}/></>:<Button label="Undo answered status" quiet disabled={!ready} onPress={()=>answer(true)}/>}
   {['pending','correction','approved'].includes(saved.status)&&<><Button label="Close request" quiet disabled={!ready} onPress={()=>command({action:'close',id:saved.id})}/><Button label="Withdraw request" quiet disabled={!ready} onPress={()=>Alert.alert('Withdraw this request?','No further prayer responses will be delivered. Existing private notes remain yours.',[{text:'Keep',style:'cancel'},{text:'Withdraw',style:'destructive',onPress:()=>command({action:'withdraw',id:saved.id})}])}/></>}
  </>}
  {mode==='board'&&list&&<>
   <Note>Anonymous intentions approved by a moderator. Replies are reviewed before private delivery.</Note>
   {list.board.map(item=><Pressable accessibilityRole="button" accessibilityLabel={'Write prayer for '+item.category+': '+item.intention} key={item.id} style={s.panel} onPress={()=>openReply(item)}><Text style={s.label}>{item.pinned?'Pinned · ':''}{item.category}</Text><Text style={s.body}>{item.intention}</Text><Text style={s.link}>Write a prayer</Text></Pressable>)}
   {!list.board.length&&<Note>No approved intentions at the moment.</Note>}
   {list.replies.map(item=><View key={item.id} style={s.panel}><Text style={s.label}>{item.status}</Text><Text style={s.body}>{item.prayer}</Text>{item.correction&&<Note>{item.correction}</Note>}{item.status==='correction'&&<Button label="Revise prayer" quiet onPress={()=>editReply(item)}/>}</View>)}
  </>}
  {mode==='reply'&&(target||editing)&&<>
   {target&&<Text selectable style={s.body}>{target.intention}</Text>}
   <Field label="Your prayer" value={prayer} maxLength={1600} onChangeText={v=>{setPrayer(v);setConfirmed(false);}}/>
   {refs.map((id,i)=><View key={id} style={s.panel}><Scripture id={id}/><View style={s.wrap}><Button label="Move up" quiet disabled={i===0} onPress={()=>setRefs(old=>{const next=[...old];[next[i-1],next[i]]=[next[i],next[i-1]];return next;})}/><Button label="Remove passage" quiet onPress={()=>setRefs(old=>old.filter(x=>x!==id))}/></View></View>)}
   {refs.length<5&&<><GatheringPassagePicker selected={picked} onSelect={setPicked} userId={uid} disabled={busy}/><Button label="Attach Scripture" quiet disabled={!picked||refs.includes(picked)} onPress={()=>{setRefs(old=>[...old,picked]);setPicked(null);setConfirmed(false);}}/></>}
   <Toggle label="I reviewed this prayer and references" value={confirmed} onChange={setConfirmed}/>
   <Button label="Submit prayer for review" disabled={!ready||!confirmed||!prayer.trim()} onPress={submitReply}/>
  </>}
  {mode==='save'&&response&&<>
   <Note>Save your private note and Scripture references in your existing Prayer journey, or link to an existing prayer. The received prayer stays in this private thread.</Note>
   <Field label="Your private note (optional)" value={note} onChangeText={setNote} maxLength={300}/>
   <Button label="Create linked prayer note" quiet onPress={()=>setLinkID(null)}/>
   {model?.data?.prayers.map(p=><Pressable key={p.id} accessibilityRole="radio" accessibilityState={{checked:linkID===p.id}} onPress={()=>setLinkID(p.id)} style={[s.chip,linkID===p.id&&s.selected]}><Text style={s.label}>{p.title}</Text></Pressable>)}
   <Button label="Save to Prayer journey" disabled={!ready||!model?.data} onPress={saveLink}/><Button label="Skip saving" quiet onPress={()=>setMode('detail')}/>
  </>}
  {mode!=='home'&&<Button label="Back to prayer support" quiet onPress={()=>{setMode('home');setSelected(null);setReceipt('');}}/>}
  {mode==='home'&&<><Button label="My Prayer journey" quiet onPress={()=>go('prayerJourney')}/>{!!home?.requests.length&&<Button label="Export my private prayer requests" quiet onPress={()=>Alert.alert('Export private requests?','Only your own requests and received prayers are included. Choose a trusted destination.',[{text:'Cancel'},{text:'Export',onPress:()=>Share.share({message:JSON.stringify(home.requests,null,2)})}])}/>}</>}
 </View>;
}
const s=StyleSheet.create({stack:{gap:14,paddingBottom:16},title:{fontSize:22,fontFamily:sansFamily,color:ink},label:{fontSize:15,fontFamily:sansFamily,color:ink},body:{fontSize:16,color:ink,lineHeight:25},note:{fontSize:14,color:'#60677D',lineHeight:22},input:{borderWidth:1,borderColor:'#D6D9E6',borderRadius:12,padding:12,color:ink,fontSize:16},button:{backgroundColor:blue,borderRadius:14,minHeight:48,padding:13,alignItems:'center',justifyContent:'center'},secondary:{backgroundColor:'#EFF1FA'},buttonText:{color:'white',fontSize:15,fontFamily:sansFamily,textAlign:'center'},panel:{backgroundColor:'#F5F6FC',padding:14,gap:10,borderRadius:14},row:{flexDirection:'row',alignItems:'center',gap:12},wrap:{flexDirection:'row',flexWrap:'wrap',gap:8},chip:{padding:10,borderRadius:12,borderWidth:1,borderColor:'#D6D9E6'},selected:{backgroundColor:'#E2E6FF',borderColor:blue},receipt:{color:'#176C4C',fontSize:15},problem:{color:'#9C2634',fontSize:15},link:{color:blue,fontSize:15,fontFamily:sansFamily}});
