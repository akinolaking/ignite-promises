import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { grant, verify } from '../../server/modules/live/relay.mjs';

const endpoints={
  production:'https://api.mypromises.xyz/v1/live',
  test:'https://ignite-promises-testing.vercel.app/v1/live'
};
const mount=/^\/v1\/([A-Z0-9]{6})\/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\.mp3$/;
const phoneMount=/^\/v1\/([A-Z0-9]{6})\/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\.pcm$/;
const reject=(res,status)=>{res.writeHead(status,{'Connection':'close'});res.end();};

const phoneFrameSize=48000;
const phoneByteRate=96000;
const phoneQueueLimit=phoneFrameSize*2;

function phoneEncoder(){
  return spawn('ffmpeg',[
    '-hide_banner','-loglevel','error','-nostdin','-protocol_whitelist','pipe',
    '-threads','1','-probesize','32','-analyzeduration','0','-f','s16le','-ar','48000','-ac','1','-i','pipe:0',
    '-threads','1','-filter_threads','1','-c:a','libmp3lame','-b:a','64k',
    '-write_xing','0','-id3v2_version','0','-flush_packets','1','-f','mp3','pipe:1'
  ],{stdio:['pipe','pipe','ignore'],env:{PATH:process.env.PATH||'/usr/bin:/bin'}});
}

function keyAuthorises(req,key,purpose,code,stream,environment){
  const auth=req.headers.authorization;
  if(!auth?.startsWith('Basic ')||auth.length>200)return 401;
  const raw=Buffer.from(auth.slice(6),'base64').toString();
  return raw.startsWith('source:')&&verify(key,purpose,code,stream,raw.slice(7),Date.now(),environment)?200:403;
}

