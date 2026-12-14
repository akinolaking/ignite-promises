import React, {useCallback,useEffect,useRef,useState} from 'react';
import {ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {randomUUID} from 'expo-crypto';
import Feather from '@expo/vector-icons/Feather';
import {publicPage} from './release.mjs';

const path='/api/operations';
const labels={terms:'Terms and conditions',privacy:'Privacy and data use',ai:'AI notice',providers:'Third-party services'};
const reasons={alignment:'Doesn’t align with Scripture',harmful:'Could cause harm',repeated:'Repeated wording',other:'Something else'};
const iris='#3445CB';
function Action({label,onPress,disabled=false,plain=false}) {
  return <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress}
    style={[s.button,plain&&s.plain,disabled&&s.disabled]}>
    <Text style={[s.label,plain?s.colour:s.white]}>{label}</Text>
  </Pressable>;
}
function Check({label,checked,toggle,disabled=false}) {
  return <Pressable accessibilityRole="checkbox" accessibilityLabel={label}
    accessibilityState={{checked,disabled}} onPress={toggle} disabled={disabled} style={s.row}>
    <Feather name={checked?'check-square':'square'} size={22} color={iris}/>
    <Text style={[s.body,s.flex]}>{label}</Text>
  </Pressable>;
}

export function Notices({account}) {
  return <View>{Object.entries(labels).map(([section,label])=>{
    const url=publicPage(account.base,'/web/operations-notices.html#'+section);
    return url ? <Pressable key={section} accessibilityRole="link" onPress={()=>Linking.openURL(url)
      .catch(()=>Alert.alert('Couldn’t open the notice. Please try again.'))} style={s.row}>
      <Text style={[s.label,s.flex,s.colour]}>{label}</Text><Feather name="arrow-up-right" size={20} color={iris}/>
    </Pressable> : null;
  })}</View>;
}
const deletionErrors={
  recent_login_required:'Sign out, sign back in and retry within five minutes. Use two-step verification if enabled.',
  billing_unresolved:'Resolve pending payments or subscriptions and wait for the paid period to end before trying again.',
  handover_required:'Arrange a handover of outstanding ministry or staff duties before deletion.',
  confirmation_expired:'Confirmation expired. Start again to request a new one.',
  account_paused:'Contact support to review your account restrictions.'
};

export function DeleteAccount({account}) {
  const [ticket,setTicket]=useState(null);
  const [confirmation,setConfirmation]=useState('');
  const [busy,setBusy]=useState(false);
  const task=useRef(null);
  const active=useRef(true);
  useEffect(()=>{
    active.current=true;
    return ()=>{active.current=false;task.current?.abort();};
  },[account.userId]);
  function cancel() {setTicket(null);setConfirmation('');}
  async function submit(final=false) {
    if(task.current||!active.current||!account.userId)return;
    if(final&&(!ticket||confirmation!=='DELETE'))return;
    const ctrl=task.current=new AbortController();
    setBusy(true);
    try {
      const body=final?{action:'deleteConfirm',confirmation,challenge:ticket.challenge}:{action:'deleteRequest'};
      const data=await account.api('/api/account','POST',body,ctrl.signal);
      if(ctrl.signal.aborted)return;
      if(!final){
        if(!/^[a-f0-9]{64}$/.test(data?.challenge))throw Error();
        setTicket(data);
        return;
      }
      cancel();
      if(data?.identityPending){
        await account.signOut();
        Alert.alert('Your Promises data has been erased','Your sign-in could not be removed yet. Sign back in and select Delete account again to finish.');
      }else if(data?.deleted) {
        const signedOut=await account.signOut();
        Alert.alert('Your account has been deleted',signedOut?'':'Close the app and reopen it to clear this session.');
      }else throw Error();
    } catch(error) {
      if(ctrl.signal.aborted)return;
      cancel();
      Alert.alert('Couldn’t confirm deletion',deletionErrors[error.code]||'Check your connection, sign in again and retry.');
    } finally {
      if(!ctrl.signal.aborted)setBusy(false);
      if(task.current===ctrl)task.current=null;
    }
  }
  if(!ticket)return <Action label={busy?'Checking account…':'Delete account'} plain disabled={busy} onPress={()=>submit()}/>;
  return <View style={s.panel}>
    <Text style={s.label} accessibilityRole="header">Permanently delete your account?</Text>
    <Text style={s.body}>{ticket.retry?'Your Promises data has already been removed. Finish deleting your sign-in.':
      'This erases your journal, requests, invitations and hosted sessions. Export anything you want to keep first. Cancel external subscriptions separately. Limited billing and audit records may remain.'}</Text>
    <Text style={s.note}>Type DELETE to confirm. This cannot be undone.</Text>
    <TextInput accessible accessibilityLabel="Type DELETE to confirm" value={confirmation} onChangeText={setConfirmation}
      style={[s.input,{minHeight:50}]} autoCorrect={false} autoCapitalize="characters" editable={!busy} maxLength={12}/>
    <Action plain label="Keep account" onPress={cancel} disabled={busy}/>
    <Action label="Delete permanently" disabled={busy||confirmation!=='DELETE'} onPress={()=>
      Alert.alert('Delete permanently?','This cannot be undone.',[
        {text:'Cancel',style:'cancel'}, {text:'Delete',style:'destructive',onPress:()=>submit(true)}
      ])}/>
  </View>;
}

