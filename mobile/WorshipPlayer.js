import {sansFamily} from './typography';
import React,{useEffect,useRef,useState} from 'react';
import {Linking,View,TextInput,Pressable,Text,ScrollView,StyleSheet,Alert,useWindowDimensions} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {StatusBar} from 'expo-status-bar';
import {SvgXml} from 'react-native-svg';
import Icon from './ScreenIcon';
import {songSuggestions,localMedia,readings} from '../modules/recommendations/index.mjs';
import {playerArt,playerCoverId} from './playerArt.mjs';
import {Artwork,artworkEnabled} from './artworkAssets';
import {movements} from './roomMusic.mjs';
import {useInstrumental} from './RoomMusic';
import {selectedAudio,privateQueue} from './privateQueue.mjs';
import {startSoundtrack,stopSoundtrack,useSoundtrack} from './Soundtrack';
import {originals as songs,forMoment,clock} from './soundtrack.mjs';

const navy='#0C1433',ink='#11162B',blue='#4148E8',mist='#F1F3F9',soft='#60677D',white='#FFFFFF';
const originals=Object.entries(movements).map(([key,title])=>({key,title,artist:'Promises'}));
const find=key=>originals.find(t=>t.key===key)||songs.find(t=>t.key===key)||songs[0];
const pressed=({pressed})=>pressed&&{opacity:.7};
function Tile({t,size=48}){
  return <View style={{width:size,height:size,borderRadius:12,overflow:'hidden',backgroundColor:navy}}>
    <Artwork id={playerCoverId(t)} testID="music-track-cover" resizeMode="cover" style={{width:size,height:size}} fallback={<SvgXml xml={playerArt[t.title]||playerArt.original} width={size} height={size}/>}/></View>;
}
function Control({icon,label,tap,primary,light=false,disabled=false}){
  return <Pressable accessibilityLabel={label} accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled}
    onPress={tap} style={a=>[s.icon,primary&&s.play,light&&s.light,disabled&&s.dim,pressed(a)]}>
    <Icon name={icon} size={primary?35:24} color={primary?navy:light?blue:white}/>
  </Pressable>;
}
function Link({label,tap,icon,caption}){
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={tap} style={a=>[s.row,s.link,pressed(a)]}>
    <Icon name={icon} color={blue} size={23}/><View style={s.grow}>
      <Text style={s.copy}>{label}</Text><Text style={s.secondary}>{caption}</Text></View>
    <Icon name="chevron-right" color={blue} size={22}/></Pressable>;
}
function Pill({label,tap,subtle}){
  return <Pressable accessibilityRole="button" onPress={tap} style={a=>[s.pill,subtle&&s.light,pressed(a)]}>
    <Text style={[s.copy,{color:subtle?blue:white}]}>{label}</Text></Pressable>;
}
export function MiniPlayer({selected,onOpen}){
  const room=useInstrumental(),record=useSoundtrack();
  const t=find(record.key||((room.playing||room.loading)?room.key:selected));
  const m=Object.hasOwn(movements,t.key)?room:record;
  const active=m.playing||m.loading;
  return <View style={[s.row,s.mini]}>
    <Pressable style={a=>[s.row,s.grow,pressed(a)]} accessibilityRole="button" accessibilityLabel={'Open '+t.title+' by '+t.artist} onPress={()=>onOpen(t.key)}>
      <Tile t={t}/><View style={s.grow}><Text style={s.text}>{t.title}</Text><Text style={s.muted}>{t.artist}</Text></View>
    </Pressable>
    <Control label={active?'Pause music':'Play '+t.title} icon={active?'pause':'play-arrow'} tap={active?m.pause:()=>{
      if(m===room){stopSoundtrack();if(room.select(t.key))room.play();}
      else if(record.key===t.key)record.pause();
      else if(!room.broadcasting){room.stop();startSoundtrack([t]);}
    }}/>
  </View>;
}

