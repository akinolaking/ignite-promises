import {sansFamily} from './typography';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { connectionAllowed, installPack, prayerPackRelease, releaseLocation, voiceFiles } from './modelPack.mjs';

const errors = {
  unavailable:'Prayer downloads are unavailable right now.',
  manifest:'We couldn’t verify the download. Nothing was installed.',
  source:'We couldn’t verify the source of this file. Try again later.',
  space:'Free some space on this device, then try again.',
  integrity:'We couldn’t verify the file. Remove the saved copy and try again.',
  wifi:'Connect to Wi-Fi to continue.',
  network:'The download stopped. Check your connection and try again.',
  paused:'Paused. Choose Resume to continue.'
};
const size = bytes => (bytes/1_000_000).toFixed(1)+' MB';
const pin = prayerPackRelease;
const refined=process.env.EXPO_PUBLIC_PROMISES_REFINEMENT_V4==='true';
const fileSystem = () => require('expo-file-system');

function modelFiles(release) {
  releaseLocation(release);
  const {File,Paths}=fileSystem();
  const name='promises-prayer-'+release.modelSha256+'.gguf';
  return {partial:new File(Paths.cache,name+'.part'),installed:new File(Paths.cache,name)};
}

function storage() {
  try {
    const {installed:voice,partial:voicePart}=voiceFiles(fileSystem());
    const {partial,installed}=pin?modelFiles(pin):{};
    return {
      voice:voice.exists||voicePart.exists, voiceInstalled:voice.exists,
      voicePartial:voicePart.exists, voiceBytes:voice.exists?voice.size:voicePart.exists?voicePart.size:0,
      bytes:installed?.exists?installed.size:partial?.exists?partial.size:0,
      stored:!!installed?.exists,partial:!!partial?.exists
    };
  } catch { return {unavailable:true}; }
}

function Action({children,press,quiet=false}) {
  return <Pressable accessibilityRole="button" onPress={press} style={[s.btn,quiet&&s.quiet]}>
    <Text style={[s.label,!quiet&&s.white]}>{children}</Text>
  </Pressable>;
}

