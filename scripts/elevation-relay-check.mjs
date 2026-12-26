// One-shot hosted staging media acceptance, using a disposable verified Clerk
// development identity. No credentials, room codes, tickets or media are logged.
import {randomUUID,randomBytes} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {createClerkClient} from '@clerk/backend';
import {WebSocket} from 'ws';
import {privacyRepository} from '../server/modules/identity/repository.mjs';
import {database} from '../server/shared/database.mjs';
import {relayMount} from '../modules/live/index.mjs';

const host='https://ignite-promises-testing.vercel.app';
const media='https://media-testing.mypromises.xyz';
export const relayCheckEligible=env=>env.VERCEL_ENV==='production'&&
 env.VERCEL_PROJECT_ID==='prj_tmpdz7K6wMb7018FhHJ84eKOAO4b'&&
 env.VERCEL_PROJECT_PRODUCTION_URL==='ignite-promises-testing.vercel.app'&&
 env.NEON_PROJECT_ID==='rough-queen-87958143'&&
 env.VERCEL_GIT_COMMIT_REF==='feature/promises-elevation-20261226'&&
 env.PROMISES_ELEVATION_STAGE==='true'&&env.PROMISES_ELEVATION_RELAY_CHECK==='true'&&
 env.LIVE_RELAY_ENV==='test'&&env.PROMISES_VERCEL_RELAY_RESUME==='true'&&
 env.CLERK_PUBLISHABLE_KEY?.startsWith('pk_test_')&&env.CLERK_SECRET_KEY?.startsWith('sk_test_');