function PersonalMusic(){
  const [state,setState]=useState(null);
  const [picking,setPicking]=useState(false);
  const queue=useRef(null),alive=useRef(true);
  useEffect(()=>{alive.current=true;return ()=>{alive.current=false;queue.current?.close();};},[]);
  async function pick(){
    if(picking)return;
    setPicking(true);
    try{
      const result=await require('expo-document-picker').getDocumentAsync({type:'audio/*',multiple:true,copyToCacheDirectory:false});
      if(!alive.current||result.canceled)return;
      const files=selectedAudio(result);
      if(!files.length)return Alert.alert('Choose an audio file saved on your phone.');
      const audio=require('expo-audio');
      await audio.setAudioModeAsync({playsInSilentMode:true,allowsRecording:false,shouldPlayInBackground:false,interruptionMode:'doNotMix'});
      if(!alive.current)return;
      queue.current?.close();
      queue.current=privateQueue(files,audio.createAudioPlayer,setState);
    }catch{if(alive.current)Alert.alert('Couldn’t open your music','Try another audio file saved on this phone.');}
    finally{if(alive.current)setPicking(false);}
  }
  return <>
    <Text style={s.heading}>From this phone</Text>
    <Text style={s.secondary}>Choose songs to play here for up to 15 minutes. Your music stays private.</Text>
    {!!state?.title&&<Text style={s.copy}>{state.title}</Text>}
    {!!state?.message&&<Text accessibilityLiveRegion="polite" style={s.secondary}>{state.message}</Text>}
    {!!state?.skipped&&<Text style={s.secondary}>Some songs couldn’t play or didn’t fit in the time left.</Text>}
    {!!state?.title&&<View style={s.row}>
      <Control light disabled={!state.ready} icon={state.playing?'pause':'play-arrow'} label={state.playing?'Pause song':'Resume song'} tap={()=>queue.current.toggle()}/>
      <Control light icon="skip-next" label="Skip song" tap={()=>queue.current.next()}/>
      <Control light icon="stop" label="Stop listening" tap={()=>{queue.current.close();setState(null);}}/>
    </View>}
    {!picking&&<Link icon="folder-open" label="Choose audio files" caption="Play the songs you select" tap={pick}/>}
  </>;
}

