import React,{useEffect,useState,useRef} from 'react';
import {Alert,AppState,Linking,Pressable,Share,StyleSheet,Text,TextInput,View} from 'react-native';
import {publicPage} from './release.mjs';

const path='/api/partners';
const when=value=>new Date(value).toLocaleString();
function Action({label,disabled,onPress,soft=false}) {
  return <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled}
    accessibilityState={{disabled:!!disabled}} style={[s.btn,soft&&s.soft,disabled&&s.disabled]}>
    <Text style={[s.label,soft?s.blue:s.white]}>{label}</Text>
  </Pressable>;
}

function Responses({item:r,confirm}) {
  if(!r.feeling||!r.moment)return null;
  const state=r.callState;
  const reply=(action,label,message)=><Action soft label={label} onPress={()=>
    confirm(label,message,{action,id:r.linkId,moment:r.moment,...(action==='reschedule'?{at:Date.now()+3600000}:{})})}/>;
  return <>
    <Text style={s.note}>Visible until {when(r.sharedUntil)}</Text>
    {r.prayed?<Text style={s.body}>{r.owner?'“I’m praying for you.”':'Prayer note sent.'}</Text>:
      !r.owner&&reply('pray','I’m praying for you','Send this prayer note?')}
    {r.asked?<Text style={s.body}>{r.owner?'“How are you doing now?”':'Check-in sent.'}</Text>:
      !r.owner&&reply('check','How are you doing now?','Send this check-in?')}
    {state?<Text style={s.body}>{state==='requested'?(r.owner?'Your partner would like to call.':'Call requested.'):
      state==='proposed'?'Suggested call · '+when(r.callAt):
      state==='agreed'?'Call agreed · '+when(r.callAt)+'. Use a contact you already trust.':'Call declined.'}</Text>:
      !r.owner&&reply('call','Request a call','No phone number will be shared.')}
    {(state==='requested'&&r.owner||state==='proposed'&&!r.owner&&Date.parse(r.callAt)>Date.now())&&<>
      {reply('acceptCall','Accept call','Use contact details you already know.')}
      {reply('declineCall','Decline call','Your partner will see that you declined.')}
    </>}
    {state==='requested'&&r.owner&&Date.parse(r.sharedUntil)>Date.now()+3600000&&
      reply('reschedule','Suggest an hour from now','Your partner can accept or decline.')}
  </>;
}

