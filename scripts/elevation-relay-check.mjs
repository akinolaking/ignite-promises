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
import {productionBinding} from '../server/shared/production-binding.mjs';
import {operationsRepository} from '../server/modules/operations/repository.mjs';

const environments=Object.freeze({test:{host:'https://ignite-promises-testing.vercel.app',media:'https://media-testing.mypromises.xyz'},production:{host:'https://api.mypromises.xyz',media:'https://media.mypromises.xyz'}});
export const relayCheckEligible=env=>env.VERCEL_ENV==='production'&&
 env.VERCEL_PROJECT_ID==='prj_tmpdz7K6wMb7018FhHJ84eKOAO4b'&&
 env.VERCEL_PROJECT_PRODUCTION_URL==='ignite-promises-testing.vercel.app'&&
 env.NEON_PROJECT_ID==='rough-queen-87958143'&&
 env.VERCEL_GIT_COMMIT_REF==='feature/promises-elevation-20261226'&&
 env.PROMISES_ELEVATION_STAGE==='true'&&env.PROMISES_ELEVATION_RELAY_CHECK==='true'&&
 env.LIVE_RELAY_ENV==='test'&&env.PROMISES_VERCEL_RELAY_RESUME==='true'&&
 env.CLERK_PUBLISHABLE_KEY?.startsWith('pk_test_')&&env.CLERK_SECRET_KEY?.startsWith('sk_test_');
export const productionRelayCheckEligible=env=>productionBinding(env)&&
 env.PROMISES_PRODUCTION_RELAY_CHECK==='true'&&env.PROMISES_VERCEL_RELAY_PRODUCTION==='true'&&
 env.LIVE_RELAY_ENV==='production'&&env.PROMISES_VERCEL_RELAY_RESUME==='true'&&
 env.PROMISES_BILLING_MODE!=='live'&&env.CLERK_BILLING_ENABLED!=='true'&&
 env.CLERK_PUBLISHABLE_KEY==='pk_live_'+Buffer.from('clerk.mypromises.xyz$').toString('base64');
