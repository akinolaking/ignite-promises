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
  clearTimeout(state.timer);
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
  function panel(host) {
    const s=state;
    const active=s?.active;
    const source=s?.file?'Worship set':'Microphone';
    const queue=active && host && s.file ? '<div data-track style="overflow-wrap:anywhere;margin-top:12px"></div>'+
      '<div class="pair">'+(s.index>0?button('livePrevious','Previous track','secondary'):'')+
      (s.index+1<s.files.length?button('liveNext','Next track','secondary'):'')+'</div>':'';
    const controls = !s
      ? host
        ? button('liveMic','Broadcast microphone','primary')+
          '<details style="margin-top:14px"><summary style="cursor:pointer;min-height:44px">Play a worship set</summary>'+
          '<label>Choose up to 20 recordings<input data-recording type="file" accept="audio/*" multiple></label>'+
          '<label style="display:block;margin:16px 0"><input data-rights type="checkbox"> I have permission to broadcast this audio.</label>'+
          '<label style="display:block;margin:16px 0"><input data-monitor type="checkbox"> Also play on this device or paired speaker</label>'+
          button('liveFile','Prepare worship set','secondary')+'</details>'
        : button('liveListen','Listen','primary')
      : '<div class="pair">'+(active && host ? button('liveAudioToggle',s.file
          ?(s.player.paused?'Play recording':'Pause recording')
          :(s.source.getAudioTracks()[0].enabled?'Mute':'Unmute'),'secondary')
        : active && !host && s.needsPlay ? button('liveAudioToggle','Play audio','primary'):'')+
        button('liveAudioStop',active?(host?'Stop broadcast':'Disconnect'):'Cancel','secondary')+'</div>';
    return '<div style="background:var(--mist);color:var(--ink);padding:20px;border-radius:20px;margin:20px 0 0">'+
      '<h2>'+(host?(active?source:'Worship audio'):'Live audio')+'</h2>'+
      '<p role="status" data-audio-status style="margin:6px 0 16px">'+(feedback||defaultInfo(host))+'</p>'+
      controls+queue+(!host&&active?'<div data-player></div>':'')+
      (!s?'<em>Direct audio may share your network address with the other device.</em>':'')+'</div>';
  }
  function mount() {
    const title=app.querySelector('[data-track]');
    if (title && state?.file) title.textContent=(state.index+1)+' of '+state.files.length+' · '+state.file.name;
    const node=app.querySelector('[data-player]');
    if (node && state?.player && !state.host) {
      node.append(state.player);
      if (state.player.srcObject) playGuest(state);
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
    if (s.host && s.stream) {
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
    say(label+' · '+connected+' of '+s.limit+' listeners connected.'+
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
  async function startHost(code,files,monitor) {
    if (state) return;
    const file=files?.[0];
    const s=state={host:true,code,peers:new Map(),file,files};
    feedback=file?'Preparing recording…':'Checking your microphone…';
    paint();
    try {
      if (!window.RTCPeerConnection) throw Error('Unsupported browser');
      if (file) {
        s.context=new AudioContext();
        s.player=new Audio();
        trackAt(s,0);
        s.player.onerror=()=>{if(current(s)) stop('This file could not be played. Choose another recording.');};
        s.player.onended=()=>{if(current(s))skip(1,true);};
        const output=s.context.createMediaStreamDestination();
        const source=s.context.createMediaElementSource(s.player);
        source.connect(output);
        if (monitor) {
          s.monitor=s.context.createGain();
          source.connect(s.monitor);
          s.monitor.connect(s.context.destination);
        }
        s.source=output.stream;
        await s.context.resume();
      } else {
        s.source=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
        s.source.getAudioTracks()[0].onended=()=>{if(current(s))stop('Your microphone disconnected.');};
      }
      if (!current(s)) return cleanup(s);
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
      const data=await guest({action:'listen',code:s.code,token:s.token,listener:s.listener,stream:s.stream});
      s.listener=data.listener;
      s.stream=data.stream;
      if (!current(s)) return release(s);
      renew(s);
      if (!s.active) {
        s.rtc=data.rtc;
        s.active=true;
        s.player=new Audio();
        s.player.controls=true;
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
            s.connected=true;
            clearTimeout(s.deadline);
            if (!s.needsPlay) say('Connected to worship audio.');
            guest({action:'connected',code:s.code,listener:s.listener,token:s.token,stream:s.stream}).catch(()=>{});
          } else if (peer.connectionState==='failed' || peer.connectionState==='closed') {
            stop('Disconnected. Tap Listen to rejoin.');
          } else if (peer.connectionState==='disconnected') {
            say('Reconnecting…');
          }
        };
        await peer.setRemoteDescription({type:'offer',sdp:data.offer});
        const sdp=await gather(peer,await peer.createAnswer());
        if (!current(s)) return;
        await guest({action:'answer',code:s.code,stream:s.stream,listener:s.listener,token:s.token,sdp});
      }
      if (current(s)) s.timer=setTimeout(()=>listen(s),s.connected?7000:1300);
    } catch (error) {fail(s,error);}
  }
  window.addEventListener('pagehide',()=>stop());
  return {
    stop, mount, panel, broadcasting:()=>Boolean(state?.host),
    actions(code,host,guestToken=()=>crypto.randomUUID()) {
      return {
        liveMic:()=>{if (host()) return startHost(code());},
        liveFile:()=>{
          if (!host()) return;
          const files=Array.from(app.querySelector('[data-recording]')?.files || []);
          if (!files.length || files.length>20 || files.some(file=>!file.type.startsWith('audio/') || !file.size || file.size>200*1024*1024)) {
            return say('Select 1–20 audio files up to 200 MB each.');
          }
          if (!app.querySelector('[data-rights]').checked) return say('Confirm you have permission before sharing.');
          return startHost(code(),files,app.querySelector('[data-monitor]').checked);
        },
        livePrevious:()=>skip(-1),
        liveNext:()=>skip(1),
        liveListen:()=>{
          if (state||host()) return;
          if (!window.RTCPeerConnection) return say('Open this link in a browser that supports live audio.');
          const s=state={code:code(),host:false,token:guestToken(),peers:new Map()};
          feedback='Reserving a place…';
          paint();
          return listen(s);
        },
        liveAudioToggle:async()=>{
          const s=state;
          if (!s?.active) return;
          if (!s.host) return playGuest(s);
          if (s.file) {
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
