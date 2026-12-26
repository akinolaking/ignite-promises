import {Artwork,artworkEnabled} from './artworkAssets';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Alert,BackHandler,Image,KeyboardAvoidingView,Linking,Platform,Pressable,ScrollView,StyleSheet,Text,TextInput,useWindowDimensions,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {SvgXml} from 'react-native-svg';
import {StatusBar} from 'expo-status-bar';
import {sansFamily} from './typography';
import {Glyph} from './Glyph';
import {newLocalId} from './spiritualRhythms.mjs';
import {localDay} from './historyCalendar.mjs';
import {finishFaithPrayer} from './faithPractice.mjs';
import {dove} from './exploreArt.mjs';
import {gatheringPassage,gatheringPassageSearch,gatheringEditions} from '../modules/scripture/gathering.mjs';

const kinds={article:'Teaching',study:'Study',series:'Series',book:'Book',message:'Message'};
const features={'book-month':'Book of the month','message-week':'Message of the week','message-month':'Message of the month'};
const original=[
 {id:'new-faith',title:'Faith in Christ',body:'Faith begins with receiving the love of God and trusting Jesus Christ. You do not need to have every question answered. Read about Jesus, bring your questions to God, and take the next step with someone you trust. The good news is that salvation is God’s gift, not something we earn. Make room for prayer, Scripture and fellowship in your everyday life.',author:'Promises',metadata:{kind:'study',topic:'New to faith',references:['John 3:16','Ephesians 2:8-9','Romans 10:9-13'],summary:'A place to begin and grow in your faith.'}},
 {id:'faith-practice',title:'Living by faith',body:'Faith can grow in ordinary moments: bring your concerns to God, return to Scripture, and choose to love your neighbour. You may not feel different straight away. Prayer and fellowship are opportunities to remember God’s presence and encourage one another.',author:'Promises',metadata:{kind:'study',topic:'Faith',references:['Hebrews 11:1','John 15:9-12','Romans 8:38-39'],summary:'Faith in your everyday life.'}}
];
const initialPrayer='Father, thank you for your love. Help me trust you through Jesus Christ. Teach me to follow you, to love others and to live by your grace. Amen.';
const base={fontFamily:sansFamily,color:'#11162B'};
const s=StyleSheet.create({
 root:{flex:1,backgroundColor:'#FFFFFF'},flex:{flex:1},content:{width:'100%',maxWidth:600,padding:20,paddingBottom:40,alignSelf:'center',gap:14},
 header:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12},back:{minWidth:46,minHeight:46,borderRadius:23,backgroundColor:'#F1F3F9',alignItems:'center',justifyContent:'center'},
 title:{...base,fontSize:25,lineHeight:33,fontWeight:'600'},heading:{...base,fontSize:19,lineHeight:27,fontWeight:'600'},
 body:{...base,fontSize:16,lineHeight:25},note:{...base,fontSize:14,lineHeight:21,color:'#58617A'},accent:{color:'#343DD2'},
 quietHero:{alignItems:'center',paddingVertical:14,gap:10},group:{borderTopWidth:1,borderColor:'#E1E5F0',paddingTop:7},card:{borderRadius:20,padding:16,backgroundColor:'#F3F5FB',gap:8},hero:{backgroundColor:'#EDF0FF',borderRadius:23,padding:18,gap:12,alignItems:'center'},
 action:{minHeight:48,padding:11,borderRadius:24,alignItems:'center',justifyContent:'center',backgroundColor:'#101B3C'},
 secondary:{backgroundColor:'#EEF0FA'},actionText:{...base,fontSize:15,lineHeight:22,color:'white',textAlign:'center'},secondaryText:{color:'#343DD2'},
 row:{flexDirection:'row',alignItems:'center',gap:10,paddingVertical:13,borderBottomWidth:1,borderColor:'#E1E5F0'},
 chip:{borderRadius:20,minHeight:46,justifyContent:'center',paddingHorizontal:12,backgroundColor:'#F2F4FA'},selected:{backgroundColor:'#DFE5FF'},wrap:{flexDirection:'row',flexWrap:'wrap',gap:7},
 input:{...base,fontSize:16,lineHeight:23,borderWidth:1,borderColor:'#C7CDDF',borderRadius:14,padding:12},
 textarea:{minHeight:125,textAlignVertical:'top'},error:{color:'#9D2F42'},cover:{width:'100%',aspectRatio:2,borderRadius:12}
});
function Button({label,press,secondary=false,disabled=false}){return <Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{disabled}} onPress={press} style={[s.action,secondary&&s.secondary,disabled&&{opacity:.45}]}><Text style={[s.actionText,secondary&&s.secondaryText]}>{label}</Text></Pressable>}
function Item({title,detail,press}){return <Pressable accessibilityRole="button" onPress={press} style={s.row}><View style={s.flex}><Text style={s.heading}>{title}</Text>{!!detail&&<Text style={s.note}>{detail}</Text>}</View><Glyph name="ChevronRight" color="#343DD2" size={22}/></Pressable>}
function Chip({label,selected,press}){return <Pressable accessibilityRole="button" accessibilityState={{selected}} onPress={press} style={[s.chip,selected&&s.selected]}><Text style={s.body}>{label}</Text></Pressable>}
function ResourceCard({item,open}){return <Pressable accessibilityRole="button" accessibilityLabel={item.title} onPress={open} style={s.card}>
 {item.metadata.cover?<Image source={{uri:item.metadata.cover}} accessibilityIgnoresInvertColors style={s.cover}/>:artworkEnabled?<Artwork id="faith-cover-default" style={{width:76,height:76,borderRadius:14,alignSelf:"flex-start"}}/>:null}
 <Text style={[s.note,s.accent]}>{features[item.featured]||kinds[item.metadata.kind]||'Teaching'}</Text>
 <Text style={s.heading}>{item.title}</Text>
 <Text style={s.note}>{item.metadata.summary||item.author}</Text><Text style={s.note}>{item.author}</Text>
 </Pressable>}