const requireCheck=(value,label)=>{if(!value)throw Object.assign(Error('Relay QA stopped'),{label});};
const sample=Buffer.alloc(9600);
for(let i=0;i<sample.length/2;i++)sample.writeInt16LE(Math.round(3000*Math.sin(i*2*Math.PI*440/48000)),i*2);
async function until(fn,ms,label){
 const limit=Date.now()+ms;
 while(!fn()&&Date.now()<limit)await wait(100);
 requireCheck(fn(),label);
}
function socket(grant,code,expectedStream,target='test'){
 const stream=relayMount(grant?.url,code,'phone',target);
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
async function listen(playback,code,stream,target='test',timeout=280000){
 requireCheck(relayMount(playback,code,'listen',target)===stream,'exact isolated listener grant');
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
// Clerk's production createSession endpoint intentionally refuses requests.
 // Redeem a one-use sign-in ticket via the official Frontend API on the exact
 // configured production domain. Testing token only applies to this synthetic
 // sign-in; neither production Test Mode nor protections are modified.
export async function productionFixtureSession(clerk,user,fetcher=fetch){
 const ticket=await clerk.signInTokens.createSignInToken({userId:user.id,expiresInSeconds:90});
 requireCheck(typeof ticket?.token==='string','production sign-in ticket');
 const testing=await clerk.testingTokens.createTestingToken();
 requireCheck(typeof testing?.token==='string','production automation testing token');
 try{
  const url=new URL('https://clerk.mypromises.xyz/v1/client/sign_ins');
  url.searchParams.set('__clerk_testing_token',testing.token);
  const response=await fetcher(url,{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000),
   headers:{'content-type':'application/x-www-form-urlencoded','origin':'https://app.mypromises.xyz','clerk-api-version':'2025-11-10'},
   body:new URLSearchParams({strategy:'ticket',ticket:ticket.token})});
  const data=await response.json().catch(()=>null);
  requireCheck(response.ok&&data?.response?.status==='complete'&&/^sess_[a-zA-Z0-9]+$/.test(data.response.created_session_id||''),'production ticket redemption');
  const session=await clerk.sessions.getSession(data.response.created_session_id);
  requireCheck(session?.userId===user.id&&session.status==='active'&&!session.actor&&session.id===data.response.created_session_id,'production verified fixture session');
  return session;
 }finally{
  // A redeemed sign-in token is already single-use. Revoke any unredeemed
  // token as best-effort; the fixture itself is erased in the outer finally.
  try{if(ticket.id)await clerk.signInTokens.revokeSignInToken(ticket.id);}catch{}
 }
}
export async function checkRelayHosted(env=process.env){
 if(!relayCheckEligible(env))return false;
 return runRelayHosted(env,'test');
}
export async function checkProductionRelayHosted(env=process.env){
 if(!productionRelayCheckEligible(env))return false;
 return runRelayHosted(env,'production');
}
async function runRelayHosted(env,target){
 const {host,media}=environments[target],production=target==='production';
 const pass=production?randomBytes(6).toString('hex'):null;
 let user,session,code,source,listener,heartbeat,heartbeatBusy=false,heartbeatFailure=false,stage='relay health',cleanup=true,passed=false;
 const clerk=createClerkClient({secretKey:env.CLERK_SECRET_KEY,publishableKey:env.CLERK_PUBLISHABLE_KEY});
 const token=randomUUID();
 async function call(path,body,auth=true,method='POST'){
  const jwt=auth?(await clerk.sessions.getToken(session.id,undefined,300)).jwt:null;
  const response=await fetch(host+path,{method,redirect:'error',cache:'no-store',headers:{'content-type':'application/json',...(jwt?{authorization:'Bearer '+jwt}:{}),'x-time-zone':'UTC'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});
  return {status:response.status,data:await response.json().catch(()=>null)};
 }
 const join=()=>call('/v1/live',{action:'join',code,token,...(pass?{pass}:{})},false);
 async function live(action,body={}){
  const response=await call('/v1/live',{action,code,...body});
  requireCheck(response.status===200,stage);
  return response.data;
 }
 try{
  if(production){stage='production free policy';const policy=await operationsRepository(database).policy();requireCheck(policy.pro===false,stage);stage='relay health';}
  const health=await fetch(media+'/healthz',{redirect:'error',signal:AbortSignal.timeout(12000)});
  requireCheck(health.status===204,stage);
  stage='synthetic Clerk identity';
  // example.com is reserved by RFC 2606 and Clerk documents that no
  // production email is sent to it (including new-device notifications).
  const fixtureID=randomUUID(),email='relay-qa-'+fixtureID+(production?'@example.com':'+clerk_test@example.com');
  const candidate=await clerk.users.createUser({emailAddress:[email],firstName:'Relay QA',lastName:'Fixture',skipPasswordRequirement:true,
   ...(production?{privateMetadata:{promisesRelayFixture:fixtureID}}:{publicMetadata:{adFree:true}})});
  requireCheck(candidate?.id&&candidate.emailAddresses?.some(x=>x.emailAddress===email)&&(!production||candidate.privateMetadata?.promisesRelayFixture===fixtureID),stage);
  user=candidate;
  session=production?await productionFixtureSession(clerk,user):await clerk.sessions.createSession({userId:user.id});
  requireCheck(session?.userId===user.id,stage);
  stage='synthetic consent';
  const terms=await call('/v1/operations',undefined,true,'GET');
  requireCheck(terms.status===200&&terms.data?.version,stage);
  const consent=await call('/v1/operations',{action:'consent',version:terms.data.version,accepted:true,privacy:true,training:false});
  requireCheck(consent.status===200,stage);
  stage='create isolated gathering';
  const created=await call('/v1/live',{action:'create',title:'Isolated relay QA fixture',moodId:'peaceful',requestId:randomUUID(),...(pass?{pass}:{})});
  requireCheck(created.status===200&&/^[A-Z0-9]{6}$/.test(created.data?.code)&&created.data.guestLimit===null&&(!production||created.data.restricted===true),stage);
  code=created.data.code;
  if(production){
   stage='private gathering admission';
   const outside=await call('/v1/live?code='+code,undefined,false,'GET');
   requireCheck(outside.status===200&&outside.data?.title==='Private gathering'&&outside.data.moodId===null&&!outside.data.playback,stage);
   const noPass=await call('/v1/live',{action:'join',code,token},false);
   requireCheck(noPass.status===200&&noPass.data?.needsPass===true&&!noPass.data.playback,stage);
   const pending=await join();
   requireCheck(pending.status===200&&pending.data?.pendingApproval===true&&pending.data.visitor&&!pending.data.playback,stage);
   await live('approveGuest',{listener:pending.data.visitor});
  }
  stage='open authenticated publisher';
  const grant=await live('openRelay',{licensed:true,mode:'phone'});
  source=socket(grant,code,undefined,target);
  await until(()=>source.onAir||source.closed,15000,stage);requireCheck(source.onAir&&!source.closed,stage);
  const stream=source.stream;
  stage='admission and actual audio';
  const admission=await join();
  requireCheck(admission.status===200&&admission.data?.admitted===true&&admission.data.relayResume===true&&admission.data.visitor,stage);
  const first=admission.data.playback,visitor=admission.data.visitor;
  listener=await listen(first,code,stream,target);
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
  source=socket(renewed,code,stream,target);
  await until(()=>source.onAir||source.closed,15000,stage);requireCheck(source.onAir&&!source.closed,stage);
  const expired=await fetch(first,{redirect:'error',signal:AbortSignal.timeout(10000)});
  requireCheck(expired.status===403,'expired listener capability rejected');
  const fresh=await join();
  requireCheck(fresh.status===200&&fresh.data?.admitted&&fresh.data.visitor===visitor&&fresh.data.playback!==first,stage);
  listener=await listen(fresh.data.playback,code,stream,target);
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
  if(production){
   stage='production signed-in profile PUT and Clerk sync';
   const saved=await call('/v1/me',{profile:{name:'QA Revised',country:'GB',age:30,gender:'undisclosed'}},true,'PUT');
   requireCheck(saved.status===200&&saved.data?.profile?.name==='QA Revised'&&saved.data?.profile?.country==='GB',stage);
   const read=await call('/v1/me',undefined,true,'GET');
   const directory=await clerk.users.getUser(user.id);
   requireCheck(read.status===200&&read.data?.profile?.name==='QA Revised'&&read.data?.profile?.country==='GB'&&
    directory.firstName==='QA Revised'&&directory.lastName==='Fixture'&&directory.privateMetadata?.promisesCountry==='GB'&&
    directory.privateMetadata?.promisesRelayFixture===user.privateMetadata.promisesRelayFixture,stage);
   const cleared=await call('/v1/me',{profile:{country:null}},true,'PUT');
   requireCheck(cleared.status===200&&(await clerk.users.getUser(user.id)).privateMetadata?.promisesCountry==null,'production optional country clear');
   console.log('Production QA: authenticated profile PUT/readback and real Clerk first-name/country + clearing = passed');
   stage='production ordinary member cannot access staff records';
   const denied=await call('/v1/staffMembers',undefined,true,'GET');
   requireCheck([401,403].includes(denied.status),stage);
   stage='production NKJV protected display disabled';
   const edition=await call('/v1/media?edition=NKJV&access=1',undefined,true,'GET');
   requireCheck(edition.status===200&&edition.data?.edition==='NKJV'&&edition.data?.available===false,stage);
   console.log('Production QA: ordinary staff denial and protected NKJV display remains disabled = passed');
  }
  passed=true;
 }catch(error){console.log('Relay hosted QA: blocked at '+(error?.label||stage));}
 finally{
  clearInterval(heartbeat);listener?.stop();source?.stop();
  if(code&&session&&!passed){try{const result=await call('/v1/live',{action:'end',code});requireCheck(result.status===200||result.status===410,'end fixture');}catch{cleanup=false;}}
  if(user){
   if(session)try{const privacy=privacyRepository(database),proof=randomBytes(32).toString('hex');
    const request=await privacy.request(user.id,proof);requireCheck(['issued','retry'].includes(request),'fixture erasure');
    requireCheck(await privacy.confirm(user.id,proof)==='erased','fixture erasure');
   }catch{cleanup=false;}
   try{if(session&&production)await clerk.sessions.revokeSession(session.id);}catch{cleanup=false;}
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
