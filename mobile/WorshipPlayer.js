import {sansFamily} from './typography';
import React,{useEffect,useRef,useState} from 'react';
import {View,TextInput,Pressable,Text,ScrollView,StyleSheet,Linking,Alert,useWindowDimensions} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {StatusBar} from 'expo-status-bar';
import {SvgXml} from 'react-native-svg';
import Icon from '@expo/vector-icons/MaterialIcons';
import {playerArt} from './playerArt.mjs';
import {movements} from './roomMusic.mjs';
import {useInstrumental} from './RoomMusic';
import {selectedAudio,privateQueue} from './privateQueue.mjs';
import {allSongs,searchSongs,featuredSongs,findSong,musicPlan,buildListeningList,formatDuration} from './spotifyQueue.mjs';

const navy='#0C1433',ink='#11162B',blue='#4148E8',mist='#F1F3F9',soft='#60677D',white='#FFFFFF';
const originals=Object.entries(movements).map(([key,title])=>({key,title,artist:'Promises'}));
const find=key=>originals.find(t=>t.key===key)||findSong(key)||featuredSongs[0];
const pressed=({pressed})=>pressed&&{opacity:.7};
function Tile({t,size=48}){
  return <View style={{width:size,height:size,borderRadius:12,overflow:'hidden',backgroundColor:navy}}>
    <SvgXml xml={playerArt[t.title]||playerArt.original} width={size} height={size}/></View>;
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
  const m=useInstrumental(),t=find(m.playing||m.loading?m.key:selected);
  const active=m.playing||m.loading;
  return <View style={[s.row,s.mini]}>
    <Pressable style={a=>[s.row,s.grow,pressed(a)]} accessibilityRole="button" accessibilityLabel={'Open '+t.title+' by '+t.artist} onPress={()=>onOpen(t.key)}>
      <Tile t={t}/><View style={s.grow}><Text style={s.text}>{t.title}</Text><Text style={s.muted}>{t.artist}</Text></View>
    </Pressable>
    <Control label={active?'Pause music':t.link?'Open player':'Play '+t.title} icon={active?'pause':'play-arrow'} tap={active?m.pause:t.link?()=>onOpen(t.key):()=>{if(m.select(t.key))m.play();}}/>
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
  const songs=searchSongs(query);
  return <>
    <TextInput accessibilityLabel="Search songs and artists" placeholder="Song or artist" placeholderTextColor={soft}
      value={query} onChangeText={change} autoCorrect={false} style={[s.copy,{padding:14,borderRadius:14,backgroundColor:mist}]}/>
    {!songs.length&&<Text style={s.secondary}>Try another title or artist.</Text>}
    {songs.map(item=>row(item))}
  </>;
}

