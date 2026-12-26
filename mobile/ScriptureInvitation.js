import {sansFamily} from './typography';
import React, {useEffect, useRef, useState} from 'react';
import {Alert, Linking, Modal, Pressable, ScrollView, Share, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {StatusBar} from 'expo-status-bar';
import {SvgXml} from 'react-native-svg';
import {playerArt,playerCoverId} from './playerArt.mjs';
import {Artwork,artworkEnabled} from './artworkAssets';
import Feather from './ScreenIcon';
import {readChapter} from './readChapter.mjs';
import {useOnlinePassage} from './OnlineScripture';
import {readings, localMedia} from '../modules/recommendations/index.mjs';

const ink='#11162B',blue='#4148E8',soft='#60677D',pale='#F1F3F9',navy='#121A34';
const reading=readings.find(row=>row.ref==='Psalm 46:1'&&row.chapter==='PSA.46');
const defaultPassage=localMedia(reading);
// Verse counts in the licensed WEB edition served by the chapter endpoint.
const lengths={"1PE.5":14,"1TH.5":28,"2CO.8":24,"EPH.4":32,"GAL.6":18,"HEB.10":39,"ISA.26":21,"ISA.40":31,"JAS.1":27,"JHN.14":31,"MAT.11":30,"MAT.5":48,"MAT.6":34,"MRK.6":56,"PHP.4":23,"PRO.3":35,"PSA.107":43,"PSA.119":176,"PSA.126":6,"PSA.130":8,"PSA.141":10,"PSA.147":20,"PSA.23":6,"PSA.25":22,"PSA.27":14,"PSA.34":22,"PSA.4":8,"PSA.46":11,"PSA.56":13,"PSA.61":8,"PSA.94":23,"ROM.12":21,"ROM.15":33};
// The public-domain WEB invitation uses exactly the three verses in the
// source.
const invitation=[
  defaultPassage.verse,
  "Therefore we won't be afraid, though the earth changes, though the mountains are shaken into the heart of the seas;",
  'though its waters roar and are troubled, though the mountains tremble with their swelling. Selah.',
];

const windowArt=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 225"><defs><linearGradient id="arch" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#6B76C3"/><stop offset=".61" stop-color="#F5BFB2"/><stop offset="1" stop-color="#FEE5C1"/></linearGradient></defs>
 <path d="M44 188V87a86 86 0 0 1 172 0v101Z" fill="url(#arch)"/>
 <circle cx="153" cy="117" r="43" fill="#FFE5C1" opacity=".5"/><circle cx="153" cy="117" r="31" fill="#FFF4D9"/>
 <path d="M44 132L72 112L111 137L164 145L216 105V189H44Z" fill="#AB92BB"/>
 <path d="M44 125L82 136L94 133L132 151L178 145L216 117V190H44Z" fill="#7079AD"/>
 <path d="M44 147Q84 149 111 161T216 140V190H44Z" fill="#37467C"/>
 <path d="M44 85H216M124 1V189" fill="none" stroke="#fff" stroke-width="6"/>
 <path d="M44 188H216L259 218H1Z" fill="#F7EFE8"/><path d="M149 189H184L212 216H178Z" fill="#FFFCF6"/>
 <path d="M39 184c0 -15 18 -17 23 -14l10 19q-18 8 -33 -5Z" fill="#5562B7"/>
 <path d="M56 172Q51 132 35 110M52 159Q55 139 71 126M50 153Q38 138 16 141" fill="none" stroke="#2E5C60" stroke-width="2"/>
 <path d="M40 122Q16 118 18 96Q38 103 40 122M48 139Q35 119 53 110Q59 127 48 139M66 131Q68 109 88 111Q86 127 66 131M34 144Q20 130 3 144Q17 155 34 144M57 148Q63 126 82 137Q76 149 57 148Z" fill="#35776C"/>
 <path d="M95 199l10 -27 36 5 35 -5 14 26 -46 7Z" fill="#344175"/>
 <path d="M98 194l10 -25q24 -2 33 9q15 -11 33 -9l12 25q-28 0 -42 7q-15 -7 -46 -7Z" fill="#FFF8DD"/>
 <path d="M141 177l3 24M112 179l20 2M111 184l19 1M153 180l19 -2M153 185l20 -2" stroke="#D8B498" fill="none" stroke-width="1.8"/></svg>`;

export function Header({title,onBack,large,changeSize}) {
  return <View style={s.header}>
    <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={s.round}>
      <Feather name="arrow-left" color={ink} size={21}/>
    </Pressable>
    <Text accessibilityRole="header" style={[s.body,s.grow,s.center]}>{title}</Text>
    <Pressable accessibilityRole="switch" accessibilityLabel="Larger reading text"
      accessibilityState={{checked:large}} style={[s.round,large&&s.chosen]} onPress={changeSize}>
      <Text style={[s.type,large&&s.light]}>Tt</Text>
    </Pressable>
  </View>;
}

function Prayer({passage,close,large,changeSize,contrast}) {
  const {width}=useWindowDimensions();
  const size=Math.min(width-72,260);
  return <Modal visible presentationStyle="fullScreen" onRequestClose={close}>
    <SafeAreaView style={s.safe}>
      <View style={s.page}>
        <Header title="Prayer" onBack={close} large={large} changeSize={changeSize}/>
        <ScrollView contentContainerStyle={s.prayer}>
          <Artwork id="bible-open-book" testID="scripture-prayer-art" resizeMode="contain" style={{width:size,height:size*225/260}} fallback={<SvgXml xml={windowArt} width={size} height={size*225/260} accessible={false}/>}/>
          <Pressable accessibilityRole="button" accessibilityLabel={'Read '+passage.ref.split(':')[0]} onPress={close} style={s.action}>
            <Text style={s.link}>{passage.ref}</Text>
          </Pressable>
          <Text selectable style={[s.prayerText,large&&s.large,contrast&&s.dark]}>{passage.prayer.replace(/ Amen\.$/,'')}</Text>
          {/ Amen\.$/.test(passage.prayer)&&<Text style={[s.prayerText,large&&s.large,contrast&&s.dark]}>Amen.</Text>}
          <Pressable accessibilityRole="button" style={[s.action,s.primary,s.finish]} onPress={close}>
            <Text style={[s.body,s.light]}>Finish prayer</Text>
          </Pressable>
        </ScrollView>
      </View>
    </SafeAreaView>
  </Modal>;
}

function PlayerLink({passage,onListen}) {
  return <Pressable style={s.player} accessibilityRole="button" accessibilityLabel={'Open player · '+passage.song} onPress={onListen}>
    <View style={s.album}><Artwork id={playerCoverId(passage.song)} testID="scripture-music-cover" resizeMode="cover" style={{width:46,height:46}} fallback={<SvgXml xml={playerArt[passage.song]||playerArt.original} width={46} height={46} accessible={false}/>}/></View>
    <View style={s.grow}>
      <Text style={[s.body,s.light]}>{passage.song}</Text>
      <Text style={s.artist}>{passage.artist}</Text>
    </View>
    <View style={s.round}><Feather name="play" color={navy} size={20}/></View>
  </Pressable>;
}

async function openBible(passage) {
  try{await Linking.openURL(passage.bibleUrl);}
  catch{Alert.alert('Couldn’t open Bible.com.', 'Try again when you’re connected.');}
}
async function shareVerse(passage) {
  try{await Share.share({message:passage.verse+'\n'+passage.ref+' · '+passage.version+'\n'+(passage.scriptureEdition?passage.attribution+'\n':'')+passage.bibleUrl});}
  catch{Alert.alert('Couldn’t open sharing.');}
}

function Verses({passage,api,offline,large,contrast,onlineContent,onOpenBible}) {
  const [title,focus]=passage.ref.split(':');
  const elevated=process.env.EXPO_PUBLIC_PROMISES_SCRIPTURE_V2==='true'&&!!passage.scriptureEdition;
  const excerpt=!elevated&&passage.ref===defaultPassage.ref&&passage.version==='WEB'
    ?[passage.verse,...invitation.slice(1)]:[passage.verse];
  const [chapter,setChapter]=useState(null);
  const [pending,setPending]=useState(false);
  const [failed,setFailed]=useState(false);
  const active=useRef(null);
  const canRead=!!passage?.chapter;
  useEffect(()=>{
    if(!canRead){setChapter(null);setPending(false);setFailed(false);}
    return ()=>{active.current?.abort();active.current=null;};
  },[canRead]);

  async function read() {
    if(!canRead||active.current)return;
    if(chapter){setChapter(null);return;}
    const task=new AbortController();
    active.current=task;
    setPending(true);setFailed(false);
    try{
      const result=elevated?require('./scriptureMoment.mjs').localEditionChapter(passage):await readChapter(passage,'WEB',offline||!api?null:path=>api(path,'GET',undefined,task.signal));
      if(elevated){if(!result?.rows?.length){setFailed(true);return;}setChapter({verses:result.rows,attribution:result.attribution});return;}
      if(task.signal.aborted)return;
      const verses=result?.text.split(/\r?\n\r?\n/);
      // Never present a truncated response as a complete chapter.
      if(!verses||verses.length!==lengths[passage.chapter]||verses.some((text,i)=>!text.startsWith((i+1)+' ')||!text.slice(text.indexOf(' ')+1).trim())){
        setFailed(true);return;
      }
      setChapter({verses:verses.map((line,i)=>[i+1,line.slice(line.indexOf(' ')+1)]),attribution:result.attribution});
    }catch{
      if(!task.signal.aborted)setFailed(true);
    }finally{
      if(!task.signal.aborted){active.current=null;setPending(false);}
    }
  }
  const full=canRead&&chapter;
  const online=!!onlineContent&&!full;
  return <>
    <View style={s.title}>
      <Text accessibilityRole="header" style={[s.heading,contrast&&s.dark]}>{title}</Text>
      <Text style={[s.link,contrast&&s.dark]}>{online?'New King James Version   ·   NKJV':(elevated?passage.editionName:'World English Bible')+'   ·   '+(full&&!elevated?'WEB':passage.version)}</Text>
    </View>
    {(full?full.verses:online?[[Number(focus)||1,onlineContent.text]]:excerpt.map((verse,i)=>[i+Number(focus),verse])).map(([number,verse])=><View key={number} style={[s.row,number===Number(focus)&&s.highlight]}>
      <Text style={[s.number,contrast&&s.dark]}>{number}</Text>
      <Text selectable={!online} style={[s.verse,large&&s.large,contrast&&s.dark]}>{verse||'Not printed in this edition.'}</Text>
    </View>)}
    {online&&<Text style={[s.note,s.center]}>{onlineContent.attribution}</Text>}
    {canRead&&<Pressable accessibilityRole="button" disabled={pending} accessibilityState={{disabled:pending,busy:pending}}
      style={s.action} onPress={online&&onOpenBible?()=>onOpenBible(title):read}>
      <Text style={s.link}>{pending?'Opening…':full?'Close chapter':'Read chapter · '+(online?'NKJV':elevated?passage.version:'WEB')}</Text>
    </Pressable>}
    {canRead&&failed&&<Text accessibilityRole="alert" style={[s.note,s.center]}>Couldn’t open this chapter. Try again or continue in Bible.com.</Text>}
    {passage.scriptureUnavailable&&<Text accessibilityRole="alert" style={[s.note,s.center]}>{passage.scriptureUnavailable}</Text>}
    {offline&&!elevated&&<Text style={[s.note,s.center]}>Reconnect to continue in Bible.com.</Text>}
    {!online&&<Pressable accessibilityRole="button" onPress={()=>shareVerse(passage)} style={s.action}>
      <Feather name="share" size={18} color={blue}/><Text style={s.link}>{'Share '+passage.ref}</Text>
    </Pressable>}
  </>;
}

export function ScriptureInvitation({browse,moment:passage=defaultPassage,bottomNav,api,offline=false,display={},onBack,onListen,miniPlayer,visible=true,initialPrayer=false,userId,onlinePreferred=false,onOpenBible}) {
  const onlineContent=useOnlinePassage({api,offline,enabled:visible&&!passage.reopened,preferred:onlinePreferred,reference:passage.ref,userId});
  const [large,setLarge]=useState(!!display.large);
  const [praying,setPraying]=useState(initialPrayer);
  const {height,fontScale}=useWindowDimensions();
  const compact=height<620||height/fontScale<545||Boolean(browse&&(height<760||height/fontScale<690));
  const changeSize=()=>setLarge(v=>!v);
  const footer=<View style={s.footer}>
    {miniPlayer||(onListen&&<PlayerLink passage={passage} onListen={onListen}/>)}
    {onOpenBible?<Pressable accessibilityRole="button" style={[s.action,s.primary]} onPress={()=>onOpenBible(passage.ref)}>
      <Text style={[s.body,s.center,s.light]}>Open Bible reader</Text>
    </Pressable>:<Pressable accessibilityRole="link" style={[s.action,s.primary,offline&&s.offline]} onPress={()=>openBible(passage)}
      disabled={offline} accessibilityState={{disabled:offline}}>
      <Text style={[s.body,s.center,offline?s.muted:s.light]}>Continue in Bible.com</Text>
    </Pressable>}
    <Pressable accessibilityRole="button" style={s.action} onPress={()=>setPraying(true)}>
      <Text style={s.link}>Pray with this verse</Text>
    </Pressable>
  </View>;
  return <SafeAreaView style={s.safe}>
    <StatusBar style="dark"/>
    <View style={s.page}>
      <Header title="Scripture" onBack={onBack} large={large} changeSize={changeSize}/>
      <ScrollView style={s.grow} contentContainerStyle={s.content}>
        {browse&&<Pressable accessibilityRole="button" onPress={browse} style={[s.action,{backgroundColor:pale,marginHorizontal:20,marginBottom:18}]}>{artworkEnabled&&<Artwork id="bible-open-book" testID="scripture-invitation-browse-art" resizeMode="cover" style={{width:40,height:40,borderRadius:10}}/>}<Text style={s.link}>Browse the Bible</Text></Pressable>}
        <Verses key={passage.ref+':'+passage.version} passage={passage} api={api} offline={offline} large={large} contrast={display.contrast} onlineContent={onlineContent} onOpenBible={onOpenBible}/>
        {compact&&footer}
      </ScrollView>
      {!compact&&footer}
    </View>
    {bottomNav}
    {visible&&praying&&<Prayer passage={passage} close={()=>setPraying(false)} large={large} changeSize={changeSize} contrast={display.contrast}/>}
  </SafeAreaView>;
}

const body={fontFamily:sansFamily,fontSize:16,lineHeight:23,color:ink};
const s=StyleSheet.create({
  safe:{flex:1,backgroundColor:'#FFFFFF'},page:{flex:1,maxWidth:600,width:'100%',alignSelf:'center'},
  grow:{flex:1},body,light:{color:'#FFFFFF'},dark:{color:'#000000'},center:{textAlign:'center'},muted:{color:soft},
  header:{flexDirection:'row',paddingHorizontal:20,paddingVertical:6,alignItems:'center',gap:10},
  round:{width:46,minHeight:46,borderRadius:23,backgroundColor:pale,alignItems:'center',justifyContent:'center'},
  type:{...body,fontSize:20,lineHeight:26},chosen:{backgroundColor:blue},
  content:{paddingTop:20,paddingBottom:12},title:{gap:20,marginHorizontal:24,borderBottomWidth:1,borderColor:'#E2E4EE',paddingBottom:19,marginBottom:17},
  heading:{...body,fontSize:23,lineHeight:31},
  row:{flexDirection:'row',marginHorizontal:16,paddingHorizontal:13,paddingVertical:14,marginBottom:7,gap:4},
  highlight:{backgroundColor:'#E9EEFE',borderRadius:17},
  number:{...body,minWidth:23,fontSize:13,lineHeight:22,color:blue},
  verse:{...body,flex:1,fontSize:21,lineHeight:28,paddingRight:6},
  large:{fontSize:25,lineHeight:35},note:{...body,color:soft,fontSize:14,lineHeight:21,padding:12},
  link:{...body,color:blue,fontSize:15,lineHeight:22},
  footer:{paddingHorizontal:20,paddingTop:8,backgroundColor:'#FFFFFF',gap:4},
  action:{minHeight:46,paddingHorizontal:12,paddingVertical:9,gap:10,alignItems:'center',justifyContent:'center',flexDirection:'row'},
  primary:{backgroundColor:navy,minHeight:56,borderRadius:28,marginHorizontal:4},offline:{backgroundColor:pale},
  player:{backgroundColor:'#141F49',borderRadius:18,minHeight:68,flexDirection:'row',alignItems:'center',gap:12,padding:10,marginBottom:14},
  album:{width:46,height:46,overflow:'hidden',borderRadius:9},artist:{...body,color:'#E2E4EE',fontSize:13,lineHeight:19},
  prayer:{flexGrow:1,gap:24,alignItems:'center',paddingHorizontal:22,paddingVertical:20},
  prayerText:{...body,fontSize:19,lineHeight:32,textAlign:'center',paddingHorizontal:12},
  finish:{alignSelf:'stretch',marginTop:'auto'},
});
