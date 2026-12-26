import { Buffer } from 'buffer';
import {relayMount} from '../modules/live/index.mjs';

export const sampleRate=48000;
const frameLimit=24000;
const inflightLimit=3;
const queueLimit=48000;
export function phoneGrant(value,code,target='production') {
  const stream=relayMount(value?.url,code,'phone',target);
  if(!stream||value.code!==code||typeof value.password!=='string'||
    !/^-\.\d{10}\.[\w-]{43}$/.test(value.password))throw Error('Invalid microphone grant');
  return {url:value.url,password:value.password,stream};
}

// The Expo Audio stream can fall back to another hardware rate on Android.
// Carry the partial output sample between callbacks to preserve duration.
export function phonePcm() {
  let previousRate=0,used=0,weighted=0;
  return ({data,sampleRate:rate,channels})=>{
    if(!(data instanceof ArrayBuffer)||channels!==1||!Number.isInteger(rate)||rate<8000||rate>96000||
      data.byteLength===0||data.byteLength%2||data.byteLength>rate*2)throw Error('Invalid microphone audio');
    if(previousRate&&previousRate!==rate)throw Error('Microphone format changed');
    previousRate=rate;
    if(rate===sampleRate)return data;
    const input=new DataView(data);
    const output=new DataView(new ArrayBuffer(2*Math.floor((used+data.byteLength/2*sampleRate)/rate)));
    let cursor=0;
    for(let i=0;i<input.byteLength;i+=2){
      const sample=input.getInt16(i,true);
      let left=sampleRate;
      while(left){
        const slice=Math.min(left,rate-used);
        weighted+=sample*slice;used+=slice;left-=slice;
        if(used===rate){output.setInt16(cursor,Math.round(weighted/rate),true);cursor+=2;used=weighted=0;}
      }
    }
    return output.buffer;
  };
}

// RN WebSocket does not expose a working bufferedAmount. Relay ACKs permit a
// small fixed window so neither the JS nor native socket queues grow unchecked.
export function phonePublisher(grant,{Socket=globalThis.WebSocket,onReady,onAudio,onClose,onRenew}) {
  const {url,password}=grant;
  const socket=new Socket(url,[],{headers:{Authorization:'Basic '+Buffer.from('source:'+password).toString('base64')}});
  let closed=false,ready=false,sentAudio=false,onAir=false,queued=0;
  const waiting=[],inflight=[];
  let timeout=setTimeout(closeUnexpected,6500);
  function close(){
    if(closed)return;
    closed=true;clearTimeout(timeout);waiting.length=0;inflight.length=0;
    socket.onmessage=null;socket.onerror=null;socket.onclose=null;
    try{socket.close(1000);}catch{/* The app releases the stage separately. */}
  }
  function closeUnexpected(){
    if(closed)return;
    close();onClose();
  }
  function watch(){
    clearTimeout(timeout);
    if(inflight.length)timeout=setTimeout(closeUnexpected,Math.max(1,inflight[0]+4000-Date.now()));
  }
  function flush(){
    while(ready&&!closed&&waiting.length&&inflight.length<inflightLimit){
      const frame=waiting.shift();queued-=frame.byteLength;
      try{socket.send(frame);sentAudio=true;inflight.push(Date.now());}catch{closeUnexpected();return;}
    }
    watch();
  }
  socket.onmessage=event=>{
    if(closed)return;
    let type;
    try{type=JSON.parse(event.data).type;}catch{closeUnexpected();return;}
    if(type==='ready'&&!ready){ready=true;clearTimeout(timeout);onReady();return;}
    if(type==='renew'&&ready&&onAir&&typeof onRenew==='function'){close();onRenew();return;}
    if(type==='onAir'&&ready&&sentAudio){if(!onAir){onAir=true;onAudio();}return;}
    if(type!=='ack'||!ready||!inflight.length){closeUnexpected();return;}
    inflight.shift();
    flush();
  };
  socket.onerror=closeUnexpected;socket.onclose=closeUnexpected;
  return {close,send(data){
    if(closed||!ready)return;
    if(queued+data.byteLength>queueLimit){closeUnexpected();return;}
    for(let i=0;i<data.byteLength;i+=frameLimit){
      const frame=data.slice(i,i+frameLimit);
      waiting.push(frame);queued+=frame.byteLength;
    }
    flush();
  }};
}