export function ModelPack() {
  const [status,setStatus]=useState(storage);
  const [wifi,setWifi]=useState(true);
  const [running,setRunning]=useState(false);
  const [message,setMessage]=useState('');
  const job=useRef(null);

  useEffect(()=>{
    const subscription=AppState.addEventListener('change',state=>{
      if(state!=='active')job.current?.abort();
    });
    return ()=>{subscription.remove();job.current?.abort();job.current=null;};
  },[]);

  async function start() {
    if(!pin||job.current||status.unavailable)return;
    const control=job.current=new AbortController();
    let subscription, last='', disconnected=false;
    setRunning(true);setMessage('Preparing…');
    try {
      const Network=require('expo-network');
      const {sha256}=require('@noble/hashes/sha256');
      const {fetch:request}=require('expo/fetch');
      if(!status.stored)subscription=Network.addNetworkStateListener(state=>{
        if(!connectionAllowed(state,wifi)){disconnected=true;control.abort();}
      });
      await installPack(pin, {
        files:modelFiles, createHash:()=>sha256.create(), available:()=>fileSystem().Paths.availableDiskSpace,
        request, network:Network.getNetworkStateAsync
      },{
        signal:control.signal,wifiOnly:wifi,
        progress:(phase,received,total)=>{
          const label=(phase==='checking'?'Verifying':'Downloading')+' · '+Math.floor(received*100/total)+'%';
          if(job.current===control && label!==last){last=label;setMessage(label);}
        }
      });
      if(job.current===control)setMessage('Verified on this device.');
    }catch(error){
      if(job.current!==control)return;
      const code=disconnected?(wifi?'wifi':'network'):control.signal.aborted?'paused':error.message;
      setMessage(Object.hasOwn(errors,code)?errors[code]:errors.network);
    }finally{
      subscription?.remove();
      if(job.current===control){job.current=null;setRunning(false);setStatus(storage());}
    }
  }

  function remove(voice) {
    Alert.alert(voice?'Remove voice files?':'Remove prayer files?',
      'This removes the file and any unfinished download. Your saved Journey stays here.',[
        {text:'Cancel',style:'cancel'},
        {text:'Remove',style:'destructive',onPress:()=>{
          if(job.current)return;
          try{
            if(voice)require('./voiceInstall').stopAutomaticVoice(require('expo-secure-store')).catch(()=>{});
            const {partial,installed}=voice?voiceFiles(fileSystem()):modelFiles(pin);
            if(partial.exists)partial.delete();
            if(installed.exists)installed.delete();
            setStatus(storage());setMessage('Removed from this device.');
          }catch{setMessage('Couldn’t remove the file. Please try again.');}
        }}
      ]);
  }

  return <>
    <View style={s.panel}>
      <Text style={s.label} accessibilityRole="header">Guided prayers</Text>
      {!pin?<Text style={s.body}>Prayer and Scripture suggestions work offline. Your words stay on this phone unless you choose to save them.</Text>:
        status.unavailable?<Text style={s.body}>Device storage is unavailable.</Text>:<>
          <Text style={s.body}>{size(pin.modelBytes)}</Text>
          <Text style={s.body}>{status.stored?'Stored on this device':status.partial?size(status.bytes)+' downloaded':'Optional download'}</Text>
          {!status.stored&&<View style={s.row}>
            <Text style={s.body}>Wi-Fi only</Text>
            <Switch accessibilityLabel="Wi-Fi only" value={wifi} disabled={running} onValueChange={enabled=>{
              if(enabled)return setWifi(true);
              Alert.alert('Allow mobile data?', 'Your carrier may charge for a download of up to '+size(pin.modelBytes)+'.',[
                {text:'Keep Wi-Fi only',style:'cancel'},{text:'Allow mobile data',onPress:()=>setWifi(false)}
              ]);
            }}/>
          </View>}
          {running?<Action press={()=>job.current?.abort()}>Pause</Action>:
            <Action press={start}>{status.stored?'Check saved files':status.partial?'Resume':'Download prayer files'}</Action>}
          {!running&&(status.stored||status.partial)&&<Action quiet press={()=>remove(false)}>Remove prayer files</Action>}
        </>}
      {!!message&&<Text style={s.body} accessibilityLiveRegion="polite">{message}</Text>}
    </View>
    <View style={s.panel}>
      <Text style={s.label} accessibilityRole="header">English voice check-ins</Text>
      <Text style={s.body}>English voice files download over Wi-Fi (32 MB). Your recording stays on this phone.</Text>
      {refined&&<Text style={s.status} accessibilityLiveRegion="polite">{status.unavailable?'Storage unavailable':status.voiceInstalled?'Saved on this phone':status.voicePartial?'Download incomplete':'Not downloaded'}{Number.isFinite(status.voiceBytes)&&status.voiceBytes>0?' · '+size(status.voiceBytes):''}</Text>}
      {status.voice&&!running&&<Action quiet press={()=>remove(true)}>Remove voice files</Action>}
    </View>
  </>;
}

const s=StyleSheet.create({
  panel:{padding:18,gap:14,borderRadius:20,backgroundColor:'#F3F6FC'},
  label:{fontFamily:sansFamily,fontSize:16,lineHeight:22,color:'#121A34'},
  body:{fontFamily:sansFamily,fontSize:16,lineHeight:24,color:'#374665',flexShrink:1},
  status:{fontFamily:sansFamily,fontSize:14,lineHeight:21,color:'#60677D'},
  row:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:12},
  btn:{minHeight:48,borderRadius:26,backgroundColor:'#3343CA',alignItems:'center',justifyContent:'center',padding:12},
  white:{color:'white'},quiet:{backgroundColor:'white'}
});
