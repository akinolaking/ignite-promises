import {Artwork,artworkEnabled} from './artworkAssets';
import {sansFamily} from './typography';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Feather from './ScreenIcon';

const endpoint = '/api/ministry';
const iris = '#3445CB';
const contactDetails = /(?:https?:|www\.|[<>@]|\d(?:[\s()-]*\d){7})/i;
const emptyApplication = { name:'', ministry:'', proof:'letter', training:false, conduct:false };
const receipts = {
  accept:'Request accepted.', reply:'Reply sent.', escalate:'Safeguarding alerted.',
  returnCase:'Request returned. The member can choose another minister.',
  close:'Request closed.', submitResource:'Resource sent for review.',
  acceptInvite:'Ministry invitation accepted.', declineInvite:'Invitation declined.',
  apply:'Application submitted.', cancelApplication:'Application withdrawn.'
};
const labels = { open:'Awaiting acceptance', accepted:'Awaiting reply', responded:'Replied' };
const resourceStates={pending:'Awaiting review',published:'Published',rejected:'Changes needed',retired:'No longer published'};

function Button({ label, onPress, disabled=false, quiet=false }) {
  return <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress}
    style={[s.button,quiet&&s.quiet,disabled&&s.disabled]}>
    <Text style={[s.label,quiet?s.accent:s.white]}>{label}</Text>
  </Pressable>;
}
function Check({ label, checked, toggle, disabled=false }) {
  return <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{checked,disabled}}
    disabled={disabled} onPress={toggle} style={s.check}>
    <Feather name={checked?'check-square':'square'} size={22} color={iris}/>
    <Text style={[s.body,s.flex]}>{label}</Text>
  </Pressable>;
}
function Field({ label, value, change, limit, disabled, multiline=false }) {
  return <View style={s.field}>
    <Text style={s.label}>{label}</Text>
    <TextInput accessibilityLabel={label} value={value} onChangeText={change} maxLength={limit}
      editable={!disabled} autoComplete="off" multiline={multiline}
      style={[s.input,multiline&&s.multiline]} textAlignVertical={multiline?'top':'center'}/>
  </View>;
}
function confirm(title, description, label, action) {
  Alert.alert(title,description,[{text:'Cancel',style:'cancel'},{text:label,onPress:action}]);
}
function dateLabel(value) {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? date.toLocaleString('en-GB') : '';
}