const requireCheck=(value,label)=>{if(!value)throw Object.assign(Error('Relay QA stopped'),{label});};
const sample=Buffer.alloc(9600);
for(let i=0;i<sample.length/2;i++)sample.writeInt16LE(Math.round(3000*Math.sin(i*2*Math.PI*440/48000)),i*2);
async function until(fn,ms,label){
 const limit=Date.now()+ms;
 while(!fn()&&Date.now()<limit)await wait(100);
 requireCheck(fn(),label);
}
function socket(grant,code,expectedStream){
 const stream=relayMount(grant?.url,code,'phone','test');
 requireCheck(stream&&(!expectedStream||expectedStream===stream)&&typeof grant.password==='string','exact stage publisher grant');
 const ws=new WebSocket(grant.url,{headers:{Authorization:'Basic '+Buffer.from('source:'+grant.password).toString('base64')},handshakeTimeout:10000,followRedirects:false,perMessageDeflate:false});
 const state={stream,ready:false,onAir:false,renew:false,closed:false,closeCode:null,frames:0,ws};
 let timer;
 ws.on('message',msg=>{
  try{
   const type=JSON.parse(String(msg)).type;
   if(type==='ready'&&!timer){state.ready=true;timer=setInterval(()=>{if(ws.readyState===WebSocket.OPEN){ws.send(sample);state.frames++;}},100);}
   if(type==='onAir')state.onAir=true;
   if(type==='renew')state.renew=true;
  }catch{ws.terminate();}
 });
 ws.on('error',()=>{});
 ws.on('close',code=>{clearInterval(timer);state.closed=true;state.closeCode=code;});
 state.stop=()=>{clearInterval(timer);ws.terminate();};
 return state;
}
async function listen(playback,code,stream,timeout=280000){
 requireCheck(relayMount(playback,code,'listen','test')===stream,'exact isolated listener grant');
 const controller=new AbortController(),state={bytes:0,mp3:false,ended:false,stop:()=>controller.abort()};
 const timeoutID=setTimeout(()=>controller.abort(),timeout);
 try{
  const response=await fetch(playback,{redirect:'error',cache:'no-store',signal:controller.signal});
  requireCheck(response.status===200&&response.headers.get('content-type')?.includes('audio/mpeg'),'admitted listener HTTP audio');
  const reader=response.body.getReader();
  const begin=async()=>{try{
   for(;;){const {done,value}=await reader.read();if(done)break;
    state.bytes+=value.length;
    for(let n=0;n<value.length-1&&!state.mp3;n++)if(value[n]===255&&(value[n+1]&224)===224)state.mp3=true;
   }
  }catch{}finally{clearTimeout(timeoutID);state.ended=true;}};
  void begin();
  return state;
 }catch(error){clearTimeout(timeoutID);controller.abort();throw error;}
}
export async function checkRelayHosted(env=process.env){
 if(!relayCheckEligible(env))return false;
 let user,session,code,source,listener,heartbeat,heartbeatBusy=false,heartbeatFailure=false,stage='relay health',cleanup=true,passed=false;
 const clerk=createClerkClient({secretKey:env.CLERK_SECRET_KEY,publishableKey:env.CLERK_PUBLISHABLE_KEY});
 const token=randomUUID();
 async function call(path,body,auth=true,method='POST'){
  const jwt=auth?(await clerk.sessions.getToken(session.id,undefined,300)).jwt:null;
  const response=await fetch(host+path,{method,redirect:'error',cache:'no-store',headers:{'content-type':'application/json',...(jwt?{authorization:'Bearer '+jwt}:{}),'x-time-zone':'UTC'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});
  return {status:response.status,data:await response.json().catch(()=>null)};
 }
 const join=()=>call('/v1/live',{action:'join',code,token},false);
 async function live(action,body={}){
  const response=await call('/v1/live',{action,code,...body});
  requireCheck(response.status===200,stage);
  return response.data;
 }
 try{
  const health=await fetch(media+'/healthz',{redirect:'error',signal:AbortSignal.timeout(12000)});
  requireCheck(health.status===204,stage);
  stage='synthetic Clerk identity';
  const email='relay-qa-'+randomUUID()+'+clerk_test@example.com';
  user=await clerk.users.createUser({emailAddress:[email],firstName:'Relay QA',lastName:'Fixture',skipPasswordRequirement:true,publicMetadata:{adFree:true}});
  requireCheck(user?.id&&user.emailAddresses?.some(x=>x.emailAddress===email),stage);
  session=await clerk.sessions.createSession({userId:user.id});requireCheck(session?.userId===user.id,stage);
  stage='synthetic consent';
  const terms=await call('/v1/operations',undefined,true,'GET');
  requireCheck(terms.status===200&&terms.data?.version,stage);
  const consent=await call('/v1/operations',{action:'consent',version:terms.data.version,accepted:true,privacy:true,training:false});
  requireCheck(consent.status===200,stage);
  stage='create stage gathering';
  const created=await call('/v1/live',{action:'create',title:'Isolated relay QA fixture',moodId:'peaceful',requestId:randomUUID()});
  requireCheck(created.status===200&&/^[A-Z0-9]{6}$/.test(created.data?.code)&&created.data.guestLimit===null,stage);
  code=created.data.code;
  stage='open authenticated publisher';
  const grant=await live('openRelay',{licensed:true,mode:'phone'});
  source=socket(grant,code);
  await until(()=>source.onAir||source.closed,15000,stage);requireCheck(source.onAir&&!source.closed,stage);
  const stream=source.stream;
  stage='admission and actual audio';
  const admission=await join();
  requireCheck(admission.status===200&&admission.data?.admitted===true&&admission.data.relayResume===true&&admission.data.visitor,stage);
  const first=admission.data.playback,visitor=admission.data.visitor;
  listener=await listen(first,code,stream);
  await until(()=>listener.mp3||listener.ended,15000,stage);requireCheck(listener.mp3&&!listener.ended,stage);
  const unauthorized=await fetch(media+'/v1/'+code+'/'+stream+'.mp3?ticket=invalid',{redirect:'error',signal:AbortSignal.timeout(10000)});
  requireCheck(unauthorized.status===403,stage);
  console.log('Relay hosted QA: signed WSS publisher, admitted MP3 bytes, invalid access denied = passed');
  heartbeat=setInterval(async()=>{
   if(heartbeatBusy)return;
   heartbeatBusy=true;
   try{const result=await join();if(result.status!==200||!result.data?.admitted)heartbeatFailure=true;}catch{heartbeatFailure=true;}finally{heartbeatBusy=false;}
  },8000);
  stage='actual 240-second rotation';
  const started=Date.now();
  await until(()=>source.closed||heartbeatFailure,275000,stage);
  requireCheck(source.renew&&source.closeCode===4001&&source.frames>=2200&&!heartbeatFailure,stage);
  requireCheck(Date.now()-started>=220000,stage);
  await until(()=>listener.ended,15000,'old listener closes at rotation');
  clearInterval(heartbeat);await until(()=>!heartbeatBusy,15000,'guest heartbeat completes');
  stage='exact stream renewal';
  const renewed=await live('renewRelay',{licensed:true,stream});
  requireCheck(renewed.password!==grant.password,stage);
  source=socket(renewed,code,stream);
  await until(()=>source.onAir||source.closed,15000,stage);requireCheck(source.onAir&&!source.closed,stage);
  const expired=await fetch(first,{redirect:'error',signal:AbortSignal.timeout(10000)});
  requireCheck(expired.status===403,'expired listener capability rejected');
  const fresh=await join();
  requireCheck(fresh.status===200&&fresh.data?.admitted&&fresh.data.visitor===visitor&&fresh.data.playback!==first,stage);
  listener=await listen(fresh.data.playback,code,stream);
  await until(()=>listener.mp3||listener.ended,15000,stage);requireCheck(listener.mp3&&!listener.ended,stage);
  console.log('Relay hosted QA: full timed WSS rotation, same-stream renewed publisher and fresh MP3 listener = passed');
  stage='host guest revocation';
  await live('removeGuest',{listener:visitor});
  await until(()=>listener.ended,15000,stage);
  const blocked=await join();requireCheck(blocked.status===403,stage);
  const denied=await fetch(fresh.data.playback,{redirect:'error',signal:AbortSignal.timeout(10000)});
  requireCheck([403,404].includes(denied.status),stage);
  stage='host closes stream and rejects stale renew';
  await live('closeRelay',{stream});
  await until(()=>source.closed,15000,stage);
  const stale=await call('/v1/live',{action:'renewRelay',code,licensed:true,stream});
  requireCheck([403,410].includes(stale.status),stage);
  await live('end');
  console.log('Relay hosted QA: revoked visitor stops, room closed and stale publisher denied = passed');
  passed=true;
 }catch(error){console.log('Relay hosted QA: blocked at '+(error?.label||stage));}
 finally{
  clearInterval(heartbeat);listener?.stop();source?.stop();
  if(code&&session&&!passed){try{const result=await call('/v1/live',{action:'end',code});requireCheck(result.status===200||result.status===410,'end fixture');}catch{cleanup=false;}}
  if(user){
   try{const privacy=privacyRepository(database),proof=randomBytes(32).toString('hex');
    const request=await privacy.request(user.id,proof);requireCheck(['issued','retry'].includes(request),'fixture erasure');
    requireCheck(await privacy.confirm(user.id,proof)==='erased','fixture erasure');
   }catch{cleanup=false;}
   try{await clerk.users.deleteUser(user.id);}catch{cleanup=false;}
  }
  console.log('Relay hosted QA: fixture cleanup = '+(cleanup?'passed':'needs attention'));
 }
 requireCheck(passed&&cleanup,'hosted relay acceptance not complete');
 return true;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(!relayCheckEligible(process.env))throw Error('Refusing hosted relay check outside exact opt-in isolated staging');
 await checkRelayHosted();
}