function Terms({account,version,previous,onSuccess}) {
  const [terms,setTerms]=useState(!!previous);
  const [privacy,setPrivacy]=useState(!!previous);
  const [training,setTraining]=useState(previous?.training===true);
  const [saving,setSaving]=useState(false);
  async function save() {
    if(!terms||!privacy||saving)return;
    setSaving(true);
    try {
      const saved=await account.api(path,'POST',{action:'consent',version,accepted:terms,privacy,training});
      if(saved?.version!==version||saved?.training!==training)throw Error();
      onSuccess(saved);
    } catch {
      Alert.alert('Unable to save your choices.','Check your connection and try again.');
    } finally {setSaving(false);}
  }
  return <>
    <Text style={s.title} accessibilityRole="header">{previous?'Your data choices':'Before you begin'}</Text>
    <Text style={s.note}>Review the notices for Promises · {version}</Text>
    <Notices account={account}/>
    <Check label="I accept the terms and conditions" checked={terms} toggle={()=>setTerms(!terms)} disabled={saving}/>
    <Check label="I’ve read the privacy and data use notice" checked={privacy} toggle={()=>setPrivacy(!privacy)} disabled={saving}/>
    <Check label="Allow my separately submitted examples to be considered for AI training (optional)" checked={training} toggle={()=>setTraining(!training)} disabled={saving}/>
    <Action label={previous?'Save choices':'Continue'} onPress={save} disabled={!terms||!privacy||saving}/>
  </>;
}

function QuietExit({account}){
  const [state,setState]=useState('ready');
  const stop=async()=>{
    setState('saving');
    try{
      const result=await account.api('/api/partners','POST',{action:'quiet'});
      if(!result?.quiet)throw Error();
      setState('stopped');
    }catch{
      setState('ready');
      Alert.alert('Could not confirm that sharing stopped.','Try again when connected.');
    }
  };
  return <Action plain disabled={state!=='ready'}
    label={state==='stopped'?'Partner sharing stopped':state==='saving'?'Stopping sharing…':'Stop partner sharing'}
    onPress={()=>Alert.alert('End prayer partner links and call requests silently?','Nothing is shared again until you allow new invitations.',
      [{text:'Cancel',style:'cancel'},{text:'Stop sharing',style:'destructive',onPress:stop}])}/>;
}

