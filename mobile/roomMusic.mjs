import {knownArrangement,renderScore,scoreRate} from '../modules/live/index.mjs';
import {phoneGrant,phonePcm,phonePublisher} from './phonePcm.mjs';

export const movements=Object.freeze({still:'Still waters',rise:'Lift',rest:'Rest'});
const unavailable='Playback stopped. Start the instrumental to try again.';
const interrupted='Sharing stopped. Your music is private again.';
const notConfirmed='Music sharing stopped here. Check the room before starting a new source.';

// No recording, system audio or URL may enter this path. Pull 100 ms from the
// WAV already playing, using its native playhead (including its loop seam).
// Cadence follows the actual player rather than the JS interval's wall clock.
export function scoreFeed(wave) {
  const rate=scoreRate,count=(wave.byteLength-44)/2,frame=rate/10;
  const convert=phonePcm();
  let cursor=null,previousHead=null,previousTime=null;
  return seconds=>{
    if(!Number.isFinite(seconds)||seconds<0||seconds>count/rate+.1)throw Error('Invalid playback position');
    const head=Math.round(seconds*rate)%count,now=performance.now();
    if(cursor===null)cursor=head;
    let lag=head-cursor;
    if(lag>count/2)lag-=count;
    if(lag< -count/2)lag+=count;
    if(Math.abs(lag)>rate*.35){
      // The native player can continue during a short JS stall. If the two
      // clocks agree, drop stale audio rather than flooding the relay with
      // the backlog. A seek, reversal or long interruption still stops it.
      const elapsed=(now-previousTime)/1000;
      const progress=(head-previousHead+count)%count/rate;
      if(lag<0||lag>rate*1.5||elapsed>1.5||Math.abs(progress-elapsed)>.1)throw Error('Playback moved');
      cursor=head;
    }
    previousTime=now;previousHead=head;
    if(lag<0)return null;
    const bytes=new Uint8Array(frame*2);
    const first=Math.min(frame,count-cursor);
    bytes.set(new Uint8Array(wave,44+cursor*2,first*2));
    if(first<frame)bytes.set(new Uint8Array(wave,44,(frame-first)*2),first*2);
    cursor=(cursor+frame)%count;
    return convert({data:bytes.buffer,sampleRate:rate,channels:1});
  };
}

function selection(key,tempo){
  if(!knownArrangement([key,tempo]))throw Error('Invalid score');
  return {key,tempo,title:movements[key],playing:false,position:0,duration:960/tempo,
    loading:false,error:'',notice:'',broadcasting:false,phase:'idle'};
}

