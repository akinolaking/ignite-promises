// Run from the repository root after building site/. Uses local PGlite,
// Playwright Chromium, a synthetic Clerk session and a muted microphone.
// Outbound browser traffic is denied. No real accounts or media are needed.
import { createServer } from 'node:http';

import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const req = createRequire(new URL('../../../package.json',import.meta.url)); const {neonConfig,neon}=req('@neondatabase/serverless'); const {chromium}=req('playwright');
import { scopedNeon } from '../../../db/scoped-neon.mjs';
import { liveHandler } from '../../../server/modules/live/index.mjs';
import { router } from '../../../server/shared/http.mjs';
const { PGlite }=createRequire(new URL('../../../validation/native/package.json',import.meta.url))('@electric-sql/pglite');
const db=new PGlite();
const url='postgresql://promises_runtime@storage.invalid/test';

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
const live=liveHandler({env:{},connect:ctx=>scopedNeon(raw,ctx,{VERCEL_ENV:'production',DATABASE_URL:url}),
  authenticate:async req=>({userId:req.headers.authorization==='Bearer host'?'synthetic_host':req.headers.authorization==='Bearer guest'?'synthetic_guest':null,adFree:false})});
const dispatch=router([{live}],{env:{}});
const out=process.env.CONSOLE_QA_OUT||'site/out';
const actions=[],errors=[];
let visitor;
const server=createServer(async(req,res)=>{
  try{
    if(req.url==='/v1/config')return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({clerkPublishableKey:'pk_test_'+Buffer.from('clerk.testing.invalid$').toString('base64')}));
    if(req.url==='/v1/live'){
      const chunks=[];for await(const part of req)chunks.push(part);
      const body=JSON.parse(Buffer.concat(chunks));
      if(body.action==='join'&&req.headers.authorization==='Bearer guest')visitor=body.token;
      await dispatch({body,method:req.method,headers:req.headers,url:req.url},{
        setHeader:(k,v)=>res.setHeader(k,v),status(code){res.statusCode=code;return this},
        json(data){actions.push([body.action,res.statusCode]);res.setHeader('Content-Type','application/json');res.end(JSON.stringify(data))}
      });return;
    }
    const path=req.url.split('?')[0];
    if(!path.startsWith('/')||path.includes('..'))throw Error();
    const mime={js:'text/javascript',css:'text/css',html:'text/html',svg:'image/svg+xml',png:'image/png',webp:'image/webp',woff2:'font/woff2'}[path.split('.').at(-1)]||'text/plain';
    const data=await readFile(out+path);
    res.writeHead(200,{'Content-Type':mime}).end(data);
  }catch(e){res.writeHead(404).end()}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const local='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']});
const host=await browser.newPage({viewport:{width:1280,height:860}}), guest=await browser.newPage({viewport:{width:390,height:844}});
for(const [page,id] of [[host,'host'],[guest,'guest']]){
  page.setDefaultTimeout(6000);page.on('dialog',d=>d.accept());page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(id=>{
    window.__internal_ClerkUICtor={};window.Clerk={load:async()=>{},user:{id},session:{id,getToken:async()=>id},addListener:()=>()=>{},signOut:async()=>{}};
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>window.copied=value}});
  },id);
  await page.route('**/*',r=>r.request().url().startsWith(local)?r.continue():r.abort());
}
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const click=(p,name)=>button(p,name).click();
const text=(p,value)=>p.getByText(value,{exact:true});
const noOverflow=async p=>assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
const artworkExpected=process.env.CONSOLE_ARTWORK_EXPECTED==='1';
async function art(p,id){const selector='img[data-artwork="'+id+'"]';await p.waitForFunction(selector=>[...document.querySelectorAll(selector)].some(el=>el.complete&&el.naturalWidth>0&&el.alt===''&&el.getAttribute('aria-hidden')==='true'),selector);}

