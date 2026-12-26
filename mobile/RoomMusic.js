import {sansFamily} from './typography';
import React,{useEffect,useRef,useState,useSyncExternalStore} from 'react';
import { AppState,Pressable,StyleSheet,Text,View } from 'react-native';
import { createAudioPlayer,setAudioModeAsync } from 'expo-audio';
import { randomUUID } from 'expo-crypto';
import { tempos } from '../modules/live/index.mjs';
import { createMusicDeck,movements } from './roomMusic.mjs';
import { Action,blue,grey,ink,mist } from './LiveControls';

const foreground=()=>AppState.currentState==='active';
async function load(wave){
  const {File,Paths}=require('expo-file-system');
  const file=new File(Paths.cache,'promises-score-'+randomUUID()+'.wav');
  let player,ownsControls=false;
  function dispose(){
    try{player?.pause();}catch{}
    try{if(ownsControls)player?.clearLockScreenControls();}catch{}
    try{player?.remove();}catch{}
    try{if(file.exists)file.delete();}catch{}
  }
  try{
    file.create();
    await file.write(new Uint8Array(wave));
    await setAudioModeAsync({playsInSilentMode:true,allowsRecording:false,
      shouldPlayInBackground:true,interruptionMode:'doNotMix'});
    player=createAudioPlayer({uri:file.uri},{updateInterval:250});
    // This is always a private local player. The room feed has a separate
    // foreground-only lease. No room or member information reaches the OS.
    function activate(){
      player.setActiveForLockScreen(true,{title:'Instrumental',artist:'Promises'},
        {showSeekBackward:false,showSeekForward:false});
      ownsControls=true;
    }
    return {player,dispose,activate};
  }catch(error){dispose();throw error;}
}

// A single deck persists across the member player → gathering transition.
// Account teardown and a switch to another audio source must call stopRoomMusic.
const deck=createMusicDeck({load,foreground});
export function stopRoomMusic(){deck.stop();deck.select('still',60);}
export function useInstrumental(){
  const state=useSyncExternalStore(deck.subscribe,deck.snapshot);
  return {...state,select:deck.select,play:deck.play,pause:deck.pause,stop:()=>deck.stop()};
}

function Option({label,selected,choose,disabled}){
  return <Pressable accessibilityRole="radio" accessibilityState={{selected,disabled}}
    disabled={disabled} onPress={choose} style={[s.option,selected&&s.chosen]}>
    <Text style={[s.text,selected&&s.selected]}>{label}</Text>
  </Pressable>;
}
const time=seconds=>'0:'+String(Math.floor(seconds)).padStart(2,'0');