function BrowseMusic({row}){
  const [query,change]=useState('');
  const filtered=songs.filter(t=>(t.title+" "+t.artist).toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <TextInput accessibilityLabel="Search songs and artists" placeholder="Song or artist" placeholderTextColor={soft}
      value={query} onChangeText={change} autoCorrect={false} style={[s.copy,{padding:14,borderRadius:14,backgroundColor:mist}]}/>
    {!filtered.length&&<Text style={s.secondary}>Try another title or artist.</Text>}
    {filtered.map(item=>row(item))}
  </>;
}

function SpotifyLinks({moment,stop}){
  const chosen=readings.find(x=>x.id===moment?.id&&x.ref===moment?.ref);
  const options=chosen?[localMedia(chosen),...songSuggestions({id:chosen.id,ref:chosen.ref,moodIds:[chosen.id]})]:readings.map(localMedia);
  const list=options.filter((item,i)=>options.findIndex(x=>x.song===item.song&&x.artist===item.artist)===i);
  return <><Text style={s.heading}>Discover on Spotify</Text>
    {list.map(item=><Link key={item.spotifyUrl} icon="open-in-new" label={item.song}
      caption={item.artist+' · Open in Spotify'} tap={async()=>{
        stop();
        try{await Linking.openURL(item.spotifyUrl);}catch{Alert.alert('Couldn’t open Spotify','Please try again when you’re online.');}
      }}/>)}</>;
}
export function WorshipPlayer({discover=false,selected,select,exit,offline,onRead,onPray,onCard,onHost,backRef,initialQueue=false,
  api,moment,queueRef,readingLabel='Read Psalm 46'}){
  const queue=forMoment(moment);
  const record=useSoundtrack(),room=useInstrumental();
  const [panel,setPanel]=useState(initialQueue?'library':'main');
  const t=find(selected||queue[0].key),local=Object.hasOwn(movements,t.key);
  const m=local?room:record;
  const tracks=local?originals:record.tracks?.includes(t)?record.tracks:queue.includes(t)?queue:songs;
  const idx=tracks.indexOf(t),own=m.key===t.key,active=own&&(m.playing||m.loading);
  const {width,height}=useWindowDimensions();
  const w=Math.min(width,510),h=Math.min(w*(local ? .82 : .90),Math.max(218,height*.41));
  const libraryPanel=useRef(initialQueue?'library':'queue');
  const back=()=>panel==='browse'||panel==='files'||panel==='spotify'?setPanel(libraryPanel.current):panel==='main'||panel==='library'?exit():setPanel(panel==='track'?'source':'main');
  useEffect(()=>{backRef.current=back;return ()=>{backRef.current=null;};});
  function choose(item,autoplay=false){
    if(room.broadcasting)return Alert.alert('End sharing before changing the music.');
    stopSoundtrack();
    if(Object.hasOwn(movements,item.key)){
      if(!room.select(item.key))return;
      if(autoplay)room.play();
    }else{
      room.stop();
      if(autoplay)startSoundtrack(tracks.includes(item)?tracks:[item],Math.max(0,tracks.indexOf(item)));
    }
    select(item.key);setPanel('main');
  }
  function play(){
    if(active||(!local&&own))return m.pause();
    choose(t,true);
  }
  const begin=source=>offline?Alert.alert('You’re offline','Return online to host a gathering. You can keep listening privately.'):onHost(source);
  const heading=panel==='browse'?'All songs':panel==='files'?'Your music':panel==='source'?'Go Live':panel==='track'?'Promises music':panel==='queue'?'Music queue':'Listen';
  const trackRow=(item,queued=false)=><Pressable key={item.key} onPress={()=>choose(item)} accessibilityRole="button"
    accessibilityLabel={(queued?'Select queued song ':'Choose ')+item.title}
    style={a=>[s.row,s.link,pressed(a)]}>
    <Tile t={item}/><View style={s.grow}><Text style={s.copy}>{item.title}</Text>
      <Text style={s.secondary}>{item.artist}{item.durationMs?' · '+clock(item.durationMs/1000):''}</Text></View>
    <Icon name={queued&&item.key===t.key?'check-circle':'chevron-right'} size={22} color={blue}/>
  </Pressable>;
  if(panel!=='main')return <SafeAreaView style={[s.grow,s.white]}><StatusBar style="dark"/>
    <ScrollView key={panel} keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}>
      <View style={s.row}><Control tap={back} label="Back" icon="arrow-back" light/>
        <Text style={[s.copy,s.center,s.grow]}>{panel==='spotify'?'Spotify':heading}</Text><View style={{width:46}}/></View>
      {panel==='spotify'?(!room.broadcasting&&discover&&!offline?<SpotifyLinks moment={moment} stop={()=>{stopSoundtrack();room.stop();}}/>:<Text style={s.secondary}>Spotify is unavailable right now.</Text>):panel==='browse'?<BrowseMusic row={trackRow}/>:panel==='files'?<PersonalMusic/>:panel==='queue'||panel==='library'?<>
        <Text style={s.heading}>{moment?'For this moment':'A quiet pause'}</Text>
        <Text style={s.secondary}>{queue.length} songs · {clock(queue.reduce((n,t)=>n+t.durationMs,0)/1000)} · Available offline</Text>
        <Pill label="Play this queue" tap={()=>{
          if(room.broadcasting)return Alert.alert('End sharing before changing the music.');
          room.stop();select(queue[0].key);setPanel('main');startSoundtrack(queue);
        }}/>
        {queue.map(item=>trackRow(item,true))}
        <Link icon="search" label={'Browse all '+songs.length+' songs'} caption="Find a song to play here"
          tap={()=>{libraryPanel.current=panel;setPanel('browse');}}/>
        {discover&&!room.broadcasting&&!offline&&<Link icon="open-in-new" label="Discover on Spotify" caption="Open a song in Spotify"
          tap={()=>{libraryPanel.current=panel;setPanel('spotify');}}/>}
        {!room.broadcasting&&<Link icon="folder-open"  label="Play from this phone" caption="Listen privately, even offline"
          tap={()=>{stopSoundtrack();room.stop();libraryPanel.current=panel;setPanel('files');}}/>}
        <Text style={s.heading}>Music for gatherings</Text>
        <Text style={s.secondary}>Listen privately or share an instrumental live.</Text>
        {originals.map(item=>trackRow(item))}
        </>:panel==='source'?<>
          <Text style={s.heading}>What will people hear?</Text><Text style={s.secondary}>Selected on your phone</Text>
          <View style={s.row}><Tile t={t} size={72}/><View style={s.grow}><Text style={s.copy}>{t.title}</Text><Text style={s.secondary}>{t.artist}</Text></View></View>
          <Text style={s.copy}>Choose a live source. Your private queue stays on this phone.</Text>
          <Link icon="music-note" label="Promises music" caption="Play an original instrumental" tap={()=>setPanel('track')}/>
          <Link icon="mic-none" label="Microphone" caption="Speak or lead worship live" tap={()=>begin('mic')}/>
          <Link icon="cable" label="Connect an encoder" caption="Bring in a permitted audio mix" tap={()=>begin('encoder')}/>
          <View style={s.grow}/><Pill label="Keep listening privately" subtle tap={back}/>
        </>:<>
          <View style={s.cover}><Artwork id={playerCoverId({key:'still'})} testID="music-gathering-cover" resizeMode="cover" style={{width:'100%',height:'100%'}} fallback={<SvgXml width="100%" height="100%" xml={playerArt.original}/>}/></View>
          <Text style={[s.heading,s.center]}>Still waters</Text><Text style={[s.secondary,s.center]}>Piano and warm strings · 60 bpm</Text>
          <View style={{alignItems:'center'}}><Control label="Play Still waters" icon="play-arrow" primary tap={()=>{
            stopSoundtrack();if(room.select('still',60)){select('still');setPanel('main');void room.play();}
          }}/></View>
          <Text style={s.copy}>Available for your gathering</Text>
          <Text style={s.secondary}>This original instrumental can play for everyone in the room. Your microphone starts muted.</Text>
          <View style={s.grow}/><Pill label="Use Still waters" tap={()=>{stopSoundtrack();if(room.select('still',60)){select('still');setPanel('main');begin('music');}}}/>
        </>}
    </ScrollView></SafeAreaView>;
  const fraction=own&&m.duration?Math.max(0,Math.min(1,m.position/m.duration)):0;
  return <View style={[s.grow,{backgroundColor:navy}]}><StatusBar style="light"/>
    <ScrollView contentContainerStyle={[s.player,{width:w}]}>
      <View style={{height:h}}>
        <Artwork id={playerCoverId(t)} testID="music-playing-cover" resizeMode="cover" style={{width:w,height:h}} fallback={<SvgXml xml={playerArt[t.title]||playerArt.original} width={w} height={h}/>}/>
        <SafeAreaView edges={['top']} style={[StyleSheet.absoluteFill,{paddingHorizontal:20}]}>
          <View style={[s.row,{paddingTop:7},artworkEnabled&&{backgroundColor:'#0C1433E8',borderRadius:26,paddingHorizontal:6,paddingBottom:7}]}><Control icon="keyboard-arrow-down" label="Minimise" tap={exit}/>
            <Text style={[s.text,s.grow,s.center]}>{own&&m.playing?'Now playing':'Listen'}</Text>
            <Control icon="queue-music" label="Music queue" tap={()=>setPanel('queue')}/></View>
        </SafeAreaView>
      </View>
      <View style={[s.meta,{paddingTop:32}]}>
        <Text style={[s.text,s.center,s.title]}>{t.title}</Text><Text style={[s.muted,s.center]}>Promises · Instrumental</Text>
        <View style={s.timeline}><View style={s.track}><View style={[s.fill,{width:fraction*100+'%'}]}/></View>
          <View style={[s.row,{justifyContent:'space-between'}]}>
            <Text style={s.small}>{clock(own?m.position||0:0)}</Text>
            <Text style={s.small}>{m.loading?'Preparing…':local?(active?'On repeat':'Paused'):clock(t.durationMs/1000)}</Text>
          </View></View>
        {!!(m.error||m.notice)&&<Text accessibilityRole="alert" style={s.muted}>{m.error||m.notice}</Text>}
        <View style={s.transport}>
          <Control icon="skip-previous" label="Previous track" disabled={idx<=0} tap={()=>choose(tracks[idx-1],active)}/>
          <Control primary icon={active?'pause':'play-arrow'} label={active?'Pause music':'Play '+t.title} tap={play}/>
          <Control icon="skip-next" label="Next track" disabled={idx>=tracks.length-1} tap={()=>active&&!local&&record.tracks?.includes(t)?record.next():choose(tracks[idx+1],active)}/>
        </View>
      </View>
      <Pressable style={a=>[s.liveButton,{minHeight:48},pressed(a)]} accessibilityRole="button" onPress={()=>local?begin('music'):setPanel('source')}>
        <Icon name="sensors" size={22} color="#CDD6FC"/><Text style={s.text}>{local?'Go live with music':'Go Live'}</Text>
      </Pressable>
      <SafeAreaView edges={['bottom']}><View style={s.tray}>
        <Pressable accessibilityRole="button" onPress={onRead} style={a=>[s.row,s.reader,pressed(a)]}><Icon name="menu-book" color="#DBE2FF" size={22}/><Text style={[s.text,s.grow]}>{readingLabel}</Text><Icon name="chevron-right" color={white} size={20}/></Pressable>
        <View style={s.row}>
          <Pressable accessibilityRole="button" onPress={onPray} style={a=>[s.row,s.third,pressed(a)]}><Icon name="favorite-border" color="#DBE2FF" size={21}/><Text style={s.text}>Pray</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={onCard} style={a=>[s.row,s.third,pressed(a)]}><Icon name="collections" color="#DBE2FF" size={22}/><Text style={s.text}>Make a card</Text></Pressable>
        </View>
      </View></SafeAreaView>
    </ScrollView>
  </View>;
}
const s=StyleSheet.create({
  grow:{flex:1},white:{backgroundColor:white},center:{textAlign:'center'},dim:{opacity:.5},
  page:{flexGrow:1,maxWidth:520,width:'100%',alignSelf:'center',paddingHorizontal:22,paddingVertical:14,gap:18},
  heading:{fontSize:21,lineHeight:28,marginTop:16,fontFamily:sansFamily,color:ink},
  copy:{fontSize:16,lineHeight:24,color:ink,fontFamily:sansFamily,flexShrink:1},secondary:{fontFamily:sansFamily,fontSize:14,lineHeight:21,color:soft},
  cover:{height:206,marginTop:16,borderRadius:24,overflow:'hidden',backgroundColor:navy},
  row:{flexDirection:'row',alignItems:'center',gap:12},link:{minHeight:70,borderTopWidth:1,borderTopColor:'#E4E7EE',paddingVertical:8},
  pill:{minHeight:54,padding:12,alignItems:'center',justifyContent:'center',backgroundColor:blue,borderRadius:28},
  light:{backgroundColor:mist},player:{alignSelf:'center',flexGrow:1,paddingBottom:14},
  icon:{width:46,height:46,alignItems:'center',justifyContent:'center',borderRadius:23,backgroundColor:'#192852C4'},
  play:{backgroundColor:white,width:76,height:76,borderRadius:38},
  liveButton:{flexDirection:'row',marginHorizontal:16,minHeight:44,alignItems:'center',justifyContent:'center',gap:9},
  meta:{alignItems:'center',paddingHorizontal:32,paddingTop:12,gap:19,flexGrow:1,justifyContent:'space-evenly'},
  title:{fontSize:23,lineHeight:30},text:{fontFamily:sansFamily,color:white,fontSize:15,lineHeight:22,flexShrink:1},
  muted:{fontFamily:sansFamily,fontSize:15,lineHeight:22,color:'#E1E7FF'},small:{fontFamily:sansFamily,fontSize:13,color:'#E4E9FF'},
  timeline:{gap:10,width:'100%',paddingTop:10},track:{height:4,backgroundColor:'#637394',borderRadius:2},fill:{backgroundColor:'#DED8FF',height:4,borderRadius:2},
  transport:{flexDirection:'row',width:'100%',justifyContent:'space-evenly',alignItems:'center'},
  tray:{backgroundColor:'#1A294F',borderRadius:22,paddingHorizontal:19,marginHorizontal:20},
  reader:{minHeight:62,borderBottomWidth:1,borderBottomColor:'#3F4D6C'},third:{flex:1,paddingVertical:17,minHeight:62},
  mini:{padding:9,paddingHorizontal:12,borderRadius:18,backgroundColor:navy},
});
