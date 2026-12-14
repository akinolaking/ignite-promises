// Private loopback only, no remote load generation. Verify simultaneous
// signed clients, overflow and encoder loss using synthetic byte frames.
import { randomBytes,randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { request, get } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
import { strict as assert } from 'node:assert';
import { createRelayServer } from './server.mjs';
import { grant,verify } from '../../server/modules/live/relay.mjs';

const n=300, code='ABC999', key=randomBytes(32).toString('hex'),stream=randomUUID();
let probes=0;
const relay=createRelayServer({key,environment:'test',capacity:n,fetcher:async(_,options)=>{
  const payload=JSON.parse(options.body);
  assert.equal(verify(key,'probe',code,stream,payload.token),'-');
  probes++;
  return Response.json({active:true,revoked:[]});
}});
relay.listen(0,'127.0.0.1');
await once(relay,'listening');
const mount='http://127.0.0.1:'+relay.address().port+'/v1/'+code+'/'+stream+'.mp3';
const source=request(mount,{method:'PUT',agent:false,headers:{
  'Content-Type':'audio/mpeg','Authorization':'Basic '+Buffer.from('source:'+grant(key,'publish',code,stream)).toString('base64')
}});
source.on('error',()=>{});
const frame=Buffer.alloc(320,17);
let producer;
const clients=new Set(),starts=[],ended=[],received=new Map();
const send=()=>source.write(frame);
function listen(overflow=false){
  const start=performance.now();
  return new Promise((resolve,reject)=>{
    const url=mount+'?ticket='+grant(key,'listen',code,stream,randomUUID());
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
  const ready=once(source,'response');
  send();
  const [response]=await ready;
  assert.equal(response.statusCode,200);
  producer=setInterval(send,20);
  await wait(50);
  await Promise.all(Array.from({length:n},()=>listen()));
  const overflow=await listen(true);
  assert.equal(overflow,503);
  await wait(1000);
  assert.equal(received.size,n);
  assert.ok(Math.min(...received.values())>=3200);
  const lost=performance.now();
  clearInterval(producer);source.destroy();
  await Promise.all(ended);
  const shutdownMs=Math.round(performance.now()-lost);
  starts.sort((a,b)=>a-b);
  console.log(JSON.stringify({scope:'loopback relay only · synthetic frames · mock admission probe',listeners:n,
    delivered:received.size,bytes:[...received.values()].reduce((a,b)=>a+b,0),
    p95FirstByteMs:Math.ceil(starts[Math.ceil(n*.95)-1]),overflow,probes,shutdownMs}));
}finally{
  clearTimeout(timeout);clearInterval(producer);
  for(const client of clients)client.destroy();
  source.destroy();relay.close();relay.closeAllConnections();
}