// Personal use: <RoomMusic onGoLive={openLive}/>.
// ConsoleDesk supplies host, room and the authenticated account API. Its
// license checkbox and the dedicated Share action are both required.
export function RoomMusic({onGoLive,host=false,room,api,licensed=false,disabled=false,
    stopVersion=0,onStatus,onPlaying,onDenied,onReleased,relayTarget='production',compact=false}){
  const music=useInstrumental();
  const [expanded,setExpanded]=useState(false);
  const owner=useRef({}).current;
  const latest=useRef({});
  const code=room?.code;
  latest.current={licensed,room,host,api,onStatus,onDenied,onReleased,stopVersion};
  const authorised=()=>{
    const next=latest.current;
    return next.api===api&&next.host===true&&next.licensed===true&&next.room?.code===code&&
      next.room.phoneRelayAvailable===true&&!next.room.ended&&!next.room.scheduled&&next.stopVersion===stopVersion;
  };
  useEffect(()=>{
    if(!host)return;
    const subscription=AppState.addEventListener('change',next=>{
      if(next!=='active')deck.stopSharing(owner,'Sharing ended when you left the app.');
    });
    return ()=>{subscription.remove();deck.stopSharing(owner);};
  },[api,code,host,owner,stopVersion]);
  useEffect(()=>{
    if(host&&(!licensed||room?.ended||room?.scheduled||!room?.phoneRelayAvailable))deck.stopSharing(owner);
  },[host,licensed,room?.ended,room?.scheduled,room?.phoneRelayAvailable,owner]);
  useEffect(()=>{
    onPlaying?.(music.playing||music.loading);
  },[music.playing,music.loading,onPlaying]);
  useEffect(()=>()=>onPlaying?.(false),[onPlaying]);
  const send=()=>deck.publish({owner,api,room,host,licensed,authorised,relayTarget,
    onStatus:phase=>latest.current.onStatus?.(phase),
    onDenied:()=>latest.current.onDenied?.(),
    onReleased:response=>latest.current.onReleased?.(response)});
  const live=music.phase==='live';
  return <View style={s.deck}>
    {compact?<Action subtle label={(expanded?'Hide music selection':'Music · '+music.title)} onPress={()=>setExpanded(v=>!v)}/>:<Text style={s.heading} accessibilityRole="header">Original instrumentals</Text>}
    {(!compact||expanded)&&<>
    <View style={s.options} accessibilityRole="radiogroup" accessibilityLabel="Instrumental">
      {Object.entries(movements).map(([key,title])=><Option key={key} label={title} selected={music.key===key}
        disabled={disabled||music.broadcasting} choose={()=>music.select(key)}/>)}
    </View>
    <View style={s.options} accessibilityRole="radiogroup" accessibilityLabel="Tempo">
      {tempos.map(tempo=><Option key={tempo} label={tempo+' bpm'} selected={music.tempo===tempo}
        disabled={disabled||music.broadcasting} choose={()=>music.select(music.key,tempo)}/>)}
    </View>
    </>}
    {(!compact||expanded||music.playing||music.loading||music.broadcasting)&&<>
    <View style={s.progress}>
      <Text style={s.time}>{time(music.position)}</Text>
      <View style={s.rail}><View style={[s.fill,{width:Math.min(100,100*music.position/music.duration)+'%'}]}/></View>
      <Text style={s.time}>{time(music.duration)}</Text>
    </View>
    <Action label={music.loading?'Cancel preparation':music.playing?'Pause music':'Play '+music.title}
      disabled={disabled&&!music.playing&&!music.loading} subtle={music.playing}
      onPress={music.playing||music.loading?music.pause:music.play}/>
    <Text accessibilityLiveRegion="polite" style={s.note}>{music.error||music.notice||
      (music.loading?'Preparing music…':music.playing?(compact?'Playing on this phone':'Playing privately on repeat.'):(compact?'Choose a piece to play.':'Choose a piece and a tempo. The music loops on this phone.'))}</Text>
    {host&&music.broadcasting?<Action label={live?'Stop sharing music':'Cancel sharing'} subtle
      onPress={()=>deck.stopSharing(owner,'Sharing ended. The music keeps playing here.')}/>:
      host?<>
        <Text style={s.note}>{compact?'Only the music is shared; keep Promises open.':'Only this instrumental goes to the room. Keep Promises open while sharing. The microphone stays off.'}</Text>
        <Action label={compact?"Share music":"Share music with the gathering"} onPress={send}
          disabled={disabled||!licensed||room?.relayActive||room?.scheduled||!music.playing}/>
      </>:onGoLive&&music.playing?<Action label="Go live with this music" onPress={onGoLive}/>:null}
    </>}
  </View>;
}

const s=StyleSheet.create({
  deck:{gap:12,paddingVertical:14},heading:{fontFamily:sansFamily,fontSize:18,lineHeight:26,color:ink},
  options:{flexDirection:'row',gap:6},option:{minHeight:46,flex:1,alignItems:'center',justifyContent:'center',
    paddingVertical:8,paddingHorizontal:3,borderRadius:24,backgroundColor:mist},
  chosen:{backgroundColor:blue},text:{fontFamily:sansFamily,fontSize:15,lineHeight:21,color:ink,textAlign:'center'},
  selected:{color:'#FFFFFF'},progress:{flexDirection:'row',alignItems:'center',gap:14,marginVertical:4},
  time:{fontFamily:sansFamily,fontVariant:['tabular-nums'],fontSize:13,color:grey},
  rail:{height:4,borderRadius:2,backgroundColor:'#DDE3F5',flex:1},fill:{height:4,borderRadius:2,backgroundColor:blue},
  note:{fontFamily:sansFamily,fontSize:15,lineHeight:22,color:grey}
});