export function FaithHub({account,offline,model,preferredEdition,go,onCare,onReadBible,onPrayerSupport,onDecision,cohesive=false,stateRef,onBack,guardRef,onBusy}){
 const [feed,setFeed]=useState({items:[],bookmarks:[],followed:[]}),[loading,setLoading]=useState(false),[error,setError]=useState('');
 const id=account?.userId;
 const restored=cohesive&&stateRef?.current?.owner===(id||'guest')?stateRef.current:{};
 const [selected,setSelected]=useState(restored.selected||null),[screen,setScreen]=useState(restored.screen||'home'),[query,setQuery]=useState(restored.query||''),[topic,setTopic]=useState(restored.topic||'All'),[saved,setSaved]=useState(!!restored.saved);
 const [limit,setLimit]=useState(restored.limit||12),origin=useRef(restored.origin||'home');const {width}=useWindowDimensions();
 const [prayer,setPrayer]=useState(''),[note,setNote]=useState(''),[showNote,setShowNote]=useState(false),[guided,setGuided]=useState(false),[save,setSave]=useState(!cohesive),[busy,setBusy]=useState(false);
 const [completedSaved,setCompletedSaved]=useState(!!restored.completedSaved),[passage,setPassage]=useState(restored.passage?gatheringPassage(restored.passage):null),task=useRef(null),pending=useRef(false),prayerId=useRef(newLocalId());
 const useEdition=gatheringEditions.find(x=>x.id===preferredEdition)?.id||'BSB';
 async function load(action,resourceId){
  if(offline||!account?.api){setError(action?'Connect to save your change.':'Connect to explore more resources.');return;}
  if(pending.current)return;
  pending.current=true;setLoading(true);setError('');
  const controller=new AbortController();task.current=controller;
  try{
   const value=await account.api(action?'/api/faith':id?'/api/faith':'/api/faith?scope=public',action?'POST':'GET',action?{action,id:resourceId}:undefined,controller.signal);
   if(!Array.isArray(value?.items)||!Array.isArray(value.bookmarks)||!Array.isArray(value.followed))throw Error();
   if(!controller.signal.aborted)setFeed(value);
  }catch{if(!controller.signal.aborted)setError(action?'Couldn’t save your change. Try again.':'Couldn’t load resources. Try again.');}
  finally{if(!controller.signal.aborted){pending.current=false;setLoading(false);}}
 }
 useEffect(()=>{setFeed({items:[],bookmarks:[],followed:[]});setLoading(false);void load();return()=>{task.current?.abort();pending.current=false}},[id,offline]);
 const items=useMemo(()=>[...feed.items.map(x=>({...x,metadata:x.metadata||{}})),...original],[feed]);
 const visible=items.filter(x=>(!saved||feed.bookmarks.includes(x.id))&&(topic==='All'||x.metadata.topic===topic)&&
  [x.title,x.metadata.summary,x.metadata.topic,x.author].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
 useEffect(()=>{
  if(!cohesive||!stateRef)return;
  // Persist navigation only, never private prayer/note content or fetched member data.
  stateRef.current={owner:id||'guest',screen:screen==='prayer'?'home':screen,selected,query,topic,saved,limit,origin:origin.current,completedSaved,passage:passage?.id||null};
 },[cohesive,stateRef,id,screen,selected,query,topic,saved,limit,completedSaved,passage]);
 function back(){
  if(busy)return;
  if(passage){setPassage(null);return;}
  if(screen==='home'){if(cohesive&&onBack)return onBack();return go('today');}
  if(busy)return;
  if(screen==='prayer'&&(prayer.trim()||note.trim()))return Alert.alert('Leave this prayer?','Your unsaved words will be discarded.',[{text:'Stay',style:'cancel'},{text:'Leave',style:'destructive',onPress:()=>{setScreen('home');setNote('');setPrayer('')}}]);
  setScreen(screen==='detail'&&cohesive?origin.current:'home');setSelected(null);
 }
 useEffect(()=>{onBusy?.(busy);return()=>onBusy?.(false);},[busy,onBusy]);
 useEffect(()=>{if(!guardRef)return;const value={busy,dirty:screen==='prayer'&&(!!prayer.trim()||!!note.trim())};guardRef.current=value;return()=>{if(guardRef.current===value)guardRef.current=null;};});
 useEffect(()=>{const sub=BackHandler.addEventListener('hardwareBackPress',()=>{back();return true});return()=>sub.remove();});
 function begin(isGuided){setCompletedSaved(false);prayerId.current=newLocalId();setPrayer(isGuided?initialPrayer:'');setNote('');setShowNote(false);setGuided(isGuided);setSave(!cohesive);setScreen('prayer')}
 async function finish(){
  if(busy)return;
  if(!model?.data){
   if(prayer.trim()||note.trim()){Alert.alert('Keep your prayer?',id?'Your private space is unavailable. Reopen Promises and try again.':'Prayer is available without an account. Sign in next time to save it.',[{text:'Continue editing',style:'cancel'},{text:'Finish without saving',onPress:()=>setScreen('done')}]);return;}
   setScreen('done');return;
  }
  setBusy(true);
  const ok=await model.change(prev=>finishFaithPrayer(prev,{id:prayerId.current,prayer,note,day:localDay(),title:guided?'Prayer of faith':'My prayer',save}));
  setBusy(false);
  if(ok){setCompletedSaved(save&&!!(prayer.trim()||note.trim()));setScreen('done')}else Alert.alert('Couldn’t save your prayer','Please try again. Your words are still here.');
 }
 function readScripture(ref){
  const first=gatheringPassageSearch(ref,useEdition)[0];
  const found=first&&gatheringPassage(first.id);
  if(found)setPassage(found);
  else onReadBible?.();
 }
 const resource=selected&&items.find(x=>x.id===selected);
 const signInOr=fn=>id?fn():go('you');
 function detail(itemId){origin.current=screen;setSelected(itemId);setScreen('detail');}
 return <SafeAreaView style={s.root}><StatusBar style="dark"/><KeyboardAvoidingView style={s.flex} behavior={Platform.OS==='ios'?'padding':undefined}>
  <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
   <View style={s.header}><Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={back} style={s.back}><Glyph name="ArrowLeft" size={23} color="#343DD2"/></Pressable><Text accessibilityRole="header" style={[s.heading,s.flex]}>{screen==='home'?'Explore faith':passage?'Scripture':screen==='prayer'?'Prayer':screen==='done'?'Prayer complete':screen==='library'?'Faith library':'Explore faith'}</Text></View>
   {passage?<View style={s.card}><Text style={s.title}>{passage.ref}</Text><Text style={s.note}>{passage.version}</Text><Text selectable style={s.body}>{passage.verse}</Text><Button label="Open Bible" secondary press={()=>onReadBible?.(passage)}/>{!cohesive&&<Button label="Back to resource" secondary press={()=>setPassage(null)}/>}</View>:
   screen==='prayer'?<>
    <Text style={s.title}>{guided?'Prayer of faith':'Pray in your own words'}</Text>
    {!guided&&<Text style={s.note}>Take a moment to speak to God.</Text>}
    <TextInput accessibilityLabel="Your private prayer" placeholder="Write your prayer" value={prayer} onChangeText={setPrayer} autoCorrect={false} autoComplete="off" importantForAutofill="no" multiline maxLength={500} style={[s.input,s.textarea]}/>
    {showNote?<TextInput accessibilityLabel="Your private note" placeholder="What would you like to remember?" value={note} onChangeText={setNote} autoCorrect={false} autoComplete="off" importantForAutofill="no" multiline maxLength={400} style={[s.input,s.textarea]}/>:<Button label="Write a note" secondary press={()=>setShowNote(true)}/>}
    {id&&<Chip label={save?'Save to Prayer Journey ✓':'Save to Prayer Journey'} selected={save} press={()=>setSave(v=>!v)}/>}
    <Button disabled={busy} label={busy?'Saving…':'Finish prayer'} press={finish}/>
   </>:screen==='done'?<>
    <Text style={s.title}>Amen.</Text><Text style={s.body}>Take this moment with you.</Text>
    {completedSaved&&<Button label="Open Prayer Journey" secondary press={()=>go('prayerJourney')}/>}
    {onPrayerSupport&&<Button label="Request prayer support" secondary press={onPrayerSupport}/>}
    <Button label={cohesive?'Done':'Back to Explore faith'} press={()=>{setPrayer('');setNote('');setScreen('home')}}/>
   </>:screen==='detail'?resource?<>
    <Text style={[s.note,s.accent]}>{features[resource.featured]||kinds[resource.metadata.kind]||'Teaching'}</Text>
    <Text style={s.title}>{resource.title}</Text><Text style={s.note}>{resource.author}</Text>
    {!!resource.metadata.sourceAuthor&&<Text style={s.note}>{resource.metadata.sourceAuthor} · {resource.metadata.sourceTitle}</Text>}
    {resource.metadata.cover?<Image source={{uri:resource.metadata.cover}} style={s.cover}/>:artworkEnabled?<Artwork id={resource.id==="new-faith"?"faith-chapel":"faith-cover-default"} style={{width:106,height:106,borderRadius:16,alignSelf:"flex-start"}}/>:null}
    <Text selectable style={s.body}>{resource.body}</Text>
    {resource.metadata.references?.length>0&&<Text style={s.heading}>Scripture</Text>}
    {resource.metadata.references?.map(ref=><Button key={ref} label={ref} secondary press={()=>readScripture(ref)}/>)}
    {!!resource.metadata.sourceUrl&&<Button label={'Open source: '+(resource.metadata.sourceTitle||'Resource')} secondary press={()=>Alert.alert('Open source?',[resource.metadata.sourceAuthor,resource.metadata.sourceUrl].filter(Boolean).join('\n'),[{text:'Cancel',style:'cancel'},{text:'Open',onPress:()=>Linking.openURL(resource.metadata.sourceUrl).catch(()=>Alert.alert('Couldn’t open this link.'))}])}/>}
    {!original.some(x=>x.id===resource.id)&&<Button label={feed.bookmarks.includes(resource.id)?'Remove bookmark':'Save resource'} secondary disabled={loading} press={()=>signInOr(()=>load(feed.bookmarks.includes(resource.id)?'unsave':'save',resource.id))}/>}
    {!!resource.contributorId&&<Button label={feed.followed.includes(resource.contributorId)?'Unfollow contributor':'Follow contributor'} secondary disabled={loading} press={()=>signInOr(()=>load(feed.followed.includes(resource.contributorId)?'unfollow':'follow',resource.contributorId))}/>}
    {!!error&&<Text style={[s.note,s.error]} accessibilityRole="alert">{error}</Text>}
   </>:<Text style={s.body}>{loading?'Loading resource…':error||'This resource is no longer available.'}</Text>:cohesive&&screen==='home'?<>
    <View style={s.quietHero}><Artwork id="faith-dove" style={{width:Math.min(width-48,172),height:Math.min(width-48,172),borderRadius:22}} fallback={<SvgXml xml={dove} width={Math.min(width-48,300)} height={Math.min(width-48,300)*.75} accessible={false}/>}/>
      <Text accessibilityRole="header" style={[s.title,{textAlign:'center'}]}>A quiet moment with Jesus</Text><Text style={[s.note,{textAlign:'center'}]}>Start with Scripture, prayer or a question you’d like to talk through.</Text></View>
    <Item title="Read Scripture" detail="Find a verse or passage" press={onReadBible}/>
    <Item title="Prayer of faith" detail="A short guided prayer" press={()=>begin(true)}/>
    <Item title="Pray in your own words" press={()=>begin(false)}/>
    <Item title="Talk to someone" detail="Prayer and support" press={onCare||onPrayerSupport||(()=>go('you'))}/>
    {onDecision&&<Item title="Follow Jesus" detail="Decision and commitment" press={onDecision}/>}
    <Item title="New to faith" detail="Faith in Christ" press={()=>detail('new-faith')}/>
    <Item title="Faith library" detail="Teachings, studies, books and messages" press={()=>{setScreen('library');setLimit(12);}}/>
    {feed.canAuthor&&<Item title="Contributor workspace" press={()=>Linking.openURL(account.production?'https://app.mypromises.xyz/contributor':account.base+'/contributor').catch(()=>Alert.alert('Workspace unavailable.'))}/>}
   </>:<>
    {!cohesive&&<><View style={s.hero}><Artwork id="faith-dove" style={{width:142,height:142,borderRadius:20}} fallback={<SvgXml xml={dove} width={154} height={115} accessible={false}/>}/><Text style={[s.title,{textAlign:'center'}]}>Grow in faith</Text><Text style={[s.note,{textAlign:'center'}]}>Learn, pray and make room for Jesus.</Text></View>
    <Item title="New to faith" detail="Faith in Christ" press={()=>{setSelected('new-faith');setScreen('detail')}}/>
    {onDecision&&<Item title="Follow Jesus" detail="Decision and commitment" press={onDecision}/>}
    <Item title="Prayer of faith" detail="A guided prayer" press={()=>begin(true)}/>
    <Item title="Pray in your own words" press={()=>begin(false)}/>
    <Item title="Read Scripture" press={onReadBible}/><Item title="Talk to someone" press={onCare||(()=>go('you'))}/>{onPrayerSupport&&<Item title="Request prayer support" press={onPrayerSupport}/>}
    {feed.canAuthor&&<Item title="Contributor workspace" press={()=>Linking.openURL(account.production?'https://app.mypromises.xyz/contributor':account.base+'/contributor').catch(()=>Alert.alert('Workspace unavailable.'))}/>}
    </>}{!cohesive&&<Text style={s.title}>Faith library</Text>}
    <TextInput accessibilityLabel="Search faith resources" placeholder="Search topics or teachings" value={query} onChangeText={v=>{setQuery(v);setLimit(12);}} style={s.input}/>
    <View style={s.wrap}><Chip label="All" selected={topic==='All'&&!saved} press={()=>{setSaved(false);setTopic('All');setLimit(12)}}/><Chip label="Saved" selected={saved} press={()=>{setSaved(true);setTopic('All');setLimit(12)}}/>
    {[...new Set(items.map(x=>x.metadata.topic).filter(Boolean))].slice(0,6).map(value=><Chip key={value} label={value} selected={topic===value&&!saved} press={()=>{setSaved(false);setTopic(value);setLimit(12)}}/>)}</View>
    {loading&&<Text style={s.note}>Loading resources…</Text>}
    {!!error&&<View><Text style={s.note} accessibilityRole="alert">{error}</Text>{!offline&&<Button label="Retry" secondary press={()=>load()}/>}</View>}
    {!loading&&!visible.length&&<Text style={s.note}>{saved?'Your saved resources will appear here.':'No matching resources.'}</Text>}
    {(cohesive?visible.slice(0,limit):visible).map(item=><ResourceCard key={item.id} item={item} open={()=>detail(item.id)}/>)}
    {cohesive&&visible.length>limit&&<Button label="Show more resources" secondary press={()=>setLimit(n=>n+12)}/>}
   </>}
  </ScrollView>
 </KeyboardAvoidingView></SafeAreaView>
}