// Both sources feed the same bounded MP3 fan-out. Captured PCM passes only
// to the encoder process through a pipe and is never stored.
export function createRelayServer({key,environment,capacity=300,fetcher=fetch,
    phoneEnabled=false,phoneCapacity=2,encodePhone=phoneEncoder}) {
  if (!/^[a-f0-9]{64}$/i.test(key||'') || !Object.hasOwn(endpoints,environment) ||
      !Number.isSafeInteger(capacity) || capacity<1 ||
      !Number.isSafeInteger(phoneCapacity) || phoneCapacity<1 || phoneCapacity>16) throw Error('Invalid relay configuration');
  const stages=new Map();
  const phones=new Set();
  const phoneSockets=phoneEnabled?new WebSocketServer({
    noServer:true,clientTracking:false,maxPayload:phoneFrameSize,perMessageDeflate:false
  }):null;
  let total=0;
  const access=async stage=>{
    const {code,stream}=stage;
    const response=await fetcher(endpoints[environment],{
      method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(4000),
      headers:{'content-type':'application/json'},
      body:JSON.stringify({action:'relayProbe',code,stream,token:grant(key,'probe',code,stream,'-',Date.now(),environment)})
    });
    if(!response.ok)throw Error('Inactive');
    const {active,revoked}=await response.json();
    if(active!==true || !Array.isArray(revoked))throw Error('Invalid status');
    stage.revoked=new Set(revoked);
    for(const id of stage.revoked)stage.listeners.get(id)?.destroy();
    stage.lastCheck=Date.now();
  };
  function stop(stage) {
    if(stages.get(stage.stream)!==stage)return;
    stages.delete(stage.stream);
    clearInterval(stage.timer);
    stage.closeSource();
    for(const client of stage.listeners.values())client.destroy();
  }
  function monitor(stage){
    stage.timer=setInterval(()=>{
      const now=Date.now();
      if(now-stage.lastAudio>14000 || now-stage.lastCheck>12000 ||
          stage.phone&&now-stage.started>10800000)return stop(stage);
      access(stage).catch(()=>stop(stage));
    },5000);
  }
  function sendAudio(stage,data){
    stage.available=true;
    for(const client of stage.listeners.values()){
      if(!client.destroyed && !client.write(data) && client.writableLength>128*1024)client.destroy();
    }
  }
  async function publish(req,res,code,stream) {
    const auth=keyAuthorises(req,key,'publish',code,stream,environment);
    if(auth!==200)return reject(res,auth);
    if(stages.has(stream))return reject(res,409);
    if(req.headers['content-type']!=='audio/mpeg' || req.headers['content-encoding'])return reject(res,415);
    const stage={code,stream,closeSource:()=>req.destroy(),listeners:new Map(),available:false,lastAudio:Date.now()};
    stages.set(stream,stage);
    req.on('error',()=>stop(stage));
    req.on('close',()=>stop(stage));
    try {await access(stage);}
    catch {
      if(stages.get(stream)===stage)stages.delete(stream);
      return reject(res,403);
    }
    if(stages.get(stream)!==stage)return;
    if(req.headers.expect==='100-continue')res.writeContinue();
    res.writeHead(200,{'content-type':'text/plain'});
    res.flushHeaders();
    monitor(stage);
    let allowance=160*1024;
    req.on('data',data=>{
      const now=Date.now();
      allowance=Math.min(160*1024,allowance+64*(now-stage.lastAudio))-data.length;
      if(allowance<0)return stop(stage);
      stage.lastAudio=now;
      sendAudio(stage,data);
    });
    req.on('end',()=>{res.end();stop(stage);});
  }
  async function publishPhone(ws,code,stream){
    const started=Date.now();
    let encoder,ready=false,allowance=phoneQueueLimit;
    const stage={code,stream,phone:true,started,lastAudio:started,listeners:new Map(),available:false,
      closeSource:()=>{
        ws.terminate();
        if(encoder){
          encoder.stdin.destroy();
          encoder.kill('SIGKILL');
        }else phones.delete(stage);
      }};
    stages.set(stream,stage);
    phones.add(stage);
    ws.on('error',()=>stop(stage));
    ws.on('close',()=>stop(stage));
    ws.on('message',(data,binary)=>{
      if(!ready||!binary||!Buffer.isBuffer(data)||!data.length||data.length%2||
          ws.bufferedAmount>8192)return stop(stage);
      const now=Date.now();
      allowance=Math.min(phoneQueueLimit,allowance+phoneByteRate*(now-stage.lastAudio)/1000)-data.length;
      if(allowance<0||encoder.stdin.destroyed||encoder.stdin.writableLength+data.length>phoneQueueLimit)return stop(stage);
      stage.lastAudio=now;
      encoder.stdin.write(data);
      ws.send('{"type":"ack"}');
    });
    try {
      await access(stage);
      if(stages.get(stream)!==stage)return;
      encoder=encodePhone();
      encoder.on('error',()=>stop(stage));
      encoder.on('close',()=>{phones.delete(stage);stop(stage);});
      encoder.stdin.on('error',()=>stop(stage));
      encoder.stdout.on('error',()=>stop(stage));
      encoder.stdout.on('data',data=>{
        if(stages.get(stream)!==stage||!data.length)return;
        if(!stage.available)ws.send('{"type":"onAir"}');
        sendAudio(stage,data);
      });
      encoder.on('spawn',()=>{
        if(stages.get(stream)!==stage)return;
        ready=true;
        ws.send('{"type":"ready"}');
        monitor(stage);
      });
    } catch {stop(stage);}
  }
  function handle(req,res) {
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'none'");
    if(req.url==='/healthz' && req.method==='GET'){res.writeHead(204);res.end();return;}
    if(!req.url || req.url.length>250)return reject(res,400);
    const [path,query,extra]=req.url.split('?');
    const match=mount.exec(path);
    if(!match || extra!==undefined)return reject(res,404);
    const [,code,stream]=match;
    if(req.method==='PUT' && query===undefined) {
      publish(req,res,code,stream).catch(()=>res.destroy());
      return;
    }
    if(req.method!=='GET')return reject(res,405);
    if(!query?.startsWith('ticket='))return reject(res,403);
    const visitor=verify(key,'listen',code,stream,query.slice(7),Date.now(),environment);
    if(!visitor)return reject(res,403);
    const stage=stages.get(stream);
    if(!stage?.available || stage.code!==code || Date.now()-stage.lastCheck>12000)return reject(res,404);
    if(stage.revoked.has(visitor))return reject(res,403);
    if(stage.listeners.has(visitor))return reject(res,409);
    if(total>=capacity)return reject(res,503);
    stage.listeners.set(visitor,res);
    total++;
    res.on('close',()=>{stage.listeners.delete(visitor);total--;});
    res.on('error',()=>res.destroy());
    res.writeHead(200,{'Content-Type':'audio/mpeg','Accept-Ranges':'none','X-Accel-Buffering':'no'});
    res.flushHeaders();
  }
  const server=createServer({requestTimeout:0,headersTimeout:10000,maxHeaderSize:4096},handle);
  server.on('checkContinue',handle);
  server.on('upgrade',(req,socket,head)=>{
    const match=phoneSockets&&phoneMount.exec(req.url||'');
    const rejectUpgrade=status=>socket.end('HTTP/1.1 '+status+'\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    if(!match)return rejectUpgrade('404 Not Found');
    const [,code,stream]=match;
    const auth=keyAuthorises(req,key,'phone',code,stream,environment);
    if(auth!==200)return rejectUpgrade(auth===401?'401 Unauthorized':'403 Forbidden');
    if(stages.has(stream))return rejectUpgrade('409 Conflict');
    if(phones.size>=phoneCapacity)return rejectUpgrade('503 Service Unavailable');
    phoneSockets.handleUpgrade(req,socket,head,ws=>{void publishPhone(ws,code,stream);});
  });
  const stopSources=()=>{for(const stage of stages.values())stop(stage);};
  server.on('close',stopSources);
  server.shutdown=()=>{
    // Node's HTTP connection helpers leave upgraded WebSockets open.
    stopSources();
    server.close();
    server.closeAllConnections();
  };
  server.setTimeout(20000);
  return server;
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const server=createRelayServer({key:process.env.LIVE_RELAY_KEY,environment:process.env.LIVE_RELAY_ENV,
    capacity:Number(process.env.LIVE_RELAY_CAPACITY||300),
    phoneEnabled:process.env.LIVE_PHONE_RELAY_ENABLED==='true',
    phoneCapacity:Number(process.env.LIVE_PHONE_RELAY_CAPACITY||2)});
  server.listen(Number(process.env.PORT||8080),'127.0.0.1');
  process.once('SIGTERM',server.shutdown);
}
