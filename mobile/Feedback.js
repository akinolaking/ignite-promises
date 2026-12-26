import React,{useEffect,useRef,useState} from 'react';
import {Alert,Image,Platform,Pressable,Share,StyleSheet,Switch,Text,TextInput,View} from 'react-native';
import * as Store from 'expo-secure-store';
import {Glyph} from './Glyph';
import {sansFamily} from './typography';
import * as Application from 'expo-application';
const labels={improvement:'Suggest an improvement',issue:'Report an issue',general:'General feedback'};
const ink='#11162B',blue='#4148E8',muted='#60677D';
const keyFor=user=>user?'promises.feedback.draft.'+user.replace(/[^a-zA-Z0-9_-]/g,'_'):null;
const randomKey=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,14);
function Btn({label,onPress,disabled=false,light=false}){return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} style={[s.button,light&&s.light,disabled&&{opacity:.5}]} onPress={onPress}><Text style={[s.label,{color:light?blue:'#fff'}]}>{label}</Text></Pressable>}
export function Feedback({account,offline,origin='settings',onSignIn}){
 const [draft,setDraft]=useState({category:'general',message:'',replyAllowed:false,metadata:false,requestKey:randomKey()});
 const [items,setItems]=useState([]),[nextOffset,setNextOffset]=useState(null),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[receipt,setReceipt]=useState('');
 const [image,setImage]=useState(null),[redacted,setRedacted]=useState(false),[attachment,setAttachment]=useState(null);
 const user=account.userId,key=keyFor(user),current=useRef(null),writes=useRef(Promise.resolve());current.current=user;
 useEffect(()=>{let alive=true;setReady(false);setItems([]);setNextOffset(null);setReceipt('');setError('');setImage(null);setAttachment(null);
  if(key)Store.getItemAsync(key).then(v=>{if(alive&&v){try{const parsed=JSON.parse(v);if(labels[parsed.category]&&typeof parsed.message==='string'&&typeof parsed.requestKey==='string')setDraft(parsed)}catch{}}}).catch(()=>{}).finally(()=>alive&&setReady(true));
  else setReady(true);
  return()=>{alive=false};
 },[key]);
 useEffect(()=>{if(!ready||!key)return;const value=JSON.stringify(draft);writes.current=writes.current.catch(()=>{}).then(()=>Store.setItemAsync(key,value)).catch(()=>{});},[draft,ready,key]);
 async function load(offset=0){if(!user||offline)return;try{const result=await account.api('/api/feedback'+(offset?'?offset='+offset:''));if(current.current===user&&Array.isArray(result.items)){setItems(old=>offset?[...old,...result.items.filter(row=>!old.some(prev=>prev.id===row.id))]:result.items);setNextOffset(Number.isInteger(result.next)?result.next:null)}}catch{if(current.current===user)setError('Could not load feedback. Try again.');}}
 useEffect(()=>{void load();},[user,offline]);
 const update=(field,value)=>{setDraft(old=>({...old,[field]:value}));setReceipt('');};
 async function chooseImage(){
  if(busy)return;
  try{
   const picker=require('expo-document-picker'),{File,Paths}=require('expo-file-system');
   const selected=await picker.getDocumentAsync({type:['image/png','image/jpeg'],copyToCacheDirectory:true,multiple:false});
   if(selected.canceled||current.current!==user)return;
   const asset=selected.assets?.[0];if(!asset||asset.size>67500||!['image/png','image/jpeg'].includes(asset.mimeType)){try{if(asset?.uri?.startsWith(Paths.cache.uri+'/'))new File(asset.uri).delete();}catch{}setError('Choose a redacted PNG or JPEG under 65 KB.');return}
   const file=new File(asset.uri);let data;try{data=await file.base64();}finally{try{if(asset.uri.startsWith(Paths.cache.uri+'/'))file.delete();}catch{}}
   if(current.current!==user)return;
   if(data.length>90000){setError('Choose a smaller screenshot.');return}
   setImage({data,type:asset.mimeType});setRedacted(false);setError('');
  }catch{setError('Could not open the selected image.');}
 }
 async function submit(){
  if(!user||offline||busy||!draft.message.trim()||image&&!redacted)return;
  setBusy(true);setError('');
  try{
   const payload={action:'submit',requestKey:draft.requestKey,category:draft.category,message:draft.message.trim(),replyAllowed:draft.replyAllowed};
   if(draft.metadata){payload.build=Application.nativeBuildVersion||null;payload.platform=['android','ios'].includes(Platform.OS)?Platform.OS:'web';payload.screen=/^[a-zA-Z]{1,40}$/.test(origin)?origin:null;}
   if(image){payload.screenshot=image.data;payload.screenshotType=image.type;}
   const result=await account.api('/api/feedback','POST',payload);
   if(current.current!==user)return;
   if(!result?.item?.id)throw Error();
   setReceipt(result.item.id);setDraft({category:'general',message:'',replyAllowed:false,metadata:false,requestKey:randomKey()});setImage(null);setRedacted(false);void load();
  }catch{if(current.current===user)setError('Feedback not confirmed. Your draft is still here. Try again.');}
  finally{if(current.current===user)setBusy(false)}
 }
 async function exportFeedback(){if(offline||busy)return;setBusy(true);try{const complete=[];let offset=0;do{const result=await account.api('/api/feedback?export=1'+(offset?'&offset='+offset:''));if(current.current!==user||!Array.isArray(result.items))return;complete.push(...result.items);offset=Number.isInteger(result.next)&&result.next>offset?result.next:null;}while(offset!==null);if(current.current===user)await Share.share({message:JSON.stringify(complete,null,2)});}catch{if(current.current===user)setError('Could not export feedback. Try again.')}finally{if(current.current===user)setBusy(false)}}
 async function viewAttachment(id){if(offline||busy)return;try{const a=await account.api('/api/feedback?attachment='+id);if(current.current===user&&a?.screenshot&&['image/png','image/jpeg'].includes(a.type))setAttachment({id,...a});}catch{if(current.current===user)setError('Could not open the screenshot.')}}
 async function withdraw(id){if(busy||offline)return;setBusy(true);try{const r=await account.api('/api/feedback','POST',{action:'withdraw',id});if(current.current===user&&r?.item?.status==='withdrawn')void load();else throw Error();}catch{if(current.current===user)setError('Could not withdraw feedback. Try again.')}finally{if(current.current===user)setBusy(false)}}
 return <View style={s.page}>
  <Text style={s.heading}>Help us improve Promises</Text>
  {Object.entries(labels).map(([id,label])=><Pressable key={id} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{checked:draft.category===id}} style={[s.row,s.option,draft.category===id&&s.selected]} onPress={()=>update('category',id)}><Text style={[s.body,s.grow]}>{label}</Text>{draft.category===id&&<Glyph name="Check" color={blue}/>}</Pressable>)}
  <TextInput accessibilityLabel="Your feedback" multiline maxLength={1500} placeholder="What would you like us to know?" value={draft.message} onChangeText={v=>update('message',v)} style={s.input}/>
  <Text style={s.note}>Avoid private prayers, reflections or contact details.</Text>
  <View style={s.row}><Text style={[s.body,s.grow]}>Allow a private reply in Promises</Text><Switch accessibilityLabel="Allow a private reply" value={draft.replyAllowed} onValueChange={v=>update('replyAllowed',v)}/></View>
  <View style={s.row}><Text style={[s.body,s.grow]}>Include app build, platform and screen</Text><Switch accessibilityLabel="Include app details" value={draft.metadata} onValueChange={v=>update('metadata',v)}/></View>
  <Btn label={image?'Choose another screenshot':'Attach redacted screenshot (optional)'} light onPress={chooseImage} disabled={busy}/>
  {image&&<><Image accessibilityLabel="Selected screenshot preview" resizeMode="contain" style={{width:'100%',height:200}} source={{uri:'data:'+image.type+';base64,'+image.data}}/><Text style={s.note}>Review the screenshot. Remove private information in your photo editor before sharing.</Text><View style={s.row}><Text style={[s.body,s.grow]}>I have reviewed and redacted the screenshot</Text><Switch accessibilityLabel="Screenshot reviewed and redacted" value={redacted} onValueChange={setRedacted}/></View><Btn label="Remove screenshot" light onPress={()=>{setImage(null);setRedacted(false)}}/></>}
  {!user?<><Text style={s.note}>Sign in to send your feedback privately.</Text><Btn label="Sign in" onPress={onSignIn}/></>:<Btn label={busy?'Sending…':'Send feedback'} disabled={busy||offline||!ready||!draft.message.trim()||!!image&&!redacted} onPress={submit}/>}
  {offline&&<Text style={s.note}>You’re offline. Your text draft stays on this device.</Text>}
  {!!error&&<Text accessibilityRole="alert" style={s.problem}>{error}</Text>}
  {!!receipt&&<Text accessibilityRole="alert" style={s.body}>Thank you for your feedback. Reference: {receipt}</Text>}
  {!!user&&<><Text style={s.heading}>Your feedback</Text><Btn label="Refresh" light onPress={()=>load()} disabled={offline||busy}/><Btn label="Export my feedback text" light onPress={exportFeedback} disabled={offline||busy}/>{items.map(row=><View key={row.id} style={s.card}><Text style={s.body}>{labels[row.category]} · {row.status}</Text>{row.message&&<Text style={s.note}>{row.message}</Text>}{row.reply&&<Text style={s.body}>{row.reply}</Text>}{row.hadScreenshot&&<Btn label={attachment?.id===row.id?'Close screenshot':'View screenshot'} light disabled={offline||busy} onPress={()=>attachment?.id===row.id?setAttachment(null):viewAttachment(row.id)}/>} {attachment?.id===row.id&&row.status!=='withdrawn'&&<Image accessibilityLabel="Previously submitted screenshot" resizeMode='contain' style={{width:'100%',height:200}} source={{uri:'data:'+attachment.type+';base64,'+attachment.screenshot}}/>}{row.status!=='withdrawn'&&<Btn label="Withdraw feedback" light disabled={offline||busy} onPress={()=>Alert.alert('Withdraw feedback?','Your message and screenshot will be removed.',[{text:'Cancel',style:'cancel'},{text:'Withdraw',style:'destructive',onPress:()=>withdraw(row.id)}])}/>}</View>)}{nextOffset!==null&&<Btn label="Show earlier feedback" light disabled={busy||offline} onPress={()=>load(nextOffset)}/>}</>}
 </View>
}
const s=StyleSheet.create({page:{gap:12},heading:{fontFamily:sansFamily,color:ink,fontSize:19,lineHeight:26},body:{fontFamily:sansFamily,color:ink,fontSize:15,lineHeight:22},note:{fontFamily:sansFamily,color:muted,fontSize:13,lineHeight:19},problem:{color:'#A02237',fontSize:14},row:{flexDirection:'row',alignItems:'center',gap:8},grow:{flex:1},option:{borderWidth:1,borderColor:'#E2E4EE',borderRadius:14,padding:12,minHeight:48},selected:{backgroundColor:'#E8EBFF',borderColor:blue},input:{borderWidth:1,borderColor:'#D4D8E6',borderRadius:14,minHeight:125,padding:12,color:ink,fontFamily:sansFamily,fontSize:16,textAlignVertical:'top'},button:{minHeight:44,borderRadius:14,backgroundColor:blue,alignItems:'center',justifyContent:'center',padding:10},light:{backgroundColor:'#F1F3F9'},label:{fontFamily:sansFamily,fontSize:15,lineHeight:22,textAlign:'center'},card:{padding:12,borderWidth:1,borderColor:'#E2E4EE',borderRadius:14,gap:8}});
