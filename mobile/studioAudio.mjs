import {phonePcm,sampleRate} from './phonePcm.mjs';

export const maxRecordingBytes=200*1024*1024;
export const maxSetTracks=20;
// A saved list contains metadata only. Reopening always requires freshly
// selected matching originals and resets every time-limited rights attestation.
export function validateRecording(asset){
  if(!asset||typeof asset.name!=='string'||!asset.name.trim()||asset.name.length>240||
     typeof asset.uri!=='string'||!asset.uri.startsWith('file://')||
     !Number.isSafeInteger(asset.size)||asset.size<1||asset.size>maxRecordingBytes||
     !(typeof asset.mimeType==='string'&&asset.mimeType.startsWith('audio/')||
       /\.(mp3|m4a|wav|aac|flac|ogg|opus|aiff|wma|caf|mp4)$/i.test(asset.name)))throw Error('Invalid recording');
  return {name:asset.name,uri:asset.uri,size:asset.size,allowed:false,until:''};
}
export function moveRecording(rows,index,step){
  if(!Number.isInteger(index)||!rows[index]||![0,-1,1].includes(step))return rows;
  const next=[...rows];
  if(!step)next.splice(index,1);
  else if(next[index+step])[next[index],next[index+step]]=[next[index+step],next[index]];
  return next;
}
export function saveSet(rows){
  if(!Array.isArray(rows)||!rows.length||rows.length>maxSetTracks)throw Error('Invalid list');
  return JSON.stringify(rows.map(({name,size})=>({name,size})));
}
export function reopenSet(json,rows){
  if(typeof json!=='string'||json.length>32000)throw Error('Invalid list');
  const order=JSON.parse(json);
  if(!Array.isArray(order)||!order.length||order.length>maxSetTracks)throw Error('Invalid list');
  const available=[...rows];
  return order.map(item=>{
    if(!item||Object.keys(item).some(key=>!['name','size','time'].includes(key)))throw Error('Invalid list');
    const index=available.findIndex(row=>row.name===item.name&&row.size===item.size);
    if(index<0)throw Error('Missing originals');
    const [row]=available.splice(index,1);
    return {...row,allowed:false,until:''};
  });
}
export function rightsExpiry(value){
  if(value==='')return Infinity;
  if(!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(value))return NaN;
  const check=new Date(value.replace(' ','T'));
  // Reject overflow dates and daylight-saving gaps.
  const actual=[check.getFullYear(),String(check.getMonth()+1).padStart(2,'0'),String(check.getDate()).padStart(2,'0')].join('-')+' '+String(check.getHours()).padStart(2,'0')+':'+String(check.getMinutes()).padStart(2,'0');
  return actual===value?+check:NaN;
}
export const rightsValid=(row,now=Date.now())=>row?.allowed===true&&rightsExpiry(row.until)>now;
export function level(data){
  if(!(data instanceof ArrayBuffer)||data.byteLength%2||!data.byteLength)return 0;
  const samples=new DataView(data);
  let power=0;
  for(let offset=0;offset<data.byteLength;offset+=2){const x=samples.getInt16(offset,true)/32768;power+=x*x;}
  return Math.min(1,Math.sqrt(power/(data.byteLength/2)));
}
const frameSamples=sampleRate/10;
export const studioFrameBytes=frameSamples*2;
const gain=value=>Number.isFinite(value)?Math.min(1,Math.max(0,value)):0;

// Deterministic 10Hz mixer. Microphone permission and network lifecycle are
// owned by the caller: a muted microphone NEVER enters the outgoing mix.
export function mixStudioFrame({voice,music,muted,voiceGain=1,musicGain=1,duck=true,previousDuck=1}){
  const v=voice?new DataView(voice):null,m=music?new DataView(music):null;
  const vLevel=muted?0:level(voice),mLevel=level(music);
  const target=duck&&vLevel*gain(voiceGain)>.035?.24:1;
  const duckGain=previousDuck+(target-previousDuck)*(target<previousDuck?.75:.18);
  const out=new DataView(new ArrayBuffer(studioFrameBytes));
  for(let index=0;index<studioFrameBytes;index+=2){
    const fromVoice=!muted&&v&&index<v.byteLength?v.getInt16(index,true)*gain(voiceGain):0;
    const fromMusic=m&&index<m.byteLength?m.getInt16(index,true)*gain(musicGain)*duckGain:0;
    out.setInt16(index,Math.min(32767,Math.max(-32768,Math.round(fromVoice+fromMusic))),true);
  }
  return {data:out.buffer,voiceLevel:vLevel,musicLevel:mLevel,duckGain};
}

// Native files are streamed in small ranges at the decoded rate and then
// resampled. The output is a 100ms relay frame, no large JS file allocation.
export function createPcmReader({sampleRate:rate,byteLength,read,close}){
  if(!Number.isSafeInteger(rate)||rate<8000||rate>96000||!Number.isSafeInteger(byteLength)||byteLength<2||byteLength>maxRecordingBytes||byteLength%2)throw Error('Invalid decoded recording');
  let cursor=0,carry=new Uint8Array(0),convert=phonePcm(),done=false;
  const next=()=>{
    if(done)return null;
    while(carry.length<studioFrameBytes&&cursor<byteLength){
      const count=Math.min(2*Math.floor(rate/10),byteLength-cursor),chunk=read(count);
      if(!(chunk instanceof Uint8Array)||chunk.length!==count)throw Error('Recording became unreadable');
      cursor+=count;
      const data=convert({data:chunk.buffer.slice(chunk.byteOffset,chunk.byteOffset+chunk.byteLength),sampleRate:rate,channels:1});
      const joined=new Uint8Array(carry.length+data.byteLength);joined.set(carry);joined.set(new Uint8Array(data),carry.length);carry=joined;
    }
    if(!carry.length){done=true;return null;}
    const frame=new Uint8Array(studioFrameBytes),used=Math.min(carry.length,studioFrameBytes);
    frame.set(carry.subarray(0,used));carry=carry.slice(used);
    return frame.buffer;
  };
  return {next,close(){done=true;carry=new Uint8Array(0);close();}};
}

// Fixed-size microphone backlog (~.3 seconds), overflow drops stale audio
// rather than building up latency. Muting discards every buffered sample.
export function createVoiceQueue(){
  let bytes=new Uint8Array(0);
  return {
    append(data){
      if(!(data instanceof ArrayBuffer)||!data.byteLength||data.byteLength%2)return;
      const next=new Uint8Array(bytes.length+data.byteLength);next.set(bytes);next.set(new Uint8Array(data),bytes.length);
      bytes=next.slice(Math.max(0,next.length-studioFrameBytes*3));
    },
    take(){
      const frame=new Uint8Array(studioFrameBytes),n=Math.min(bytes.length,frame.length);
      frame.set(bytes.subarray(0,n));bytes=bytes.slice(n);
      return frame.buffer;
    },
    clear(){bytes=new Uint8Array(0);}
  };
}