export function WorshipPlayer({selected,select,exit,offline,onRead,onPray,onCard,onHost,backRef,initialQueue=false,
  api,moment,queueRef,readingLabel='Read Psalm 46'}){
  const plan=React.useMemo(()=>musicPlan(moment),[moment]);
  const [saved,setSaved]=useState(()=>queueRef?.current);
  const [fetching,setFetching]=useState(false);
  const pending=useRef(null);
  const list=!offline&&saved?.key===plan.key?saved:null;
  const queue=list?.items||[];
  const featured=plan.first?[plan.first,...featuredSongs.filter(song=>song.key!==plan.first.key)]:featuredSongs;
  const current=find(selected);
  const library=featured.some(item=>item.key===current.key)||!current.link?featured:[current,...featured];
  const inQueue=queue.some(item=>item.key===current.key);
  const tracks=inQueue?queue:[...library,...originals];
  useEffect(()=>{
    setFetching(false);
    return ()=>{pending.current?.abort();pending.current=null;};
  },[plan.key,offline]);
  async function build(){
    if(offline||pending.current||!api)return;
    const request=new AbortController();
    pending.current=request;
    setFetching(true);
    try{
      const result=await buildListeningList(plan,api,request.signal);
      if(!result||request.signal.aborted)return;
      if(queueRef)queueRef.current=result;
      setSaved(result);
    }catch{
      if(!request.signal.aborted)Alert.alert('Couldn’t load the songs','Try again when you’re connected.');
    }finally{
      if(pending.current===request){pending.current=null;setFetching(false);}
    }
  }
  const m=useInstrumental();
  const [panel,setPanel]=useState(initialQueue?'library':'main');
  const idx=tracks.findIndex(item=>item.key===current.key);
  const t=tracks[idx]||current, local=!t.link, own=local&&t.key===m.key;
  const direct=t.link?.startsWith('https://open.spotify.com/track/');
  const active=own&&(m.playing||m.loading);
  const {width,height}=useWindowDimensions();
  const w=Math.min(width,510),h=Math.min(w*(local ? .82 : .90),Math.max(218,height*.41));
  const libraryPanel=useRef(initialQueue?'library':'queue');
  const back=()=>panel==='browse'||panel==='files'?setPanel(libraryPanel.current):panel==='main'||panel==='library'?exit():setPanel(panel==='track'?'source':'main');
  useEffect(()=>{backRef.current=back;return ()=>{backRef.current=null;};});
  function choose(item){
    if(m.broadcasting)return Alert.alert('Sharing music','End sharing before changing the music.');
    if(item.link)m.stop();else if(!m.select(item.key))return;
    select(item.key);setPanel('main');
  }
  function play(){
    if(active)return m.pause();
    if(local){if(m.select(t.key))void m.play();return;}
    if(offline)return setPanel('queue');
    if(m.broadcasting)return Alert.alert('Stop sharing before opening Spotify.');
    m.pause();
    Linking.openURL(t.link).catch(()=>Alert.alert('Couldn’t open Spotify','You can still play Promises music here.'));
  }
  const begin=source=>offline?Alert.alert('You’re offline','Return online to host a gathering. You can keep listening privately.'):onHost(source);
  const heading=panel==='browse'?'All songs':panel==='files'?'Your music':panel==='source'?'Go Live':panel==='track'?'Promises music':panel==='queue'?'Music queue':'Listen';
  const trackRow=(item,queued=false)=><Pressable key={item.key} onPress={()=>choose(item)} accessibilityRole="button"
    accessibilityLabel={(queued?'Select queued song ':'Choose ')+item.title}
    style={a=>[s.row,s.link,pressed(a)]}>
    <Tile t={item}/><View style={s.grow}><Text style={s.copy}>{item.title}</Text>
      <Text style={s.secondary}>{item.artist}{item.durationMs?' · '+formatDuration(item.durationMs):''}</Text></View>
    <Icon name={queued&&item.key===current.key?'check-circle':'chevron-right'} size={22} color={blue}/>
  </Pressable>;
  if(panel!=='main')return <SafeAreaView style={[s.grow,s.white]}><StatusBar style="dark"/>
    <ScrollView key={panel} keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}>
      <View style={s.row}><Control tap={back} label="Back" icon="arrow-back" light/>
        <Text style={[s.copy,s.center,s.grow]}>{heading}</Text><View style={{width:46}}/></View>
      {panel==='browse'?(offline?<Text style={s.secondary}>Reconnect to browse Spotify.</Text>:<BrowseMusic row={trackRow}/>):panel==='files'?<PersonalMusic/>:panel==='queue'||panel==='library'?<>
        {!offline&&api&&<>
          <Text style={s.heading}>{plan.first?'For this moment':'A quiet pause'}</Text>
          {!!queue.length?<>
            <Text style={s.secondary}>{formatDuration(list.durationMs)} · {queue.length===1?'1 song':queue.length+' songs'} · Open each song in Spotify.</Text>
            {queue.map(item=>trackRow(item,true))}
          </>:<>
            <Text accessibilityLiveRegion="polite" style={s.secondary}>{list?'We couldn’t confirm the track lengths. Try again or choose a song below.':
              plan.first?'Songs for your check-in, up to 15 minutes.':'Up to 15 minutes of worship on Spotify.'}</Text>
            <Pressable accessibilityRole="button" accessibilityState={{disabled:fetching}} disabled={fetching}
              onPress={build} style={a=>[s.pill,fetching&&s.dim,pressed(a)]}>
              <Text style={[s.copy,{color:white}]}>{fetching?'Finding songs…':list?'Try again':'Build my queue'}</Text>
            </Pressable>
          </>}
        </>}
        {!offline&&<Link icon="search" label={'Browse all '+allSongs.length+' songs'} caption="Find a song or artist on Spotify"
          tap={()=>{libraryPanel.current=panel;setPanel('browse');}}/>}
        {!m.broadcasting&&<Link icon="folder-open" label="Play from this phone" caption="Listen privately, even offline"
          tap={()=>{m.stop();libraryPanel.current=panel;setPanel('files');}}/>}
        <Text style={s.heading}>Promises music</Text>
        <Text style={s.secondary}>Listen offline or share an instrumental in a gathering.</Text>
        {originals.map(item=>trackRow(item))}
        {featured.some(item=>!queue.some(q=>q.key===item.key))&&<>
          <Text style={s.heading}>{offline?'Spotify · Offline':'Open in Spotify'}</Text>
          {featured.filter(item=>!queue.some(q=>q.key===item.key)).map(item=>trackRow(item))}
        </>}
        </>:panel==='source'?<>
          <Text style={s.heading}>What will people hear?</Text><Text style={s.secondary}>Selected on your phone</Text>
          <View style={s.row}><Tile t={t} size={72}/><View style={s.grow}><Text style={s.copy}>{t.title}</Text><Text style={s.secondary}>{t.artist} · Spotify</Text></View></View>
          <Text style={s.copy}>This Spotify track stays on your phone. Choose music you can share with the room.</Text>
          <Link icon="music-note" label="Promises music" caption="Play an original instrumental" tap={()=>setPanel('track')}/>
          <Link icon="mic-none" label="Microphone" caption="Speak or lead worship live" tap={()=>begin('mic')}/>
          <Link icon="cable" label="Connect an encoder" caption="Bring in a permitted audio mix" tap={()=>begin('encoder')}/>
          <View style={s.grow}/><Pill label="Keep listening privately" subtle tap={back}/>
        </>:<>
          <View style={s.cover}><SvgXml width="100%" height="100%" xml={playerArt.original}/></View>
          <Text style={[s.heading,s.center]}>Still waters</Text><Text style={[s.secondary,s.center]}>Piano and warm strings · 60 bpm</Text>
          <View style={{alignItems:'center'}}><Control label="Play Still waters" icon="play-arrow" primary tap={()=>{
            if(m.select('still',60)){select('still');setPanel('main');void m.play();}
          }}/></View>
          <Text style={s.copy}>Available for your gathering</Text>
          <Text style={s.secondary}>This original instrumental can play for everyone in the room. Your microphone starts muted.</Text>
          <View style={s.grow}/><Pill label="Use Still waters" tap={()=>{if(m.select('still',60)){select('still');setPanel('main');begin('music');}}}/>
        </>}
    </ScrollView></SafeAreaView>;
  const fraction=own&&m.duration?Math.max(0,Math.min(1,m.position/m.duration)):0;
  return <View style={[s.grow,{backgroundColor:navy}]}><StatusBar style="light"/>
    <ScrollView contentContainerStyle={[s.player,{width:w}]}>
      <View style={{height:h}}>
        <SvgXml xml={playerArt[t.title]||playerArt.original} width={w} height={h}/>
        <SafeAreaView edges={['top']} style={[StyleSheet.absoluteFill,{paddingHorizontal:20}]}>
          <View style={[s.row,{paddingTop:7}]}><Control icon="keyboard-arrow-down" label="Minimise" tap={exit}/>
            <Text style={[s.text,s.grow,s.center]}>{own&&m.playing?'Now playing':'Listen'}</Text>
            <Control icon="queue-music" label="Music queue" tap={()=>setPanel('queue')}/></View>
        </SafeAreaView>
      </View>
      {!local&&<Pressable accessibilityRole="button" onPress={play} style={a=>[s.spotify,pressed(a)]}>
        <Icon name="music-note" color="#23DE74" size={24}/><Text style={s.text}>{offline?'Choose offline music':direct?'Open in Spotify':'Find in Spotify'}</Text>
        <Icon name="north-east" color={white} size={16}/></Pressable>}
      <View style={[s.meta,local&&{paddingTop:42}]}>
        <Text style={[s.text,s.center,s.title]}>{t.title}</Text><Text style={[s.muted,s.center]}>{local?'Promises  ·  Instrumental':t.artist}</Text>
        {local?<View style={s.timeline}><View style={s.track}><View style={[s.fill,{width:fraction*100+'%'}]}/></View>
          <View style={[s.row,{justifyContent:'space-between'}]}>
            <Text style={s.small}>{'0:'+String(Math.floor(own?m.position:0)).padStart(2,'0')}</Text>
            <Text style={s.small}>{m.loading?'Preparing…':own&&m.playing?'On repeat':'Paused'}</Text>
          </View></View>:<Text style={s.small}>{offline?'Offline':inQueue?
            formatDuration(t.durationMs)+' · '+(idx+1)+' of '+queue.length+' · '+formatDuration(list.durationMs)+' total':
            direct?'Playback in Spotify':'Search by song and artist'}</Text>}
        {local&&!!(m.error||m.notice)&&<Text accessibilityRole="alert" style={s.muted}>{m.error||m.notice}</Text>}
        <View style={s.transport}>
          <Control icon="skip-previous" label="Previous track" disabled={inQueue&&idx===0} tap={()=>choose(tracks[(idx+tracks.length-1)%tracks.length])}/>
          <Control primary icon={active?'pause':'play-arrow'} label={active?'Pause music':local?'Play '+t.title:offline?'Choose offline music':(direct?'Play ':'Find ')+t.title+' in Spotify'} tap={play}/>
          <Control icon="skip-next" label="Next track" disabled={inQueue&&idx===queue.length-1} tap={()=>choose(tracks[(idx+1)%tracks.length])}/>
        </View>
      </View>
      <Pressable style={a=>[s.spotify,{minHeight:48},pressed(a)]} accessibilityRole="button" onPress={()=>local?begin('music'):setPanel('source')}>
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
  spotify:{flexDirection:'row',marginHorizontal:16,minHeight:44,alignItems:'center',justifyContent:'center',gap:9},
  meta:{alignItems:'center',paddingHorizontal:32,paddingTop:12,gap:19,flexGrow:1,justifyContent:'space-evenly'},
  title:{fontSize:23,lineHeight:30},text:{fontFamily:sansFamily,color:white,fontSize:15,lineHeight:22,flexShrink:1},
  muted:{fontFamily:sansFamily,fontSize:15,lineHeight:22,color:'#E1E7FF'},small:{fontFamily:sansFamily,fontSize:13,color:'#E4E9FF'},
  timeline:{gap:10,width:'100%',paddingTop:10},track:{height:4,backgroundColor:'#637394',borderRadius:2},fill:{backgroundColor:'#DED8FF',height:4,borderRadius:2},
  transport:{flexDirection:'row',width:'100%',justifyContent:'space-evenly',alignItems:'center'},
  tray:{backgroundColor:'#1A294F',borderRadius:22,paddingHorizontal:19,marginHorizontal:20},
  reader:{minHeight:62,borderBottomWidth:1,borderBottomColor:'#3F4D6C'},third:{flex:1,paddingVertical:17,minHeight:62},
  mini:{padding:9,paddingHorizontal:12,borderRadius:18,backgroundColor:navy},
});
