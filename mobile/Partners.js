import React,{useEffect,useState,useRef} from 'react';
import {Alert,Linking,Pressable,Share,StyleSheet,Text,TextInput,View} from 'react-native';
import {publicPage} from './release.mjs';

const path='/api/partners';
function Action({label,disabled,onPress,soft=false}) {
  return <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled}
    style={[s.btn,soft&&s.soft,disabled&&s.disabled]}>
    <Text style={[s.label,soft?s.blue:s.white]}>{label}</Text>
  </Pressable>;
}
export function Partners({account,media}) {
  const [links,setLinks]=useState([]);
  const [blocks,setBlocks]=useState([]);
  const [name,setName]=useState('');
  const [invite,setInvite]=useState('');
  const [accepting,setAccepting]=useState(false);
  const [paste,setPaste]=useState('');
  const [status,setStatus]=useState('busy');
  const task=useRef(null);
  const owner=links.find(item=>item.owner), busy=status==='busy';
  const web=publicPage(account.base,'/Promises.html#partners');
  const prefix=web?web.split('#')[0]+'#partner=':null;
  const token=prefix&&paste.startsWith(prefix)?paste.slice(prefix.length):'';
  const ready=/^[a-f0-9]{64}$/.test(token);
  const nameField=<TextInput accessibilityLabel="First name to share" editable={!busy}
    placeholder="First name to share" placeholderTextColor="#586788" autoCorrect={false} style={s.input}
    value={name} maxLength={50} onChangeText={setName}/>;
  async function load(body) {
    if(task.current)return;
    const ctrl=task.current=new AbortController();
    setStatus('busy');
    try {
      if(body) {
        const result=await account.api(path,'POST',body,ctrl.signal);
        if(ctrl.signal.aborted)return;
        if(body.action==='invite'&&prefix&&/^[a-f0-9]{64}$/.test(result?.token))setInvite(prefix+result.token);
        else if(body.action==='stop'||body.action==='accept')setInvite('');
        if(body.action==='accept'){setAccepting(false);setPaste('');}
        if(body.action==='share'&&result.shared)Alert.alert('Feeling shared with your prayer partner.');
        setName('');
      }
      const data=await account.api(path,'GET',undefined,ctrl.signal);
      if(ctrl.signal.aborted)return;
      if(!Array.isArray(data?.links))throw Error();
      setLinks(data.links);setBlocks(data.blocks||[]);setStatus('ready');
      if(!data.links.some(link=>link.owner&&link.pending))setInvite('');
    } catch(err) {
      if(!ctrl.signal.aborted)setStatus(err.status===409?'This invitation may have expired or been used.':
        err.status===400?'Check the name or invitation and try again.':'Couldn’t confirm your partnership. Refresh to try again.');
    } finally {if(task.current===ctrl)task.current=null;}
  }
  useEffect(()=>{
    load();
    return ()=>{task.current?.abort();task.current=null;};
  },[]);
  function confirm(title,message,action,destructive=false) {
    Alert.alert(title,message,[{text:'Cancel',style:'cancel'},{text:'Confirm',style:destructive?'destructive':'default',onPress:()=>load(action)}]);
  }
  const end=(p)=>confirm('Stop sharing?', 'This clears the shared status and ends this invitation or partnership.',
    {action:'stop',id:p.linkId},true);
  const block=p=>confirm('Block '+p.name+'?', 'This ends partnerships in both directions and prevents new invitations between these accounts until you unblock them.',
    {action:'block',id:p.linkId},true);
  return <>
    <Text style={s.title} accessibilityRole="header">Prayer partner</Text>
    {busy?<Text style={s.note}>Checking invitations…</Text>:status!=='ready'?<Text accessibilityRole="alert" style={s.body}>{status}</Text>:
    accepting?<>
      <Text style={s.body}>Only accept a link from someone you know. They’ll see your chosen name. You can leave at any time.</Text>
      <TextInput accessibilityLabel="Invitation link" style={s.input} autoCorrect={false} autoCapitalize="none"
        placeholder="Paste the private link" placeholderTextColor="#586788" maxLength={220}
        value={paste} onChangeText={v=>setPaste(v.trim())}/>
      {nameField}
      <Action label="Accept invitation" disabled={!ready||!name.trim()} onPress={()=>load({action:'accept',token,name:name.trim()})}/>
      <Action soft label="Cancel" onPress={()=>{setAccepting(false);setPaste('');setName('');}}/>
    </>:<>
      {owner?<View style={s.box}>
        {owner.pending?<><Text style={s.body}>{Date.parse(owner.expiresAt)>Date.now()?'Your invitation is waiting for an answer.':'This invitation has expired.'}</Text>
          {!!invite&&Date.parse(owner.expiresAt)>Date.now()&&<Action label="Share your private link" onPress={async()=>{
            try{await Share.share({message:invite});}catch{Alert.alert('Unable to share the invitation.');}
          }}/>}</>:<>
          <Text style={s.label}>{owner.name}</Text>
          <Text style={s.note}>{owner.ghost?(owner.seenAt?'Ghost Mode is on. Your partner acknowledged your notice.':'Ghost Mode is on. No acknowledgement yet.'):
            owner.feeling?'Last shared · '+owner.feeling:'You choose which feeling to share after a check-in.'}</Text>
          {!owner.ghost&&account.adFree&&media&&<Action label={'Share “'+media.label+'”'} onPress={()=>
            confirm('Share with '+owner.name+'?', 'Only the feeling “'+media.label+'” will be visible.',{action:'share',moodId:media.id,id:owner.linkId})}/>}
          {(account.adFree||owner.ghost)&&<Action label={owner.ghost?'Turn off Ghost Mode':'Turn on Ghost Mode'} soft
            onPress={()=>owner.ghost?load({action:'visible',id:owner.linkId}):confirm('Take time away?',
              owner.name+' will see a notice and your shared feeling will be cleared.',{action:'ghost',id:owner.linkId})}/>}
          {!!owner.feeling&&!owner.ghost&&<Action label="Clear shared feeling" soft onPress={()=>load({action:'clear',id:owner.linkId})}/>}
          <Action label="Block partner" soft onPress={()=>block(owner)}/>
        </>}
        <Action label={owner.pending?'Cancel invitation':'End partnership'} soft onPress={()=>end(owner)}/>
      </View>:account.adFree&&prefix?<><Text style={s.body}>Invite someone you trust. The one-use link expires after 24 hours.</Text>
        {nameField}
        <Action label="Create private link" disabled={!name.trim()} onPress={()=>load({action:'invite',name:name.trim()})}/>
      </>:null}
      {links.filter(link=>!link.owner).map(item=><View key={item.id} style={s.box}>
        <Text style={s.label}>Praying with {item.name}</Text>
        <Text style={s.body}>{item.ghost?'Taking time away':item.feeling||'No feeling shared yet'}</Text>
        {item.ghost&&item.noticeId&&(item.seenAt?<Text style={s.note}>Notice acknowledged</Text>:
          <Action label="Acknowledge notice" onPress={()=>confirm('Acknowledge notice?',item.name+' will see that you’ve read their notice.',{action:'ack',id:item.noticeId})}/>)}
        <Action label="Block partner" soft onPress={()=>block(item)}/>
        <Action label="Leave partnership"  soft onPress={()=>end(item)}/>
      </View>)}
      {blocks.length>0&&<Text style={s.label} accessibilityRole="header">Blocked partners</Text>}
      {blocks.map(item=><Action key={item.id} soft label={'Unblock '+item.label} onPress={()=>
        confirm('Unblock '+item.label+'?', 'Sharing will stay off until you accept a new invitation.',{action:'unblock',id:item.id})}/>)}
      {prefix&&<Action label="I have an invitation"  soft onPress={()=>{setName('');setAccepting(true);}}/>}
    </>}
    {!busy&&!accepting&&<Action label="Refresh partners" soft onPress={()=>load()}/>}
    {web&&account.adFree&&<Action label="Open partners in browser" soft
      onPress={()=>Linking.openURL(web).catch(()=>Alert.alert('Your browser couldn’t open.'))}/>}
  </>;
}
const s=StyleSheet.create({
  title:{fontFamily:'Newsreader',fontSize:36,lineHeight:42,color:'#121A34',marginVertical:12},
  label:{fontFamily:'DMBold',fontSize:16,color:'#121A34'},body:{fontFamily:'DMSans',fontSize:17,color:'#121A34',lineHeight:24},
  note:{fontFamily:'DMSans',fontSize:15,color:'#52617B',lineHeight:22},white:{color:'white'},blue:{color:'#3445CB'},
  box:{gap:12,padding:16,borderRadius:22,backgroundColor:'#F3F6FC'},
  btn:{minHeight:52,padding:14,backgroundColor:'#3445CB',alignItems:'center',justifyContent:'center',borderRadius:28},
  disabled:{opacity:.55},soft:{backgroundColor:'#EDF1FF'},
  input:{fontFamily:'DMSans',fontSize:16,padding:14,color:'#121A34',borderWidth:1,borderRadius:16,borderColor:'#96A6CB'}
});