export function Partners({account,media,onSkip}) {
  const [links,setLinks]=useState([]);
  const [blocks,setBlocks]=useState([]);
  const [name,setName]=useState('');
  const [code,setCode]=useState('');
  const [quiet,setQuiet]=useState(false);
  const [restricted,setRestricted]=useState(false);
  const [invite,setInvite]=useState('');
  const [accepting,setAccepting]=useState(false);
  const [paste,setPaste]=useState('');
  const [status,setStatus]=useState('busy');
  const [hidden,setHidden]=useState(false);
  const task=useRef(null);
  const owner=links.find(item=>item.owner),busy=status==='busy';
  const web=publicPage(account.base,'/Promises.html#partners');
  const prefix=web?web.split('#')[0]+'#partner=':null;
  const token=prefix&&paste.startsWith(prefix)?paste.slice(prefix.length):'';
  const ready=/^[a-f0-9]{64}$/.test(token);
  const nameField=<TextInput accessibilityLabel="First name to share" editable={!busy}
    placeholder="First name to share" placeholderTextColor="#586788" autoCorrect={false} style={s.input}
    value={name} maxLength={50} onChangeText={setName}/>;
  async function load(body,background=false) {
    if(task.current){
      if(background||!task.current.silent)return;
      task.current.abort();
    }
    const ctrl=task.current=new AbortController();
    ctrl.silent=background;
    if(!background)setStatus('busy');
    try {
      if(body) {
        if(body.action==='share'){
          const prepared=await account.api(path,'POST',{...body,action:'prepare'},ctrl.signal);
          if(ctrl.signal.aborted)return;
          body={...body,token:prepared.token};
        }
        const result=await account.api(path,'POST',body,ctrl.signal);
        if(ctrl.signal.aborted)return;
        if(body.action==='invite'&&prefix&&/^[a-f0-9]{64}$/.test(result?.token))setInvite(prefix+result.token);
        else if(['stop','accept','quiet'].includes(body.action))setInvite('');
        if(['accept','decline','quiet'].includes(body.action)){setAccepting(false);setPaste('');}
        if(body.action==='share'&&result.shared)Alert.alert('Feeling shared with your prayer partner.');
        if(body.action==='decline')Alert.alert('Invitation closed.');
        setName('');setCode('');
      }
      const data=await account.api(path,'GET',undefined,ctrl.signal);
      if(ctrl.signal.aborted)return;
      if(!Array.isArray(data?.links))throw Error();
      setLinks(data.links);setBlocks(data.blocks||[]);setQuiet(!!data.quiet);setRestricted(!!data.consentRequired);setStatus('ready');
      if(!data.links.some(link=>link.owner&&link.pending))setInvite('');
    } catch(err) {
      if(!ctrl.signal.aborted){
        setLinks([]);setBlocks([]);
        setStatus(body?.action==='verify'&&err.status===409?'Check the code and confirmation expiry.':
          body?.action==='share'&&err.status===409?'Your partner or sharing permission changed. Confirm a new check-in.':
          err.status===409?'Check the invitation or refresh your partners.':
          err.status===400?'Check the name or invitation and try again.':'Couldn’t confirm your partnership. Refresh to try again.');
      }
    } finally {if(task.current===ctrl)task.current=null;}
  }
  useEffect(()=>{
    load();
    const listener=AppState.addEventListener('change',next=>{
      if(next==='active'){setHidden(false);load();}
      else setHidden(true);
    });
    return ()=>{listener?.remove();task.current?.abort();task.current=null;};
  },[account.userId]);
  useEffect(()=>{
    if(hidden||!links.length||status!=='ready'||accepting)return;
    const repeat=setInterval(()=>load(null,true),12000);
    return ()=>clearInterval(repeat);
  },[hidden,links.length,status,accepting,account.userId]);
  function confirm(title,message,action,destructive=false) {
    Alert.alert(title,message,[{text:'Cancel',style:'cancel'},{text:'Confirm',style:destructive?'destructive':'default',onPress:()=>load(action)}]);
  }
  const end=p=>confirm('Stop sharing?', 'This clears the shared status and ends this invitation or partnership.',
    {action:'stop',id:p.linkId},true);
  const block=p=>confirm('Block '+p.name+'?', 'This ends partnerships in both directions and prevents new invitations between these accounts until you unblock them.',
    {action:'block',id:p.linkId},true);
  const share=scope=>confirm('Share with '+owner.name+'?', 'Only “'+media.label+'” will be visible for up to 24 hours.'+
    (scope==='week'?' Permission lasts seven days. You still choose each feeling and may skip any check-in.':''),
    {action:'share',id:owner.linkId,moodId:media.id,confirmedAt:media.confirmedAt,scope});
  const verify=item=>Date.parse(item.expiresAt)<=Date.now()?<Text style={s.body}>The confirmation period has expired.</Text>:
    item.owner?<>
      <Text style={s.label}>Is this {item.name}?</Text>
      <Text style={s.body}>Ask for their code through a contact you already trust. Names alone can be copied.</Text>
      <TextInput accessibilityLabel="Confirmation code" style={s.input} autoCorrect={false} autoCapitalize="characters"
        placeholder="Eight-character code" placeholderTextColor="#586788" value={code} maxLength={8} onChangeText={v=>setCode(v.trim())}/>
      <Action label="Confirm this friend" disabled={!account.adFree||!/^[a-f0-9]{8}$/i.test(code)}
        onPress={()=>load({action:'verify',id:item.linkId,code})}/>
    </>:<>
      <Text style={s.label}>Waiting for {item.name}</Text>
      <Text style={s.body}>Give this code to the person you know through a trusted channel. It expires {when(item.expiresAt)}. No feelings are shared yet.</Text>
      <Text selectable style={s.label}>{item.verificationCode?.toUpperCase()}</Text>
    </>;
  if(hidden)return <Text style={s.note}>Prayer partner</Text>;
  return <>
    <Text style={s.title} accessibilityRole="header">Prayer partner</Text>
    {busy?<Text style={s.note}>Checking invitations…</Text>:status!=='ready'?<Text accessibilityRole="alert" style={s.body}>{status}</Text>:
    restricted?<>
      <Text style={s.body}>Review the current terms before sharing. You can stop sharing at any time.</Text>
      {links.map(r=><View key={r.id} style={s.box}>
        <Text style={s.label}>{r.name||'Invitation'}</Text>
        <Action label={r.pending?'Cancel invitation':'End partnership'} soft onPress={()=>end(r)}/>
        {!r.pending&&<Action label="Block partner" soft onPress={()=>block(r)}/>}
      </View>)}
      {!quiet&&<Action label="End all connections quietly" soft onPress={()=>confirm('End all connections?',
        'All links and call requests close without sending a notice.',{action:'quiet'},true)}/>}
    </>:accepting?<>
      <Text style={s.body}>Accept only if you know the sender. They’ll see your chosen name and need your confirmation code before sharing.</Text>
      <TextInput accessibilityLabel="Invitation link" style={s.input} autoCorrect={false} autoCapitalize="none"
        placeholder="Paste the private link" placeholderTextColor="#586788" maxLength={220}
        value={paste} onChangeText={v=>setPaste(v.trim())}/>
      {nameField}
      <Action label="Accept invitation" disabled={!ready||!name.trim()} onPress={()=>load({action:'accept',token,name:name.trim()})}/>
      <Action soft label="Decline invitation" disabled={!ready} onPress={()=>confirm('Decline invitation?','This link will stop working.',{action:'decline',token},true)}/>
      <Action soft label="Cancel" onPress={()=>{setAccepting(false);setPaste('');setName('');}}/>
    </>:<>
      {quiet?<><Text style={s.body}>All connections have ended. Nobody was notified. Nothing will be shared when you return.</Text>
        <Action label="Allow new invitations" onPress={()=>load({action:'return'})}/></>:
      owner?<View style={s.box}>
        {owner.pending?<><Text style={s.body}>{Date.parse(owner.expiresAt)>Date.now()?'Your invitation is waiting for an answer.':'This invitation has expired.'}</Text>
          {!!invite&&Date.parse(owner.expiresAt)>Date.now()&&<Action label="Share your private link" onPress={async()=>{
            try{await Share.share({message:invite});}catch{Alert.alert('Unable to share the invitation.');}
          }}/>}</>:owner.unverified?verify(owner):<>
          <Text style={s.label}>{owner.name}</Text>
          <Text style={s.note}>{owner.ghost?(owner.seenAt?'Ghost Mode is on. Your partner acknowledged your notice.':'Ghost Mode is on. No acknowledgement yet.'):
            owner.feeling?'Last shared · '+owner.feeling:'You choose which feeling to share after a check-in.'}</Text>
          <Responses item={owner} confirm={confirm}/>
          {owner.weekUntil&&<><Text style={s.body}>Permission ends {when(owner.weekUntil)}. Choose each feeling separately.</Text>
            <Action label="Stop seven-day sharing" soft onPress={()=>load({action:'revoke',id:owner.linkId})}/></>}
          {!owner.ghost&&account.adFree&&media&&!media.reopened&&media.confirmedAt>0&&<>
            {Date.now()-media.confirmedAt<=900000?<>
              <Action label={'Share “'+media.label+'”'} onPress={()=>share(owner.weekUntil?'continue':'once')}/>
              {!owner.weekUntil&&<Action soft label="Agree and share for 7 days" onPress={()=>share('week')}/>}
            </>:<Text style={s.note}>Confirm a new check-in to share.</Text>}
            {!!onSkip&&<Action soft label="Skip this check-in" onPress={onSkip}/>}
          </>}
          {(account.adFree||owner.ghost)&&<Action label={owner.ghost?'Turn off Ghost Mode':'Turn on Ghost Mode'} soft
            onPress={()=>owner.ghost?load({action:'visible',id:owner.linkId}):confirm('Take time away?',
              owner.name+' will see a notice. Your shared feeling and call requests will be cleared.',{action:'ghost',id:owner.linkId})}/>}
          {!!owner.feeling&&!owner.ghost&&<Action label="Clear shared feeling" soft onPress={()=>load({action:'clear',id:owner.linkId})}/>}
        </>}
        {!owner.pending&&<Action label="Block partner" soft onPress={()=>block(owner)}/>}
        <Action label={owner.pending?'Cancel invitation':owner.unverified?'Revoke invitation':'End partnership'} soft onPress={()=>end(owner)}/>
      </View>:account.adFree&&prefix?<><Text style={s.body}>Invite someone you trust. The one-use link expires after 24 hours.</Text>
        {nameField}
        <Action label="Create private link" disabled={!name.trim()} onPress={()=>load({action:'invite',name:name.trim()})}/>
      </>:null}
      {links.filter(link=>!link.owner).map(item=><View key={item.id} style={s.box}>
        {item.unverified?verify(item):<>
          <Text style={s.label}>Praying with {item.name}</Text>
          <Text style={s.body}>{item.ghost?'I’m taking some time offline. I’ll reach out when I’m ready.':item.feeling||'No feeling shared yet'}</Text>
          {item.ghost&&item.noticeId&&(item.seenAt?<Text style={s.note}>Notice acknowledged</Text>:
            <Action label="Acknowledge notice" onPress={()=>confirm('Acknowledge notice?',item.name+' will see that you’ve read their notice.',{action:'ack',id:item.noticeId})}/>)}
          <Responses item={item} confirm={confirm}/>
        </>}
        <Action label="Block partner" soft onPress={()=>block(item)}/>
        <Action label="Leave partnership" soft onPress={()=>end(item)}/>
      </View>)}
      {blocks.length>0&&<Text style={s.label} accessibilityRole="header">Blocked partners</Text>}
      {blocks.map(item=><Action key={item.id} soft label={'Unblock '+item.label} onPress={()=>
        confirm('Unblock '+item.label+'?', 'Sharing stays off until you agree to a new invitation.',{action:'unblock',id:item.id})}/>)}
      {!quiet&&prefix&&<Action label="I have an invitation" soft onPress={()=>{setName('');setAccepting(true);}}/>}
      {!quiet&&<Action label="End all connections quietly" soft onPress={()=>confirm('End all connections?',
        'All links, feelings and call requests close without a notice. Friends may notice the connection is gone.',{action:'quiet'},true)}/>}
    </>}
    {!busy&&(!accepting||status!=='ready')&&<Action label="Refresh partners" soft onPress={()=>load()}/>}
    {web&&account.adFree&&<Action label="Open partners in browser" soft
      onPress={()=>Linking.openURL(web).catch(()=>Alert.alert('Your browser couldn’t open.'))}/>}
  </>;
}
const s=StyleSheet.create({
  title:{fontFamily:'Newsreader',fontSize:23,lineHeight:30,color:'#121A34',marginVertical:12},
  label:{fontFamily:'DMBold',fontSize:16,color:'#121A34'},body:{fontFamily:'DMSans',fontSize:17,color:'#121A34',lineHeight:24},
  note:{fontFamily:'DMSans',fontSize:15,color:'#52617B',lineHeight:22},white:{color:'white'},blue:{color:'#3445CB'},
  box:{gap:12,padding:16,borderRadius:22,backgroundColor:'#F3F6FC'},
  btn:{minHeight:52,padding:14,backgroundColor:'#3445CB',alignItems:'center',justifyContent:'center',borderRadius:28},
  disabled:{opacity:.55},soft:{backgroundColor:'#EDF1FF'},
  input:{fontFamily:'DMSans',fontSize:16,padding:14,color:'#121A34',borderWidth:1,borderRadius:16,borderColor:'#96A6CB'}
});
