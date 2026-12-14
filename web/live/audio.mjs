import { studio } from './studio.mjs';
import { apiCredentials, apiPath } from '../shared/request.mjs';

// One sender, one receive-only connection per listener. The API transports
// bounded connection descriptions and seat leases, never the user's audio.
const guestErrors = {
  audio_offline:'The host hasn’t started audio yet. Try again in a moment.',
  audio_full:'Every audio place is taken. Try again when someone leaves.',
  audio_ended:'This session has ended.',
  audio_expired:'The connection expired. Tap Listen to rejoin.'
};
async function guest(body) {
  const response = await fetch(apiPath('/api/live'), {
    method:'POST', credentials:apiCredentials(), cache:'no-store', redirect:'error',
    headers:{'Content-Type':'application/json'}, signal:AbortSignal.timeout(10000),
    body:JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error('Audio unavailable'), {code:data.code});
  return data;
}

// Only counters go back to the room. No SDP, network identifiers, titles,
// device names, track names, individual check-ins or raw audio in metrics.
export function playbackMonitor(player,code,token,started,peer=()=>null) {
  const metrics={delay:null,stalls:0,stalled:0,heard:0,loss:0,reconnects:0};
  let mode='idle',stamp=Date.now(),closed=false;
  function tick(next=mode){
    const now=Date.now(),ms=Math.max(0,now-stamp);
    if(mode==='playing')metrics.heard+=ms;
    if(mode==='stalled')metrics.stalled+=ms;
    mode=next;stamp=now;
  }
  async function report(){
    if(metrics.delay===null)return;
    tick();
    try{
      const data=await peer()?.getStats?.();
      data?.forEach(stat=>{
        if(stat.type==='inbound-rtp'&&Number.isSafeInteger(stat.packetsLost))
          metrics.loss=Math.max(metrics.loss,stat.packetsLost);
      });
    }catch{}
    const sanitized=Object.fromEntries(Object.entries(metrics).map(([k,v])=>[k,Math.min(10800000,Math.max(0,Math.round(v)))]));
    guest({action:'quality',code,token,metrics:sanitized}).catch(()=>{});
  }
  const events={
    playing(){
      tick('playing');
      if(metrics.delay===null){metrics.delay=Date.now()-started;void report();}
    },
    waiting(){if(mode==='playing'){tick('stalled');metrics.stalls++;}},
    stalled(){if(mode==='playing'){tick('stalled');metrics.stalls++;}},
    pause(){tick('idle');},
    ended(){tick('idle');}
  };
  for(const [name,fn] of Object.entries(events))player.addEventListener(name,fn);
  const timer=setInterval(report,30000);
  return {
    reconnected(){metrics.reconnects++;},
    close(){
      if(closed)return;
      closed=true;clearInterval(timer);
      for(const [name,fn] of Object.entries(events))player.removeEventListener(name,fn);
      tick('idle');void report();
    }
  };
}

async function gather(peer, description) {
  await peer.setLocalDescription(description);
  if (peer.iceGatheringState !== 'complete') {
    await new Promise(resolve=>{
      const done=()=>{
        clearTimeout(timer);
        peer.removeEventListener('icegatheringstatechange',changed);
        resolve();
      };
      const changed=()=>{ if (peer.iceGatheringState==='complete') done(); };
      const timer=setTimeout(done,5500);
      peer.addEventListener('icegatheringstatechange',changed);
      changed();
    });
  }
  if (!peer.localDescription?.sdp.includes('a=candidate:')) throw new Error('No audio route.');
  return peer.localDescription.sdp;
}

function closePeer(peer) {
  peer.onconnectionstatechange=null;
  peer.ontrack=null;
  peer.close();
}

function cleanup(state) {
  clearTimeout(state.timer);clearTimeout(state.expiry);clearInterval(state.levels);
  state.metrics?.close();
  state.mic?.getTracks().forEach(track=>track.stop());
  if(state.onChange)navigator.mediaDevices?.removeEventListener?.('devicechange',state.onChange);
  clearTimeout(state.deadline);
  clearTimeout(state.watchdog);
  for (const peer of state.peers.values()) closePeer(peer);
  state.peers.clear();
  state.source?.getTracks().forEach(track=>track.stop());
  if (state.player) {
    state.player.onended=state.player.onerror=null;
    state.player.pause();
    state.player.srcObject=null;
    state.player.removeAttribute('src');
  }
  if (state.fileURL) URL.revokeObjectURL(state.fileURL);
  if (state.monitor) state.monitor.disconnect();
  state.context?.close().catch(()=>{});
}

function defaultInfo(host) {
  return host?'Broadcast your microphone or a recording you have permission to share.':
    'Use headphones connected to this phone. No microphone needed.';
}

export function worshipAudio({app,api,button}) {
  let state=null, feedback='';
  const current=s=>s===state;
  const desk=studio({app,button,say,active:()=>!!state});
  function levels(s){
    if(!s.context?.createAnalyser||!s.output||s.levels)return;
    const meter=s.context.createAnalyser();
    meter.fftSize=512;
    s.music.connect(meter);
    const buffer=new Uint8Array(meter.fftSize);
    function sample(analyser){
      if(!analyser)return 0;
      analyser.getByteTimeDomainData(buffer);
      let peak=0;
      for(const value of buffer)peak=Math.max(peak,Math.abs(128-value));
      return peak/128;
    }
    s.levels=setInterval(()=>{
      if(!current(s))return;
      const music=sample(meter);
      const voice=s.talking?sample(s.micLevel):0;
      const musicBar=app.querySelector('[data-music-level]'),voiceBar=app.querySelector('[data-voice-level]');
      if(musicBar)musicBar.value=music;
      if(voiceBar)voiceBar.value=voice;
      if(voice>.04)s.duck=Date.now()+350;
      const target=s.talking&&Date.now()<s.duck?0.2:1;
      if(s.level!==target){s.music.gain.setTargetAtTime(target,s.context.currentTime,.07);s.level=target;}
    },90);
  }
  async function microphoneOverSet(){
    const s=state;
    if(!s?.active||!s.file||s.local||s.requestingMic||!s.output)return;
    if(s.mic){
      s.talking=!s.talking;
      s.mic.getAudioTracks()[0].enabled=s.talking;
      paint();hostStatus(s);return;
    }
    s.requestingMic=true;
    try{
      const mic=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true},video:false});
      if(!current(s)){mic.getTracks().forEach(track=>track.stop());return;}
      s.mic=mic;
      const track=mic.getAudioTracks()[0];
      track.enabled=false;
      track.onended=()=>{
        if(!current(s))return;
        s.talking=false;s.mic=null;paint();say('Microphone disconnected. Music is still available.');
      };
      const input=s.context.createMediaStreamSource(mic);
      s.micLevel=s.context.createAnalyser();s.micLevel.fftSize=512;
      input.connect(s.micLevel);
      // Speech is deliberately excluded from local monitoring.
      input.connect(s.output);
      paint();say('Microphone muted. Use headphones before unmuting.');
    }catch{
      s.mic?.getTracks().forEach(track=>track.stop());s.mic=null;
      if(current(s))say('Check microphone permission to speak over the music.');
    }finally{s.requestingMic=false;}
  }
  function setControls(s){
    if(!s?.host||!s.file||!s.active)return '';
    return (s.local?'':'<label>Speech <meter data-voice-level min="0" max="1" value="0"></meter></label>'+
      button('liveOverSet',s.mic?(s.talking?'Mute microphone':'Unmute microphone'):'Add microphone · muted','secondary'))+
      '<label>Music <meter data-music-level min="0" max="1" value="0"></meter></label>'+
      '<p>'+(s.local?'Local output only':s.monitor?'Internet and local output':'Internet only')+'</p>';
  }

  function panel(host) {
    const s=state;
    const active=s?.active;
    const source=s?.file?'Worship set':'Microphone';
    const queue=active && host && s.file ? '<div data-track style="overflow-wrap:anywhere;margin-top:12px"></div>'+
      '<div class="pair">'+(s.index>0?button('livePrevious','Previous track','secondary'):'')+
      (s.index+1<s.files.length?button('liveNext','Next track','secondary'):'')+'</div>':'';
    const controls = !s
      ? host
        ? button('liveMic','Broadcast microphone','primary')+desk.markup()
        : button('liveListen','Listen','primary')
      : '<div class="pair">'+(active && host ? button('liveAudioToggle',s.file
          ?(s.player.paused?'Play recording':'Pause recording')
          :(s.source.getAudioTracks()[0].enabled?'Mute':'Unmute'),'secondary')
        : active && !host && s.needsPlay ? button('liveAudioToggle','Play audio','primary'):'')+
        button('liveAudioStop',active?(host?'Stop broadcast':'Disconnect'):'Cancel','secondary')+'</div>';
    return '<div style="background:var(--mist);color:var(--ink);padding:20px;border-radius:20px;margin:20px 0 0">'+
      '<h2>'+(host?(active?source:'Worship audio'):'Live audio')+'</h2>'+
      '<p role="status" data-audio-status style="margin:6px 0 16px">'+(feedback||defaultInfo(host))+'</p>'+
      controls+queue+setControls(s)+(!host&&active?'<div data-player></div>':'')+
      (!s?'<em>Direct audio may share your network address with the other device.</em>':'')+'</div>';
  }
  function mount() {
    desk.mount();
    const title=app.querySelector('[data-track]');
    if (title && state?.file) title.textContent=(state.index+1)+' of '+state.files.length+' · '+state.file.name;
    const node=app.querySelector('[data-player]');
    if (node && state?.player && !state.host) {
      node.append(state.player);
      if (state.player.srcObject&&!state.needsPlay&&!state.player.paused) playGuest(state);
    }
  }
  function paint() {
    const node=app.querySelector('[data-live-audio]');
    if (!node) return;
    node.innerHTML=panel(node.dataset.liveAudio==='host');
    mount();
  }
  function say(text) {
    feedback=text;
    const node=app.querySelector('[data-audio-status]');
    if (node && node.textContent!==text) node.textContent=text;
  }
  function stop(message='') {
    desk.clearPreview();
    const s=state;
    state=null;
    feedback=message;
    if (s) {
      cleanup(s);
      release(s);
      paint();
    }
  }
  function release(s) {
    if (s.waiting) {
      guest({action:'cancelAudioWait',code:s.code,token:s.token}).catch(()=>{});
    } else if (s.host && s.stream) {
      api('/api/live','POST',{action:'stopAudio',code:s.code,stream:s.stream}).catch(()=>{});
    } else if (s.listener) {
      guest({action:'leaveAudio',code:s.code,stream:s.stream,listener:s.listener,token:s.token}).catch(()=>{});
    }
  }
  function renew(s) {
    clearTimeout(s.watchdog);
    s.watchdog=setTimeout(()=>{
      if (current(s)) stop('The audio connection was lost. Please reconnect.');
    },20000);
  }
  function fail(s, error) {
    if (!current(s)) return;
    const reason=error?.name==='NotAllowedError'?'Microphone access is off. Check your browser permissions.':
      Object.hasOwn(guestErrors,error?.code)?guestErrors[error.code]:
      s.host?'Couldn’t broadcast. Check your audio source, network and host account.':
        'Audio could not connect. Try the host’s Wi-Fi and join again.';
    stop(reason);
  }
  function hostStatus(s) {
    if (!current(s)) return;
    const connected=[...s.peers.values()].filter(p=>p.connectionState==='connected').length;
    const failed=[...s.peers.values()].some(p=>p.connectionState==='failed');
    const label=s.file?(s.player.paused?'Ready to play':'Playing'):(s.source.getAudioTracks()[0].enabled?'On air':'Muted');
    if(s.local)return say(label+' · Local output only.');
    say(label+(s.talking?' · Microphone live':'')+' · '+connected+' of '+s.limit+' listeners connected.'+
      (failed?' A listener could not connect. Ask them to rejoin.':'')+
      (!s.rtc.iceServers.length?' Use the same Wi-Fi.':''));
  }
  async function makeOffer(s,id,peer) {
    const track=s.source.getAudioTracks()[0];
    peer.addTransceiver(track,{direction:'sendonly',streams:[s.source]});
    const sdp=await gather(peer,await peer.createOffer());
    if (current(s)&&s.peers.get(id)===peer) {
      await api('/api/live','POST',{action:'offer',code:s.code,stream:s.stream,listener:id,sdp});
    }
  }
  async function audience(s) {
    if (!current(s)) return;
    try {
      const {listeners}=await api('/api/live','POST',{action:'audience',code:s.code,stream:s.stream});
      if (!current(s)) return;
      if (!Array.isArray(listeners)||listeners.length>s.limit) throw Error('Invalid audience');
      renew(s);
      for (const [id,peer] of s.peers) {
        if (!listeners.some(x=>x.id===id)) {
          closePeer(peer);
          s.peers.delete(id);
        }
      }
      for (const {id,answer} of listeners) {
        let peer=s.peers.get(id);
        if (!peer) {
          peer=new RTCPeerConnection(s.rtc);
          s.peers.set(id,peer);
          peer.onconnectionstatechange=()=>hostStatus(s);
          makeOffer(s,id,peer).catch(()=>{
            if (current(s) && s.peers.get(id)===peer) {
              closePeer(peer);
              say('Couldn’t reach a listener. Ask them to rejoin on the same network.');
            }
          });
        } else if (answer && !peer.remoteDescription && peer.signalingState==='have-local-offer') {
          // A broken answer may disconnect its own peer but must not mute others.
          peer.setRemoteDescription({type:'answer',sdp:answer}).catch(()=>closePeer(peer));
        }
      }
      hostStatus(s);
      s.timer=setTimeout(()=>audience(s),2200);
    } catch (error) {fail(s,error);}
  }
  function trackAt(s,index) {
    if(!current(s) || !s.files[index])return;
    s.index=index;
    s.file=s.files[index];
    if(s.fileURL)URL.revokeObjectURL(s.fileURL);
    s.fileURL=URL.createObjectURL(s.file);
    s.player.src=s.fileURL;
  }
  async function skip(step,auto=false){
    const s=state;
    if(!s?.active || !s.file)return;
    const next=s.index+step;
    if (!s.files[next])return auto?stop('Worship set finished.'):undefined;
    const play=auto||!s.player.paused;
    trackAt(s,next);
    if(play) {
      try {await s.player.play();}
      catch {if(current(s))say('Tap Play recording to continue.');}
    }
    if(current(s)){paint();hostStatus(s);}
  }
  async function startHost(code,{files,monitor,local=false,expires=Infinity}={}) {
    if (state) return;
    desk.clearPreview();
    const file=files?.[0];
    const s=state={host:true,code,peers:new Map(),file,files,local,expires};
    if(expires-Date.now()<2147483647)s.expiry=setTimeout(()=>{if(current(s))stop('Recording permission expired.');},Math.max(0,expires-Date.now()));
    feedback=file?'Preparing recording…':'Checking your microphone…';
    paint();
    try {
      if (!local&&!window.RTCPeerConnection) throw Error('Unsupported browser');
      if (file) {
        s.context=new AudioContext();
        s.player=new Audio();
        trackAt(s,0);
        s.player.onerror=()=>{if(current(s)) stop('This file could not be played. Choose another recording.');};
        s.player.onended=()=>{if(current(s))skip(1,true);};
        const output=s.context.createMediaStreamDestination();
        const source=s.context.createMediaElementSource(s.player);
        s.output=output;
        s.music=s.context.createGain();
        source.connect(s.music);
        s.music.connect(output);
        levels(s);
        if (monitor) {
          s.monitor=s.context.createGain();
          s.music.connect(s.monitor);
          s.monitor.connect(s.context.destination);
        }
        s.source=output.stream;
        await s.context.resume();
      } else {
        s.source=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
        s.source.getAudioTracks()[0].onended=()=>{if(current(s))stop('Your microphone disconnected.');};
      }
      if (!current(s)) return cleanup(s);
      if(monitor){
        s.onChange=()=>{if(current(s)){s.player.pause();paint();say('Output changed. Check your receiver before playing again.');}};
        navigator.mediaDevices?.addEventListener?.('devicechange',s.onChange);
      }
      if(local){s.active=true;hostStatus(s);paint();return;}
      s.stream=crypto.randomUUID();
      const result=await api('/api/live','POST',{action:'broadcast',code,stream:s.stream});
      if (!current(s)) return release(s);
      if (result.stream!==s.stream || ![5,12].includes(result.limit)) throw Error('Invalid stage');
      s.active=true;s.limit=result.limit;s.rtc=result.rtc;
      hostStatus(s);
      paint();
      renew(s);
      audience(s);
    } catch (error) {fail(s,error);}
  }
  async function playGuest(s) {
    if (!current(s)) return;
    try {
      await s.player.play();
      if (current(s) && s.needsPlay) {s.needsPlay=false;paint();}
    } catch {
      if (current(s) && !s.needsPlay) {
        s.needsPlay=true;
        say('Your browser needs a tap to play audio.');
        paint();
      }
    }
  }
  async function listen(s) {
    if (!current(s)) return;
    try {
      const data=await guest({action:'listen',code:s.code,token:s.token,listener:s.listener,stream:s.stream,...(!s.listener?{queue:true}:{})});
      if(data.audioWaiting){
        s.waiting=true;
        if(!current(s))return release(s);
        renew(s);say('Your audio place in the queue · '+Number(data.audioWaiting)+'. Stay here to connect.');
        s.timer=setTimeout(()=>listen(s),4500);return;
      }
      s.waiting=false;s.failures=0;
      s.listener=data.listener;
      s.stream=data.stream;
      if (!current(s)) return release(s);
      renew(s);
      if (!s.active) {
        s.rtc=data.rtc;
        s.active=true;
        s.player=new Audio();
        s.player.controls=true;s.player.setAttribute('aria-label','Live worship audio');
        s.metrics=playbackMonitor(s.player,s.code,s.token,s.started,()=>s.peers.values().next().value);
        s.onChange=()=>{
          if(!current(s))return;
          s.player.pause();s.needsPlay=true;paint();
          say('Output changed. Check your headphones, then tap Play audio.');
        };
        navigator.mediaDevices?.addEventListener?.('devicechange',s.onChange);
        s.player.autoplay=true;
        s.player.style='display:block;width:100%;margin-top:14px';
        s.deadline=setTimeout(()=>{
          if (current(s))stop('Audio timed out. Try the host’s Wi-Fi and join again.');
        },22000);
        say('Connecting to the host…');
        paint();
      }
      if (data.offer&&!s.peers.size) {
        const peer=new RTCPeerConnection(s.rtc);
        s.peers.set(s.listener,peer);
        peer.ontrack=event=>{
          if (!current(s) || event.track.kind!=='audio') return;
          s.player.srcObject=new MediaStream([event.track]);
          playGuest(s);
        };
        peer.onconnectionstatechange=()=>{
          if (!current(s)) return;
          if (peer.connectionState==='connected') {
            if(s.interrupted)s.metrics.reconnected();
            s.interrupted=false;s.connected=true;
            clearTimeout(s.deadline);
            if (!s.needsPlay) say('Connected to worship audio.');
            guest({action:'connected',code:s.code,listener:s.listener,token:s.token,stream:s.stream}).catch(()=>{});
          } else if (peer.connectionState==='failed' || peer.connectionState==='closed') {
            stop('Disconnected. Tap Listen to rejoin.');
          } else if (peer.connectionState==='disconnected') {
            s.interrupted=true;say('Reconnecting…');
          }
        };
        await peer.setRemoteDescription({type:'offer',sdp:data.offer});
        const sdp=await gather(peer,await peer.createAnswer());
        if (!current(s)) return;
        await guest({action:'answer',code:s.code,stream:s.stream,listener:s.listener,token:s.token,sdp});
      }
      if (current(s)) s.timer=setTimeout(()=>listen(s),s.connected?7000:1300);
    } catch (error) {
      if(current(s)&&s.connected&&error?.name==='TypeError'&&s.failures<2){
        s.failures++;s.interrupted=true;say('Reconnecting…');
        s.timer=setTimeout(()=>listen(s),1800*s.failures);
      }else fail(s,error);
    }
  }
  window.addEventListener('pagehide',()=>stop());
  return {
    stop:()=>{desk.reset();stop();}, route:()=>desk.clearPreview(), mount, panel, broadcasting:()=>Boolean(state?.host),
    actions(code,host,guestToken=()=>crypto.randomUUID(),stopRelay=()=>{}) {
      return {
        liveMic:()=>{if (host()) return startHost(code());},
        ...desk.actions,
        liveOverSet:microphoneOverSet,
        liveFile:()=>{
          if(!host()||state)return;
          const set=desk.prepare();
          if(set)return startHost(code(),set);
        },
        livePrevious:()=>skip(-1),
        liveNext:()=>skip(1),
        liveListen:()=>{
          if (state||host()) return;
          if (!window.RTCPeerConnection) return say('Open this link in a browser that supports live audio.');
          stopRelay();
          const s=state={code:code(),started:Date.now(),host:false,token:guestToken(),peers:new Map()};
          feedback='Reserving a place…';
          paint();
          return listen(s);
        },
        liveAudioToggle:async()=>{
          const s=state;
          if (!s?.active) return;
          if (!s.host) return playGuest(s);
          if (s.file) {
            if(s.expires<=Date.now())return stop('Recording permission expired.');
            try {if (s.player.paused) await s.player.play();else s.player.pause();}
            catch {if(current(s))say('Tap Play recording to retry.');return;}
          } else {
            const track=s.source.getAudioTracks()[0];
            track.enabled=!track.enabled;
          }
          if (current(s)) {hostStatus(s);paint();}
        },
        liveAudioStop:()=>stop()
      };
    }
  };
}
