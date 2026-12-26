import React,{useEffect,useRef,useState} from 'react';
import {AppState,Linking,Pressable,Text,TextInput,View} from 'react-native';
import {requireOptionalNativeModule} from 'expo';
import * as Audio from 'expo-audio';
import {useAudioStream} from 'expo-audio';
import {randomUUID} from 'expo-crypto';
import {Action,grey,styles} from './LiveControls';
import {microphonePermission} from './microphonePermission.mjs';
import {phoneGrant,phonePcm,phonePublisher,sampleRate} from './phonePcm.mjs';
import {createPcmReader,createVoiceQueue,level,maxSetTracks,mixStudioFrame,moveRecording,reopenSet,rightsValid,saveSet,validateRecording} from './studioAudio.mjs';

const nativeDecoder=requireOptionalNativeModule?.('PromisesLiveAudio');
const files=()=>require('expo-file-system');
const picker=()=>require('expo-document-picker');
const audioError='Audio preparation failed. Choose another recording or check microphone and audio access.';
function safeDelete(uri){try{const {File}=files(),file=new File(uri);if(file.exists)file.delete();}catch{}}
const initial={mode:'idle',ready:false,muted:true,hasMic:false,playing:false,loading:false,index:0,voice:0,music:0,notice:''};
function Toggle({value,label,change,disabled}){
  return <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{checked:value,disabled}} onPress={()=>change(!value)} disabled={disabled}
    style={[styles.action,styles.subtle]}><Text style={styles.bold}>{value?'✓ ':''}{label}</Text></Pressable>;
}
function Meter({label,value}){
  const n=Math.max(0,Math.min(100,Math.round(value*100)));
  return <View style={styles.row}><Text style={styles.themeLabel}>{label}</Text>
    <View accessibilityRole="progressbar" accessibilityLabel={label+' audio level'} accessibilityValue={{min:0,max:100,now:n}} style={styles.track}>
      <View style={[styles.fill,{width:n+'%'}]}/>
    </View><Text style={styles.note}>{n}%</Text></View>;
}
function Gain({label,value,set}){
  return <View style={styles.row}><Text style={styles.themeLabel}>{label} {Math.round(value*100)}%</Text>
    <Action accessibilityLabel={'Decrease '+label.toLowerCase()} label="−" subtle disabled={value===0} onPress={()=>set(Math.max(0,Math.round((value-.1)*10)/10))}/>
    <Action accessibilityLabel={'Increase '+label.toLowerCase()} label="+" subtle disabled={value===1} onPress={()=>set(Math.min(1,Math.round((value+.1)*10)/10))}/>
  </View>;
}

