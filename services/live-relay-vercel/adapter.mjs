import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {WebSocketServer} from 'ws';
import {endpoints,signer,roomPattern,streamPattern} from './protocol.mjs';
const route=/^\/v1\/([A-Z0-9]{6})\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.(mp3|pcm)$/;
const reject=(res,status)=>{res.writeHead(status,{'Cache-Control':'no-store','Connection':'close'});res.end();};
function auth(req,sign,purpose,code,stream){
  const a=req.headers.authorization;if(typeof a!=='string'||!a.startsWith('Basic ')||a.length>200)return 401;
  const decoded=Buffer.from(a.slice(6),'base64').toString();
  return decoded.startsWith('source:')&&sign.verify(purpose,code,stream,decoded.slice(7))?200:403;
}
const encoder=()=>spawn('ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-protocol_whitelist','pipe','-threads','1','-probesize','32','-analyzeduration','0','-f','s16le','-ar','48000','-ac','1','-i','pipe:0','-threads','1','-c:a','libmp3lame','-b:a','64k','-write_xing','0','-id3v2_version','0','-flush_packets','1','-f','mp3','pipe:1'],{stdio:['pipe','pipe','ignore']});
export function createAdapter({environment,key,bus,phoneEnabled=true,fetcher=fetch,windowMs=240000,probeMs=4000,batchMs=200}){
  const sign=signer(key,environment),sockets=new WebSocketServer({noServer:true,maxPayload:48000,perMessageDeflate:false}),cleanups=new Set();
  async function probe(code,stream){
    const res=await fetcher(endpoints[environment],{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(3000),
      headers:{'content-type':'application/json'},body:JSON.stringify({action:'relayProbe',code,stream,token:sign.issue('probe',code,stream)})});
    if(!res.ok)throw Error('probe denied');
    const data=await res.json();if(data.active!==true||!Array.isArray(data.revoked)||data.revoked.length>1000||data.revoked.some(v=>!streamPattern.test(v)))throw Error('probe denied');
    return data.revoked;
  }
  async function publish(req,source,code,stream,phone){
    const id=bus.scope(code,stream),owner=randomUUID();let acquired=false,closed=false,child,monitor,flushTimer,windowTimer,ready=false,lastAudio=Date.now(),revoked=[],pending=[],queued=0,writing=false,checking=false,allowance=96000;
    async function stop(reason='stop'){
      if(closed)return;closed=true;cleanups.delete(stop);clearInterval(monitor);clearInterval(flushTimer);clearTimeout(windowTimer);pending=[];queued=0;
      if(child){child.stdin.destroy();child.kill('SIGKILL');}
      // Release distributed ownership BEFORE notifying a rotating client.
      // A fast same-stream reconnect must not race its own previous lease.
      const released=acquired?await bus.release(id,owner,reason).catch(()=>0):0;
      if(phone){if(reason==='rotate'&&released){try{source.send('{"type":"renew"}');source.close(4001,'Renew relay');}catch{source.terminate();}}else source.terminate();}else{try{source.end();req.destroy();}catch{}}
    }
    cleanups.add(stop);
    const enqueue=data=>{
      if(closed)return;
      if(data.length>65536||queued+data.length>65536){void stop();return;}
      pending.push(Buffer.from(data));queued+=data.length;
    };
    async function flush(){
      if(closed||writing||!queued)return;writing=true;
      const bytes=Buffer.concat(pending,queued);pending=[];queued=0;
      try{
        if(!ready){if(!await bus.heartbeat(id,owner,{owner,ready:true,revoked}))throw Error();ready=true;}
        if(!await bus.publish(id,owner,bytes))throw Error();
        if(phone&&!source.announced){source.announced=true;source.send('{"type":"onAir"}');}
      }catch{void stop();}finally{writing=false;}
    }
    try{
      acquired=!!await bus.acquire(id,owner);
      if(!acquired){if(phone)source.close(4009,'Busy');else reject(source,409);closed=true;cleanups.delete(stop);return;}
      revoked=await probe(code,stream);if(!await bus.heartbeat(id,owner,{owner,ready:false,revoked}))throw Error();
      monitor=setInterval(async()=>{
        if(checking||closed)return;checking=true;
        try{if(Date.now()-lastAudio>12000)throw Error();revoked=await probe(code,stream);if(!closed&&!await bus.heartbeat(id,owner,{owner,ready,revoked}))throw Error();}
        catch{void stop();}finally{checking=false;}
      },probeMs);
      flushTimer=setInterval(()=>void flush(),batchMs);
      windowTimer=setTimeout(()=>void stop('rotate'),windowMs);
      if(phone){
        child=encoder();child.once('spawn',()=>{if(!closed)source.send('{"type":"ready"}');});
        child.on('error',()=>void stop());child.on('close',()=>void stop());child.stdin.on('error',()=>void stop());child.stdout.on('data',enqueue);
        source.on('message',(data,binary)=>{
          if(closed)return;
          const now=Date.now();allowance=Math.min(96000,allowance+96*(now-lastAudio))-data.length;
          if(!binary||!Buffer.isBuffer(data)||!data.length||data.length%2||allowance<0||child.stdin.writableLength+data.length>96000||source.bufferedAmount>8192)return void stop();
          lastAudio=now;child.stdin.write(data);source.send('{"type":"ack"}');
        });
        source.on('close',()=>void stop());source.on('error',()=>void stop());
      }else{
        source.writeHead(200,{'content-type':'text/plain','Cache-Control':'no-store'});source.flushHeaders();
        req.on('data',data=>{const now=Date.now();allowance=Math.min(96000,allowance+64*(now-lastAudio))-data.length;if(allowance<0)return void stop();lastAudio=now;enqueue(data);});
        req.on('close',()=>void stop());req.on('error',()=>void stop());req.on('end',()=>void stop());
      }
    }catch{void stop();}
  }
  async function listen(req,res,code,stream,visitor){
    const id=bus.scope(code,stream),owner=randomUUID();let sub,monitor,windowTimer,admitted=false,closed=false,lastAudio=Date.now(),meta;
    async function stop(){if(closed)return;closed=true;cleanups.delete(stop);clearInterval(monitor);clearTimeout(windowTimer);sub?.();try{res.end();}catch{}if(admitted)await bus.depart(id,visitor,owner).catch(()=>{});}
    cleanups.add(stop);
    try{
      const status=await bus.admit(id,visitor,owner);
      if(status!==1){closed=true;cleanups.delete(stop);return reject(res,status===2?409:status===3?503:404);}
      admitted=true;meta=await bus.meta(id);
      if(!meta?.ready||meta.revoked.includes(visitor))throw Error();
      sub=await bus.subscribe(id,raw=>{
        if(closed||!res.headersSent)return;
        try{const event=JSON.parse(raw);if(event.owner!==meta.owner)return;if(event.type==='end')return void stop();if(event.type!=='audio'||typeof event.data!=='string'||event.data.length>90000)return void stop();
          const bytes=Buffer.from(event.data,'base64');if(!bytes.length||bytes.length>65536)return void stop();lastAudio=Date.now();res.write(bytes);if(res.writableLength>131072)void stop();}
        catch{void stop();}
      },()=>void stop());
      const check=await bus.renew(id,visitor,owner);if(!check||check.owner!==meta.owner)throw Error();
      res.writeHead(200,{'content-type':'audio/mpeg','Cache-Control':'no-store','X-Accel-Buffering':'no','Accept-Ranges':'none'});res.flushHeaders();
      res.on('close',()=>void stop());res.on('error',()=>void stop());
      let checking=false;monitor=setInterval(async()=>{if(closed||checking)return;checking=true;try{if(Date.now()-lastAudio>12000)throw Error();const current=await bus.renew(id,visitor,owner);if(!current||current.owner!==meta.owner)throw Error();}catch{void stop();}finally{checking=false;}},probeMs);
      windowTimer=setTimeout(()=>void stop(),windowMs);
    }catch{if(!res.headersSent)reject(res,503);void stop();}
  }
  const server=createServer({requestTimeout:0,maxHeaderSize:4096},async(req,res)=>{
    res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Security-Policy',"default-src 'none'");
    if(req.method==='GET'&&req.url==='/healthz'){try{await bus.ping();return reject(res,204);}catch{return reject(res,503);}}
    if((req.url||'').length>250)return reject(res,400);
    const [path,query,extra]=(req.url||'').split('?'),match=route.exec(path);
    if(!match||match[3]!=='mp3'||extra!==undefined)return reject(res,404);
    const [,code,stream]=match;
    if(req.method==='PUT'&&query===undefined){const status=auth(req,sign,'publish',code,stream);if(status!==200)return reject(res,status);if(req.headers['content-type']!=='audio/mpeg'||req.headers['content-encoding'])return reject(res,415);return void publish(req,res,code,stream,false);}
    if(req.method!=='GET'||!query?.startsWith('ticket='))return reject(res,403);
    const visitor=sign.verify('listen',code,stream,query.slice(7));if(!visitor)return reject(res,403);
    void listen(req,res,code,stream,visitor);
  });
  server.on('upgrade',(req,socket,head)=>{const match=route.exec(req.url||'');const fail=status=>socket.end('HTTP/1.1 '+status+'\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    if(!phoneEnabled||!match||match[3]!=='pcm')return fail('404 Not Found');const [,code,stream]=match,status=auth(req,sign,'phone',code,stream);
    if(status!==200)return fail(status===401?'401 Unauthorized':'403 Forbidden');
    sockets.handleUpgrade(req,socket,head,ws=>void publish(req,ws,code,stream,true));
  });
  server.shutdown=async()=>{await Promise.allSettled([...cleanups].map(fn=>fn()));server.close();server.closeAllConnections();};
  return server;
}
