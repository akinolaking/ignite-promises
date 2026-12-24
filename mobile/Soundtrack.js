import {useSyncExternalStore} from 'react';
import {createAudioPlayer,setAudioModeAsync} from 'expo-audio';
import {updateMusicWidget} from './HomeWidgets';
import {privateQueue} from './privateQueue.mjs';
import {originals} from './soundtrack.mjs';

const assets=[
  require('./music/0.m4a'),
  require('./music/1.m4a'),
  require('./music/2.m4a'),
  require('./music/3.m4a'),
  require('./music/4.m4a'),
  require('./music/5.m4a'),
  require('./music/6.m4a'),
  require('./music/7.m4a'),
  require('./music/8.m4a'),
  require('./music/9.m4a'),
  require('./music/10.m4a'),
  require('./music/11.m4a'),
  require('./music/12.m4a'),
  require('./music/13.m4a'),
  require('./music/14.m4a'),
  require('./music/15.m4a'),
  require('./music/16.m4a'),
  require('./music/17.m4a'),
  require('./music/18.m4a'),
  require('./music/19.m4a'),
  require('./music/20.m4a'),
  require('./music/21.m4a'),
  require('./music/22.m4a'),
  require('./music/23.m4a'),
  require('./music/24.m4a'),
  require('./music/25.m4a'),
  require('./music/26.m4a'),
  require('./music/27.m4a'),
  require('./music/28.m4a'),
  require('./music/29.m4a'),
  require('./music/30.m4a'),
  require('./music/31.m4a'),
  require('./music/32.m4a'),
];
const listeners=new Set();
let state={},queue,operation=0;
function notify(next){
  if(state.key!==next.key||state.playing!==next.playing)
    updateMusicWidget(next.key?{title:next.title,playing:next.playing}:null);
  state=next;
  for(const listener of listeners)listener();
}
export function stopSoundtrack(){
  operation++;
  queue?.close();
  queue=null;
  notify({});
}
export async function startSoundtrack(tracks,start=0){
  stopSoundtrack();
  const token=operation;
  const files=tracks.slice(start).filter(t=>originals.includes(t)).map(t=>({...t,asset:assets[originals.indexOf(t)]}));
  if(!files.length)return;
  notify({...files[0],loading:true});
  try{
    await setAudioModeAsync({playsInSilentMode:true,allowsRecording:false,shouldPlayInBackground:true,interruptionMode:'doNotMix'});
    if(operation!==token)return;
    queue=privateQueue(files,createAudioPlayer,s=>{
      if(operation!==token)return;
      const item=files[s.index];
      notify(item?{...item,...s,loading:!s.ready,tracks}:{notice:s.skipped?'This song couldn’t play. Try another.':'Listening finished'});
    });
  }catch{if(operation===token)notify({error:'Couldn’t start the music. Try again.'});}
}
const subscribe=listener=>{listeners.add(listener);return ()=>listeners.delete(listener);};
const snapshot=()=>state;
export function useSoundtrack(){
  const current=useSyncExternalStore(subscribe,snapshot);
  return {...current,pause:()=>current.loading?stopSoundtrack():queue?.toggle(),next:()=>queue?.next()};
}
