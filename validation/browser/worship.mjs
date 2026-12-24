// Exercise the actual DOM audio controls, SDP, ICE, audio decoding, API and
// restricted PostgreSQL role. The host identity and microphone are synthetic.
// This server only binds to loopback. It never uses real member credentials.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile,writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { neonConfig,neon } from '@neondatabase/serverless';
import { scopedNeon } from '../../db/scoped-neon.mjs';
import { liveHandler } from '../../server/modules/live/index.mjs';
import { router } from '../../server/shared/http.mjs';
const { PGlite }=createRequire(new URL('../native/package.json',import.meta.url))('@electric-sql/pglite');
const db=new PGlite();
const url='postgresql://promises_runtime@storage.invalid/test';
const hostTicket=randomUUID();
const parsers=Object.fromEntries([16,20,23,25,114,1184,3802].map(id=>[id,x=>x]));
for(const file of ['schema','live','production','live-audio'])await db.exec(await readFile('db/'+file+'.sql','utf8'));
await db.exec('SET ROLE promises_runtime');
neonConfig.fetchFunction=async(_,{body})=>{
  const {queries}=JSON.parse(body);
  return Response.json(await db.transaction(async tx=>{
    const results=[];
    for(const {query,params} of queries)results.push(await tx.query(query,params,{rowMode:'array',parsers}));
    return {results};
  }));
};
const raw=neon(url);
const live=liveHandler({connect:ctx=>scopedNeon(raw,ctx,{VERCEL_ENV:'production',DATABASE_URL:url}),
  authenticate:async req=>({userId:req.headers.authorization===hostTicket?'synthetic_host':null,adFree:false})});
const dispatch=router([{live}],{env:{}});
const result={actions:[],host:'',guest:'',packets:0,bytes:0,decodedSamples:0};
const pageSource=`<!doctype html><html lang="en"><title>Audio fixture</title>
<main><section data-live-audio></section></main></html>`;
const server=createServer(async(req,res)=>{
  try{
    if(req.url==='/')return res.writeHead(200,{'Content-Type':'text/html'}).end(pageSource);
    if(['/modules/live/index.mjs','/modules/live/score.mjs','/web/live/studio.mjs','/web/live/audio.mjs','/web/shared/request.mjs','/web/shared/invite.mjs'].includes(req.url))
      return res.writeHead(200,{'Content-Type':'text/javascript'}).end(await readFile('public'+req.url));
    if(!['/api/live','/v1/live'].includes(req.url)||req.method!=='POST')return res.writeHead(404).end();
    const chunks=[];
    for await (const part of req)chunks.push(part);
    const body=JSON.parse(Buffer.concat(chunks));
    await dispatch({body,method:req.method,headers:req.headers,url:req.url},{
      setHeader:(k,v)=>res.setHeader(k,v),status(code){res.statusCode=code;return this},
      json(data){result.actions.push([body.action,res.statusCode]);res.setHeader('Content-Type','application/json');res.end(JSON.stringify(data))}
    });
  }catch{res.writeHead(500).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const local='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required']});
const host=await browser.newPage(),guest=await browser.newPage();
try{
  const create=await fetch(local+'/v1/live',{method:'POST',headers:{authorization:hostTicket,'content-type':'application/json'},
    body:JSON.stringify({action:'create',requestId:randomUUID(),title:'Audio verification'})});
  assert.equal(create.status,200);
  const {code}=await create.json();
  assert.match(code,/^[A-Z0-9]{6}$/);
  for(const [page,ticket] of [[host,hostTicket],[guest,null]]){
    await page.goto(local);
    await page.evaluate(async({code,ticket})=>{
      const {worshipAudio}=await import('/web/live/audio.mjs');
      // Collect standards-based receiver counters, never network addresses or SDP.
      const NativePeer=window.RTCPeerConnection;
      window.RTCPeerConnection=class extends NativePeer{
        constructor(...args){super(...args);window.connection=this;}
      };
      const token=crypto.randomUUID();
      const call=async(_,method,body)=>{
        const r=await fetch('/v1/live',{method,headers:{...(ticket?{authorization:ticket}:{}),'Content-Type':'application/json'},body:JSON.stringify(body)});
        if(!r.ok)throw Error('API returned '+r.status);
        return r.json();
      };
      if(!ticket)await call('','POST',{action:'join',code,token});
      const app=document.querySelector('main');
      const audio=worshipAudio({app,api:call,button:(action,label)=>'<button data-act="'+action+'">'+label+'</button>'});
      app.firstChild.dataset.liveAudio=ticket?"host":"guest";
      app.firstChild.innerHTML=audio.panel(Boolean(ticket));
      const actions=audio.actions(()=>code,()=>Boolean(ticket),()=>token);
      app.addEventListener('click',e=>actions[e.target.dataset.act]?.());
    },{code,ticket});
  }
  const click=(page,name)=>page.locator('[data-act="'+name+'"]').click({timeout:7000});
  await click(host,'liveMic');
  await host.locator('[data-act=liveAudioToggle]').waitFor({timeout:12000});
  await click(guest,'liveListen');
  await guest.waitForFunction(()=>window.connection?.connectionState==='connected',null,{timeout:32000});
  await guest.waitForFunction(()=>document.querySelector('audio')?.paused===false,null,{timeout:9000});
  for(let i=0;i<40;i++){
    const measured=await guest.evaluate(async()=>{
      const r=[...(await window.connection.getStats()).values()].find(row=>row.type==='inbound-rtp'&&row.kind==='audio');
      return r&&{packets:r.packetsReceived,bytes:r.bytesReceived,decodedSamples:r.totalSamplesReceived};
    });
    if(measured)Object.assign(result,measured);
    if(result.packets>=10 && result.decodedSamples>0)break;
    await new Promise(resolve=>setTimeout(resolve,150));
  }
  assert.ok(result.packets>=10 && result.bytes>0 && result.decodedSamples>0);
  await click(host,'liveAudioToggle');
  assert.match(await host.locator('[data-audio-status]').textContent(),/Muted/);
  await click(guest,'liveAudioStop');
  await click(host,'liveAudioStop');
  await host.waitForFunction(()=>window.connection.connectionState==='closed');
  await guest.waitForFunction(()=>window.connection.connectionState==='closed');
  assert.ok(result.actions.some(([action,status])=>action==='answer'&&status===200));
  console.log('Chromium received '+result.packets+' audio packets, '+result.decodedSamples+' samples. Mute and disconnect passed.');
}finally{
  for(const [page,label] of [[host,'host'],[guest,'guest']])result[label]=await page.locator('[data-audio-status]').textContent({timeout:500}).catch(()=>'');
  console.log('Action results',JSON.stringify(result));
  await writeFile('validation/browser/results/webrtc.json',JSON.stringify(result,null,2));
  await browser.close();server.close();await db.close();
}
