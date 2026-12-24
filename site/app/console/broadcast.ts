import {newKey,type Command} from './session';

export type Source = 'test'|'voice'|'set';
export type State = {
  source?: Source;ready?:boolean;muted?:boolean;hasMic?:boolean;index?:number;
  playing?:boolean;connected?:number;limit?:number;local?:boolean;wifi?:boolean;
  status?:string;
};
export type Selection = {file:File;allowed:boolean;until:string};

export function permissionExpires(set:Selection[],local:boolean,now=Date.now()) {
  if(set.length<1||set.length>20||set.some(({file})=>!file.type.startsWith('audio/')||file.size<=0||file.size>200*1024*1024))return 0;
  if(local)return Infinity;
  const end=Math.min(...set.map(row=>!row.allowed?0:row.until?Date.parse(row.until):Infinity));
  return end>now?end:0;
}

type Signal={stream:string;rtc:RTCConfiguration;limit:number};
type Audience={listeners:{id:string;answer?:string}[]};

// One WebRTC sender per listener, using the host protocol in web/live/audio.mjs.
async function offer(peer:RTCPeerConnection,source:MediaStream) {
  peer.addTransceiver(source.getAudioTracks()[0],{direction:'sendonly',streams:[source]});
  await peer.setLocalDescription(await peer.createOffer());
  if(peer.iceGatheringState!=='complete')await new Promise<void>(resolve=>{
    function done(){clearTimeout(timeout);peer.removeEventListener('icegatheringstatechange',changed);resolve()}
    function changed(){if(peer.iceGatheringState==='complete')done()}
    const timeout=setTimeout(done,5500);
    peer.addEventListener('icegatheringstatechange',changed);changed();
  });
  const sdp=peer.localDescription?.sdp;
  if(!sdp?.includes('a=candidate:'))throw Error();
  return sdp;
}