const rest=()=>new Promise(resolve=>setTimeout(resolve,0));
export function createMusicDeck({load,foreground,Socket,yieldBatch=rest}){
  const listeners=new Set();
  let state=selection('still',60),track=null,share=null,releasing=null;
  const snapshot=()=>state;
  const subscribe=callback=>{listeners.add(callback);return ()=>listeners.delete(callback);};
  function emit(change){
    state={...state,...change};
    for(const callback of listeners)callback();
  }
  function broadcastStatus(task,phase,notice){
    emit({phase,notice,broadcasting:phase!=='idle'});
    task.onStatus?.(phase);
  }
  async function release(task){
    if(!task.stream||task.released)return;
    task.released=true;
    try{
      const result=await task.api('/api/live','POST',{action:'closeRelay',code:task.code,stream:task.stream});
      if(result?.cleared!==true&&track===task.track&&!share)emit({notice:notConfirmed});
      await task.onReleased?.(result);
    }catch{
      if(track===task.track&&!share)emit({notice:notConfirmed});
    }
  }
  function finish(task,notice){
    if(!task||share!==task)return;
    share=null;
    clearTimeout(task.watch);
    clearInterval(task.timer);
    task.publisher?.close();
    // A grant may already exist at the server when the user cancels setup.
    // Drain that request to release its exact stream, never the next one.
    const done=Promise.resolve(task.opening??releasing).then(()=>release(task),()=>{});
    releasing=done;
    void done.finally(()=>{if(releasing===done)releasing=null;});
    broadcastStatus(task,'idle',notice);
  }
  function stopSharing(owner,notice=interrupted){
    if(share?.owner===owner)finish(share,notice);
  }
  function allowed(task){
    const player=task.track?.native?.player;
    return task.track===track&&state.playing&&foreground()&&task.authorised()===true&&
      player?.playing===true&&!player.isBuffering&&player.isLoaded===true;
  }
  function beginAudio(task){
    if(task!==share)return;
    let sentAt=Date.now();
    const pull=scoreFeed(task.track.wave);
    function tick(){
      if(task!==share)return;
      try{
        if(!allowed(task))return finish(task,interrupted);
        const bytes=pull(task.track.native.player.currentTime);
        if(bytes){
          task.publisher.send(bytes);
          sentAt=Date.now();
        }else if(Date.now()-sentAt>800)finish(task,interrupted);
      }catch{finish(task,interrupted);}
    }
    task.timer=setInterval(tick,45);
    tick();
  }
  async function publish({owner,api,room,host,licensed,authorised,onStatus,onDenied,onReleased,relayTarget='production'}){
    if(share||!owner||host!==true||licensed!==true||room?.phoneRelayAvailable!==true||
      room.relayActive||room.ended||room.scheduled||!/^[A-Z0-9]{6}$/.test(room.code)||
      typeof authorised!=='function'||typeof api!=='function'||!track)return false;
    const task={owner,track,api,code:room.code,authorised,onStatus,onReleased};
    if(!allowed(task))return false;
    share=task;
    broadcastStatus(task,'starting','Connecting the music to your gathering…');
    try{
      if(releasing)await releasing;
      if(task!==share)return false;
      if(!allowed(task)){finish(task,interrupted);return false;}
      task.opening=api('/api/live','POST',{action:'openRelay',code:task.code,licensed:true,mode:'phone'})
        .then(result=>{
          const grant=phoneGrant(result,task.code,relayTarget);
          task.stream=grant.stream;
          return grant;
        });
      const grant=await task.opening;
      if(task!==share)return false;
      if(!allowed(task)){finish(task,interrupted);return false;}
      task.watch=setTimeout(()=>finish(task,'The relay didn’t confirm any audio. Try again.'),10000);
      task.publisher=phonePublisher(grant,{Socket,onReady:()=>beginAudio(task),
        onAudio:()=>{
          if(task!==share)return;
          if(!allowed(task)){finish(task,interrupted);return;}
          clearTimeout(task.watch);
          broadcastStatus(task,'live','Your gathering can hear this instrumental.');
        },
        onClose:()=>finish(task,'The connection closed. Start sharing again when you’re ready.')
      });
      return true;
    }catch(error){
      if(task===share){
        finish(task,error?.status===409?'Stop the current room audio before sharing music.':
          'Couldn’t share your music. Check your connection and host access.');
        if([401,403,404,410].includes(error?.status))onDenied?.();
      }
      return false;
    }
  }
  function stop(error=''){
    finish(share,'');
    const old=track;
    track=null;
    if(old){
      clearTimeout(old.timer);
      try{old.listener?.remove();}catch{/* The OS may have released the player. */}
      old.native?.dispose();
    }
    emit({...selection(state.key,state.tempo),error});
  }
  function pause(){
    finish(share,'Sharing ended. Resume the music to listen privately.');
    if(!track)return;
    if(state.loading){stop();return;}
    try{
      track.native.player.pause();
      emit({playing:false});
    }catch{stop(unavailable);}
  }
  function select(key,tempo=state.tempo){
    if(share||!knownArrangement([key,tempo]))return false;
    if(key!==state.key||tempo!==state.tempo){
      stop();
      emit(selection(key,tempo));
    }
    return true;
  }
  function status(task,event){
    if(track!==task)return;
    if(['error','failed'].includes(event.playbackState)||event.mediaServicesDidReset||event.error){stop(unavailable);return;}
    const playing=event.playing===true&&event.isLoaded===true&&!event.isBuffering;
    if(playing)clearTimeout(task.timer);
    if(!playing&&share)finish(share,interrupted);
    const position=Number.isFinite(event.currentTime)?event.currentTime:state.position;
    emit({playing,loading:!playing&&state.loading,position});
  }
  async function play(){
    if(state.playing||state.loading||!foreground())return;
    const task=track??{};
    track=task;
    emit({loading:true,error:'',notice:''});
    try{
      if(!task.native){
        const score=renderScore(state.key,state.tempo);
        let step=score.next();
        while(!step.done){
          await yieldBatch();
          if(track!==task)return;
          if(!foreground()){stop();return;}
          step=score.next();
        }
        task.wave=step.value;
        const native=await load(task.wave);
        if(track!==task){native.dispose();return;}
        task.native=native;
        task.listener=native.player.addListener('playbackStatusUpdate',event=>status(task,event));
        native.player.loop=true;
        native.activate?.();
      }
      if(!foreground()){stop();return;}
      task.timer=setTimeout(()=>{if(track===task&&state.loading)stop(unavailable);},8500);
      task.native.player.play();
    }catch{if(track===task)stop(unavailable);}
  }
  return {snapshot,subscribe,play,pause,stop,select,publish,stopSharing};
}