export function StudioV2({api,room,licensed,disabled,stopVersion,onStatus,onDenied,onReleased,relayTarget='production',compact=false,onMicState}){
  const [state,update]=useState(initial),[tracks,setTracks]=useState([]),[tab,setTab]=useState('voice'),[advanced,setAdvanced]=useState(false);
  const [local,setLocal]=useState(false),[monitor,setMonitor]=useState(false),[duck,setDuck]=useState(true);
  const [voiceGain,setVoiceGain]=useState(1),[musicGain,setMusicGain]=useState(.7),[previewed,setPreviewed]=useState('');
  const active=useRef(null),releasing=useRef(null),mounted=useRef(true),preview=useRef(null),trackRef=useRef([]),picking=useRef(false);
  const latest=useRef(null);
  latest.current={room,licensed,onStatus,onDenied,onReleased,voiceGain,musicGain,duck};
  const code=room.code;
  const {stream,isStreaming}=useAudioStream({sampleRate,channels:1,encoding:'int16',onBuffer:buffer=>{
    const task=active.current;
    if(!task||!task.hasMic||AppState.currentState!=='active')return;
    try{
      const data=task.convert(buffer);task.lastVoice=Date.now();task.seenBuffer=true;
      // The private test has no publisher. Muted capture discards data.
      if(task.mode==='test'){set(task,{voice:level(data)});}
      else if(!task.muted&&!task.renewing)task.voice.append(data);
    }catch{finish(task,'Microphone format changed. Start a new session.');}
  }});
  const idle=state.mode==='idle';
  useEffect(()=>{if(compact&&!advanced&&idle&&tab!=='voice')setTab('voice');},[compact,advanced,idle,tab]);
  function set(task,fields){if(mounted.current&&active.current===task)update(before=>({...before,...fields}));}
  function notify(message){if(mounted.current)update(before=>({...before,notice:message}));}
  function signal(mode){latest.current?.onStatus?.(mode);}
  function replaceTracks(rows){trackRef.current=rows;if(mounted.current)setTracks(rows);}
  function stopPreview(){
    const old=preview.current;preview.current=null;
    try{old?.listener?.remove();old?.player.pause();old?.player.remove();}catch{}
    if(mounted.current)setPreviewed('');
    if(old&&!active.current&&!picking.current)signal('idle');
  }
  function disposeTrack(task){
    task.generation+=1;task.loading=false;task.playing=false;
    try{task.reader?.close();}catch{}
    task.reader=null;
    if(task.pcmUri)safeDelete(task.pcmUri);task.pcmUri=null;
    try{task.playerListener?.remove();task.player?.pause();task.player?.remove();}catch{}
    task.player=null;task.playerListener=null;
  }
  function closeGrant(task){
    if(task.released||!task.streamID)return Promise.resolve();
    task.released=true;
    return api('/api/live','POST',{action:'closeRelay',code,stream:task.streamID})
      .then(result=>{if(mounted.current)latest.current.onReleased?.(result);}).catch(()=>{});
  }
  function finish(task,message=''){
    if(!task||active.current!==task)return;
    active.current=null;clearInterval(task.clock);clearTimeout(task.timeout);task.publisher?.close();task.cancel.abort();task.voice.clear();
    task.hasMic=false;try{stream.stop();}catch{}
    disposeTrack(task);
    // Drain a pending grant so cancellation can never leave its exact stream
    // active or close a newer stream. Do not start again until release completes.
    const done=Promise.resolve(task.opening??releasing.current).then(()=>closeGrant(task),()=>closeGrant(task));
    releasing.current=done;
    void done.finally(()=>{if(releasing.current===done)releasing.current=null;});
    if(mounted.current)update({...initial,settings:task.settings===true,notice:message});
    signal('idle');
  }
  function authorized(task){
    const r=latest.current.room;
    return active.current===task&&r.code===code&&!r.ended&&!r.scheduled&&r.phoneRelayAvailable===true&&latest.current.licensed===true&&AppState.currentState==='active';
  }
  async function enableMic(task){
    if(active.current!==task||task.hasMic||task.permission)return false;
    task.permission=true;signal('permission');set(task,{notice:'Checking microphone permission…'});
    try{
      const permission=await microphonePermission(Audio,AppState,task.cancel.signal);
      if(active.current!==task)return false;
      task.permission=false;
      if(!permission.granted){task.settings=permission.canAskAgain===false;set(task,{notice:'Microphone permission was denied.',settings:permission.canAskAgain===false});signal(task.mode==='test'?'idle':task.publisher?'live':'starting');return false;}
      if(AppState.currentState!=='active')throw Error('App not active');
      task.hasMic=true;task.muted=true;task.lastVoice=Date.now();task.convert=phonePcm();task.voice.clear();
      await stream.start();
      if(active.current!==task){try{stream.stop();}catch{}return false;}
      set(task,{hasMic:true,muted:true,notice:task.mode==='test'?'Private microphone check · no audio is sent.':'Microphone added muted.'});signal(task.mode==='test'?'test':task.publisher?'live':'starting');
      return true;
    }catch{
      task.permission=false;task.hasMic=false;try{stream.stop();}catch{}
      if(active.current===task){set(task,{hasMic:false,muted:true,notice:'Microphone could not start.'});signal(task.mode==='test'?'idle':task.publisher?'live':'starting');}
      return false;
    }
  }
  async function prepareTrack(task,index){
    if(active.current!==task||!task.set[index])return;
    disposeTrack(task);task.index=index;const generation=task.generation;
    const row=task.set[index];task.loading=true;set(task,{index,loading:true,playing:false,notice:'Preparing recording…'});
    try{
      if(task.mode==='live'&&!rightsValid(row))throw Error('Broadcast permission expired');
      if(task.mode==='live'){
        if(!nativeDecoder)throw Error('Audio decoder unavailable');
        const result=await nativeDecoder.decode(row.uri);
        if(active.current!==task||generation!==task.generation){safeDelete(result?.uri);return;}
        task.pcmUri=result.uri;
        const {File}=files(),file=new File(result.uri),handle=file.open();
        try{task.reader=createPcmReader({sampleRate:result.sampleRate,byteLength:result.byteLength,read:size=>handle.readBytes(size),close:()=>handle.close()});}
        catch(error){handle.close();throw error;}
      }
      if(task.mode==='local'||task.monitor){
        // For live monitoring wear headphones; the relay's source remains
        // independently decoded PCM. The player is never the relay source.
        if(task.mode==='local'||!task.hasMic)await Audio.setAudioModeAsync({playsInSilentMode:true,allowsRecording:false,shouldPlayInBackground:false,interruptionMode:'doNotMix'});
        if(active.current!==task||generation!==task.generation)return;
        const player=task.player=Audio.createAudioPlayer({uri:row.uri},{updateInterval:100});
        player.volume=task.mode==='local'?1:latest.current.musicGain;
        task.playerListener=player.addListener('playbackStatusUpdate',event=>{
          if(active.current!==task||generation!==task.generation)return;
          if(event.playbackState==='error'||event.error){finish(task,audioError);return;}
          if(task.mode==='local'&&event.didJustFinish){task.playing=false;set(task,{playing:false});advance(task);}
        });
      }
      task.loading=false;task.playing=true;task.player?.play();
      set(task,{index,loading:false,playing:true,notice:task.mode==='local'?'Playing on this phone only.':'Playing recording to the gathering.'});
    }catch(error){
      if(active.current!==task||generation!==task.generation)return;
      disposeTrack(task);set(task,{loading:false,playing:false,notice:error.message==='Broadcast permission expired'?error.message:audioError});
    }
  }
  function advance(task){
    if(active.current!==task)return;
    const next=task.index+1;
    if(next>=task.set.length){disposeTrack(task);set(task,{playing:false,loading:false,music:0,notice:'End of worship set.'});return;}
    void prepareTrack(task,next);
  }
  function tick(task){
    if(task.permission&&AppState.currentState==='inactive')return;
    if(!authorized(task))return finish(task,'Sharing stopped. Check your host access and connection.');
    const now=Date.now(); // Permission prompts precede capture.
    if(task.lastTick&&now-task.lastTick>1500)return finish(task,'Audio clock was interrupted. Start again.');
    task.lastTick=now;
    if(task.hasMic&&now-task.lastVoice>6500)return finish(task,'No microphone audio arrived. Start again.');
    const row=task.set[task.index];
    if(task.playing&&!rightsValid(row)){
      disposeTrack(task);set(task,{playing:false,loading:false,notice:'Broadcast permission expired. Music stopped.'});
    }
    let music=null;
    if(task.playing&&task.reader){
      try{music=task.reader.next();if(!music)advance(task);}catch{disposeTrack(task);set(task,{playing:false,notice:audioError});}
    }
    const mixed=mixStudioFrame({music,voice:task.voice.take(),muted:task.muted,voiceGain:latest.current.voiceGain,
      musicGain:latest.current.musicGain,duck:latest.current.duck,previousDuck:task.duckGain});
    task.duckGain=mixed.duckGain;
    if(task.player&&task.monitor)task.player.volume=task.duckGain*latest.current.musicGain;
    task.publisher.send(mixed.data);
    set(task,{voice:mixed.voiceLevel,music:mixed.musicLevel});
  }
  async function start(mode){
    if(active.current||picking.current||disabled||AppState.currentState!=='active')return;
    if(mode==='live'&&(!licensed||room.relayActive||!room.phoneRelayAvailable||room.scheduled))return;
    if(tab==='set'&&mode!=='test'&&(!tracks.length||(mode==='live'&&(!nativeDecoder||tracks.some(row=>!rightsValid(row))))))return;
    stopPreview();
    const task={mode,source:tab,monitor:!!monitor,set:tab==='set'?[...tracks]:[],index:0,generation:0,
      cancel:new AbortController(),voice:createVoiceQueue(),duckGain:1,muted:true,convert:phonePcm(),hasMic:false};
    active.current=task;update({...initial,mode,notice:mode==='test'?'Preparing private microphone check…':'Preparing audio…'});
    signal(mode==='local'?'local':'starting');
    try{
      if(mode==='test'){
        if(!await enableMic(task)){finish(task,'Microphone access is needed for a private check.');return;}
        set(task,{ready:true});task.timeout=setTimeout(()=>finish(task,task.seenBuffer?'Private microphone check complete.':'No microphone samples arrived. Check your audio access.'),10000);return;
      }
      if(mode==='local'){
        set(task,{ready:true,muted:true,notice:'Ready · local audio only.'});return;
      }
      // Voice begins with an explicit muted mic grant. Music-only sets need no
      // microphone permission and can add one later while the stream is live.
      if(task.source==='voice'&&!await enableMic(task)){finish(task,'Microphone access is needed.');return;}
      if(releasing.current)await releasing.current;
      if(!authorized(task)){finish(task,'Host access or app state changed.');return;}
      task.opening=api('/api/live','POST',{action:'openRelay',code,licensed:true,mode:'phone'}).then(value=>{
        const grant=phoneGrant(value,code,relayTarget);task.streamID=grant.stream;return grant;
      });
      const grant=await task.opening;
      if(!authorized(task)){finish(task,'Host access or app state changed.');return;}
      connectPublisher(task,grant);
    }catch(error){
      if(active.current===task&&[401,403,404,410].includes(error?.status))latest.current.onDenied?.();
      finish(task,error?.status===409?'Another source is broadcasting. Stop it first.':'Could not prepare audio.');
    }
  }
  function connectPublisher(task,grant){
    if(!authorized(task))return finish(task,'Host access changed. Audio stopped.');
    clearTimeout(task.timeout);task.lastTick=0;
    task.timeout=setTimeout(()=>finish(task,'The relay did not confirm audio.'),10000);
    task.publisher=phonePublisher(grant,{
      onReady:()=>{if(active.current===task){task.renewing=false;task.voice.clear();task.lastTick=0;task.clock=setInterval(()=>tick(task),100);tick(task);}},
      onAudio:()=>{if(active.current===task){clearTimeout(task.timeout);signal('live');set(task,{ready:true,notice:task.renewed?'Live again. Missed audio was not replayed.':'Connected · muted until you choose to speak or play.'});}},
      onClose:()=>finish(task,'Broadcast stopped. Check your connection and reconnect.'),
      ...(process.env.EXPO_PUBLIC_PROMISES_VERCEL_RELAY_RESUME==='true'&&(relayTarget==='test'||(relayTarget==='production'&&process.env.EXPO_PUBLIC_BUILD_CHANNEL==='production'&&process.env.EXPO_PUBLIC_PROMISES_VERCEL_RELAY_PRODUCTION==='true'))?{onRenew:()=>void renewPublisher(task)}:{})
    });
  }
  async function renewPublisher(task){
    if(!authorized(task)||task.renewing)return finish(task,'Could not reconnect safely.');
    clearInterval(task.clock);task.renewing=true;task.voice.clear();task.lastTick=0;task.renewed=true;
    // A prepared music source is paused and must be started deliberately again;
    // do not replay audio captured during the transport gap.
    if(task.playing){task.playing=false;task.player?.pause();}
    set(task,{ready:false,playing:false,music:0,voice:0,notice:'Renewing live connection…'});
    signal('starting');
    try{
      task.opening=api('/api/live','POST',{action:'renewRelay',code,stream:task.streamID,licensed:true}).then(value=>phoneGrant(value,code,relayTarget));
      const grant=await task.opening;
      if(active.current!==task)return;
      if(grant.stream!==task.streamID||!authorized(task))throw Error('Invalid renewal');
      connectPublisher(task,grant);
    }catch(error){
      if(active.current===task&&[401,403,404,410].includes(error?.status))latest.current.onDenied?.();
      finish(task,'Could not renew live audio. Start again.');
    }
  }
  function mute(){
    const task=active.current;if(!task?.hasMic||task.mode!=='live')return;
    task.muted=!task.muted;task.voice.clear();set(task,{muted:task.muted,voice:0});
  }
  function playPause(){
    const task=active.current;
    if(!task||task.loading||!task.set.length)return;
    if(task.playing){task.playing=false;task.player?.pause();set(task,{playing:false,music:0});return;}
    if(task.reader||task.mode==='local'&&task.player){
      if(task.mode==='live'&&!rightsValid(task.set[task.index])){disposeTrack(task);set(task,{notice:'Broadcast permission expired.'});return;}
      task.playing=true;task.player?.play();set(task,{playing:true});return;
    }
    void prepareTrack(task,task.index);
  }
  async function pick(kind){
    if(active.current||picking.current||disabled)return;
    stopPreview();picking.current=true;signal('picker');
    try{
      const result=await picker().getDocumentAsync({type:kind==='open'?['application/json','text/plain']:['audio/*'],multiple:kind!=='open',copyToCacheDirectory:true});
      if(!mounted.current){for(const asset of result.assets||[])safeDelete(asset.uri);return;}
      if(result.canceled)return;
      if(kind==='open'){
        const asset=result.assets[0],{File}=files();
        if(!asset||asset.size>32000)throw Error('List too large');
        const file=new File(asset.uri);
        try{replaceTracks(reopenSet(await file.text(),trackRef.current));notify('List restored. Confirm each recording’s rights again.');}
        finally{safeDelete(asset.uri);}
      }else{
        try{
          if(trackRef.current.length+result.assets.length>maxSetTracks)throw Error('Too many recordings');
          const selected=result.assets.map(validateRecording);replaceTracks([...trackRef.current,...selected]);notify('');
        }catch(error){for(const asset of result.assets)safeDelete(asset.uri);throw error;}
      }
    }catch{notify(kind==='open'?'Add the original files before reopening a list.':'Choose up to 20 audio recordings, each under 200 MB.');}
    finally{picking.current=false;signal('idle');}
  }
  async function exportList(){
    if(active.current||picking.current||!tracks.length)return;
    stopPreview();picking.current=true;signal('picker');
    let file;
    try{
      const {File,Paths}=files();
      file=new File(Paths.cache,'Promises-set-'+randomUUID()+'.json');file.create();file.write(saveSet(tracks));
      const sharing=require('expo-sharing');
      if(!await sharing.isAvailableAsync())throw Error();
      await sharing.shareAsync(file.uri,{mimeType:'application/json',dialogTitle:'Save worship set list'});
    }catch{notify('Could not save the worship set list.');}
    finally{if(file)safeDelete(file.uri);picking.current=false;signal('idle');}
  }
  async function audition(row){
    if(active.current||picking.current)return;
    stopPreview();
    try{
      const token={};preview.current=token;signal('preview');
      await Audio.setAudioModeAsync({playsInSilentMode:true,allowsRecording:false,shouldPlayInBackground:false,interruptionMode:'doNotMix'});
      if(preview.current!==token||AppState.currentState!=='active'){stopPreview();return;}
      token.player=Audio.createAudioPlayer({uri:row.uri});token.listener=token.player.addListener('playbackStatusUpdate',event=>{
        if(preview.current===token&&(event.didJustFinish||event.error||event.playbackState==='error'))stopPreview();
      });
      setPreviewed(row.uri);token.player.play();
    }catch{stopPreview();notify('Could not preview that recording.');}
  }
  useEffect(()=>{
    mounted.current=true;
    const sub=AppState.addEventListener('change',next=>{
      const task=active.current;
      if(next!=='active'&&!task?.permission){if(task)finish(task,'Audio stopped while the app was away.');stopPreview();}
    });
    return ()=>{
      mounted.current=false;sub.remove();stopPreview();finish(active.current);for(const row of trackRef.current)safeDelete(row.uri);trackRef.current=[];
    };
  },[api,code,stream]);
  useEffect(()=>{if(active.current)finish(active.current,'Audio was stopped in this gathering.');},[stopVersion]);
  useEffect(()=>{const task=active.current;if(task?.mode==='live'&&(!licensed||room.ended||room.scheduled||!room.phoneRelayAvailable))finish(task,'Audio permission changed. Broadcast stopped.');},[licensed,room.ended,room.scheduled,room.phoneRelayAvailable]);
  useEffect(()=>{const task=active.current;if(task?.hasMic){if(isStreaming)task.seenCapture=true;else if(task.seenCapture)finish(task,'Microphone capture was interrupted.');}},[isStreaming]);

  useEffect(()=>{onMicState?.({ready:state.ready,hasMic:state.hasMic,muted:state.muted});},[state.ready,state.hasMic,state.muted,onMicState]);
  const task=active.current,sessionReady=!idle&&state.ready,canBroadcast=!!licensed&&room.phoneRelayAvailable&&!room.relayActive&&!room.scheduled;
  return <View style={styles.section}>
    <Text accessibilityRole="header" style={styles.bold}>{compact?'Microphone':'Audio studio'}</Text>
    <Text accessibilityLiveRegion="polite" style={styles.note}>{(compact?state.notice.replace('Connected · muted until you choose to speak or play.','Connected · muted.').replace('Private microphone check · no audio is sent.','Private mic check.').replace('Microphone added muted.','Mic muted.'):state.notice)||(compact?'Mic off':'Off air · your microphone is not recording.')}</Text>
    {(!compact||advanced)&&<><Meter label="Voice" value={state.voice}/><Meter label="Music" value={state.music}/></>}
    {!idle&&<>
      {state.mode==='live'&&<>{(!compact||advanced)&&<><Gain label="Voice gain" value={voiceGain} set={setVoiceGain}/><Gain label="Music gain" value={musicGain} set={setMusicGain}/>
        <Toggle label="Lower music while speaking" value={duck} change={setDuck}/></>}
        {sessionReady&&<Action label={state.hasMic?(state.muted?(compact?'Speak · Unmute microphone':'Unmute microphone'):'Mute microphone'):'Add muted microphone'} subtle
          disabled={!!task?.permission} onPress={()=>state.hasMic?mute():void enableMic(task)}/>}
      </>}
      {sessionReady&&!!task?.set.length&&<>
        <Text style={styles.bold}>{task.set[state.index]?.name}</Text>
        <View style={styles.grid}>
          <Action label="Previous" subtle disabled={state.loading||state.index===0} onPress={()=>void prepareTrack(task,state.index-1)}/>
          <Action label="Next" subtle disabled={state.loading||state.index===task.set.length-1} onPress={()=>void prepareTrack(task,state.index+1)}/>
        </View>
        <Action label={state.loading?'Preparing…':state.playing?'Pause recording':'Play recording'} disabled={state.loading} onPress={playPause}/>
      </>}
      {state.settings&&<Action subtle label="Open microphone settings" onPress={()=>Linking.openSettings().catch(()=>{})}/>}
      <Action label={state.mode==='test'?'Stop private check':'Stop audio'} subtle onPress={()=>finish(active.current,'Audio stopped.')}/>
    </>}
    {idle&&<>
      {(!compact||advanced)&&<View style={styles.grid}><Action label="Microphone" subtle={tab!=='voice'} disabled={disabled} onPress={()=>{stopPreview();setTab('voice');}}/>
        <Action label="Worship set" subtle={tab!=='set'} disabled={disabled} onPress={()=>{stopPreview();setTab('set');}}/></View>}
      {state.settings&&<Action subtle label="Open microphone settings" onPress={()=>Linking.openSettings().catch(()=>{})}/>}
      {tab==='voice'?<>
        <Text style={styles.note}>{compact?'Starts muted. Unmute when ready.':'Check your microphone privately for ten seconds. Start live muted, then unmute when ready.'}</Text>
        {(!compact||advanced)&&<Action label="Check microphone privately" subtle disabled={disabled} onPress={()=>void start('test')}/>}
        <Action label={compact?'Enable microphone · muted':'Start microphone muted'} disabled={disabled||!canBroadcast} onPress={()=>void start('live')}/>
      </>:<>
        <Text style={styles.note}>Choose up to 20 recordings, 200 MB each. Files are selected from your phone, never uploaded to the room.</Text>
        <Action label="Add audio files" subtle disabled={disabled||tracks.length>=maxSetTracks} onPress={()=>void pick('add')}/>
        {tracks.map((row,index)=><View key={row.uri+'-'+index} style={styles.section}>
          <Text style={styles.bold}>{index+1}. {row.name}</Text>
          <View style={styles.grid}>
            <Action label={previewed===row.uri?'Stop preview':'Private preview'} subtle disabled={disabled} onPress={()=>previewed===row.uri?stopPreview():void audition(row)}/>
            <Action label="Move earlier" subtle disabled={disabled||index===0} onPress={()=>{stopPreview();replaceTracks(moveRecording(tracks,index,-1));}}/>
            <Action label="Move later" subtle disabled={disabled||index===tracks.length-1} onPress={()=>{stopPreview();replaceTracks(moveRecording(tracks,index,1));}}/>
            <Action label="Remove recording" subtle disabled={disabled} onPress={()=>{stopPreview();safeDelete(row.uri);replaceTracks(moveRecording(tracks,index,0));}}/>
          </View>
          <Toggle label="I have rights to broadcast this recording" value={row.allowed} disabled={disabled}
            change={allowed=>replaceTracks(tracks.map((r,i)=>i===index?{...r,allowed}:r))}/>
          <TextInput value={row.until} maxLength={16} editable={!disabled} style={styles.input} placeholderTextColor={grey}
            placeholder="YYYY-MM-DD HH:mm (optional)" accessibilityLabel={'Rights expiry for '+row.name}
            onChangeText={until=>replaceTracks(tracks.map((r,i)=>i===index?{...r,until}:r))}/>
          {!!row.until&&!rightsValid({...row,allowed:true})&&<Text style={styles.note}>Check the local expiry date/time.</Text>}
        </View>)}
        <Action label="Save worship set list" subtle disabled={disabled||!tracks.length} onPress={()=>void exportList()}/>
        <Action label="Open saved list" subtle disabled={disabled||!tracks.length} onPress={()=>void pick('open')}/>
        <Text style={styles.note}>Saved lists contain only recording names, sizes and order. Add the originals and confirm rights each time.</Text>
        <Toggle label="Play on this phone only" value={local} change={setLocal} disabled={disabled}/>
        {!local&&<Toggle label="Monitor with paired headphones" value={monitor} change={setMonitor} disabled={disabled}/>}
        {!local&&!nativeDecoder&&<Text style={styles.note}>This build does not yet have the local audio decoder. Local playback is available; set broadcasting needs a new native build.</Text>}
        {!local&&monitor&&<Text style={styles.note}>Use headphones to avoid microphone feedback. Monitoring never sends device system audio.</Text>}
        <Action label={local?'Prepare local set':'Prepare worship set'} disabled={disabled||!tracks.length||(!local&&(!canBroadcast||!nativeDecoder||tracks.some(row=>!rightsValid(row))))}
          onPress={()=>void start(local?'local':'live')}/>
      </>}
    </>}
    {compact&&<Action label={advanced?'Hide audio settings':'Audio settings'} subtle disabled={busyForAdvanced()} onPress={()=>{if(advanced&&idle){stopPreview();setTab('voice');}setAdvanced(!advanced)}}/>}
  </View>;
  function busyForAdvanced(){return picking.current||state.loading;}
}
