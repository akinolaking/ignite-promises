import {Artwork,artworkEnabled,artworkSource} from './artworkAssets';
import {sansFamily} from './typography';
import React, {useEffect,useRef,useState} from 'react';
import {
  Alert, BackHandler, Image, KeyboardAvoidingView, PixelRatio, Platform, Pressable,
  ScrollView, Share, StyleSheet, Text, TextInput, useWindowDimensions, View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {StatusBar} from 'expo-status-bar';
import MaterialIcons from './ScreenIcon';
import {SvgXml} from 'react-native-svg';
import {moods} from '../modules/recommendations/index.mjs';
import {characterCount} from '../modules/journey/index.mjs';
import {dayLabel,localDay} from './historyCalendar.mjs';
import {chapel,dove} from './exploreArt.mjs';
import {stillWater,firstLight} from './wallpaperArt.mjs';

const ink='#11162B', soft='#60677D', blue='#4148E8', pale='#F1F3F9', rule='#E2E4EE';
const pressed=({pressed})=>pressed&&{opacity:.75};
// Use only the passage and prayer, never the feeling paired with the song.
const defaultMoment=moods.find(row=>row.ref==='Psalm 46:1');

function Round({label,name,press,disabled=false}) {
  return <Pressable accessibilityLabel={label} accessibilityRole="button" onPress={press}
    disabled={disabled} style={state=>[s.round,pressed(state)]}>
    <MaterialIcons name={name} color={blue} size={23}/>
  </Pressable>;
}
function Header({title,back,edit,disabled=false}) {
  return <View style={s.header}>
    <Round label="Back" name="arrow-back" press={back} disabled={disabled}/>
    <Text style={[s.label,s.center,s.flex]} accessibilityRole="header">{title}</Text>
    {edit?<Round label={'Edit '+title.toLowerCase()} name="edit" press={edit}/>:<View style={{width:46}}/>}
  </View>;
}
function Action({label,press,bare=false,disabled=false}) {
  return <Pressable accessibilityRole="button" onPress={press} accessibilityState={{disabled}}
    disabled={disabled} style={state=>[s.action,bare&&s.bare,disabled&&s.off,pressed(state)]}>
    <Text style={[s.label,s.center,{color:disabled?soft:bare?blue:'#FFFFFF'}]}>{label}</Text>
  </Pressable>;
}
function Row({title,detail,press}) {
  return <Pressable accessibilityRole="button" onPress={press} style={state=>[s.row,pressed(state)]}>
    <View style={s.flex}>
      <Text style={s.label}>{title}</Text>
      <Text style={s.detail}>{detail}</Text>
    </View>
    <MaterialIcons name="chevron-right" size={23} color={blue}/>
  </Pressable>;
}
function Illustration({xml,w,h,artId}) {
  const {width}=useWindowDimensions();
  const size=Math.min(w,width-44);
  return <View style={s.art} accessible={false} importantForAccessibility="no-hide-descendants">
    <Artwork id={artId} style={{width:size,height:size*h/w,borderRadius:22}} resizeMode="cover" fallback={<SvgXml width={size} height={size*h/w} xml={xml}/>}/>
  </View>;
}

export function Wallpaper({back}) {
  const {width,fontScale}=useWindowDimensions();
  const size=Math.min(168,(width-66)/2);
  const [theme,setTheme]=useState('');
  const [readyTheme,setReadyTheme]=useState(null),[failedTheme,setFailedTheme]=useState(null);
  const themeEpoch=useRef(0),epoch=themeEpoch.current;
  const chooseTheme=value=>{if(value!==theme){themeEpoch.current++;setReadyTheme(null);setFailedTheme(null);setTheme(value);}};
  const [busy,setBusy]=useState(false);
  const image=useRef(null),pending=useRef(false);
  const dawn=theme==='First light';
  const wallpaperSource=theme?artworkSource(dawn?'wallpaper-first-light':'wallpaper-still-water'):null;
  const artReady=!wallpaperSource||readyTheme===theme||failedTheme===theme;
  function close() {
    if (pending.current) return;
    if (theme) chooseTheme('');
    else back();
  }
  useEffect(()=>{
    const handler=BackHandler.addEventListener('hardwareBackPress',()=>{close();return true;});
    return ()=>handler.remove();
  });
  async function exportPicture() {
    if (!image.current||pending.current||!artReady) return;
    pending.current=true;
    setBusy(true);
    try {
      // As in CardStudio, snapshot only the art. No lock-screen text, prayer,
      // reflection, title or account information is ever in this view.
      const {captureRef,releaseCapture}=require('react-native-view-shot');
      const sharing=require('expo-sharing');
      if (!await sharing.isAvailableAsync()) throw new Error();
      if (!image.current) return;
      const scale=Platform.OS==='ios'?PixelRatio.get():1;
      const uri=await captureRef(image.current,{
        result:'tmpfile',format:'png',quality:1,width:1080/scale,height:2348/scale,
      });
      if (!image.current) {releaseCapture(uri);return;}
      await sharing.shareAsync(uri,{mimeType:'image/png',UTI:'public.png',dialogTitle:'Save wallpaper'});
    } catch {
      if (image.current) Alert.alert('Couldn’t open sharing.','The preview is still here. Please try again.');
    } finally {
      pending.current=false;
      if (image.current) setBusy(false);
    }
  }
  function art(title,xml) {
    return <Pressable accessibilityLabel={title} accessibilityRole="button" onPress={()=>chooseTheme(title)}
      style={state=>[s.theme,{width:size},pressed(state)]}>
      <View style={s.preview}><Artwork id={title==="First light"?"wallpaper-preview-first-light":"wallpaper-preview-still-water"} style={{width:size,height:artworkEnabled?size:size*874/402}} resizeMode="cover" fallback={<SvgXml width={size} height={size*874/402} xml={xml}/>}/></View>
      <Text style={[s.label,s.center]}>{title}</Text>
      <Text style={[s.detail,s.blue,s.center]}>Preview</Text>
    </Pressable>;
  }
  const large=Math.min(236,width-54);
  return <>
    <Header title="Wallpaper" back={close} disabled={busy}/>
    {!theme?<View style={s.flex}>
      <Text style={[s.title,{marginTop:35}]}>Which colours feel right?</Text>
      <Text style={[s.detail,{marginTop:11}]}>Preview your wallpaper before saving it.</Text>
      <View style={[s.themes,width/fontScale<265&&s.stacked]}>
        {art('Still water',stillWater)}
        {art('First light',firstLight)}
      </View>
      <Text style={[s.detail,s.center,{marginVertical:35}]}>The image saves without words or controls.</Text>
      <View style={s.fill}/>
      <Action label="Choose an image to save" press={()=>Alert.alert('Choose an image','',[
        {text:'Still water',onPress:()=>chooseTheme('Still water')},
        {text:'First light',onPress:()=>chooseTheme('First light')},
        {text:'Cancel',style:'cancel'},
      ])}/>
    </View>:<>
      <Text style={[s.title,s.center,{marginVertical:14}]}>{theme}</Text>
      <View style={s.poster} collapsable={false} ref={image}>
        {wallpaperSource&&failedTheme!==theme?<Image key={theme} source={wallpaperSource} style={{width:large,height:large*874/402}} resizeMode="cover" fadeDuration={0}
          accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" onLoad={()=>{if(epoch===themeEpoch.current)setReadyTheme(theme);}} onError={()=>{if(epoch===themeEpoch.current)setFailedTheme(theme);}}/>
          :<SvgXml width={large} height={large*874/402} xml={dawn?firstLight:stillWater}/>}
      </View>
      {!!wallpaperSource&&failedTheme===theme&&<Text accessibilityRole="alert" style={[s.detail,s.center]}>The original design is shown because this artwork could not open.</Text>}
      <Text style={[s.detail,s.center,{marginVertical:18}]}>Save the image to your phone, then choose it in your wallpaper settings.</Text>
      <View style={s.fill}/>
      <Action label={busy?'Preparing image…':'Save or share image'} disabled={busy||!artReady} press={exportPicture}/>
    </>}
  </>;
}

function Writing({note,initial,date,onDone,back,reset,refLabel=defaultMoment.ref}) {
  const [text,setText]=useState(initial);
  const limit=note?2000:700;
  const count=characterCount(text);
  const over=count>limit||text.length>32000;
  function close() {
    if (text===initial) return back();
    Alert.alert('Discard these edits?','Your earlier words will stay unchanged.',[
      {text:'Keep writing',style:'cancel'},{text:'Discard edits',style:'destructive',onPress:back},
    ]);
  }
  useEffect(()=>{
    const handler=BackHandler.addEventListener('hardwareBackPress',()=>{close();return true;});
    return ()=>handler.remove();
  });
  return <>
    <Header title={note?'Reflection':'Edit prayer'} back={close}/>
    <View style={note?s.paper:s.edit}>
      {note&&<Text style={s.detail}>{dayLabel(date)}</Text>}
      <Text style={[s.body,s.blue,{marginTop:5}]}>{refLabel}</Text>
      {note&&<View style={s.rule}/>}
      <TextInput value={text} onChangeText={setText} multiline autoFocus
        autoCorrect={false} spellCheck={false} autoComplete="off" importantForAutofill="no"
        accessibilityLabel={note?'Private reflection':'Prayer in your own words'}
        placeholder={note?'What would you like to remember?':'Write your prayer'}
        placeholderTextColor={soft} textAlignVertical="top" style={[s.input,!note&&s.prayerInput]}/>
      <View style={s.private}>
        <MaterialIcons name="lock-outline" color={soft} size={19}/>
        <Text style={[s.detail,s.flex]}>Only you · This session</Text>
      </View>
    </View>
    {!note&&<Action label="Keep the original" press={reset} bare/>}
    <View style={s.fill}/>
    <View style={s.tools}>
      <Text style={[s.detail,s.flex,over&&s.error]} accessibilityLiveRegion="polite">
        {count.toLocaleString('en-GB')} / {limit.toLocaleString('en-GB')}
      </Text>
      <Action label={note?'Done':'Save'} press={()=>onDone(text.trim())} disabled={!text.trim()||over}/>
    </View>
  </>;
}

export function Explore({go,onCare,initialPrayer=false,initialNote=false,draftRef,moment,onEdit,onReflect,hasReflection=false,onFinish}) {
  const {ref:reference,verse,prayer:original}=moment||defaultMoment;
  const ownDraft=useRef(null);
  const session=draftRef||ownDraft;
  const [draft,setDraft]=useState(()=>onEdit?{}:session.current||{});
  const [page,setPage]=useState(()=>initialNote?(draft.note?'read':'write'):initialPrayer?'prayer':'explore');
  const returnTo=useRef(initialNote?'today':'prayer');
  const prayer=draft.editedPrayer||original;
  const noteBack=()=>setPage('prayer');
  const leave=()=>go('today');
  function change(fields) {
    const next={...draft,...fields};
    session.current=next;
    setDraft(next);
  }
  function close() {
    if (page==='read') {
      if (returnTo.current==='today') leave();
      else setPage(returnTo.current);
    } else if (page==='prayer'&&!initialPrayer) setPage('explore');
    else leave();
  }
  useEffect(()=>{
    if (['edit','wallpaper','write'].includes(page)) return;
    const handler=BackHandler.addEventListener('hardwareBackPress',()=>{close();return true;});
    return ()=>handler.remove();
  });
  const read=()=>go('psalm');
  const write=()=>setPage('write');
  function help() {
    if (onCare) return onCare();
    Alert.alert('Talk to someone','Sign in to choose a minister and review what you want to send. Your private prayer and note stay out of the message.',[
      {text:'Stay here',style:'cancel'},{text:'Open Your space',onPress:()=>go('you')},
    ]);
  }
  function copyNote() {
    Alert.alert('Keep a copy of this note?','Choose a private destination for your reflection.',[
      {text:'Cancel',style:'cancel'},
      {text:'Choose destination',onPress:async()=>{
        try {await Share.share({message:reference+'\n'+draft.note});}
        catch {Alert.alert('Sharing unavailable.','Your note is still here.');}
      }},
    ]);
  }
  function clearNote() {
    Alert.alert('Discard this reflection?','This removes the note from this session.',[
      {text:'Cancel',style:'cancel'},
      {text:'Discard',style:'destructive',onPress:()=>{change({note:'',day:null});close();}},
    ]);
  }
  function contents() {
    if (page==='wallpaper') return <Wallpaper back={noteBack}/>;
    if (page==='edit') return <Writing refLabel={reference} initial={prayer} back={noteBack}
      reset={()=>{change({editedPrayer:''});noteBack();}}
      onDone={text=>{change({editedPrayer:text===original?'':text});noteBack();}}/>;
    if (page==='write') return <Writing refLabel={reference} note initial={draft.note||''} date={draft.day||localDay()}
      back={()=>draft.note?setPage('read'):initialNote?leave():noteBack()}
      onDone={note=>{change({note,day:draft.day||localDay()});setPage('read');}}/>;
    if (page==='read') return <>
      <Header title="Reflection" back={close} edit={write}/>
      <Pressable accessibilityRole="button" accessibilityLabel={'Read '+reference.split(':')[0]} onPress={read}
        style={state=>[s.paper,pressed(state)]}>
        <Text style={[s.label,s.blue]}>{reference}{moment?.scriptureEdition?' · '+moment.version:''}</Text>
        <Text style={[s.verse,{marginTop:22}]}>{verse}</Text>{moment?.scriptureEdition==='NKJV'&&<Text style={s.detail}>{moment.attribution}</Text>}
      </Pressable>
      <View style={s.paper}>
        <Text style={s.detail}>{dayLabel(draft.day||localDay())}</Text>
        <Text selectable style={s.note}>{draft.note}</Text>
      </View>
      <Text style={[s.detail,s.center,{marginTop:24}]}>This note stays in this session. Closing the app or changing accounts clears it.</Text>
      <View style={s.fill}/>
      <Action label="Discard reflection" press={clearNote} bare/>
      <Action label="Save a private copy" press={copyNote}/>
    </>;
    if (page==='prayer') return <>
      <Header title={draft.editedPrayer?'My prayer':'Prayer'} back={close} edit={onEdit||(()=>setPage('edit'))}/>
      {draft.editedPrayer?<View style={s.saved}>
        <MaterialIcons name="check-circle" size={19} color="#197466"/>
        <Text style={[s.detail,{color:'#197466'}]}>Kept for this session</Text>
      </View>:<Illustration xml={chapel} artId="faith-chapel" w={260} h={225}/>}
      <Action label={reference} press={read} bare/>
      <Text selectable style={s.prayer}>{draft.editedPrayer||original.replace(/\s+Amen\.$/,'')}</Text>
      {!draft.editedPrayer&&/\s+Amen\.$/.test(original)&&<Text style={[s.verse,s.center,{marginTop:29}]}>Amen.</Text>}
      <View style={s.fill}/>
      <View style={s.links}>
        {onReflect?<Action label={hasReflection?'Read reflection':'Write a reflection'} press={onReflect} bare/>:
          <Action label={draft.note?'Read my note':'Write a note'}
            press={()=>{returnTo.current='prayer';setPage(draft.note?'read':'write');}} bare/>}
        <Action label="Wallpaper" press={()=>setPage('wallpaper')} bare/>
      </View>
      <Action label="Finish prayer" press={onFinish||(()=>go('journey'))}/>
    </>;
    return <>
      <Header title="Explore faith" back={leave}/>
      <Illustration xml={dove} artId="faith-dove" w={320} h={240}/>
      <Text accessibilityRole="header" style={[s.title,s.center,{marginTop:30}]}>A quiet moment with Jesus</Text>
      <Text style={[s.label,s.center,{color:soft,lineHeight:25,marginVertical:20}]}>
        You can start with a verse, a prayer or a question you’d like to talk through.
      </Text>
      <View style={s.fill}/>
      <Row title="Read Psalm 46" detail="Where can I find refuge?" press={read}/>
      <Row title="Pray in my own words" detail="Start with a short prayer you can edit." press={()=>setPage('prayer')}/>
      {!!draft.note&&<Row title="Read my note" detail="Only available in this session."
        press={()=>{returnTo.current='explore';setPage('read');}}/>}
      <Row title="Talk to someone" detail="Choose what you want to share." press={help}/>
      <Action label="Back to Today" press={leave} bare/>
    </>;
  }
  const paper=['read','write'].includes(page);
  return <SafeAreaView style={[s.screen,paper&&s.tint]}>
    <StatusBar style="dark"/>
    <KeyboardAvoidingView style={s.flex} behavior={Platform.OS==='ios'?'padding':undefined}>
      <ScrollView key={page} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={s.scroll}>
        <View style={s.content}>{contents()}</View>
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

const base={fontFamily:sansFamily,color:ink};
const s=StyleSheet.create({
  flex:{flex:1},screen:{flex:1,backgroundColor:'#FFFFFF'},tint:{backgroundColor:'#F3F5FA'},
  scroll:{flexGrow:1,alignItems:'center'},
  content:{width:'100%',maxWidth:402,paddingHorizontal:22,paddingTop:6,paddingBottom:10,flexGrow:1},
  header:{flexDirection:'row',alignItems:'center',gap:8,minHeight:46},
  round:{width:46,height:46,backgroundColor:pale,borderRadius:23,alignItems:'center',justifyContent:'center'},
  center:{textAlign:'center'},blue:{color:blue},error:{color:'#A52F43'},
  label:{...base,fontSize:16,lineHeight:22},body:{...base,fontSize:15,lineHeight:22},
  detail:{...base,color:soft,fontSize:14,lineHeight:20,marginTop:3},
  title:{...base,fontSize:21,lineHeight:29},
  action:{minHeight:54,borderRadius:27,paddingHorizontal:22,paddingVertical:10,alignItems:'center',
    justifyContent:'center',backgroundColor:'#0C1433'},
  bare:{backgroundColor:'transparent'},off:{backgroundColor:'#E1E6F0'},
  row:{flexDirection:'row',alignItems:'center',minHeight:75,borderBottomWidth:1,borderBottomColor:rule,gap:10,paddingHorizontal:4,paddingVertical:11},
  art:{alignSelf:'center',marginTop:26,marginBottom:6},
  fill:{flexGrow:1,minHeight:17},
  prayer:{...base,fontSize:19,lineHeight:32,textAlign:'center',marginTop:24,marginHorizontal:12},
  verse:{...base,fontSize:18,lineHeight:28},
  links:{alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',flexDirection:'row',marginBottom:28},
  saved:{flexDirection:'row',alignSelf:'center',alignItems:'center',gap:8,marginVertical:65},
  input:{...base,fontSize:17,lineHeight:27,minHeight:205,marginTop:12,padding:0},
  prayerInput:{fontSize:19,lineHeight:30,marginVertical:24},
  paper:{backgroundColor:'#FFFFFF',marginHorizontal:-6,borderRadius:22,padding:20,marginTop:18},
  edit:{marginTop:33},
  note:{...base,fontSize:17,lineHeight:27,marginTop:23},
  rule:{height:1,backgroundColor:rule,marginTop:12},
  private:{flexDirection:'row',alignItems:'center',gap:7,marginTop:14},
  tools:{flexDirection:'row',alignItems:'center',gap:16,minHeight:72,borderTopColor:rule,borderTopWidth:1},
  themes:{marginTop:47,flexDirection:'row',alignItems:'flex-start',justifyContent:'space-between',gap:14},
  stacked:{flexDirection:'column',alignItems:'center'},
  theme:{gap:7,alignItems:'center'},preview:{borderRadius:18,overflow:'hidden',marginBottom:10},
  poster:{alignSelf:'center'},
});