export function MinisterConsole({ account, backRef, onBack, onBusy, applicationOnly=false, hasInvitation=false, onAccessChange, onNotices, onReauthenticate }) {
  const { api,userId,paused } = account;
  const [view,setView] = useState('inbox');
  const [data,setData] = useState(null);
  const [entry,setEntry] = useState(null);
  const [caseId,setCaseId] = useState('');
  const [reply,setReply] = useState('');
  const [resource,setResource] = useState({title:'',content:''});
  const [application,setApplication] = useState(null);
  const [applicationDraft,setApplicationDraft] = useState(emptyApplication);
  const [induction,setInduction] = useState(false);
  const [busy,setBusy] = useState(false);
  const [status,setStatus] = useState('');
  const [receipt,setReceipt] = useState('');
  const accessChange=useRef(onAccessChange);
  useLayoutEffect(()=>{accessChange.current=onAccessChange;},[onAccessChange]);
  const pending = useRef(null);
  const active = useRef(false);
  const writing = useRef(false);
  const currentCase = data?.cases?.find(row=>row.id===caseId);

  const notifyWriting = useCallback(value=>{
    if(writing.current===value)return;
    writing.current=value;
    onBusy?.(value);
  },[onBusy]);

  const forget = useCallback(() => {
    setData(null);
    setCaseId('');
    setReply('');
    setResource({title:'',content:''});
    setApplication(null);
    setApplicationDraft(emptyApplication);
    setInduction(false);
    setView('inbox');
  },[]);

  const run = useCallback(async (command, next=applicationOnly&&!hasInvitation?'application':'inbox') => {
    if(!active.current || pending.current || !userId || paused)return;
    const controller=pending.current=new AbortController();
    const call=(method,body)=>api(endpoint,method,body,controller.signal);
    const current=()=>active.current && pending.current===controller && !controller.signal.aborted;
    let committed=false;
    setBusy(true);
    setStatus('');
    if(command)notifyWriting(true);
    try {
      if(command){
        await call('POST',command);
        committed=true;
        if(!current())return;
        forget();
      }
      // A member accepting an invitation must re-enter through the verified
      // workspace list. Do not read a private inbox in the application flow.
      if(applicationOnly&&['acceptInvite','declineInvite'].includes(command?.action)){
        await accessChange.current?.();
        if(current())setReceipt(receipts[command.action]);
        return;
      }
      if(command?.action==='declineInvite'){
        setEntry('unassigned');
      }else if(next==='application'){
        const result=await call('POST',{action:'application'});
        if(!current())return;
        setData(null);
        setApplication(result?.application||null);
        setView('application');
        setEntry(null);
      }else{
        const result=await call('GET');
        if(!current())return;
        if(applicationOnly&&!result?.invitation){
          forget();
          setEntry('refresh');
          setStatus('Your ministry access has changed. Check your account settings.');
          accessChange.current?.();
          return;
        }
        if(!result?.invitation&&!Array.isArray(result?.cases))throw Error('Invalid ministry response');
        setData(applicationOnly?{invitation:result.invitation}:result);
        const accepted=command?.action==='accept'&&result.cases?.some(row=>row.id===command.id&&row.status==='accepted');
        setCaseId(accepted?command.id:'');
        setView(accepted?'case':'inbox');
        setEntry(null);
        setInduction(false);
      }
      if(committed)setStatus(receipts[command.action]);
    }catch(error){
      if(!current())return;
      if(committed){
        setEntry('refresh');
        setStatus(receipts[command.action]+' Refresh to check your current access.');
      }else if([401,403,404,409].includes(error?.status)){
        forget();
        if(error.status===401||error.code==='mfa_required'){
          setEntry('mfa');
          setStatus('Sign in again with two-step verification to continue.');
        }else if(error.code==='consent_required'){
          setEntry(process.env.EXPO_PUBLIC_PROMISES_MINISTRY_APPLICATION_V3==='true'?'consent':'refresh');
          setStatus('Review the terms and privacy notice under Privacy and AI before applying.');
        }else if(error.code==='staff_required'){
          accessChange.current?.();
          setEntry(next==='application'?'restricted':'unassigned');
          setStatus(next==='application'?'Ministry applications are unavailable for this account.':'This account has no current ministry assignment.');
        }else{
          setEntry('refresh');
          setStatus('Your inbox has changed. Refresh to see the latest requests.');
        }
      }else if(command&&![400,429].includes(error?.status)){
        forget();
        setEntry('refresh');
        setStatus('Couldn’t confirm this change. Check the latest status before sending it again.');
      }else{
        if(!command){forget();setEntry('refresh');}
        setStatus(command?'Check the submission or try again later.':'Couldn’t load ministry access. Check your connection and try again.');
      }
    }finally{
      if(current()){
        pending.current=null;
        setBusy(false);
        if(command)notifyWriting(false);
      }
    }
  },[api,userId,paused,forget,notifyWriting,applicationOnly,hasInvitation]);

  useEffect(()=>{
    if(receipt)return;
    active.current=!!userId&&!paused&&(!AppState.currentState||AppState.currentState==='active');
    if(active.current)void run();
    const listener=AppState.addEventListener('change',state=>{
      if(state==='active'){
        if(active.current||!userId||paused)return;
        active.current=true;
        void run();
      }else{
        active.current=false;
        pending.current?.abort();
        pending.current=null;
        notifyWriting(false);
        forget();
        setBusy(false);
        setEntry(null);
        setStatus('');
      }
    });
    return ()=>{
      active.current=false;
      listener.remove();
      pending.current?.abort();
      pending.current=null;
      notifyWriting(false);
    };
  },[run,userId,paused,forget,notifyWriting,receipt]);

  function leaveSubview(){
    if(applicationOnly)return onBack();
    setView('inbox');
    setCaseId('');
    setReply('');
    setResource({title:'',content:''});
    setApplicationDraft(emptyApplication);
    setInduction(false);
    setStatus('');
    if(view==='application')void run();
  }
  function back(){
    if(busy)return;
    if(view==='reply')return setView('case');
    if(view==='inbox')return onBack();
    const dirty=reply.trim()||resource.title.trim()||resource.content.trim()||
      applicationDraft.name.trim()||applicationDraft.ministry.trim()||applicationDraft.training||applicationDraft.conduct;
    if(dirty)return confirm('Discard your draft?','Your changes haven’t been sent.','Discard draft',leaveSubview);
    leaveSubview();
  }
  useLayoutEffect(()=>{
    if(!backRef)return;
    backRef.current=back;
    return ()=>{backRef.current=null;};
  });

  const send=(action,details)=>run({action,...details});
  const applicationField=(key,value)=>setApplicationDraft(draft=>({...draft,[key]:value}));
  function apply(){
    const {name,ministry,proof,training,conduct}=applicationDraft;
    if(!name.trim()||!ministry.trim()||!training||!conduct)return;
    if(contactDetails.test(name+' '+ministry)){
      setStatus('Use plain text without links or contact details.');
      return;
    }
    confirm('Submit for independent review?','Your name, ministry and declarations will go to an authorised reviewer.','Submit application',
      ()=>run({action:'apply',name:name.trim(),ministry:ministry.trim(),proof,training,conduct},'application'));
  }
  function sendResource(){
    const title=resource.title.trim(),content=resource.content.trim();
    if(!title||!content)return;
    if(contactDetails.test(title+' '+content)){
      setStatus('Use plain text without links or contact details.');
      return;
    }
    confirm('Submit this resource?','A reviewer will decide whether to publish it to members.','Submit for review',()=>send('submitResource',{title,content}));
  }

  if(!userId||paused)return <Text style={s.body}>Sign in to access your assigned requests.</Text>;
  const invitation=data?.invitation;
  return <View style={s.content} accessibilityState={{busy}}>
    {busy&&<ActivityIndicator color={iris} accessibilityLabel="Checking ministry access"/>}
    {!!receipt&&<>
      {artworkEnabled&&receipt===receipts.apply&&<Artwork id="ministry-application" style={{width:94,height:94,alignSelf:"center",borderRadius:18}}/>}
      <Text style={s.body} accessibilityLiveRegion="polite">{receipt}</Text>
      <Button label="Back to account settings" quiet disabled={busy} onPress={back}/>
    </>}
    {!!status&&<Text style={s.note} accessibilityRole="alert" accessibilityLiveRegion="polite">{status}</Text>}
    {view==='inbox'&&invitation&&<>
      <Text accessibilityRole="header" style={s.title}>Ministry invitation</Text>
      <Text style={s.body}>{invitation.name} · {invitation.ministry}</Text>
      <Text style={s.note}>
        Your name and ministry will appear in Prayer and follow-up. Access lasts {invitation.days||30} days.
        {dateLabel(invitation.expires)?' Respond by '+dateLabel(invitation.expires)+'.':''}
      </Text>
      <Check label="I completed safeguarding induction and agree to the ministry code of conduct."
        checked={induction} toggle={()=>setInduction(value=>!value)} disabled={busy}/>
      <Button label="Accept invitation" disabled={busy||!induction}
        onPress={()=>send('acceptInvite',{id:invitation.id,induction:true})}/>
      <Button label="Decline invitation" quiet disabled={busy} onPress={()=>confirm('Decline this invitation?',
        'You can ask an administrator for a new invitation later.','Decline invitation',()=>send('declineInvite',{id:invitation.id}))}/>
    </>}
    {view==='inbox'&&!invitation&&applicationOnly&&!receipt&&entry&&<>
      {entry==='mfa'?<Button label={process.env.EXPO_PUBLIC_PROMISES_MINISTRY_APPLICATION_V3==='true'?'Sign out and sign in with email code':'Sign out'} quiet disabled={busy} onPress={process.env.EXPO_PUBLIC_PROMISES_MINISTRY_APPLICATION_V3==='true'&&onReauthenticate?onReauthenticate:account.signOut}/>:entry==='consent'?<Button label="Review terms and privacy" disabled={busy} onPress={onNotices}/>:
        <Button label="Check again" disabled={busy} onPress={()=>run()}/>}
      <Button label="Back to account settings" quiet disabled={busy} onPress={back}/>
    </>}
    {view==='inbox'&&!invitation&&!applicationOnly&&<>
      <Text accessibilityRole="header" style={s.title}>Your assignments</Text>
      {data?.cases?.length===0&&<>{artworkEnabled&&!busy&&!status&&<Artwork id="ops-care-inbox" style={{width:92,height:92,borderRadius:18,alignSelf:"center"}}/>}<Text style={s.body}>No requests need a reply.</Text></>}
      {data?.cases?.map(row=><Pressable key={row.id} accessibilityRole="button" disabled={busy} style={s.panel}
        onPress={()=>{setCaseId(row.id);setReply('');setStatus('');setView('case');}}>
        <Text style={s.label}>{'Request '+row.id.slice(0,8).toUpperCase()}</Text>
        <Text style={s.note}>{[labels[row.status],dateLabel(row.createdAt)].filter(Boolean).join(' · ')}</Text>
      </Pressable>)}
      {(data||entry)&&<Button label={data?'Refresh requests':'Check for requests'} quiet disabled={busy} onPress={()=>run()}/>}
      {entry==='unassigned'&&<Button label="Apply or check application" disabled={busy} onPress={()=>run(null,'application')}/>}
      {entry==='mfa'&&<Button label="Sign out" quiet disabled={busy} onPress={account.signOut}/>}
      {data&&<Button label="Share a resource" quiet disabled={busy} onPress={()=>{setView('resource');setStatus('');}}/>}
    </>}
    {view==='case'&&currentCase&&<>
      <Text accessibilityRole="header" style={s.title}>Request {currentCase.id.slice(0,8).toUpperCase()}</Text>
      <Text style={s.note}>{[labels[currentCase.status],dateLabel(currentCase.createdAt)].filter(Boolean).join(' · ')}</Text>
      {currentCase.due&&currentCase.status!=='responded'&&<Text style={s.note}>Response due {dateLabel(currentCase.due)}</Text>}
      {currentCase.status==='open'&&<>
        <Text style={s.body}>Accept the request to see the member’s message. Keep replies in Promises.</Text>
        <Button label="Accept request" disabled={busy} onPress={()=>send('accept',{id:currentCase.id})}/>
      </>}
      {currentCase.status==='accepted'&&<>
        {!!(currentCase.language||currentCase.window)&&<Text style={s.note}>
          Requested · {[currentCase.language,currentCase.window&&currentCase.window+' UTC'].filter(Boolean).join(' · ')}
        </Text>}
        {Array.isArray(currentCase.turns)&&currentCase.turns.map((turn,i)=><View key={i} style={s.panel}>
          <Text style={s.label}>Earlier message</Text><Text style={s.body}>{turn.message}</Text>
          <Text style={s.label}>Your reply</Text><Text style={s.body}>{turn.reply}</Text>
        </View>)}
        <View style={s.panel}><Text style={s.label}>Member’s message</Text><Text style={s.body}>{currentCase.message}</Text></View>
        <Field label="In-app reply" value={reply} change={setReply} limit={1000} disabled={busy} multiline/>
        <Button label="Review reply" disabled={busy||!reply.trim()} onPress={()=>{setStatus('');setView('reply');}}/>
      </>}
      {['open','accepted'].includes(currentCase.status)&&<>
        <Button label="Alert safeguarding" quiet disabled={busy} onPress={()=>confirm('Alert safeguarding?',
          'Only the reference, status and timing will be shared.','Send alert',()=>send('escalate',{id:currentCase.id}))}/>
        <Button label="Return request" quiet disabled={busy} onPress={()=>confirm('Return this request?',
          'The messages leave your inbox and the member can choose another minister.','Return request',()=>send('returnCase',{id:currentCase.id}))}/>
      </>}
      {currentCase.status==='responded'&&<Button label="Close request" quiet disabled={busy} onPress={()=>confirm('Close this completed request?',
        'This removes the request from your active inbox.','Close request',()=>send('close',{id:currentCase.id}))}/>}
      <Button label="Back to assignments" quiet disabled={busy} onPress={back}/>
    </>}
    {view==='reply'&&currentCase?.status==='accepted'&&<>
      <Text accessibilityRole="header" style={s.title}>Review your reply</Text>
      <Text style={s.note}>Your reply goes to the person who asked for support.</Text>
      <View style={s.panel}><Text style={s.body}>{reply}</Text></View>
      <Button label="Send reply" disabled={busy||!reply.trim()} onPress={()=>send('reply',{id:currentCase.id,reply:reply.trim()})}/>
      <Button label="Back to reply" quiet disabled={busy} onPress={back}/>
    </>}
    {view==='application'&&<>
      <Text accessibilityRole="header" style={s.title}>{process.env.EXPO_PUBLIC_PROMISES_MINISTRY_APPLICATION_V3==='true'?'Apply to serve as a minister':'Ministry application'}</Text>
      {application?<>
        <Text style={s.label}>{application.name} · {application.ministry}</Text>
        <Text style={s.note}>{application.correction?
          'A reviewer asked you to check your '+application.correction+'. Withdraw this application before applying again.':
          'Awaiting independent checks. Check here for your invitation.'}</Text>
        <Button label={application.correction?'Withdraw and correct':'Withdraw application'} quiet disabled={busy}
          onPress={()=>confirm('Withdraw this application?','A reviewer will no longer see it.','Withdraw application',
            ()=>run({action:'cancelApplication',id:application.id},'application'))}/>
      </>:<>
        <Text style={s.note}>Leave out referee names, documents and contact details. Send proof separately to an authorised reviewer.</Text>
        <Field label="Display name" value={applicationDraft.name} change={value=>applicationField('name',value)} limit={80} disabled={busy}/>
        <Field label="Ministry or church" value={applicationDraft.ministry} change={value=>applicationField('ministry',value)} limit={100} disabled={busy}/>
        <Text style={s.label}>How can a reviewer verify your affiliation?</Text>
        {[['letter','Signed ministry letter'],['directory','Church directory']].map(([value,label])=><Check key={value} label={label}
          checked={applicationDraft.proof===value} toggle={()=>applicationField('proof',value)} disabled={busy}/>)}
        <Check label="I have completed safeguarding training and can provide a reference for independent checks."
          checked={applicationDraft.training} toggle={()=>applicationField('training',!applicationDraft.training)} disabled={busy}/>
        <Check label="I am 18 or older. I agree to protect confidentiality, use in-app replies and return conflicts."
          checked={applicationDraft.conduct} toggle={()=>applicationField('conduct',!applicationDraft.conduct)} disabled={busy}/>
        <Button label="Apply for review" disabled={busy||!applicationDraft.name.trim()||!applicationDraft.ministry.trim()||
          !applicationDraft.training||!applicationDraft.conduct} onPress={apply}/>
      </>}
      <Button label={applicationOnly?'Back to account settings':'Back to assignments'} quiet disabled={busy} onPress={back}/>
    </>}
    {view==='resource'&&<>
      <Text accessibilityRole="header" style={s.title}>Share a resource</Text>
      <Text style={s.note}>Write a short reflection or teaching in your own words. Leave out links and contact details.</Text>
      <Field label="Title" value={resource.title} change={title=>setResource(value=>({...value,title}))} limit={100} disabled={busy}/>
      <Field label="Reflection" value={resource.content} change={content=>setResource(value=>({...value,content}))}
        limit={3000} disabled={busy} multiline/>
      <Button label="Submit for review" disabled={busy||!resource.title.trim()||!resource.content.trim()} onPress={sendResource}/>
      {data?.resources?.map(item=><View key={item.id} style={s.panel}>
        <Text style={s.label}>{item.title}</Text><Text style={s.note}>{Object.hasOwn(resourceStates,item.status)?resourceStates[item.status]:'Status unavailable'}</Text>
        {item.status==='rejected'&&!!item.revision&&<Button label="Revise" quiet disabled={busy} onPress={()=>{
          const edit=()=>setResource({title:item.title,content:item.revision});
          if(resource.title.trim()||resource.content.trim())confirm('Replace this draft?','Your unsent changes will be discarded.','Replace draft',edit);
          else edit();
        }}/>}
      </View>)}
      <Button label="Back to assignments" quiet disabled={busy} onPress={back}/>
    </>}
  </View>;
}

const s=StyleSheet.create({
  content:{gap:14},field:{gap:7},flex:{flex:1},title:{fontFamily:sansFamily,fontSize:21,lineHeight:28,color:'#11162B'},
  body:{fontFamily:sansFamily,fontSize:16,lineHeight:24,color:'#11162B'},
  note:{fontFamily:sansFamily,fontSize:15,lineHeight:22,color:'#51607C'},
  panel:{padding:14,gap:8,borderRadius:18,backgroundColor:'#F1F3F9'},
  input:{fontFamily:sansFamily,fontSize:16,lineHeight:24,color:'#11162B',padding:14,minHeight:52,
    borderRadius:16,borderColor:'#94A5D8',borderWidth:1},
  multiline:{minHeight:120},label:{fontFamily:sansFamily,fontSize:16,lineHeight:23,color:'#11162B'},
  button:{alignItems:'center',justifyContent:'center',backgroundColor:iris,padding:14,minHeight:52,borderRadius:26},
  check:{flexDirection:'row',gap:12,alignItems:'center',paddingVertical:10,minHeight:48},
  white:{color:'#FFF'},accent:{color:iris},quiet:{backgroundColor:'#F1F3F9'},disabled:{opacity:.55}
});
