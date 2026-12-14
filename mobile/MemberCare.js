import React, {useEffect,useRef,useState} from 'react';
import {ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {randomUUID} from 'expo-crypto';
import Feather from '@expo/vector-icons/Feather';
import {publicPage} from './release.mjs';

const path='/api/operations';
const labels={terms:'Terms and conditions',privacy:'Privacy and data use',ai:'AI notice',providers:'Third-party services'};
const reasons={alignment:'Doesn’t align with Scripture',harmful:'Could cause harm',other:'Something else'};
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

export function MemberGate({account,children}) {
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
  return <SafeAreaView style={s.page}><ScrollView contentContainerStyle={s.wrap}>
    {failed?<><Text style={s.body}>Your notices couldn’t load.</Text>
      <Action label="Try again" onPress={()=>setRetry(i=>i+1)}/></>:
      home?<Terms account={account} version={home.version} onSuccess={consent=>setHome({...home,consent})}/>:<ActivityIndicator color={iris}/>}
    <Action label="Sign out" plain onPress={account.signOut}/>
  </ScrollView></SafeAreaView>;
}

export function MemberCentre({account,home,setHome,onBack,mode,media,onMode}) {
  const [minister,setMinister]=useState('');
  const [reason,setReason]=useState('');
  const [message,setMessage]=useState('');
  const [consent,setConsent]=useState(false);
  const [busy,setBusy]=useState(false);
  const pending=useRef(null);
  const selected=home.ministers?.find(m=>m.key===minister);
  const report=mode==='report';
  const ready=consent&&(report?!!reason:!!selected&&!!message.trim());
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
        if(action.action!=='withdraw') {
          pending.current=null;setConsent(false);setMessage('');setReason('');
          Alert.alert(report?'Report received':'Request received','You can follow its progress under You.');
          onBack();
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
    const draft=report?{action:'report',ref:media.ref,prayer:media.prayer,model:'local',reason,consent}:
      {action:'care',message:message.trim(),minister,consent};
    const key=JSON.stringify(draft);
    if(pending.current?.key!==key)pending.current={key,id:randomUUID()};
    return request({...draft,requestId:pending.current.id});
  }
  if(mode==='notices')return <Terms account={account} version={home.version} previous={home.consent}
    onSuccess={consent=>{setHome({...home,consent});onBack();}}/>;
  if(mode==='requests')return <>
    <Text accessibilityRole="header" style={s.title}>Your requests</Text>
    <Action label="Refresh requests" plain disabled={busy} onPress={()=>request()}/>
    {!home.requests?.length&&<Text style={s.note}>Your care requests and prayer reports will appear here.</Text>}
    {home.requests?.map(row=><View style={s.panel} key={row.id}>
      <Text style={s.label}>{row.kind==='care'?'Pastoral care':'Prayer report'} · {row.status}</Text>
      {!!row.minister&&<Text style={s.body}>{row.minister}</Text>}
      {!!row.reply&&<Text style={s.body}>{row.reply}</Text>}
      <Action label="Withdraw" plain disabled={busy} onPress={()=>Alert.alert('Withdraw this request?',
        'This also removes any reply from your inbox.',[{text:'Keep'}, {text:'Withdraw',style:'destructive',onPress:()=>request({action:'withdraw',id:row.id})}])}/>
    </View>)}
    <Action label="Ask for prayer" onPress={()=>onMode('care')}/>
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
  return <>
    <Text accessibilityRole="header" style={s.title}>A step of faith</Text>
    <Text style={s.body}>Jesus, I turn to you and trust you with my life. Forgive me, guide me and teach me to follow you. Amen.</Text>
    <Text style={s.note}>Pray on your own or choose a minister to receive a message. Replies appear in Your requests.</Text>
    {!home.ministers?.length&&<Text style={s.body}>No minister is available right now. You can return here later.</Text>}
    {home.ministers?.map(m=><Action key={m.key} plain={m.key!==minister} label={m.name+' · '+m.ministry}
      disabled={busy} onPress={()=>{setMinister(m.key);setConsent(false);}}/>)}
    {selected&&<>
      <TextInput accessibilityLabel="Message for your minister" value={message} onChangeText={v=>{setMessage(v);setConsent(false);}}
        maxLength={800} multiline style={s.input} editable={!busy} textAlignVertical="top" placeholder="What would you like to share?"/>
      <Check checked={consent} disabled={busy} toggle={()=>setConsent(!consent)}
        label={'Send this message to '+selected.name+' at '+selected.ministry+'.'}/>
      <Action label="Send request" disabled={!ready||busy} onPress={submit}/>
    </>}
    <Action label="Done" plain disabled={busy} onPress={onBack}/>
  </>;
}
const s=StyleSheet.create({
  flex:{flex:1},page:{flex:1,backgroundColor:'#FFF'},wrap:{alignSelf:'center',width:'100%',maxWidth:580,padding:24,gap:16,flexGrow:1,justifyContent:'center'},
  title:{fontFamily:'Newsreader',fontSize:36,lineHeight:42,color:'#121A34',marginVertical:12},
  row:{flexDirection:'row',gap:12,alignItems:'center',paddingVertical:10,minHeight:48},
  body:{fontFamily:'DMSans',fontSize:16,lineHeight:24,color:'#121A34'},
  input:{fontFamily:'DMSans',fontSize:16,color:'#121A34',padding:14,minHeight:120,borderRadius:16,borderColor:'#94A5D8',borderWidth:1},
  note:{fontFamily:'DMSans',fontSize:15,lineHeight:22,color:'#51607C'},panel:{padding:14,gap:12,borderRadius:18,backgroundColor:'#F3F6FC'},
  label:{fontFamily:'DMBold',fontSize:16,color:'#121A34'},white:{color:'#FFF'},colour:{color:iris},
  button:{alignItems:'center',justifyContent:'center',backgroundColor:iris,padding:14,minHeight:52,borderRadius:26},
  plain:{backgroundColor:'#F3F6FC'},disabled:{opacity:.55}
});