export function MemberGate({account,children,onOffline}) {
  const [home,setHome]=useState(null);
  const [retry,setRetry]=useState(0);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    if(!account.operations||account.paused) return;
    const controller=new AbortController();
    setFailed(false);
    account.api(path,'GET',undefined,controller.signal).then(result=>{
      if(!result?.version)throw Error('Missing notices');
      if(!controller.signal.aborted)setHome(result);
    }).catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return ()=>controller.abort();
  },[account.operations,account.api,account.paused,retry]);
  if(!account.operations||account.paused)return children(null,setHome);
  if(home?.version && home.consent?.version===home.version) return children(home,setHome);
  return <SafeAreaView style={s.page}>
    <KeyboardAvoidingView style={s.flex} behavior={Platform.OS==='ios'?'padding':undefined}>
    <ScrollView contentContainerStyle={s.wrap} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
    {failed?<><Text style={s.body}>Your notices couldn’t load.</Text>
      <Action label="Try again" onPress={()=>setRetry(i=>i+1)}/>
      {onOffline&&<Action label="Continue offline as guest" plain onPress={onOffline}/>}</>:
      home?<Terms account={account} version={home.version} onSuccess={consent=>setHome({...home,consent})}/>:<ActivityIndicator color={iris}/>}
    <Action label="Sign out" plain onPress={account.signOut}/>
    {!!account.userId&&<QuietExit account={account} key={account.userId}/>}
    {!!account.userId&&<DeleteAccount account={account}/>}
  </ScrollView></KeyboardAvoidingView></SafeAreaView>;
}

