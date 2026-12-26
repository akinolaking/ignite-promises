// Explicitly armed staging fixture only. No live keys, arbitrary hosts,
// Backend-created staff sessions, or identity impersonation.
import {randomUUID,randomBytes} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {emailCodeSessionAge} from '../server/modules/identity/providers/clerk.mjs';

const host='https://ignite-promises-testing.vercel.app',branch='feature/promises-build23-20261226';
const labelPrefix='Build23 staff QA: ';
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const idPattern=/^user_[a-zA-Z0-9]+$/;
const emailPattern=/^build23-staff-(admin|contributor|minister|warrior|requester|reader)-([0-9a-f-]{36})\+clerk_test@example\.com$/;
const ensure=(ok)=>{if(!ok)throw Error('Hosted staff QA assertion failed');};
function pinned(env){
 try{
  const id=env.PROMISES_SUPER_ADMINS, map=JSON.parse(env.PROMISES_STAFF_ADMIN_EMAILS||'{}'),email=map[id];
  return idPattern.test(id||'')&&Object.keys(map).length===1&&emailPattern.test(email||'')&&emailPattern.exec(email)[1]==='admin'?{id,email}:null;
 }catch{return null}
}
export function clerkDevHost(key){
 if(typeof key!=='string'||!key.startsWith('pk_test_'))return null;
 const decoded=Buffer.from(key.slice(8),'base64').toString();
 return /^[a-z0-9-]+\.clerk\.accounts\.dev\$$/.test(decoded)?'https://'+decoded.slice(0,-1):null;
}
export function staffQAEligible(env){
 try{
  const mode=env.PROMISES_BUILD23_STAFF_QA_MODE;
  const scoped=env.VERCEL_ENV==='production'&&env.VERCEL_PROJECT_ID==='prj_tmpdz7K6wMb7018FhHJ84eKOAO4b'&&
   env.VERCEL_PROJECT_PRODUCTION_URL===host.slice(8)&&env.VERCEL_GIT_COMMIT_REF===branch&&
   env.NEON_PROJECT_ID==='rough-queen-87958143'&&env.PROMISES_BUILD23_STAGE==='true'&&
   env.PROMISES_BUILD23_STAFF_QA==='true'&&env.CLERK_SECRET_KEY?.startsWith('sk_test_')&&!!clerkDevHost(env.CLERK_PUBLISHABLE_KEY)&&
   URL.parse(env.DATABASE_URL)?.hostname.endsWith('.neon.tech')&&env.PROMISES_BILLING_MODE!=='live'&&env.CLERK_BILLING_ENABLED!=='true'&&
   (!env.PROMISES_BUILD23_QA_EXPECTED_SHA||/^[a-f0-9]{40}$/.test(env.PROMISES_BUILD23_QA_EXPECTED_SHA)&&env.VERCEL_GIT_COMMIT_SHA===env.PROMISES_BUILD23_QA_EXPECTED_SHA);
  if(!scoped)return false;
  if(mode==='setup')return !env.PROMISES_SUPER_ADMINS&&(!env.PROMISES_STAFF_ADMIN_EMAILS||env.PROMISES_STAFF_ADMIN_EMAILS==='{}');
  if(mode==='run')return !!pinned(env)&&env.PROMISES_STAFF_EMAIL_SIGNIN==='true'&&env.PROMISES_ASSIGNED_STAFF_EMAIL_SIGNIN==='true'&&
    ['PROMISES_FEEDBACK_V1','PROMISES_TODAY_V2','PROMISES_PRAYER_BOARD_V3','PROMISES_DECISION_V3','PROMISES_FAITH_V3','PROMISES_MINISTRY_APPLICATION_V3'].every(k=>env[k]==='true');
  if(mode==='cleanup')return !!pinned(env);
  return false;
 }catch{return false}
}
function ownedFixture(u,email,role){
 const m=emailPattern.exec(email||'');
 return !!(m&&m[1]===role&&uuid.test(m[2])&&idPattern.test(u?.id||'')&&u.emailAddresses?.length===1&&
 u.emailAddresses[0].emailAddress===email&&u.privateMetadata?.promisesBuild23StaffFixture===role+':'+m[2]);
}
function verifiedFixture(u,email,role){
 return ownedFixture(u,email,role)&&u.emailAddresses[0].id===u.primaryEmailAddressId&&
 u.emailAddresses[0].verification?.status==='verified'&&!u.twoFactorEnabled;
}
const sessionsWithFapiToken=new WeakMap();
const httpCode=value=>Number.isInteger(value)&&value>=100&&value<=599?String(value):'unavailable';
// Official development email code test flow: Clerk Docs "Test emails and
// phones", "Testing", and Frontend API. A fresh FAPI client must complete
// the email-code verification; Backend session creation is never accepted.
export async function signInClerkEmailCode({env,clerk,user,email,fetcher=fetch,diagnostic=()=>{}}){
 const step=(label,condition)=>{diagnostic(label,condition?'passed':'failed');ensure(condition)};
 async function bapi(label,work){
  try{const x=await work();diagnostic(label,'passed');return x}
  catch(error){diagnostic(label,'HTTP '+httpCode(error?.status));throw Error('Clerk development step failed')}
 }
 step('fixture binding',!!clerkDevHost(env.CLERK_PUBLISHABLE_KEY)&&env.CLERK_SECRET_KEY.startsWith('sk_test_')&&verifiedFixture(user,email,emailPattern.exec(email)?.[1]));
 const origin=clerkDevHost(env.CLERK_PUBLISHABLE_KEY);
 let testToken=null,tokenAt=0;
 async function refreshTestingToken(){
  const result=await bapi('official testing token',()=>clerk.testingTokens.createTestingToken());
  testToken=result?.token;tokenAt=Date.now();step('testing token present',typeof testToken==='string'&&testToken.length>12);
 }
 await refreshTestingToken();
 let devJwt=null;
 const cookies=new Map();
 async function fapi(label,path,method='GET',fields={}){
  ensure(/^\/v1\/(?:dev_browser|client(?:\/sign_ins(?:\/sia_[A-Za-z0-9]+(?:\/(?:prepare_first_factor|attempt_first_factor))?)?|\/sessions\/sess_[A-Za-z0-9]+\/(?:touch|tokens))?)$/.test(path));
  if(Date.now()-tokenAt>45000)await refreshTestingToken();
  const url=new URL(path,origin);
  url.searchParams.set('__clerk_testing_token',testToken);
  url.searchParams.set('__clerk_api_version','2026-11-18');
  url.searchParams.set('_clerk_js_version','6.50.4');
  if(devJwt)url.searchParams.set('__clerk_db_jwt',devJwt);
  let headers={origin:host,accept:'application/json'};
  if(cookies.size)headers.cookie=[...cookies].map(([k,v])=>k+'='+v).join('; ');
  let body;
  if(method==='POST'){headers['content-type']='application/x-www-form-urlencoded';body=new URLSearchParams(fields)}
  let res;
  try{res=await fetcher(url,{method,headers,body,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)})}
  catch{diagnostic(label,'transport unavailable');throw Error('Clerk development transport failed')}
  diagnostic(label,'HTTP '+res.status);ensure(res.ok);
  const fresh=res.headers.get('Clerk-Db-Jwt');if(fresh)devJwt=fresh;
  for(const cookie of res.headers.getSetCookie?.()||[]){
   const pair=cookie.split(';',1)[0],idx=pair.indexOf('='),key=pair.slice(0,idx),value=pair.slice(idx+1);
   if(idx>0&&/^__client(?:_uat)?(?:_[a-zA-Z0-9]+)?$/.test(key)&&!/[;\r\n]/.test(value)){
    if(value)cookies.set(key,value);else cookies.delete(key);
   }
  }
  return res.json();
 }
 const browser=await fapi('dev browser creation','/v1/dev_browser','POST');
 devJwt=browser?.id||browser?.response?.id||devJwt;step('dev browser bound',typeof devJwt==='string'&&devJwt.length>10);
 await fapi('fresh Clerk client','/v1/client');
 const started=await fapi('sign-in attempt','/v1/client/sign_ins','POST',{identifier:email});
 const attempt=started.response||started;
 step('sign-in identifier accepted',/^sia_[A-Za-z0-9]+$/.test(attempt.id||''));
 const factor=attempt.supported_first_factors?.find(f=>f.strategy==='email_code'&&f.email_address_id===user.primaryEmailAddressId);
 step('verified primary email-code strategy available',!!factor?.email_address_id);
 await fapi('prepare test email code','/v1/client/sign_ins/'+attempt.id+'/prepare_first_factor','POST',{strategy:'email_code',email_address_id:factor.email_address_id});
 const verified=await fapi('attempt test email code','/v1/client/sign_ins/'+attempt.id+'/attempt_first_factor','POST',{strategy:'email_code',code:'424242'});
 const result=verified.response||verified;
 step('email-code sign-in completed',result.status==='complete'&&/^sess_[A-Za-z0-9]+$/.test(result.created_session_id||''));
 // The Clerk JS SDK setActive() calls session.touch with select_session.
 // Reproduce the documented session activation before reading the backend
 // client's last active session. This is not another authentication method.
 await fapi('activate verified session','/v1/client/sessions/'+result.created_session_id+'/touch','POST',{intent:'select_session'});
 const session=await bapi('provider session readback',()=>clerk.sessions.getSession(result.created_session_id));
 step('active non-actor session bound to fixture',session.userId===user.id&&!!session.clientId&&session.status==='active'&&!session.actor);
 const client=await bapi('provider client readback',()=>clerk.clients.getClient(session.clientId));
 step('single active email-code provider client',client?.lastAuthenticationStrategy==='email_code'&&client.sessions?.length===1&&client.lastActiveSessionId===session.id);
 function claims(jwt){
  try{return JSON.parse(Buffer.from(jwt.split('.')[1],'base64url').toString())}catch{return null}
 }
 function validJwt(jwt){const c=claims(jwt);return c?.sub===user.id&&c?.sid===session.id&&!c.act&&Number.isInteger(emailCodeSessionAge(session,client,c.fva?.[0]))}
 // Prefer the fresh token minted through the authenticated Frontend Client
 // used to perform the sign-in. Backend-minted JWTs are not evidence of a
 // first factor unless the provider retained a matching fva claim.
 let jwt=null;
 async function mint(){
  const minted=await fapi('verified client session token','/v1/client/sessions/'+session.id+'/tokens','POST',{});
  jwt=minted?.jwt||minted?.response?.jwt;
  step('verified client token has genuine first-factor age',typeof jwt==='string'&&validJwt(jwt));
  return jwt;
 }
 await mint();
 sessionsWithFapiToken.set(session,async()=>{
  const expiry=claims(jwt)?.exp;
  return typeof expiry==='number'&&expiry*1000>Date.now()+15000?jwt:mint();
 });
 return session;
}
async function dependencies(env){
 const [{createClerkClient},{neon},{scopedNeon},{privacyRepository}]=await Promise.all([import('@clerk/backend'),import('@neondatabase/serverless'),import('../db/scoped-neon.mjs'),import('../server/modules/identity/repository.mjs')]);
 const raw=neon(env.DATABASE_URL),connect=async ctx=>scopedNeon(raw,ctx,env),clerk=createClerkClient({secretKey:env.CLERK_SECRET_KEY,publishableKey:env.CLERK_PUBLISHABLE_KEY});
 const sql=await connect({userId:'build23_staff_qa_probe'});
 const [binding]=await sql`SELECT current_schema() AS schema,current_user AS role`;
 ensure(binding?.schema==='promises_edge'&&binding?.role==='promises_edge_app');
 return {clerk,privacy:privacyRepository(connect)};
}
const paths=/^\/v1\/(?:config|staffMfa|operations|me|feedback(?:Staff)?|prayerBoard(?:Staff)?|notifications|ministry|cockpit|faith(?:Editorial)?|today(?:Editorial)?)(?:\?scope=(?:public|votes))?$/;
const stamp=()=>new Date().toISOString().slice(0,10);
const friday=()=>{const d=new Date(new Date().toLocaleDateString('en-CA',{timeZone:'Europe/London'})+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+2)%7));return d.toISOString().slice(0,10)};
const once={ran:false};
export async function checkBuild23HostedStaff(env=process.env,{fetcher=fetch,makeDependencies=dependencies,log=console.log,runOnce=once,signIn=signInClerkEmailCode}={}){
 if(!staffQAEligible(env))return {status:'not-armed',passed:0,failed:0,blocked:0};
 if(runOnce.ran)throw Error('Staff QA already ran');runOnce.ran=true;
 const mode=env.PROMISES_BUILD23_STAFF_QA_MODE;
 const evidence=[],fixtures=[],cleanup=[];
 let clerk,privacy;
 const tell=(label,status)=>{evidence.push({label,status});log(labelPrefix+label+' = '+status)};
 const step=async(label,fn)=>{try{const x=await fn();tell(label,x==='blocked'?'blocked':'passed');return x}catch{tell(label,'failed');return undefined}};
 const expect=(result,status=200)=>{ensure(result.status===status);return result.data};
 const deny=(result,allowed=[401,403])=>ensure(allowed.includes(result.status));
 async function call(f,path,method='GET',body,staff=false){
  ensure(paths.test(path));
  let headers={'content-type':'application/json','x-time-zone':'UTC'};
  if(staff)headers['x-promises-staff-mfa']='1';
  if(f){
   ensure(f.session&&verifiedFixture(f.user,f.email,f.role));
   const mint=sessionsWithFapiToken.get(f.session);
   const jwt=mint?await mint():(await clerk.sessions.getToken(f.session.id,undefined,300))?.jwt;
   ensure(typeof jwt==='string'&&jwt.split('.').length===3);headers.authorization='Bearer '+jwt;f.touched=true;
  }
  const response=await fetcher(host+path,{method,headers,redirect:'error',cache:'no-store',...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});
  return {status:response.status,data:await response.json().catch(()=>null)};
 }
 const post=(f,path,action,fields={},staff=false)=>call(f,path,'POST',{action,...fields},staff);
 async function staff(f,path,action,fields={}){
  // A long suite must not extend staff age without another genuine email-code login.
  if(f?.session&&Date.now()-f.session.createdAt>=4*60000){await clerk.sessions.revokeSession(f.session.id);await session(f)}
  return action?post(f,path,action,fields,true):call(f,path,'GET',undefined,true);
 }
 async function create(role){
  const marker=randomUUID(),email='build23-staff-'+role+'-'+marker+'+clerk_test@example.com';
  let user;
  try{user=await clerk.users.createUser({emailAddress:[email],firstName:'QA',lastName:'Fixture',skipPasswordRequirement:true,privateMetadata:{promisesBuild23StaffFixture:role+':'+marker}});log(labelPrefix+'create synthetic identity = passed')}
  catch(error){log(labelPrefix+'create synthetic identity = HTTP '+httpCode(error?.status));throw Error('Synthetic fixture creation failed')}
  ensure(ownedFixture(user,email,role));const f={user,email,role,session:null,touched:false};fixtures.push(f);
  const verified=verifiedFixture(user,email,role);log(labelPrefix+'synthetic verified primary identity = '+(verified?'passed':'failed'));ensure(verified);return f;
 }
 async function session(f){f.session=await signIn({env,clerk,user:f.user,email:f.email,fetcher,diagnostic:(label,status)=>log(labelPrefix+label+' = '+status)})}
 async function init(f){
  await session(f);
  const terms=expect(await call(f,'/v1/operations'));
  ensure(typeof terms.version==='string');
  expect(await post(f,'/v1/operations','consent',{version:terms.version,accepted:true,privacy:true,training:false}));
  const p=expect(await call(f,'/v1/me','PUT',{profile:{name:'QA Fixture',age:30,country:'GB',gender:'undisclosed'}}));
  ensure(p.profile?.age===30);
 }
 async function cleanupUser(f){
  ensure(ownedFixture(f.user,f.email,f.role));
  if(f.touched||mode==='cleanup'||mode==='run'&&f.role==='admin'){
   const proof=randomBytes(32).toString('hex');
   ensure(['issued','retry'].includes(await privacy.request(f.user.id,proof)));
   ensure(await privacy.confirm(f.user.id,proof)==='erased');
  }
  if(f.session?.id)try{await clerk.sessions.revokeSession(f.session.id)}catch{}
  await clerk.users.deleteUser(f.user.id);
 }
 let preserveAdmin=false;
 try{
  ({clerk,privacy}=await makeDependencies(env));tell('restricted staging schema and role','passed');
  const config=expect(await call(null,'/v1/config'));ensure(config.clerkPublishableKey===env.CLERK_PUBLISHABLE_KEY);
  tell('live staging and exact Clerk development instance','passed');
  if(mode==='setup'){
   const admin=await create('admin');
   await session(admin);tell('genuine isolated email-code session, verified single-client strategy and token','passed');
   await clerk.sessions.revokeSession(admin.session.id);admin.session=null;
   preserveAdmin=true;
   // Only the disposable staging fixture identity is emitted, to allow a
   // temporary exact admin pin on this test project, not a credential.
   log(labelPrefix+'SETUP '+JSON.stringify({id:admin.user.id,email:admin.email}));
  }else{
   const pin=pinned(env),user=await clerk.users.getUser(pin.id);
   ensure(verifiedFixture(user,pin.email,'admin'));
   const A={user,email:pin.email,role:'admin',session:null,touched:false};fixtures.push(A);
   if(mode==='run'){
    await init(A);
    const status=expect(await staff(A,'/v1/staffMfa'));ensure(status.state==='verified'&&status.method==='clerk_email_code'&&status.factorAge<5);
    tell('temporary pinned test admin genuine email-code authorization','passed');
    const R=await create('requester'),W=await create('warrior'),C=await create('contributor'),M=await create('minister'),O=await create('reader');
    for(const f of [R,W,C,M,O])await init(f);
    tell('five fresh verified synthetic role/member accounts','passed');
    let contributorId,seriesId,faithId,warriorId,applicationId,inviteId,boardId,replyId,feedbackId;
    await step('feedback admin triage, consented reply, owner-only readback and withdrawal',async()=>{
     const feedback=expect(await post(R,'/v1/feedback','submit',{requestKey:'fixture-'+randomUUID(),category:'issue',message:'Synthetic staging review.',replyAllowed:true,build:'23',platform:'android',screen:'reading'})).item;
     ensure(uuid.test(feedback.id));feedbackId=feedback.id;
     cleanup.push(async()=>{expect(await post(R,'/v1/feedback','withdraw',{id:feedbackId}))});
     deny(await staff(O,'/v1/feedbackStaff'));
     const updated=expect(await staff(A,'/v1/feedbackStaff','triage',{id:feedbackId,status:'resolved',priority:'normal',assign:'me',reply:'Synthetic reply.'})).item;
     ensure(updated.status==='resolved'&&updated.reply==='Synthetic reply.');
     const own=expect(await call(R,'/v1/feedback'));ensure(own.items.find(i=>i.id===feedbackId)?.reply==='Synthetic reply.');
     ensure(!expect(await call(O,'/v1/feedback')).items.some(i=>i.id===feedbackId));
    });
    await step('prayer warrior approval, anonymous moderation and complete private prayer journey',async()=>{
     boardId=randomUUID();replyId=randomUUID();
     expect(await post(R,'/v1/prayerBoard','submit',{id:boardId,intention:'Please pray for patience.',category:'faith',confirmed:true,notify:true}));
     cleanup.push(async()=>{expect(await post(R,'/v1/prayerBoard','withdraw',{id:boardId}))});
     expect(await post(W,'/v1/prayerBoard','applyWarrior',{conduct:true,safeguarding:true}));
     warriorId=expect(await call(W,'/v1/prayerBoard')).warrior.id;ensure(uuid.test(warriorId));
     deny(await post(W,'/v1/prayerBoard','board'));
     deny(await post(W,'/v1/prayerBoard','approveWarrior',{id:warriorId,checked:true}));
     expect(await staff(A,'/v1/prayerBoardStaff','approveWarrior',{id:warriorId,checked:true}));
     cleanup.push(async()=>{expect(await staff(A,'/v1/prayerBoardStaff','revokeWarrior',{id:warriorId}))});
     expect(await staff(A,'/v1/prayerBoardStaff','approveRequest',{id:boardId,checked:true}));
     expect(await staff(A,'/v1/prayerBoardStaff','pin',{id:boardId}));
     const board=expect(await post(W,'/v1/prayerBoard','board')).board.find(x=>x.id===boardId);
     ensure(board?.pinned&&Object.keys(board).sort().join(',')==='category,expiresAt,id,intention,pinned'&&!JSON.stringify(board).includes(R.user.id));
     deny(await post(O,'/v1/prayerBoard','reply',{id:boardId,replyId,prayer:'Synthetic prayer.',refs:[],confirmed:true}));
     const ref='scripture:BSB:JHN:3:16:17';
     expect(await post(W,'/v1/prayerBoard','reply',{id:boardId,replyId,prayer:'May you know peace.',refs:[ref],confirmed:true}));
     expect(await post(W,'/v1/prayerBoard','reply',{id:boardId,replyId,prayer:'May you know peace.',refs:[ref],confirmed:true}));
     ensure(expect(await call(R,'/v1/prayerBoard')).requests.find(x=>x.id===boardId).replies.length===0);
     expect(await staff(A,'/v1/prayerBoardStaff','approveReply',{id:replyId,checked:true}));
     const received=expect(await call(R,'/v1/prayerBoard')).requests.find(x=>x.id===boardId).replies.find(x=>x.id===replyId);
     ensure(received.prayer==='May you know peace.'&&received.refs[0]===ref&&!received.finishedAt&&!received.linkedId&&!JSON.stringify(received).includes(W.user.id));
     deny(await post(O,'/v1/prayerBoard','finish',{id:replyId}));
     deny(await post(R,'/v1/prayerBoard','link',{id:replyId,linkId:'board-'+replyId}),[409]);
     expect(await post(R,'/v1/prayerBoard','finish',{id:replyId}));
     expect(await post(R,'/v1/prayerBoard','finish',{id:replyId}));
     expect(await post(R,'/v1/prayerBoard','link',{id:replyId,linkId:'board-'+replyId}));
     expect(await post(R,'/v1/prayerBoard','answered',{id:boardId,date:stamp(),testimony:'Synthetic testimony.',close:false}));
     const complete=expect(await call(R,'/v1/prayerBoard')).requests.find(x=>x.id===boardId);
     ensure(complete.testimony==='Synthetic testimony.'&&complete.replies[0].finishedAt&&complete.replies[0].linkedId==='board-'+replyId);
     ensure(!JSON.stringify(expect(await post(W,'/v1/prayerBoard','board'))).includes('Synthetic testimony.'));
     expect(await post(R,'/v1/prayerBoard','undo',{id:boardId}));
     ensure(!expect(await call(R,'/v1/prayerBoard')).requests.find(x=>x.id===boardId).answered);
    });
    await step('ministry genuine email-code application, correction, invitation and accepted role',async()=>{
     const form={name:'QA Applicant',ministry:'Synthetic staging church',proof:'letter',conduct:true,training:true};
     ensure(expect(await post(M,'/v1/ministry','application')).application===null);
     applicationId=expect(await post(M,'/v1/ministry','apply',form)).id;ensure(uuid.test(applicationId));
     deny(await staff(M,'/v1/cockpit'));
     expect(await staff(A,'/v1/cockpit','returnApplication',{id:applicationId,reason:'affiliation'}));
     ensure(expect(await post(M,'/v1/ministry','application')).application.correction==='affiliation');
     expect(await post(M,'/v1/ministry','cancelApplication',{id:applicationId}));
     applicationId=expect(await post(M,'/v1/ministry','apply',{...form,proof:'directory'})).id;
     inviteId=expect(await staff(A,'/v1/cockpit','invite',{user:M.user.id,scope:'minister',name:form.name,ministry:form.ministry,verified:true,checked:true,days:1,application:applicationId})).id;
     cleanup.push(async()=>{expect(await staff(A,'/v1/cockpit','offboard',{id:inviteId}))});
     const invited=expect(await staff(M,'/v1/ministry'));ensure(invited.invitation.id===inviteId);
     expect(await staff(M,'/v1/ministry','acceptInvite',{id:inviteId,induction:true}));
     ensure(Array.isArray(expect(await staff(M,'/v1/ministry')).cases));deny(await staff(O,'/v1/ministry'));
    });
    await step('contributor actual claim and editor permission isolation',async()=>{
     const name='QA Contributor '+randomUUID();
     const invited=expect(await staff(A,'/v1/todayEditorial','invite',{name,email:C.email,ministry:'Synthetic QA'}));
     contributorId=invited.contributors.find(x=>x.name===name)?.id;ensure(uuid.test(contributorId));
     cleanup.push(async()=>{expect(await staff(A,'/v1/todayEditorial','revoke',{id:contributorId}))});
     ensure(expect(await staff(C,'/v1/todayEditorial')).invited===true);
     const claimed=expect(await staff(C,'/v1/todayEditorial','claim'));ensure(claimed.contributors.some(x=>x.id===contributorId&&x.active));
     deny(await staff(O,'/v1/todayEditorial'));
    });
    await step('faith contributor grant, draft, approval, member read/save/follow and retire',async()=>{
     ensure(uuid.test(contributorId));expect(await staff(A,'/v1/faithEditorial','grant',{id:contributorId}));
     cleanup.push(async()=>{expect(await staff(A,'/v1/faithEditorial','revoke',{id:contributorId}))});
     faithId=randomUUID();
     const resource={kind:'article',title:'Synthetic QA faith article',summary:'Synthetic staging summary.',body:'Synthetic staging article for workflow verification.',topic:'Faith',references:['John 3:16'],rightsConfirmed:true};
     expect(await staff(C,'/v1/faithEditorial','draft',{requestId:faithId,resource}));
     ensure(!expect(await call(null,'/v1/faith?scope=public')).items.some(x=>x.id===faithId));
     expect(await staff(C,'/v1/faithEditorial','submit',{id:faithId,resource}));
     deny(await staff(C,'/v1/faithEditorial','publish',{id:faithId,reviewed:true,rights:true}));
     expect(await staff(A,'/v1/faithEditorial','publish',{id:faithId,reviewed:true,rights:true}));
     cleanup.push(async()=>{expect(await staff(A,'/v1/faithEditorial','retire',{id:faithId}))});
     const published=expect(await call(R,'/v1/faith')).items.find(x=>x.id===faithId);ensure(published?.contributorId===contributorId);
     ensure(expect(await post(R,'/v1/faith','save',{id:faithId})).bookmarks.includes(faithId));
     ensure(expect(await post(R,'/v1/faith','follow',{id:contributorId})).followed.includes(contributorId));
     ensure(!expect(await call(O,'/v1/faith')).bookmarks.includes(faithId));
     ensure(!expect(await post(R,'/v1/faith','unsave',{id:faithId})).bookmarks.includes(faithId));
     expect(await post(R,'/v1/faith','unfollow',{id:contributorId}));
    });
    await step('Today synthetic scheduled series, own votes, aggregate threshold and scoped editorial readback',async()=>{
     ensure(uuid.test(contributorId));const start=friday(),title='Synthetic Today '+randomUUID();
     const days=Array.from({length:7},(_,i)=>({topic:'Faith',title:'QA reading '+(i+1),reference:'John 3:16 (ASV)',scripture:'For God so loved the world.',excerpt:'Synthetic preview.',reflection:'Synthetic staging reflection for workflow verification.',prayer:'May we know peace.'}));
     const draft=expect(await staff(C,'/v1/todayEditorial','submit',{contributorId,title,days}));
     const fixtureSeries=draft.series.find(x=>x.title===title);seriesId=fixtureSeries?.id;ensure(uuid.test(seriesId));
     const fixtureCards=new Set(fixtureSeries.days.map(d=>d.id));ensure(fixtureCards.size===7&&[...fixtureCards].every(id=>uuid.test(id)));
     const admin=expect(await staff(A,'/v1/todayEditorial'));
     const occupied=admin.series.some(x=>x.start===start&&x.status==='published'&&x.isDefault);
     expect(await staff(A,'/v1/todayEditorial','publish',{id:seriesId,start,isDefault:!occupied,reviewed:true,rights:true}));
     cleanup.push(async()=>{expect(await staff(A,'/v1/todayEditorial','retire',{id:seriesId}))});
     const fixtureVoters=new Map();
     async function readFixture(f){
      // If the testing calendar already has a shared default, follow the
      // synthetic contributor before any Today assignment. Never vote for
      // or retire an existing published item to force an aggregate result.
      const feed=occupied?expect(await post(f,'/v1/today','follow',{id:contributorId})):expect(await call(f,'/v1/today'));
      for(const slot of feed.slots){
       if(!fixtureCards.has(slot.card?.id))continue;
       if(!fixtureVoters.has(slot.card.id))fixtureVoters.set(slot.card.id,[]);
       fixtureVoters.get(slot.card.id).push(f);
      }
     }
     for(const f of [R,W,C,M,O,A])await readFixture(f);
     let best=()=>[...fixtureVoters].sort((a,b)=>b[1].length-a[1].length)[0];
     // In occupied calendars, a deterministic daily allocation may assign
     // different content to each reader. Use at most four extra test users.
     for(let i=0;occupied&&(best()?.[1].length||0)<5&&i<4;i++){
      const extra=await create('reader');await init(extra);await readFixture(extra);
     }
     const chosen=best();if(!chosen)return 'blocked';
     const [cardId,votes]=chosen;
     for(const [i,f] of votes.entries()){
      const own=expect(await post(f,'/v1/today',i===0?'voteDown':'voteUp',{id:cardId}));
      ensure(own.votes.some(x=>x.id===cardId));
     }
     const aggregate=expect(await staff(C,'/v1/todayEditorial')).insights.find(x=>x.cardId===cardId);
     ensure(aggregate);
     if(votes.length<5){ensure(aggregate.up===null&&aggregate.down===null);return 'blocked'}
     ensure(aggregate.up===votes.length-1&&aggregate.down===1);
     const administrator=expect(await staff(A,'/v1/todayEditorial')).insights.find(x=>x.cardId===cardId);
     ensure(administrator.up===aggregate.up&&administrator.down===aggregate.down);
     deny(await staff(O,'/v1/todayEditorial'));
     for(const f of votes)expect(await post(f,'/v1/today','clearVote',{id:cardId}));
    });
   }
  }
 }catch{tell('isolated preflight, genuine verification or fixture setup','failed')}
 finally{
  let failed=false;
  for(const fn of cleanup.reverse())try{await fn()}catch{failed=true}
  for(const f of fixtures.reverse()){
   if(preserveAdmin&&f.role==='admin')continue;
   try{await cleanupUser(f)}catch{failed=true}
  }
  tell('synthetic fixture cleanup or retained exact setup administrator',failed?'failed':'passed');
 }
 const result={status:evidence.some(x=>x.status==='failed')?'failed':evidence.some(x=>x.status==='blocked')?'partial':'passed',passed:evidence.filter(x=>x.status==='passed').length,failed:evidence.filter(x=>x.status==='failed').length,blocked:evidence.filter(x=>x.status==='blocked').length};
 log(labelPrefix+result.status+' ('+result.passed+' passed, '+result.failed+' failed, '+result.blocked+' blocked)');
 if(result.failed)throw Error('Hosted staff QA failed closed; inspect fixed check labels.');
 return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const r=await checkBuild23HostedStaff();
 if(r.status==='not-armed')throw Error('Staff QA is not explicitly armed for exact isolated project.');
}