export class Broadcaster {
  private peers=new Map<string,RTCPeerConnection>();
  private state:State={};
  private closed=false;
  private stream?:string;
  private signal?:Signal;
  private pendingMic=false;
  private source?:MediaStream;
  private mic?:MediaStream;
  private context?:AudioContext;
  private output?:MediaStreamAudioDestinationNode;
  private voice?:AnalyserNode;
  private music?:AnalyserNode;
  private gain?:GainNode;
  private duckUntil=0;
  private low=false;
  private player?:HTMLAudioElement;
  private url?:string;
  private set:Selection[]=[];
  private poll?:number;
  private deadline?:number;
  private expiry?:number;
  private meter?:number;
  constructor(private send:Command, private publish:(s:State)=>void,private levels:(speech:number,music:number)=>void){}
  private update(next:State){
    if(this.closed)return;
    this.state={...this.state,...next};
    this.publish(this.state);
  }
  private sample=()=>{
    const volume=(node?:AnalyserNode)=>{
      if(!node)return 0;
      const bytes=new Uint8Array(node.fftSize);
      node.getByteTimeDomainData(bytes);
      let peak=0;
      for(const sample of bytes)peak=Math.max(peak,Math.abs(128-sample));
      return peak/128;
    };
    const voice=this.state.muted?0:volume(this.voice);
    if(voice>.04)this.duckUntil=Date.now()+350;
    if(this.gain&&this.context&&this.low!==(this.duckUntil>Date.now())){
      this.low=!this.low;
      this.gain.gain.setTargetAtTime(this.low ? 0.2 : 1,this.context.currentTime,.07);
    }
    this.levels(voice,volume(this.music));
  }
  async start(source:Source,set:Selection[]=[],local=false,monitor=false){
    if(this.closed||this.state.source)return;
    this.update({source,local});
    this.deadline=window.setTimeout(()=>this.stop('The connection timed out. Please try again.'),20000);
    try{
      const ctx=this.context=new AudioContext();
      await ctx.resume();
      if(this.closed)return;
      if(source==='set'){
        const end=permissionExpires(set,local);
        if(!end)return this.stop('Confirm permission for each recording before broadcasting.');
        if(end-Date.now()<2147483647)this.expiry=window.setTimeout(()=>this.stop('Permission to share this set has expired.'),Math.max(end-Date.now(),0));
        this.set=set;
        this.output=ctx.createMediaStreamDestination();
        this.source=this.output.stream;
        this.player=new Audio();
        this.player.onended=()=>this.select((this.state.index??0)+1,true);
        this.player.onerror=()=>this.stop('This recording couldn’t be opened. Try another file.');
        this.player.onpause=()=>this.update({playing:false});
        this.player.onplaying=()=>this.update({playing:true,status:undefined});
        this.gain=ctx.createGain();
        ctx.createMediaElementSource(this.player).connect(this.gain);
        this.gain.connect(this.output);
        this.music=ctx.createAnalyser();
        this.gain.connect(this.music);
        if(monitor||local){
          this.gain.connect(ctx.destination);
          navigator.mediaDevices?.addEventListener('devicechange',this.deviceChanged);
        }
        this.select(0,false);
      }else{
        await this.addMic(source==='test');
        if(this.closed)return;
        this.source=this.mic;
      }
      this.meter=window.setInterval(this.sample,95);
      if(source==='test'||local){
        clearTimeout(this.deadline);
        if(source==='test')this.expiry=window.setTimeout(()=>this.stop('Microphone check finished.'),10000);
        return this.update({ready:true});
      }
      this.stream=newKey();
      const result=await this.send<Signal>('broadcast',{stream:this.stream});
      if(this.closed)return this.release();
      if(result.stream!==this.stream||![5,12].includes(result.limit)||!result.rtc)throw Error();
      this.signal=result;
      this.update({ready:true,limit:result.limit,wifi:!result.rtc.iceServers?.length});
      void this.audience();
    }catch(err){
      this.stop((err as Error).name==='NotAllowedError'?'Allow microphone access in your browser to continue.':
        'Audio could not start. Check your source and make sure another device is not broadcasting.');
    }
  }
  private deviceChanged=()=>{
    this.player?.pause();
    this.update({status:'Audio output changed. Check the selected device before resuming.'});
  };
  private async addMic(enabled=false){
    const mic=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true},video:false});
    if(this.closed||!this.context){mic.getTracks().forEach(t=>t.stop());return}
    this.mic=mic;
    const track=mic.getAudioTracks()[0];
    track.enabled=enabled;
    track.onended=()=>{
      if(!this.output)return this.stop('Your microphone disconnected.');
      this.mic=undefined;
      this.update({hasMic:false,muted:true,status:'Your microphone disconnected. Music can continue.'});
    };
    const input=this.context.createMediaStreamSource(mic);
    this.voice=this.context.createAnalyser();
    input.connect(this.voice);
    if(this.output)input.connect(this.output);
    this.update({hasMic:true,muted:!enabled});
  }
  async toggleMic(){
    if(this.closed||this.pendingMic||!this.state.ready||this.state.local||this.state.source==='test')return;
    if(this.mic){
      this.mic.getAudioTracks()[0].enabled=!!this.state.muted;
      this.update({muted:!this.state.muted,status:undefined});
    }else{
      this.pendingMic=true;
      try{await this.addMic()}
      catch{this.update({status:'Check microphone access in your browser.'})}
      finally{this.pendingMic=false}
    }
  }
  async toggle(){
    if(!this.player||!this.state.ready||this.closed)return;
    if(!this.player.paused)return this.player.pause();
    try{await this.player.play()}catch{this.update({status:'Press play to resume.'})}
  }
  select(index:number,play=!!this.state.playing){
    if(!this.player||this.closed)return;
    if(!this.set[index])return this.stop('Set finished.');
    if(this.url)URL.revokeObjectURL(this.url);
    this.url=URL.createObjectURL(this.set[index].file);
    this.player.src=this.url;
    this.update({index,playing:false});
    if(play)void this.toggle();
  }
  private connections=()=>{
    this.update({connected:[...this.peers.values()].filter(p=>p.connectionState==='connected').length});
  };
  private async audience(){
    if(this.closed||!this.signal||!this.source)return;
    try{
      const {listeners}=await this.send<Audience>('audience',{stream:this.stream});
      if(this.closed)return;
      if(!Array.isArray(listeners)||listeners.length>this.signal.limit)throw Error();
      clearTimeout(this.deadline);
      this.deadline=window.setTimeout(()=>this.stop('The connection was lost. Start audio again.'),20000);
      for(const [id,peer] of this.peers){
        if(!listeners.some(l=>l.id===id)){peer.close();this.peers.delete(id)}
      }
      for(const {id,answer} of listeners){
        const existing=this.peers.get(id);
        if(!existing){
          const peer=new RTCPeerConnection(this.signal.rtc);
          this.peers.set(id,peer);
          peer.onconnectionstatechange=this.connections;
          offer(peer,this.source).then(sdp=>{
            if(!this.closed&&this.peers.get(id)===peer)return this.send('offer',{stream:this.stream,listener:id,sdp});
          }).catch(()=>{
            if(this.peers.get(id)===peer){peer.close();this.update({status:'A listener could not connect. Ask them to rejoin.'})}
          });
        }else if(answer&&!existing.remoteDescription&&existing.signalingState==='have-local-offer'){
          existing.setRemoteDescription({type:'answer',sdp:answer}).catch(()=>existing.close());
        }
      }
      this.connections();
      this.poll=window.setTimeout(()=>void this.audience(),2200);
    }catch{this.stop('Broadcast stopped. Check your gathering and connection.')}
  }
  private release(){
    if(this.stream)void this.send('stopAudio',{stream:this.stream}).catch(()=>{});
  }
  stop(status?:string){
    if(this.closed)return;
    this.closed=true;
    clearTimeout(this.deadline);clearTimeout(this.expiry);clearTimeout(this.poll);clearInterval(this.meter);
    navigator.mediaDevices?.removeEventListener('devicechange',this.deviceChanged);
    this.mic?.getTracks().forEach(t=>t.stop());
    this.source?.getTracks().forEach(t=>t.stop());
    this.peers.forEach(peer=>peer.close());this.peers.clear();
    if(this.player){
      this.player.onerror=this.player.onended=this.player.onpause=this.player.onplaying=null;
      this.player.pause();this.player.removeAttribute('src');
    }
    if(this.url)URL.revokeObjectURL(this.url);
    this.context?.close().catch(()=>{});
    this.release();
    this.publish({status});this.levels(0,0);
  }
}