export function MemberCentre({guard,account,home,setHome,onBack,mode,media,onMode}) {
  const [minister,setMinister]=useState('');
  const [reason,setReason]=useState('');
  const [message,setMessage]=useState('');
  const [consent,setConsent]=useState(false);
  const [busy,setBusy]=useState(false);
  const pending=useRef(null);
  const [reroute,setReroute]=useState(null);
  const [follow,setFollow]=useState(null);
  const [adult,setAdult]=useState(null);
  const [preview,setPreview]=useState(false);
  const [concern,setConcern]=useState(null);
  const [evidence,setEvidence]=useState(false);
  const [language,setLanguage]=useState('');
  const [period,setPeriod]=useState('');
  const [preferences,setPreferences]=useState(false);
  const ministers=(home.ministers||[]).filter(m=>follow?m.key===follow.recipientKey:m.key!==reroute?.recipientKey);
  const selected=ministers.find(m=>m.key===minister);
  const reviewing=preview&&!!selected;
  const editMessage=useCallback(()=>{setConsent(false);setPreview(false);},[]);
  useEffect(()=>{
    if(!guard)return;
    guard.current={busy,dirty:!!message.trim(),backToEditor:reviewing?editMessage:null};
    return ()=>{guard.current=null;};
  },[guard,busy,message,reviewing,editMessage]);
  function changeRecipient(row=null){
    setReroute(row);setMinister('');setMessage('');setConsent(false);pending.current=null;
    setAdult(null);setPreview(false);setConcern(null);setEvidence(false);setReason('');setFollow(null);
    setLanguage('');setPeriod('');setPreferences(false);
  }
  const report=mode==='report';
  const ready=consent&&(report?!!reason:adult===true&&preview&&!!selected&&!!message.trim());
  const active=useRef(true);
  useEffect(()=>{active.current=true;return ()=>{active.current=false;};},[]);
  async function request(action) {
    if(busy)return;
    setBusy(true);
    try {
      if(action) {
        const result=await account.api(path,'POST',action);
        if(!result?.id)throw Error();
        if(!active.current)return;
        if(action.action!=='withdraw'){
          changeRecipient();
          const title=report?'Report received':action.action==='concern'?'Contact stopped':action.action==='appeal'?'Second review requested':'Request received';
          Alert.alert(title,'Reference '+result.id+'. Check Your requests for updates.');
          if(mode!=='requests'){if(guard)guard.current=null;onBack();}
        }
      }
      const updated=await account.api(path);
      if(updated?.version)setHome(updated);
    } catch {
      if(active.current)Alert.alert('Couldn’t complete your request.', 'Try again when you’re connected.');
    } finally {if(active.current)setBusy(false);}
  }
  function submit() {
    if(!ready||busy)return;
    const model=({'On-device AI draft':'generated','Guided prayer':'local','Your own words':'edited'})[media?.prayerSource]||'authored';
    const draft=report?{action:'report',ref:media.ref,prayer:media.prayer,model,reason,consent}:
      {action:follow?'followup':reroute?'reroute':'care',adult:true,message:message.trim(),minister,consent,
        ...((reroute||follow)?{id:(reroute||follow).id}:{}),...(language&&!follow?{language}:{}),...(period&&!follow?{window:period}:{})};
    const key=JSON.stringify(draft);
    if(pending.current?.key!==key)pending.current={key,id:randomUUID()};
    return request({...draft,requestId:pending.current.id});
  }
  if(mode==='notices')return <Terms account={account} version={home.version} previous={home.consent}
    onSuccess={consent=>{setHome({...home,consent});onBack();}}/>;
  if(concern)return <>
    <Text accessibilityRole="header" style={s.title}>Raise a concern</Text>
    <Text style={s.body}>Contact on this request stops. A safeguarding reviewer sees your reason, reference and timing. The minister won’t receive this report.</Text>
    {Object.entries({boundaries:'Requested private contact',pressure:'Pressure or coercion',conduct:'Inappropriate behaviour',other:'Another concern'}).map(([key,label])=>
      <Action key={key} plain={key!==reason} label={label} disabled={busy} onPress={()=>{setConsent(false);setReason(key);}}/>)}
    {!!concern.reply&&<><Text style={s.body}>{concern.reply}</Text>
      <Check label="Include only the latest reply above" checked={evidence} disabled={busy} toggle={()=>{setEvidence(!evidence);setConsent(false);}}/></>}
    <Check label="Stop this conversation and send my concern for review" disabled={busy} checked={consent} toggle={()=>setConsent(!consent)}/>
    <Action label="Stop contact and report" disabled={busy||!consent||!reason} onPress={()=>request({action:'concern',id:concern.id,reason,evidence,consent})}/>
    <Action plain label="Cancel" disabled={busy} onPress={()=>changeRecipient()}/>
  </>;
  if(mode==='requests'&&!reroute&&!follow)return <>
    <Text accessibilityRole="header" style={s.title}>Your requests</Text>
    <Action label="Refresh requests" plain disabled={busy} onPress={()=>request()}/>
    {!home.requests?.length&&<Text style={s.note}>Your care requests and prayer reports will appear here.</Text>}
    {home.requests?.map(row=><View style={s.panel} key={row.id}>
      <Text style={s.label}>{row.kind==='care'?'Pastoral care':'Prayer report'} · {row.status}</Text>
      {!!row.minister&&<Text style={s.body}>{row.minister}</Text>}
      <Text style={s.note} selectable>{row.id}</Text>
      {row.turns?.map((turn,i)=><View key={i}><Text style={s.note}>You</Text><Text style={s.body}>{turn.message}</Text>
        <Text style={s.note}>Minister</Text><Text style={s.body}>{turn.reply}</Text></View>)}
      {!!row.message&&<><Text style={s.note}>Your message</Text><Text style={s.body}>{row.message}</Text></>}
      {!!row.reply&&<><Text style={s.note}>Reply</Text><Text style={s.body}>{row.reply}</Text></>}
      {row.stopped&&<Text style={s.note}>{row.reviewed?'Contact stopped. Review complete.':'Contact stopped. Awaiting independent review.'}</Text>}
      {row.kind==='care'&&row.status==='responded'&&!!row.recipientKey&&!row.needsHandover&&(row.turns?.length||0)<3&&
        <Action label="Reply to minister" plain disabled={busy} onPress={()=>{changeRecipient();setFollow(row);setMinister(row.recipientKey);}}/>}
      {row.kind==='care'&&!row.stopped&&<Action label="Raise a concern" plain disabled={busy} onPress={()=>{changeRecipient();setConcern(row);}}/>}
      {row.kind==='report'&&!!row.outcome&&<Text style={s.note}>{row.outcome==='referred'?'The reviewer identified a concern.':'Review completed.'}</Text>}
      {row.mayAppeal&&<Action label="Ask for independent review" plain disabled={busy} onPress={()=>
        Alert.alert('Send the original report to a different reviewer?','',[{text:'Cancel',style:'cancel'},
          {text:'Send',onPress:()=>request({action:'appeal',id:row.id,consent:true})}])}/>}
      {row.needsHandover===true&&<Text style={s.body} accessibilityRole="alert">Please choose another minister or withdraw this request.</Text>}
      {row.kind==='care'&&['open','accepted'].includes(row.status)&&home.ministers?.some(m=>m.key!==row.recipientKey)&&
        <Action label="Choose another minister" plain disabled={busy} onPress={()=>changeRecipient(row)}/>}
      <Action label="Withdraw" plain disabled={busy} onPress={()=>Alert.alert('Withdraw this request?',
        'This removes messages, replies and any linked concern.',[{text:'Keep'}, {text:'Withdraw',style:'destructive',onPress:()=>request({action:'withdraw',id:row.id})}])}/>
    </View>)}
    <Action label="Ask for prayer" onPress={()=>onMode('care')}/>
    {!!home.resources?.length&&<Text accessibilityRole="header" style={s.label}>Reviewed resources</Text>}
    {home.resources?.map(item=><View style={s.panel} key={item.id}>
      <Text style={s.label}>{item.title}</Text><Text style={s.body} selectable>{item.content}</Text>
    </View>)}
  </>;
  if(report)return <>
    <Text accessibilityRole="header" style={s.title}>Report this prayer</Text>
    <Text style={s.label}>{media.ref}</Text><Text style={s.body}>{media.prayer}</Text>
    {Object.entries(reasons).map(([id,label])=><Action key={id} label={label} plain={reason!==id}
      disabled={busy} onPress={()=>{setConsent(false);setReason(id);}}/>)}
    <Check checked={consent} toggle={()=>setConsent(!consent)} disabled={busy}
      label="Send this prayer, reference, source and reason to the review team."/>
    <Action label="Send report" disabled={!ready||busy} onPress={submit}/>
  </>;
  const cancel=()=>{
    const leave=()=>{if(reroute||follow)changeRecipient();else onBack();};
    if((reroute||follow)&&message.trim())Alert.alert('Discard this unsent message?','',[
      {text:'Keep editing',style:'cancel'},{text:'Discard',style:'destructive',onPress:leave}
    ]);
    else leave();
  };
  if(reviewing)return <>
    <Text accessibilityRole="header" style={s.title}>Review your message</Text>
    <Text style={s.label}>{selected.name} · {selected.ministry}</Text>
    <Text style={s.body}>{message.trim()}</Text>
    {(!!language||!!period)&&<Text style={s.note}>{[language,period&&period+' UTC'].filter(Boolean).join(' · ')}</Text>}
    {reroute&&<Text style={s.note}>Your earlier request will be withdrawn.</Text>}
    <Check checked={consent} disabled={busy} toggle={()=>setConsent(!consent)}
      label={'Send this message and selected preferences to '+selected.name+' at '+selected.ministry+'.'}/>
    <Action label={follow?'Send reply':reroute?'Withdraw and send new request':'Send request'} disabled={!ready||busy} onPress={submit}/>
    <Action label="Edit message" plain disabled={busy} onPress={editMessage}/>
  </>;
  return <>
    <Text accessibilityRole="header" style={s.title}>{follow?'Reply to your minister':reroute?'Choose another minister':'A step of faith'}</Text>
    {reroute?<Text style={s.body}>Write a new message. Sending it withdraws your previous request. Your previous minister may already have read it.</Text>:!follow&&<>
      <Text style={s.body}>Jesus, I turn to you and trust you with my life. Forgive me, guide me and teach me to follow you. Amen.</Text>
      <Text style={s.note}>Read John 1:35–42 today, then Luke 11:1–4 when you are ready. You can pray without contacting anyone. If you send a message, replies appear in Your requests.</Text>
    </>}
    {!ministers.length?<Text style={s.body}>No minister is available right now. You can return here later.</Text>:
      adult!==true?<><Text style={s.body}>Direct messages are for adults aged 18 or older.</Text>
      {adult===false?<Text style={s.note}>Keep praying and reading here. Ask a parent, carer or trusted adult to help you reach a safeguarding lead.</Text>:
        <><Action label="I’m 18 or older" onPress={()=>setAdult(true)}/>
        <Action label="I’m younger or unsure" plain onPress={()=>setAdult(false)}/></>}</>:
      <>
      {ministers.map(m=><Action key={m.key} plain={m.key!==minister} label={m.name+' · '+m.ministry}
        disabled={busy} onPress={()=>{setMinister(m.key);setConsent(false);}}/>)}
      {selected&&<>
        <Text style={s.note}>Keep personal contact details out of your message.</Text>
        <TextInput accessibilityLabel="Message for your minister" value={message} onChangeText={v=>{setMessage(v);setConsent(false);}}
          maxLength={800} multiline style={s.input} editable={!busy} textAlignVertical="top" placeholder="What would you like to share?"/>
        {!follow&&<Action label={preferences?'Hide reply preferences':'Reply preferences (optional)'} plain onPress={()=>setPreferences(!preferences)}/>}
        {!follow&&preferences&&<>
          <Text style={s.note}>Preferred language and time of day (UTC). Tap a choice again to clear it. Response times vary.</Text>
          {['English','French','Yoruba','Igbo','Hausa','Portuguese','Spanish'].map(v=><Action label={v} key={v} plain={language!==v} onPress={()=>setLanguage(language===v?'':v)}/>)}
          {['Morning','Afternoon','Evening'].map(v=><Action label={v} key={v} plain={period!==v} onPress={()=>setPeriod(period===v?'':v)}/>)}
        </>}
        <Action label="Review message" disabled={!message.trim()||busy} onPress={()=>{setConsent(false);setPreview(true);}}/>
      </>}
      </>}
    <Action label={reroute?'Keep original request':follow?'Cancel':'Done'} plain disabled={busy} onPress={cancel}/>
  </>;
}
const s=StyleSheet.create({
  flex:{flex:1},page:{flex:1,backgroundColor:'#FFF'},wrap:{alignSelf:'center',width:'100%',maxWidth:580,padding:24,gap:16,flexGrow:1,justifyContent:'center'},
  title:{fontFamily:'Newsreader',fontSize:23,lineHeight:30,color:'#121A34',marginVertical:12},
  row:{flexDirection:'row',gap:12,alignItems:'center',paddingVertical:10,minHeight:48},
  body:{fontFamily:'DMSans',fontSize:16,lineHeight:24,color:'#121A34'},
  input:{fontFamily:'DMSans',fontSize:16,lineHeight:24,color:'#121A34',padding:14,minHeight:120,borderRadius:16,borderColor:'#94A5D8',borderWidth:1},
  note:{fontFamily:'DMSans',fontSize:15,lineHeight:22,color:'#51607C'},panel:{padding:14,gap:12,borderRadius:18,backgroundColor:'#F3F6FC'},
  label:{fontFamily:'DMBold',fontSize:16,lineHeight:23,color:'#121A34'},white:{color:'#FFF'},colour:{color:iris},
  button:{alignItems:'center',justifyContent:'center',backgroundColor:iris,padding:14,minHeight:52,borderRadius:26},
  plain:{backgroundColor:'#F3F6FC'},disabled:{opacity:.55}
});
