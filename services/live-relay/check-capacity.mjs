// Private loopback only, no remote load generation. Verify simultaneous
// signed clients, overflow and encoder loss using synthetic audio.
import { randomBytes,randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { request, get } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
import { strict as assert } from 'node:assert';
import WebSocket from 'ws';
import { createRelayServer } from './server.mjs';
import { grant,verify } from '../../server/modules/live/relay.mjs';

const phone=process.argv.includes('--phone');
const n=300, code='ABC999', key=randomBytes(32).toString('hex'),stream=randomUUID();
let probes=0;
const relay=createRelayServer({key,environment:'test',capacity:n,phoneEnabled:phone,fetcher:async(_,options)=>{
  const payload=JSON.parse(options.body);
  assert.equal(verify(key,'probe',code,stream,payload.token,Date.now(),'test'),'-');
  probes++;
  return Response.json({active:true,revoked:[]});
}});
relay.listen(0,'127.0.0.1');
await once(relay,'listening');
const mount='http://127.0.0.1:'+relay.address().port+'/v1/'+code+'/'+stream+'.mp3';
const credential=purpose=>'Basic '+Buffer.from('source:'+grant(key,purpose,code,stream,'-',Date.now(),'test')).toString('base64');
const source=phone ? new WebSocket(mount.replace(/^http:/,'ws:').replace(/\.mp3$/,'.pcm'),{
  headers:{Authorization:credential('phone')},
}) : request(mount,{method:'PUT',agent:false,headers:{
  'Content-Type':'audio/mpeg',Authorization:credential('publish')
}});
source.on('error',()=>{});
const frame=Buffer.alloc(320,17);
const pcm=Buffer.alloc(1920);
for(let i=0;i<pcm.length/2;i++) pcm.writeInt16LE(Math.round(6000*Math.sin(2*Math.PI*i/120)),i*2);
let producer;
let inFlight=0;
const clients=new Set(),starts=[],ended=[],received=new Map();
const send=()=>{
  if(!phone){source.write(frame);return;}
  if(source.readyState===WebSocket.OPEN&&inFlight<3){
    inFlight++;
    source.send(pcm);
  }
};
const disconnect=()=>phone?source.terminate():source.destroy();
async function readySource(){
  if(!phone){
    const ready=once(source,'response');
    send();
    const [response]=await ready;
    assert.equal(response.statusCode,200);
    return;
  }
  const [message]=await once(source,'message');
  assert.deepEqual(JSON.parse(message.toString()),{type:'ready'});
  source.on('message',data=>{
    if(JSON.parse(data.toString()).type==='ack')inFlight--;
  });
}
async function waitForAudio(){
  // The admission probe can finish before the encoder has emitted any MP3.
  const url=mount+'?ticket='+grant(key,'listen',code,stream,randomUUID(),Date.now(),'test');
  for(let attempt=0;attempt<40;attempt++){
    if(await new Promise((resolve,reject)=>{
      const req=get(url,{agent:false,signal:AbortSignal.timeout(2000)},res=>{
        resolve(res.statusCode===200);
        res.destroy();
      });
      req.on('error',reject);
    }))return;
    await wait(100);
  }
  throw Error('The phone encoder did not produce a playable relay mount');
}
function listen(overflow=false){
  const start=performance.now();
  return new Promise((resolve,reject)=>{
    const url=mount+'?ticket='+grant(key,'listen',code,stream,randomUUID(),Date.now(),'test');
    const req=get(url,{agent:false,signal:AbortSignal.timeout(18000)},res=>{
      if(overflow){res.resume();resolve(res.statusCode);return;}
      if(res.statusCode!==200){reject(Error('Unexpected status '+res.statusCode));return;}
      let bytes=0;
      ended.push(new Promise(done=>res.once('close',done)));
      res.on('error',()=>{});
      res.on('data',part=>{
        bytes+=part.length;
        if(!received.has(req)){
          starts.push(performance.now()-start);
          resolve();
        }
        received.set(req,bytes);
      });
    });
    clients.add(req);req.on('error',reject);
  });
}
const timeout=setTimeout(()=>{throw Error('Relay check timed out');},20000);
try {
  await readySource();
  producer=setInterval(send,20);
  if(phone)await waitForAudio();else await wait(50);
  await Promise.all(Array.from({length:n},()=>listen()));
  const overflow=await listen(true);
  assert.equal(overflow,503);
  await wait(1000);
  assert.equal(received.size,n);
  assert.ok(Math.min(...received.values())>=3200);
  const lost=performance.now();
  clearInterval(producer);disconnect();
  await Promise.all(ended);
  const shutdownMs=Math.round(performance.now()-lost);
  starts.sort((a,b)=>a-b);
  console.log(JSON.stringify({scope:phone?'loopback phone PCM to FFmpeg MP3 · mock admission probe':'loopback relay only · synthetic frames · mock admission probe',listeners:n,
    delivered:received.size,bytes:[...received.values()].reduce((a,b)=>a+b,0),
    p95FirstByteMs:Math.ceil(starts[Math.ceil(n*.95)-1]),overflow,probes,shutdownMs}));
}finally{
  clearTimeout(timeout);clearInterval(producer);
  for(const client of clients)client.destroy();
  disconnect();relay.close();relay.closeAllConnections();
}
