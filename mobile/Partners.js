import {Artwork,artworkEnabled} from './artworkAssets';
import {sansFamily} from './typography';
import React,{useEffect,useState,useRef} from 'react';
import {Alert,AppState,Linking,Pressable,Share,StyleSheet,Text,TextInput,View} from 'react-native';
import {SvgXml} from 'react-native-svg';
import Feather from './ScreenIcon';
import {birds,away,feeling,letter} from './careArt.mjs';
import {publicPage} from './release.mjs';
import {MoodFace} from './Feelings';

const path='/api/partners';
const when=value=>new Date(value).toLocaleString();
const awayText='I’m taking some time offline. I’ll reach out when I’m ready.';
function Action({label,disabled,onPress,soft=false,plain=false,danger=false}) {
  return <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled}
    accessibilityState={{disabled:!!disabled}} style={[s.btn,soft&&s.soft,plain&&s.plain,danger&&s.danger,disabled&&s.disabled]}>
    <Text style={[s.label,(soft||plain)&&!danger?s.blue:s.white]}>{label}</Text>
  </Pressable>;
}

function Initial({name}) {
  return <View style={s.initial} accessible={false}><Text style={s.name}>{Array.from(name||'')[0]?.toUpperCase()}</Text></View>;
}

function SharePreview({media,partner}) {
  return <>
    <View style={s.preview}>
      {artworkEnabled&&media.id?<MoodFace id={media.id} size={112}/>:<SvgXml xml={feeling} width={112} height={113}/>}
      <Text style={s.title}>{media.label}</Text>
      <Text style={s.note}>Your latest check-in</Text>
    </View>
    <Text style={s.body}>Only this feeling will be visible to {partner} for up to 24 hours. Your notes stay private.</Text>
  </>;
}

