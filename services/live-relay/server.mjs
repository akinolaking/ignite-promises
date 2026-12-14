import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { grant, verify } from '../../server/modules/live/relay.mjs';

const endpoints={
  production:'https://api.mypromises.xyz/v1/live',
  test:'https://ignite-promises-testing.vercel.app/v1/live'
};
const mount=/^\/v1\/([A-Z0-9]{6})\/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\.mp3$/;
const reject=(res,status)=>{res.writeHead(status,{'Connection':'close'});res.end();};

// No storage, transcoding or user credentials. MP3 is delivered to each
// listener from the next bytes at the live edge, with bounded write queues.
export function createRelayServer({key,environment,capacity=300,fetcher=fetch}) {
  if (!/^[a-f0-9]{64}$/i.test(key||'') || !Object.hasOwn(endpoints,environment) ||
      !Number.isSafeInteger(capacity) || capacity<1) throw Error('Invalid relay configuration');
  const stages=new Map();
  let total=0;
  const access=async stage=>{
    const {code,stream}=stage;
    const response=await fetcher(endpoints[environment],{
      method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(4000),
      headers:{'content-type':'application/json'},
      body:JSON.stringify({action:'relayProbe',code,stream,token:grant(key,'probe',code,stream)})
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
    stage.source.destroy();
    for(const client of stage.listeners.values())client.destroy();
  }
  async function publish(req,res,code,stream) {
    const auth=req.headers.authorization;
    if(!auth?.startsWith('Basic ') || auth.length>200)return reject(res,401);
    const raw=Buffer.from(auth.slice(6),'base64').toString();
    if(!raw.startsWith('source:') || !verify(key,'publish',code,stream,raw.slice(7)))return reject(res,403);
    if(stages.has(stream))return reject(res,409);
    if(req.headers['content-type']!=='audio/mpeg' || req.headers['content-encoding'])return reject(res,415);
    const stage={code,stream,source:req,listeners:new Map(),available:false,lastAudio:Date.now()};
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
    // One signed API probe per stream, independent of audience size.
    stage.timer=setInterval(()=>{
      if(Date.now()-stage.lastAudio>14000 || Date.now()-stage.lastCheck>12000)return stop(stage);
      access(stage).catch(()=>stop(stage));
    },5000);
    let allowance=160*1024;
    req.on('data',data=>{
      const now=Date.now();
      allowance=Math.min(160*1024,allowance+64*(now-stage.lastAudio))-data.length;
      if(allowance<0)return stop(stage);
      stage.lastAudio=now;
      stage.available=true;
      for(const client of stage.listeners.values()){
        if(!client.destroyed && !client.write(data) && client.writableLength>128*1024)client.destroy();
      }
    });
    req.on('end',()=>{res.end();stop(stage);});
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
    const visitor=verify(key,'listen',code,stream,query.slice(7));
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
  server.on('close',()=>{for(const stage of stages.values())stop(stage);});
  server.setTimeout(20000);
  return server;
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const server=createRelayServer({key:process.env.LIVE_RELAY_KEY,environment:process.env.LIVE_RELAY_ENV,
    capacity:Number(process.env.LIVE_RELAY_CAPACITY||300)});
  server.listen(Number(process.env.PORT||8080),'127.0.0.1');
  process.on('SIGTERM',()=>{server.close();server.closeAllConnections();});
}