try{
  await host.goto(local+'/console.html');
  await button(host,'Create gathering').waitFor();
  if(artworkExpected){await art(host,'gathering-sunset');await art(host,'room-lobby');await noOverflow(host);}
  assert.equal(await host.getByText('Bring everyone together').evaluate(el=>getComputedStyle(el).color),'rgb(255, 255, 255)');
  await host.getByPlaceholder('Name your gathering').fill('Evening worship');
  await host.getByLabel('Scripture').selectOption('worried');
  await host.getByLabel('Require a private pass').check();
  await click(host,'Create gathering');
  await click(host,'Present QR');
  await host.getByRole('dialog').getByText('Evening worship').waitFor();
  await click(host,'Close presentation');
  const code=await host.locator('p').filter({hasText:/^[A-Z0-9]{6}$/}).first().innerText();
  await click(host,'Copy link');assert.equal(await host.evaluate(()=>window.copied),local+'/j/'+code);
  if(artworkExpected)await art(host,'gathering-sunset');
  await noOverflow(host);
  const invitedPage=await browser.newPage({viewport:{width:390,height:844}});
  await invitedPage.route('**/*',r=>r.request().url().startsWith(local)?r.continue():r.abort());
  await invitedPage.goto(local+'/join.html#live='+code);
  const openApp=invitedPage.getByRole('link',{name:'Open Promises'});
  await openApp.waitFor();assert.equal(await openApp.getAttribute('href'),'ignitepromises://live/'+code);
  if(artworkExpected)await art(invitedPage,'gathering-sunset');
  await noOverflow(invitedPage);await invitedPage.close();
  await click(host,'Start muted');await button(host,'Unmute').waitFor();await click(host,'Stop');
  await text(host,'Private access pass').click();
  const pass=await host.locator('input[readonly]').first().inputValue();
  await guest.goto(local+'/console.html');
  await click(guest,'Co-host');
  await guest.getByLabel('Gathering code').fill(code);
  await guest.getByLabel('Private access pass').fill(pass);
  await click(guest,'Join gathering');await guest.getByText(/Waiting for the host/).waitFor();if(artworkExpected)await art(guest,'room-lobby');
  await click(host,'Refresh');await click(host,'Admit');
  await guest.getByLabel('Single-use invitation code').waitFor({timeout:15000});
  await click(host,'Refresh');
  // Establish a real receive-only WebRTC connection with the microphone
  // still muted. No audio element, recording or playback is used.
  await click(host,'Start muted');await button(host,'Unmute').waitFor();
  const canGather=await guest.evaluate(async()=>{
    const peer=new RTCPeerConnection({iceServers:[]});
    try{
      peer.addTransceiver('audio',{direction:'recvonly'});
      await peer.setLocalDescription(await peer.createOffer());
      for(let n=0;n<55&&!peer.localDescription.sdp.includes('a=candidate:');n++)await new Promise(resolve=>setTimeout(resolve,100));
      return peer.localDescription.sdp.includes('a=candidate:');
    }finally{peer.close()}
  });
  if(!canGather) {
    console.warn('WebRTC transport unverified. Chromium returned no local ICE candidates in the independent preflight.');
    if(process.env.REQUIRE_WEBRTC==='1')throw Error('No WebRTC route available');
  }else{
  const connected=await guest.evaluate(async({code,token})=>{
    const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    let stream,listener;
    const call=async(action,data={})=>{
      const res=await fetch('/v1/live',{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({action,code,token,stream,listener,...data})});
      if(!res.ok)throw Error(action+' failed '+res.status);
      return res.json();
    };
    const first=await call('listen');
    stream=first.stream;listener=first.listener;
    const pc=new RTCPeerConnection(first.rtc);
    try{
      let result=first;
      for(let n=0;n<14&&!result.offer;n++){await wait(600);result=await call('listen')}
      if(!result.offer)throw Error('Missing offer');
      await pc.setRemoteDescription({type:'offer',sdp:result.offer});
      await pc.setLocalDescription(await pc.createAnswer());
      for(let n=0;n<50&&pc.iceGatheringState!=='complete';n++)await wait(100);
      await call('answer',{sdp:pc.localDescription.sdp});
      for(let n=0;n<100&&pc.connectionState!=='connected';n++)await wait(100);
      if(pc.connectionState!=='connected')return false;
      await call('connected');
      return pc.getReceivers().some(r=>r.track.kind==='audio');
    }finally{pc.close();await call('leaveAudio')}
  },{code,token:visitor});
  assert.equal(connected,true);
  }
  await click(host,'Stop');
  await host.getByText(/Co-host access/).first().click();
  await host.getByLabel('Guest number').selectOption({index:1});await host.getByLabel('Share Scripture').check();
  await click(host,'Invite co-host');await click(host,'Copy single-use code');
  await guest.getByLabel('Single-use invitation code').fill(await host.evaluate(()=>window.copied));
  await click(guest,'Accept invitation');
  if(artworkExpected)await art(guest,'gathering-sunset');
  await click(guest,'Refresh');
  await guest.getByText('Change what guests see').click();
  await guest.getByLabel('Message').fill('Welcome');
  await click(guest,'Share now');
  await guest.getByText('Welcome',{exact:true}).first().waitFor();
  await noOverflow(guest);
  assert.equal(await button(guest,'End gathering').count(),0);
  assert.equal(await button(guest,'Start muted').count(),0);
  await click(host,'Refresh');await text(host,'Welcome').first().waitFor();
  await click(host,'Pause admissions');await button(host,'Resume admissions').waitFor();
  await click(host,'Resume admissions');await button(host,'Pause admissions').waitFor();
  await click(host,'Revoke access');await host.getByText('Co-host access').getByText('Off').waitFor();
  await click(guest,'Refresh');await button(guest,'Create gathering').waitFor();
  await click(host,'End gathering');await button(host,'Create gathering').waitFor();if(artworkExpected)await art(host,'room-ended');
  assert.deepEqual(errors,[]);
  for(const action of ['create','broadcast',...(canGather?['offer','answer','connected']:[]),'stopAudio','approveGuest','acceptRole','cue','end']) {
    assert.ok(actions.some(([name,status])=>name===action&&status===200),'Missing '+action);
  }
  console.log('Console walkthrough passed with '+actions.length+' local API requests.');
}catch(e){
  console.log('FAIL',e.message,actions);process.exitCode=1;
}finally{await browser.close();server.close();await db.close()}