function Responses({item:r,confirm}) {
  if(!r.feeling||!r.moment)return null;
  const state=r.callState;
  const reply=(action,label,message)=><Action soft label={label} onPress={()=>
    confirm(label,message,{action,id:r.linkId,moment:r.moment,...(action==='reschedule'?{at:Date.now()+3600000}:{})})}/>;
  return <>
    <Text style={s.note}>Visible until {when(r.sharedUntil)}</Text>
    {r.prayed?<View style={s.reply}><Text style={s.body}>{r.owner?'“I’m praying for you.”':'Prayer note sent.'}</Text></View>:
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
  const active=useRef(true);
  const session=useRef(0);
  const [lastShare,setLastShare]=useState(null);
  const owner=links.find(item=>item.owner),busy=status==='busy';
  const web=publicPage(account.base,'/Promises.html#partners');
  const prefix=web?web.split('#')[0]+'#partner=':null;
  const token=prefix&&paste.startsWith(prefix)?paste.slice(prefix.length):'';
  const ready=/^[a-f0-9]{64}$/.test(token);
  const nameField=<TextInput accessibilityLabel="First name to share" editable={!busy}
    placeholder="First name to share" placeholderTextColor="#586788" autoCorrect={false} style={s.input}
    value={name} maxLength={50} onChangeText={setName}/>;
  async function load(body,background=false) {
    if(!active.current)return;
    if(body?.action==='share'&&(Date.now()-body.confirmedAt>900000||body.confirmedAt>Date.now())){
      Alert.alert('Confirm a new check-in to share.');
      return;
    }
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
          if(!/^[a-f0-9]{64}$/.test(prepared?.token))throw Error();
          body={...body,token:prepared.token};
        }
        const result=await account.api(path,'POST',body,ctrl.signal);
        if(ctrl.signal.aborted)return;
        if(body.action==='invite'&&prefix&&/^[a-f0-9]{64}$/.test(result?.token))setInvite(prefix+result.token);
        else if(['stop','accept','quiet'].includes(body.action))setInvite('');
        if(['accept','decline','quiet'].includes(body.action)){setAccepting(false);setPaste('');}
        if(body.action==='share'){
          if(result?.shared!==true)throw Error();
          setLastShare({id:body.id,at:body.confirmedAt});
          Alert.alert('Feeling shared with your prayer partner.');
        }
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
        setStatus(body?.action==='verify'&&err.status===409?'Check the code. It may have expired.':
          body?.action==='share'&&err.status===409?'Your sharing settings changed. Confirm a new check-in.':
          err.status===409?'Check the invitation or refresh your partners.':
          err.status===400?'Check the name or invitation and try again.':'Couldn’t confirm your partnership. Refresh to try again.');
      }
    } finally {if(task.current===ctrl)task.current=null;}
  }
  useEffect(()=>{
    active.current=true;
    load();
    const listener=AppState.addEventListener('change',next=>{
      if(next==='active'){active.current=true;setHidden(false);load();}
      else {
        active.current=false;
        session.current++;
        task.current?.abort();
        task.current=null;
        setHidden(true);
      }
    });
    return ()=>{active.current=false;session.current++;listener?.remove();task.current?.abort();task.current=null;};
  },[account.userId]);
  useEffect(()=>{
    if(hidden||!links.length||status!=='ready'||accepting)return;
    const repeat=setInterval(()=>load(null,true),12000);
    return ()=>clearInterval(repeat);
  },[hidden,links.length,status,accepting,account.userId]);
  function confirm(title,message,action,destructive=false) {
    const shown=session.current;
    Alert.alert(title,message,[{text:'Cancel',style:'cancel'},{text:'Confirm',style:destructive?'destructive':'default',
      onPress:()=>{if(session.current===shown)return load(action);}}]);
  }
  const end=p=>confirm('Stop sharing?', 'This ends the invitation or partnership and clears your shared feeling.',
    {action:'stop',id:p.linkId},true);
  const block=p=>confirm('Block '+p.name+'?', 'Your partnerships will end. Neither of you can send the other an invitation until you unblock them.',
    {action:'block',id:p.linkId},true);
  const share=scope=>confirm('Share with '+owner.name+'?', 'Only “'+media.label+'” will be visible for up to 24 hours. Your notes stay private.'+
    (scope==='week'?' Permission lasts seven days. You still choose each feeling and may skip any check-in.':''),
    {action:'share',id:owner.linkId,moodId:media.id,confirmedAt:media.confirmedAt,scope});
  const verify=item=>Date.parse(item.expiresAt)<=Date.now()?<Text style={s.body}>This confirmation code has expired.</Text>:
    item.owner?<>
      <View style={s.identity}><Feather name="link" size={22} color="#4148E8"/><Initial name={item.name}/></View>
      <Text style={[s.title,s.center]}>Is this {item.name}?</Text>
      <Text style={[s.body,s.center]}>Ask for their code using contact details you trust. Anyone can copy a name.</Text>
      <Text style={[s.note,s.center]}>Confirmation code</Text>
      <TextInput accessibilityLabel="Confirmation code" style={[s.input,s.code]} autoCorrect={false} autoCapitalize="characters"
        placeholder="Eight-character code" placeholderTextColor="#586788" value={code} maxLength={8} onChangeText={v=>setCode(v.trim())}/>
      <Text style={[s.note,s.center]}>Nothing has been shared yet.</Text>
      <Action label="Confirm this friend" disabled={!/^[a-f0-9]{8}$/i.test(code)}
        onPress={()=>load({action:'verify',id:item.linkId,code})}/>
    </>:<>
      <Text style={s.label}>Waiting for {item.name}</Text>
      <Text style={s.body}>Send this code using contact details you trust. It expires {when(item.expiresAt)}. No feelings are shared yet.</Text>
      <Text selectable style={s.label}>{item.verificationCode?.toUpperCase()}</Text>
    </>;
  if(hidden)return <Text style={s.note}>Prayer partner</Text>;
  return <>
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
      {quiet?<><View style={s.letter}><SvgXml xml={letter} width={86} height={76}/></View>
        <Text accessibilityRole="header" style={[s.title,s.center]}>All connections ended</Text>
        <Text style={[s.body,s.center]}>Nobody was notified. Your shared feelings, links and call requests have been cleared.</Text>
        <Text style={[s.note,s.center]}>Invitations are off until you choose to allow new ones.</Text>
        <Action label="Allow new invitations" onPress={()=>load({action:'return'})}/></>:
      owner?<View style={s.box}>
        {owner.pending?<><Text style={s.body}>{Date.parse(owner.expiresAt)>Date.now()?'Your invitation is waiting for an answer.':'This invitation has expired.'}</Text>
          {!!invite&&Date.parse(owner.expiresAt)>Date.now()&&<Action label="Share your private link" onPress={async()=>{
            try{await Share.share({message:invite});}catch{Alert.alert('Unable to share the invitation.');}
          }}/>}</>:owner.unverified?verify(owner):<>
          {owner.ghost&&<View style={[s.horizon,s.ghost]} accessible={false}>
            <SvgXml xml={away} width="100%" height="100%"/>
          </View>}
          <View style={s.identity}><Initial name={owner.name}/><Text accessibilityRole="header" style={[s.title,s.flex]}>{owner.name}</Text></View>
          <Text style={s.note}>{owner.ghost?(owner.seenAt?'Ghost Mode is on. Your partner acknowledged your notice.':'Ghost Mode is on. No acknowledgement yet.'):
            owner.feeling?'Last shared · '+owner.feeling:'You choose which feeling to share after a check-in.'}</Text>
          {!owner.ghost&&<Responses item={owner} confirm={confirm}/>}
          {owner.weekUntil&&<><Text style={s.body}>Permission ends {when(owner.weekUntil)}. Choose each feeling separately.</Text>
            <Action label="Stop seven-day sharing" soft onPress={()=>load({action:'revoke',id:owner.linkId})}/></>}
          {!owner.ghost&&media&&!media.reopened&&media.confirmedAt>0&&
            !(lastShare&&lastShare.id===owner.linkId&&lastShare.at===media.confirmedAt)&&<>
            {Date.now()-media.confirmedAt<=900000?<>
              <SharePreview media={media} partner={owner.name}/>
              <Action label={'Share “'+media.label+'”'} onPress={()=>share(owner.weekUntil?'continue':'once')}/>
              {!owner.weekUntil&&<Action soft label="Agree and share for 7 days" onPress={()=>share('week')}/>}
            </>:<Text style={s.note}>Confirm a new check-in to share.</Text>}
            {!!onSkip&&<Action soft label="Skip this check-in" onPress={onSkip}/>}
          </>}
          {(account.adFree||owner.ghost)&&<>
            <Text style={s.section}>{owner.ghost?'Your away notice':'Take time away'}</Text>
            {!owner.ghost&&<Text style={s.body}>Ghost Mode shows {owner.name} this notice and clears your feeling and call requests.</Text>}
            <View style={s.notice}><Text style={s.body}>“{awayText}”</Text></View>
            <Action label={owner.ghost?'Turn off Ghost Mode':'Turn on Ghost Mode'} soft
            onPress={()=>owner.ghost?load({action:'visible',id:owner.linkId}):confirm('Take time away?',
              owner.name+' will see a notice. Your shared feeling and call requests will be cleared.',{action:'ghost',id:owner.linkId})}/></>}
          {!!owner.feeling&&!owner.ghost&&<Action label="Clear shared feeling" soft onPress={()=>load({action:'clear',id:owner.linkId})}/>}
        </>}
        {!owner.pending&&<Action label="Block partner" soft onPress={()=>block(owner)}/>}
        <Action label={owner.pending?'Cancel invitation':owner.unverified?'Revoke invitation':'End partnership'} soft onPress={()=>end(owner)}/>
      </View>:prefix?<><View style={s.horizon} accessible={false}>
          <Artwork id="prayer-care" style={{width:"100%",height:"100%"}} resizeMode="cover" fallback={<SvgXml xml={birds} width="100%" height="100%"/>}/>
        </View>
        <Text accessibilityRole="header" style={s.title}>Invite someone you trust</Text>
        <Text style={s.body}>They’ll receive a private link that works once and expires after 24 hours.</Text>
        <Text style={s.note}>The name they’ll see</Text>
        {nameField}
        <View style={s.identity}><Feather name="lock" color="#4148E8" size={20}/>
          <Text style={[s.note,s.flex]}>You choose what to share after you confirm it’s the right person.</Text>
        </View>
        <Action label="Create private link" disabled={!name.trim()} onPress={()=>load({action:'invite',name:name.trim()})}/>
      </>:null}
      {links.filter(link=>!link.owner).map(item=><View key={item.id} style={s.box}>
        {item.unverified?verify(item):<>
          <Text style={s.label}>Praying with {item.name}</Text>
          <Text style={s.body}>{item.ghost?awayText:item.feeling||'No feeling shared yet'}</Text>
          {item.ghost&&item.noticeId&&(item.seenAt?<Text style={s.note}>Notice acknowledged</Text>:
            <Action label="Acknowledge notice" onPress={()=>confirm('Acknowledge notice?',item.name+' will see that you’ve read their notice.',{action:'ack',id:item.noticeId})}/>)}
          {!item.ghost&&<Responses item={item} confirm={confirm}/>}
        </>}
        <Action label="Block partner" soft onPress={()=>block(item)}/>
        <Action label="Leave partnership" soft onPress={()=>end(item)}/>
      </View>)}
      {blocks.length>0&&<Text style={s.label} accessibilityRole="header">Blocked partners</Text>}
      {blocks.map(item=><Action key={item.id} soft label={'Unblock '+item.label} onPress={()=>
        confirm('Unblock '+item.label+'?', 'Sharing stays off until you agree to a new invitation.',{action:'unblock',id:item.id})}/>)}
      {!quiet&&prefix&&<Action label="I have an invitation" soft onPress={()=>{setName('');setAccepting(true);}}/>}
      {!quiet&&<View style={s.divider}>
        <Text style={s.section}>Leave quietly</Text>
        <Text style={s.note}>This removes all partner links, shared feelings and call requests without notifying anyone. Partners may notice the link is gone.</Text>
        <Action label="End all connections quietly" danger onPress={()=>confirm('End all connections?',
          'All links, shared feelings and call requests will be cleared. Friends may notice the link is gone.',{action:'quiet'},true)}/>
      </View>}
    </>}
    {!busy&&(!accepting||status!=='ready')&&<Action label="Refresh partners" plain onPress={()=>load()}/>}
    {web&&<Action label="Open partners in browser" plain
      onPress={()=>Linking.openURL(web).catch(()=>Alert.alert('Your browser couldn’t open.'))}/>}
  </>;
}
const s=StyleSheet.create({
  title:{fontFamily:sansFamily,fontSize:22,lineHeight:30,color:'#11162B'},
  section:{fontFamily:sansFamily,fontSize:18,lineHeight:25,color:'#11162B',marginTop:12},
  label:{fontFamily:sansFamily,fontSize:15,lineHeight:22,color:'#11162B',textAlign:'center'},
  body:{fontFamily:sansFamily,fontSize:16,color:'#11162B',lineHeight:24},
  note:{fontFamily:sansFamily,fontSize:15,color:'#60677D',lineHeight:22},
  white:{color:'#FFFFFF'},blue:{color:'#4148E8'},center:{textAlign:'center'},flex:{flex:1},
  box:{gap:15,paddingBottom:8},
  horizon:{aspectRatio:402/224,marginTop:-14,marginHorizontal:-20},ghost:{aspectRatio:402/290},
  btn:{minHeight:54,padding:14,backgroundColor:'#4148E8',alignItems:'center',justifyContent:'center',borderRadius:27},
  disabled:{opacity:.55},soft:{backgroundColor:'#F1F3F9'},plain:{backgroundColor:'transparent'},danger:{backgroundColor:'#A4384E'},
  input:{fontFamily:sansFamily,fontSize:17,paddingVertical:14,color:'#11162B',borderBottomWidth:1,borderColor:'#ADB8D5'},
  code:{letterSpacing:3,fontSize:18,backgroundColor:'#F6F8FF',borderRadius:15,borderWidth:1,textAlign:'center',paddingHorizontal:9},
  initial:{width:54,height:54,borderRadius:27,backgroundColor:'#FEE7DB',alignItems:'center',justifyContent:'center'},
  name:{fontFamily:sansFamily,fontSize:20,lineHeight:26,color:'#754838'},
  identity:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:14,paddingVertical:9},
  preview:{alignItems:'center',backgroundColor:'#EEF3FA',marginHorizontal:-20,paddingVertical:38,gap:12},
  reply:{backgroundColor:'#E1F4ED',borderRadius:19,padding:17,alignSelf:'flex-start'},
  notice:{backgroundColor:'#F1F3F9',padding:17,borderRadius:16},
  letter:{width:136,height:136,borderRadius:68,alignSelf:'center',alignItems:'center',justifyContent:'center',
    marginTop:50,marginBottom:32,backgroundColor:'#F1F3F9'},
  divider:{gap:12,borderTopWidth:1,borderColor:'#E2E4EE',paddingTop:12},
});
