import React,{useEffect,useRef,useState} from 'react';
import { AppState,Linking,Text } from 'react-native';
import { useAudioStream } from 'expo-audio';
import * as recording from 'expo-audio';
import {microphonePermission} from './microphonePermission.mjs';
import { Action,styles } from './LiveControls';
import { phoneGrant,phonePcm,phonePublisher,sampleRate } from './phonePcm.mjs';

export function PhoneBroadcast({api,room,licensed,disabled,stopVersion,onStatus,onReleased,onDenied,relayTarget='production',compact=false}) {
  const active=useRef(null),arming=useRef(null),releasing=useRef(null),mounted=useRef(true),seenCapture=useRef(false);
  const [mode,setMode]=useState('idle'),[message,notify]=useState('');
  const code=room.code;
  const {stream,isStreaming}=useAudioStream({sampleRate,channels:1,encoding:'int16',onBuffer:buffer=>{
    const task=active.current;
    if(!task?.capturing||AppState.currentState!=='active')return;
    try{task.publisher?.send(task.convert(buffer));}
    catch{finish(task,'The microphone format changed. Try starting again.');}
  }});

  function status(next,notice=''){
    if(mounted.current){setMode(next);notify(notice);}
    onStatus(next);
  }
  function closeGrant(task){
    if(!task.streamID||task.released)return;
    task.released=true;
    const cleanup=api('/api/live','POST',{action:'closeRelay',code,stream:task.streamID})
      .then(result=>{if(mounted.current)onReleased(result);}).catch(()=>{});
    releasing.current=cleanup;
    void cleanup.finally(()=>{if(releasing.current===cleanup)releasing.current=null;});
  }
  function finish(task,notice,next='idle'){
    if(!task||active.current!==task)return;
    active.current=null;clearTimeout(task.captureTimer);task.abort.abort();task.publisher?.close();task.capturing=false;
    try{stream.stop();}catch{/* Already released by the audio runtime. */}
    closeGrant(task);
    status(next,notice);
  }
  async function capture(task){
    if(active.current!==task)return;
    if(AppState.currentState!=='active'){finish(task,'Microphone stopped while the app was away.');return;}
    arming.current=task;task.capturing=true;
    task.captureTimer=setTimeout(()=>finish(task,'No audio reached the broadcast. Check the microphone and try again.'),6500);
    try{
      await stream.start();
      if(active.current!==task){try{stream.stop();}catch{/* Already stopped. */}}
    }catch{finish(task,'Couldn’t start the microphone. Check access and try again.');}
    finally{if(arming.current===task)arming.current=null;}
  }
  async function start(){
    if(active.current||arming.current||!licensed||AppState.currentState!=='active')return;
    const task={abort:new AbortController(),convert:phonePcm(),capturing:false};
    active.current=task;seenCapture.current=false;
    status('permission','Checking microphone access…');
    // A permission prompt can briefly mark the app inactive. It does not yet
    // have a connection or a microphone to tear down; background still aborts.
    task.permission=true;
    try{
      const permission=await microphonePermission(recording,AppState,task.abort.signal);task.permission=false;
      if(active.current!==task)return;
      if(!permission.granted){
        finish(task,'Microphone access is needed to broadcast from this phone.',permission.canAskAgain===false?'settings':'idle');
        return;
      }
      if(releasing.current)await releasing.current;
      if(active.current!==task||AppState.currentState!=='active'){
        finish(task,'Microphone stopped while the app was away.');return;
      }
      status('starting','Connecting to worship audio…');
      const result=await api('/api/live','POST',{action:'openRelay',code,licensed:true,mode:'phone'},task.abort.signal);
      const grant=phoneGrant(result,code,relayTarget);task.streamID=grant.stream;
      if(active.current!==task){closeGrant(task);return;}
      task.publisher=phonePublisher(grant,{
        onReady:()=>{void capture(task);},
        onAudio:()=>{if(active.current===task){clearTimeout(task.captureTimer);status('live','Phone microphone is live.');}},
        onClose:()=>finish(task,'The broadcast connection stopped. Start the microphone to reconnect.'),
      });
    }catch(error){
      if(active.current===task&&[401,403].includes(error?.status))onDenied();
      finish(task,error?.status===409?'Another device is broadcasting. Stop that source before starting this microphone.':'Couldn’t start the broadcast. Check your connection and try again.');
    }
  }
  useEffect(()=>{
    mounted.current=true;
    const subscription=AppState.addEventListener('change',next=>{
      const task=active.current;
      if(task&&next!=='active'&&!task.permission)finish(task,'Microphone stopped while the app was away.');
    });
    return ()=>{
      mounted.current=false;subscription.remove();
      const task=active.current;
      if(task)finish(task,'');
    };
  },[api,code,stream]);
  useEffect(()=>{
    if(isStreaming){seenCapture.current=true;return;}
    const task=active.current;
    if(task?.capturing&&seenCapture.current)finish(task,'The microphone was interrupted. Start again when you’re ready.');
  },[isStreaming]);
  useEffect(()=>{
    const task=active.current;
    if(task)finish(task,'Audio was stopped in the gathering.');
  },[stopVersion]);
  return <>
    {!!message&&<Text style={styles.note} accessibilityLiveRegion="polite">{message}</Text>}
    {mode==='live'?<>
      <Action label="Pause microphone" subtle onPress={()=>finish(active.current,'Microphone paused. Resume when you’re ready.','paused')}/>
      <Action label="Stop phone broadcast" subtle onPress={()=>finish(active.current,'Phone broadcast stopped.')}/>
    </>:(mode==='starting'||mode==='permission')?<Action label="Cancel microphone setup" subtle onPress={()=>finish(active.current,'Microphone setup cancelled.')}/>:<>
      <Text style={styles.note}>{compact?'Microphone audio is live, not recorded.':'The app sends microphone audio live and does not save a recording.'}</Text>
      <Action label={mode==='paused'?'Resume microphone':compact?'Enable microphone · live':'Start phone microphone'} disabled={disabled||!licensed} onPress={start}/>
      {mode==='settings'&&<Action label="Open microphone settings" subtle onPress={()=>Linking.openSettings().catch(()=>{})}/>}
    </>}
  </>;
}
