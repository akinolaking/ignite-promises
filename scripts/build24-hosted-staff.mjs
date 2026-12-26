// Explicitly armed staging fixture only. No live keys, arbitrary hosts,
// Backend-created staff sessions, or identity impersonation.
import {randomUUID,randomBytes} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {emailCodeSessionAge} from '../server/modules/identity/providers/clerk.mjs';

const host='https://ignite-promises-testing.vercel.app',branch='feature/promises-build24-acceptance-20261226';
const labelPrefix='Build24 staff QA: ';
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const idPattern=/^user_[a-zA-Z0-9]+$/;
const emailPattern=/^b23-(admin|contributor|minister|warrior|requester|reader|tech|safety|reviewer)-([0-9a-f-]{36})\+clerk_test@example\.com$/;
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
   env.NEON_PROJECT_ID==='rough-queen-87958143'&&env.PROMISES_BUILD23_STAGE==='true'&&env.PROMISES_BUILD24_STAGE_QA==='true'&&
   env.PROMISES_BUILD23_STAFF_QA==='true'&&env.CLERK_SECRET_KEY?.startsWith('sk_test_')&&!!clerkDevHost(env.CLERK_PUBLISHABLE_KEY)&&
   URL.parse(env.DATABASE_URL)?.hostname.endsWith('.neon.tech')&&env.PROMISES_BILLING_MODE!=='live'&&env.CLERK_BILLING_ENABLED!=='true'&&
   (/^[a-f0-9]{40}$/.test(env.PROMISES_BUILD23_QA_EXPECTED_SHA||'')&&env.VERCEL_GIT_COMMIT_SHA===env.PROMISES_BUILD23_QA_EXPECTED_SHA);
  if(!scoped)return false;
  if(mode==='setup')return !env.PROMISES_SUPER_ADMINS&&(!env.PROMISES_STAFF_ADMIN_EMAILS||env.PROMISES_STAFF_ADMIN_EMAILS==='{}');
  if(['run','hold','seedui','recover'].includes(mode))return !!pinned(env)&&env.PROMISES_STAFF_EMAIL_SIGNIN==='true'&&env.PROMISES_ASSIGNED_STAFF_EMAIL_SIGNIN==='true'&&
    ['PROMISES_FEEDBACK_V1','PROMISES_TODAY_V2','PROMISES_PRAYER_BOARD_V3','PROMISES_DECISION_V3','PROMISES_FAITH_V3','PROMISES_MINISTRY_APPLICATION_V3'].every(k=>env[k]==='true');
  if(mode==='cleanup')return !!pinned(env)&&env.PROMISES_STAFF_EMAIL_SIGNIN==='true'&&env.PROMISES_ASSIGNED_STAFF_EMAIL_SIGNIN==='true';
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
// Respect Clerk's development email-code rate limits across all fixtures.
let lastPrepareAt=0;const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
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
 async function fapi(label,path,method='GET',fields={},retried=false){
  if(label==='prepare test email code'){
    const remaining=20000-(Date.now()-lastPrepareAt);if(remaining>0)await wait(remaining);
    lastPrepareAt=Date.now();
  }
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
  diagnostic(label,'HTTP '+res.status);
  if(res.status===429&&label==='prepare test email code'&&!retried){
    const header=res.headers.get('Retry-After');const seconds=header&&/^\d+$/.test(header)?Number(header):60;
    const delay=header&&!/^\d+$/.test(header)?Math.max(0,Date.parse(header)-Date.now()):seconds*1000;
    if(Number.isFinite(delay)&&delay<=120000){diagnostic('respect provider Retry-After','waiting');await wait(Math.max(delay,60000));return fapi(label,path,method,fields,true);}
  }
  ensure(res.ok);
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
const safeSqlState=error=>{
 const state=error?.code||error?.sourceError?.code;
 return typeof state==='string'&&/^[0-9A-Z]{5}$/.test(state)?state:'unavailable';
};
export function createRecoveryInventory(connect){
 // Existing runtime admin policies only, exact fixture email/user keys.
 // A caller cannot inventory an arbitrary account or list private content.
 async function contributorInventory(admin,fixture,diagnostic=()=>{}){
  const owned=verifiedFixture(admin.user,admin.email,'admin')&&ownedFixture(fixture.user,fixture.email,fixture.role);
  diagnostic('recovery scoped SQL identity binding',owned?'passed':'failed');ensure(owned);
  const q=await connect({userId:admin.user.id});
  let contributors,assignments;
  try{[,,contributors,assignments]=await q.transaction([
   q`SELECT set_config('app.today_role','admin',true)`,q`SELECT set_config('app.ops_role','admin',true)`,
   q`SELECT a.id,a.owner_id AS "ownerId",c.active,
    EXISTS(SELECT 1 FROM public.promises_faith_author_grants g WHERE g.contributor_id=a.id) AS granted,
    (SELECT coalesce(jsonb_agg(s.id),'[]'::jsonb) FROM public.promises_today_series s WHERE s.contributor_id=a.id AND s.status='published') AS series
    FROM public.promises_today_access a JOIN public.promises_today_contributors c USING(id) WHERE a.email=${fixture.email}`,
   q`SELECT invite_id AS id FROM public.promises_assignments WHERE user_id=${fixture.user.id}`
  ]);diagnostic('recovery scoped contributor and assignment SQL','passed')}
  catch(error){diagnostic('recovery scoped contributor and assignment SQL','SQLSTATE '+safeSqlState(error));throw Error('Recovery inventory failed')}
  const scoped=contributors.every(c=>c.ownerId===null||c.ownerId===fixture.user.id);
  diagnostic('recovery contributor ownership',scoped?'passed':'failed');ensure(scoped);
  return {contributors,assignments};
 }
 // The old harness could delete Clerk identity before revoking an unused
 // invitation. The only eligible orphan is a pending reserved example.com
 // address with the exact generated fixture UUID format and exact synthetic
 // profile name and ministry. Never query or mutate any claimed profile.
 async function orphanInvites(admin,diagnostic=()=>{}){
  ensure(verifiedFixture(admin.user,admin.email,'admin'));
  const q=await connect({userId:admin.user.id});
  let rows;try{[,rows]=await q.transaction([q`SELECT set_config('app.today_role','admin',true)`,
    q`SELECT a.id,a.email FROM public.promises_today_access a JOIN public.promises_today_contributors c USING(id)
    WHERE a.owner_id IS NULL AND NOT c.active AND c.ministry='Synthetic QA'
    AND c.name ~ '^QA Contributor [0-9a-f-]{36}$'
    AND a.email ~ '^b23-contributor-[0-9a-f-]{36}[+]clerk_test@example[.]com$' LIMIT 50`]);diagnostic('recovery scoped orphan invitation SQL','passed')}catch(error){diagnostic('recovery scoped orphan invitation SQL','SQLSTATE '+safeSqlState(error));throw Error('Orphan inventory failed')}
  return rows;
 }
 return {contributorInventory,orphanInvites};
}
async function dependencies(env){
 const [{createClerkClient},{neon},{scopedNeon},{privacyRepository}]=await Promise.all([import('@clerk/backend'),import('@neondatabase/serverless'),import('../db/scoped-neon.mjs'),import('../server/modules/identity/repository.mjs')]);
 const raw=neon(env.DATABASE_URL),connect=async ctx=>scopedNeon(raw,ctx,env),clerk=createClerkClient({secretKey:env.CLERK_SECRET_KEY,publishableKey:env.CLERK_PUBLISHABLE_KEY});
 const sql=await connect({userId:'build23_staff_qa_probe'});
 const [binding]=await sql`SELECT current_schema() AS schema,current_user AS role`;
 ensure(binding?.schema==='promises_edge'&&binding?.role==='promises_edge_app');
 const {contributorInventory,orphanInvites}=createRecoveryInventory(connect);
 return {clerk,privacy:privacyRepository(connect),contributorInventory,orphanInvites};
}
const paths=/^\/v1\/(?:config|staffMfa|operations|me|feedback(?:Staff)?|prayerBoard(?:Staff)?|notifications|ministry|cockpit|faith(?:Editorial)?|today(?:Editorial)?|staffMembers)(?:\?(?:scope=(?:public|votes)|offset=0&search=[a-zA-Z0-9%+._-]{1,100}))?$/;
const stamp=()=>new Date().toISOString().slice(0,10);
const friday=()=>{const d=new Date(new Date().toLocaleDateString('en-CA',{timeZone:'Europe/London'})+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+2)%7));return d.toISOString().slice(0,10)};
const once={ran:false};
export async function checkBuild23HostedStaff(env=process.env,{fetcher=fetch,makeDependencies=dependencies,log=console.log,runOnce=once,signIn=signInClerkEmailCode}={}){
 if(!staffQAEligible(env))return {status:'not-armed',passed:0,failed:0,blocked:0};
 if(runOnce.ran)throw Error('Staff QA already ran');runOnce.ran=true;
 const mode=env.PROMISES_BUILD23_STAFF_QA_MODE;
 const evidence=[],fixtures=[],cleanup=[];
 let clerk,privacy,contributorInventory,orphanInvites;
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
  const safeAction=typeof body?.action==='string'&&/^[A-Za-z]{1,30}$/.test(body.action)?' '+body.action:'';
  const label='API '+(f?.role||'public')+' '+method+' '+path.split('?')[0]+safeAction;
  let response;
  try{response=await fetcher(host+path,{method,headers,redirect:'error',cache:'no-store',...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)})}
  catch{log(labelPrefix+label+' = transport unavailable');throw Error('Hosted API unavailable')}
  log(labelPrefix+label+' = HTTP '+response.status);
  return {status:response.status,data:await response.json().catch(()=>null)};
 }
 const post=(f,path,action,fields={},staff=false)=>call(f,path,'POST',{action,...fields},staff);
 async function staff(f,path,action,fields={}){
  // A long suite must not extend staff age without another genuine email-code login.
  if(f?.session&&Date.now()-f.session.createdAt>=4*60000){await clerk.sessions.revokeSession(f.session.id);await session(f)}
  return action?post(f,path,action,fields,true):call(f,path,'GET',undefined,true);
 }
 async function create(role){
  const marker=randomUUID(),email='b23-'+role+'-'+marker+'+clerk_test@example.com';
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
 async function revokeFixtureSessions(f){
  ensure(ownedFixture(f.user,f.email,f.role));
  for(let i=0;i<10;i++){
   const page=await clerk.sessions.getSessionList({userId:f.user.id,status:'active',limit:25});
   ensure(Array.isArray(page?.data)&&page.data.every(s=>s.userId===f.user.id&&typeof s.id==='string'&&s.id.startsWith('sess_')));
   if(page.data.length===0)return;
   for(const s of page.data)await clerk.sessions.revokeSession(s.id);
   if(page.data.length<25)return;
  }
  throw Error('Synthetic session cleanup exceeds bound');
 }
 async function cleanupUser(f){
  ensure(ownedFixture(f.user,f.email,f.role));
  let erased=false;
  try{
   if(f.touched||['cleanup','recover','run','hold'].includes(mode)){
    const proof=randomBytes(32).toString('hex');
    const requested=await privacy.request(f.user.id,proof);
    log(labelPrefix+'privacy request '+f.role+' = '+(['issued','retry'].includes(requested)?'passed':'blocked'));
    ensure(['issued','retry'].includes(requested));
    const confirmation=await privacy.confirm(f.user.id,proof);
    log(labelPrefix+'privacy erasure '+f.role+' = '+(confirmation==='erased'?'passed':'failed'));
    ensure(confirmation==='erased');
   }
   erased=true;
  }finally{
   try{await revokeFixtureSessions(f);log(labelPrefix+'session revoke '+f.role+' = passed')}
   catch{log(labelPrefix+'session revoke '+f.role+' = failed');if(!erased)throw Error('Synthetic session cleanup failed')}
  }
  ensure(erased);
  try{const result=await clerk.users.deleteUser(f.user.id);ensure(result?.id===f.user.id)}
  catch(error){
   if(error?.status!==404)throw Error('Synthetic user deletion failed');
   try{await clerk.users.getUser(f.user.id);throw Error('Synthetic identity still exists')}catch(check){if(check?.status!==404)throw check}
  }
  log(labelPrefix+'Clerk identity deletion '+f.role+' = passed');
 }
 async function revokeOwnedContent(A,f){
  const data=await contributorInventory(A,f,(label,status)=>log(labelPrefix+label+' = '+status));
  for(const c of data.contributors){
   ensure(uuid.test(c.id)&&Array.isArray(c.series)&&c.series.every(id=>uuid.test(id)));
   for(const id of c.series)expect(await staff(A,'/v1/todayEditorial','retire',{id}));
   if(c.granted)expect(await staff(A,'/v1/faithEditorial','revoke',{id:c.id}));
   expect(await staff(A,'/v1/todayEditorial','revoke',{id:c.id}));
  }
  for(const a of data.assignments){ensure(uuid.test(a.id));expect(await staff(A,'/v1/cockpit','offboard',{id:a.id}))}
 }
 async function recoverPrevious(A){
  // Query only the dedicated staging prefix. Never record returned user
  // data. Re-read and validate exact fixture marker before any mutation.
  const ids=new Set();
  for(let offset=0;offset<500;offset+=50){
   const page=await clerk.users.getUserList({query:'b23-',limit:50,offset});
   ensure(Array.isArray(page?.data));
   for(const u of page.data){
    const email=u.emailAddresses?.[0]?.emailAddress,role=emailPattern.exec(email||'')?.[1];
    if(u.id!==A.user.id&&ownedFixture(u,email,role))ids.add(u.id);
   }
   if(page.data.length<50)break;
   if(offset===450)throw Error('Synthetic identity inventory exceeds bound');
  }
  let failed=false;
  for(const id of ids){
   let f;
   try{
    let user;
    try{user=await clerk.users.getUser(id);log(labelPrefix+'recovery exact Clerk fixture lookup = passed')}
    catch(error){log(labelPrefix+'recovery exact Clerk fixture lookup = HTTP '+httpCode(error?.status));throw error}
    const email=user.emailAddresses?.[0]?.emailAddress,role=emailPattern.exec(email||'')?.[1];
    const owned=ownedFixture(user,email,role);log(labelPrefix+'recovery exact fixture marker = '+(owned?'passed':'failed'));ensure(owned);f={user,email,role,session:null,touched:true};
    await revokeOwnedContent(A,f);await cleanupUser(f);
   }catch(error){
    if(error?.status===404&&!f)continue;
    failed=true;log(labelPrefix+'previous synthetic fixture cleanup = failed');
    if(f)try{await revokeFixtureSessions(f)}catch{}
   }
  }
  // The previous implementation could leave unused, inactive fixture
  // invitations after removing their test identity. Both profile and exact
  // reserved email must match; verify the Clerk account no longer exists.
  for(const invite of await orphanInvites(A,(label,status)=>log(labelPrefix+label+' = '+status))){
   try{
    ensure(uuid.test(invite.id)&&emailPattern.exec(invite.email)?.[1]==='contributor');
    const found=await clerk.users.getUserList({emailAddress:[invite.email],limit:2});
    ensure(Array.isArray(found.data)&&found.data.length===0);
    expect(await staff(A,'/v1/todayEditorial','revoke',{id:invite.id}));
    log(labelPrefix+'orphan synthetic pending invitation revoked = passed');
   }catch{failed=true;log(labelPrefix+'orphan synthetic pending invitation = blocked')}
  }
  log(labelPrefix+'previous synthetic fixture inventory count = '+ids.size);
  ensure(!failed);
 }
 let preserveAdmin=false,preserveFixtures=false;
 try{
  ({clerk,privacy,contributorInventory,orphanInvites}=await makeDependencies(env));tell('restricted staging schema and role','passed');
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
   async function held(role){
    const entry=JSON.parse(env.PROMISES_BUILD24_UI_FIXTURES||'{}')[role];
    ensure(idPattern.test(entry?.id||'')&&emailPattern.exec(entry?.email||'')?.[1]===role);
    const u=await clerk.users.getUser(entry.id);ensure(verifiedFixture(u,entry.email,role));
    const f={user:u,email:entry.email,role,session:null,touched:true};fixtures.push(f);
    await session(f);return f;
   }
   if(mode==='seedui'){
    preserveAdmin=true;preserveFixtures=true;
    const R=await held('requester'),M=await held('minister');
    const {createHash}=await import('node:crypto');
    const key=createHash('sha256').update(JSON.stringify([M.user.id,'QA Applicant','Synthetic staging church'])).digest('hex').slice(0,32);
    const member=expect(await call(R,'/v1/operations'));
    ensure(member.ministers.some(m=>m.key===key&&m.name==='QA Applicant'&&m.ministry==='Synthetic staging church'));
    const requestId=env.PROMISES_BUILD24_UI_REQUEST_ID;ensure(uuid.test(requestId||''));
    const request=expect(await post(R,'/v1/operations','care',{requestId,minister:key,adult:true,consent:true,message:'Synthetic Build24 minister inbox workflow. Please pray for patience.'}));
    ensure(uuid.test(request.id));
    const inbox=expect(await staff(M,'/v1/ministry'));
    const open=inbox.cases.find(c=>c.id===request.id);
    ensure(open?.status==='open'&&!open.message);
    tell('member-to-assigned-minister case submitted, verified hidden before acceptance','passed');
    log(labelPrefix+'UI_CASE '+JSON.stringify({id:request.id,requestId}));
   }else if(['run','hold','recover','cleanup'].includes(mode)){
    await init(A);
    const status=expect(await staff(A,'/v1/staffMfa'));ensure(status.state==='verified'&&status.method==='clerk_email_code'&&status.factorAge<5);
    tell('temporary pinned test admin genuine email-code authorization','passed');
    if(mode==='cleanup'&&env.PROMISES_BUILD24_UI_CASE_ID){
      await step('actual browser minister reply read back by original requester',async()=>{
        ensure(uuid.test(env.PROMISES_BUILD24_UI_CASE_ID));
        const R=await held('requester');
        const home=expect(await call(R,'/v1/operations'));
        const row=home.requests.find(c=>c.id===env.PROMISES_BUILD24_UI_CASE_ID);
        ensure(row?.reply==='Synthetic inbox reply verified in the browser.'&&['responded','closed'].includes(row.status));
      });
      // held() added already-known fixtures to the list; recoverPrevious
      // performs all exact marker-bound cleanup. Avoid duplicate deletion.
      for(let j=fixtures.length-1;j>=0;j--)if(fixtures[j]!==A)fixtures.splice(j,1);
    }
    await recoverPrevious(A);tell('previous synthetic fixtures and pending invitation recovery','passed');
    if(!['run','hold'].includes(mode)){preserveAdmin=mode==='recover';}
    else{
    const R=await create('requester'),W=await create('warrior'),C=await create('contributor'),M=await create('minister'),O=await create('reader'),T=await create('tech'),S=await create('safety'),I=await create('reviewer');
    for(const f of [R,W,C,M,O,T,S,I])await init(f);
    tell('eight fresh verified synthetic role/member accounts','passed');
    await step('administrator member directory exact identity, country, and member denial',async()=>{
      const path='/v1/staffMembers?offset=0&search='+encodeURIComponent(O.email);
      const data=expect(await staff(A,path)), own=data.users.find(x=>x.id===O.user.id);
      ensure(own&&own.country==='GB'&&own.verified===true&&own.protected===false&&!Object.hasOwn(own,'history')&&!Object.hasOwn(own,'reflection'));
      deny(await staff(O,path));deny(await staff(C,path));deny(await staff(W,path));
    });
    await step('three separate staff invitations, acceptance and restricted role queues',async()=>{
      for (const [f,scope] of [[T,'technical'],[S,'safeguarding'],[I,'reviewer']]){
       ensure(ownedFixture(f.user,f.email,f.role));const inv=expect(await staff(A,'/v1/cockpit','invite',{user:f.user.id,scope,name:'QA '+scope,verified:true,checked:scope==='safeguarding',days:1}));
       ensure(uuid.test(inv.id));
       cleanup.push(async()=>{expect(await staff(A,'/v1/cockpit','offboard',{id:inv.id}))});
       await clerk.sessions.revokeSession(f.session.id);await session(f);
       const mfa=expect(await staff(f,'/v1/staffMfa'));ensure(mfa.state==='verified'&&mfa.method==='clerk_email_code');
       const pending=expect(await staff(f,'/v1/cockpit'));ensure(pending.role==='invited'&&pending.invitation.id===inv.id);
       expect(await staff(f,'/v1/cockpit','acceptInvite',{id:inv.id,induction:true}));
       const home=expect(await staff(f,'/v1/cockpit'));ensure(home.role===scope&&!home.assignments&&!home.finance);
       deny(await staff(f,'/v1/staffMembers?offset=0&search='+encodeURIComponent(O.email)));
       deny(await staff(f,'/v1/cockpit','staffQueue',{scope:scope==='technical'?'safeguarding':'technical'}));
       deny(await staff(f,'/v1/cockpit','control',{provider:'pro',enabled:true}));
       deny(await call(f,'/v1/ministry'));
       if(scope==='technical'||scope==='safeguarding')ensure(expect(await staff(f,'/v1/cockpit','staffQueue',{scope})).role===scope);
      }
      deny(await staff(O,'/v1/cockpit'));
    });
    let contributorId,seriesId,faithId,warriorId,applicationId,inviteId,boardId,replyId,feedbackId;
    await step('feedback admin triage, consented reply, owner-only readback and withdrawal',async()=>{
     const feedback=expect(await post(R,'/v1/feedback','submit',{requestKey:'fixture-'+randomUUID(),category:'issue',message:'Synthetic staging review.',replyAllowed:true,build:'24',platform:'android',screen:'reading'})).item;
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
     let applyAttempted=false,inviteAttempted=false;
     // Every ministry operation has a fixed label and HTTP status. Never
     // emit a response body, identity, session token, or raw provider error.
     async function ministryStep(label,work,allowed=[200]){
      let result;try{result=await work()}catch{log(labelPrefix+'ministry '+label+' = transport unavailable');throw Error('Ministry transport failed')}
      log(labelPrefix+'ministry '+label+' = HTTP '+httpCode(result.status));
      ensure(allowed.includes(result.status));return result.data;
     }
     function shape(label,value){
      log(labelPrefix+'ministry '+label+' = '+(value?'passed':'failed'));ensure(value);
     }
     async function freshApplicant(label){
      if(M.session?.id){await clerk.sessions.revokeSession(M.session.id);M.session=null;}
      await session(M);log(labelPrefix+'ministry '+label+' = passed');
     }
     const applicant=(action,fields={})=>staff(M,'/v1/ministry',action,fields);
     // Register compensation before writes, so a lost receipt cannot leave
     // an orphan application or invitation. The target is always this run's
     // marker-verified synthetic minister, never a real account.
     cleanup.push(async()=>{
      ensure(ownedFixture(M.user,M.email,'minister'));
      if(inviteAttempted){
       const dash=await ministryStep('cleanup assignment readback',()=>staff(A,'/v1/cockpit'));
       const row=dash.assignments?.find(x=>x.user===M.user.id&&x.scope==='minister');
       if(row){
        shape('cleanup assignment is current fixture',uuid.test(row.id)&&row.approver===A.user.id&&(!inviteId||row.id===inviteId));
        await ministryStep('cleanup offboard fixture',()=>staff(A,'/v1/cockpit','offboard',{id:row.id}));
        const check=await ministryStep('cleanup verify offboard',()=>staff(A,'/v1/cockpit'));
        shape('cleanup assignment absent',!check.assignments?.some(x=>x.user===M.user.id&&x.scope==='minister'));
       }
      }
      if(applyAttempted){
       if(!M.session)await session(M);
       const pending=await ministryStep('cleanup own application readback',()=>applicant('application'));
       if(pending.application){
        const item=pending.application;
        shape('cleanup application is current fixture',uuid.test(item.id)&&item.name===form.name&&item.ministry===form.ministry&&['letter','directory'].includes(item.proof));
        await ministryStep('cleanup cancel own application',()=>applicant('cancelApplication',{id:item.id}));
        const check=await ministryStep('cleanup verify application absent',()=>applicant('application'));
        shape('cleanup application absent',check.application===null);
       }
      }
     });
     // The ordinary applicant gets a new genuine email-code session, not an
     // assigned-staff factor. The app sends this same staff hint header; the
     // server still authenticates applicant actions through its separate scope.
     await freshApplicant('fresh genuine applicant factor');
     const before=await ministryStep('read own application',()=>applicant('application'));
     shape('initial application absent',before.application===null);
     applyAttempted=true;
     applicationId=(await ministryStep('submit application',()=>applicant('apply',form))).id;
     shape('application receipt',uuid.test(applicationId));
     const pending=await ministryStep('application readback',()=>applicant('application'));
     shape('application is pending',pending.application?.id===applicationId&&!pending.application.correction);
     await ministryStep('ordinary applicant denied cockpit',()=>staff(M,'/v1/cockpit'),[401,403]);
     await ministryStep('administrator returns correction',()=>staff(A,'/v1/cockpit','returnApplication',{id:applicationId,reason:'affiliation'}));
     const corrected=await ministryStep('applicant reads correction',()=>applicant('application'));
     shape('correction readback',corrected.application?.id===applicationId&&corrected.application.correction==='affiliation');
     await ministryStep('cancel corrected application',()=>applicant('cancelApplication',{id:applicationId}));
     const cancelled=await ministryStep('cancel readback',()=>applicant('application'));shape('cancelled application absent',cancelled.application===null);
     applicationId=(await ministryStep('resubmit corrected application',()=>applicant('apply',{...form,proof:'directory'}))).id;
     shape('resubmission receipt',uuid.test(applicationId));
     inviteAttempted=true;
     inviteId=(await ministryStep('administrator creates invitation',()=>staff(A,'/v1/cockpit','invite',{user:M.user.id,scope:'minister',name:form.name,ministry:form.ministry,verified:true,checked:true,days:1,application:applicationId}))).id;
     shape('invitation receipt',uuid.test(inviteId));
     // Acceptance has the application's deliberately stricter five-minute
     // freshness rule. A new genuine sign-in after assignment proves the
     // assigned-staff eligible path independently of the applicant-only factor.
     await freshApplicant('fresh genuine invitee factor');
     const eligible=await ministryStep('invitee role verification',()=>staff(M,'/v1/staffMfa'));
     shape('invitee verified role factor',eligible.state==='verified'&&eligible.method==='clerk_email_code'&&eligible.factorAge<5);
     const invited=await ministryStep('applicant reads invitation',()=>staff(M,'/v1/ministry'));
     shape('invitation readback',invited.invitation?.id===inviteId);
     await ministryStep('accept invitation with induction',()=>staff(M,'/v1/ministry','acceptInvite',{id:inviteId,induction:true}));
     const inbox=await ministryStep('assigned minister inbox',()=>staff(M,'/v1/ministry'));
     shape('accepted ministry inbox',Array.isArray(inbox.cases));
     await ministryStep('unrelated account denied minister inbox',()=>staff(O,'/v1/ministry'),[401,403]);
    });
    await step('contributor actual claim and editor permission isolation',async()=>{
     const name='QA Contributor '+randomUUID();
     const invited=expect(await staff(A,'/v1/todayEditorial','invite',{name,email:C.email,ministry:'Synthetic QA'}));
     contributorId=invited.contributors.find(x=>x.name===name)?.id;log(labelPrefix+'contributor invitation readback = '+(uuid.test(contributorId)?'passed':'failed'));ensure(uuid.test(contributorId));
     cleanup.push(async()=>{expect(await staff(A,'/v1/todayEditorial','revoke',{id:contributorId}))});
     const contributorMfa=expect(await staff(C,'/v1/staffMfa'));log(labelPrefix+'invited contributor verification = '+(contributorMfa.state==='verified'?'verified':'not verified'));ensure(contributorMfa.state==='verified');
     const pending=expect(await staff(C,'/v1/todayEditorial'));log(labelPrefix+'contributor own invitation = '+(pending.invited===true?'passed':'failed'));ensure(pending.invited===true);
     const claimed=expect(await staff(C,'/v1/todayEditorial','claim'));const activated=claimed.contributors.some(x=>x.id===contributorId&&x.active);log(labelPrefix+'contributor active profile readback = '+(activated?'passed':'failed'));ensure(activated);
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
    if(mode==='hold'&&!evidence.some(x=>x.status==='failed')){
      // Hold disposable test identities for genuine browser/device sign-in.
      // Do not retain active sessions or log tokens. Explicit cleanup follows.
      preserveFixtures=true;preserveAdmin=true;
      log(labelPrefix+'UI_FIXTURES '+JSON.stringify(fixtures.map(f=>({role:f.role,id:f.user.id,email:f.email}))));
    }
    }
   }
  }
 }catch{tell('isolated preflight, genuine verification or fixture setup','failed')}
 finally{
  let failed=false;
  if(preserveFixtures){
    for(const f of fixtures)try{await revokeFixtureSessions(f)}catch{failed=true;log(labelPrefix+'held fixture session revoke failed')}
    tell('temporary marker-verified UI fixtures held without sessions',failed?'failed':'passed');
  }else{
  const A=fixtures.find(f=>f.role==='admin');
  for(const fn of cleanup.reverse())try{await fn()}catch{failed=true;log(labelPrefix+'fixture workflow cleanup = failed')}
  for(const f of fixtures.filter(x=>x!==A).reverse()){
   try{
    if(A?.session&&contributorInventory)await revokeOwnedContent(A,f);
    await cleanupUser(f);
   }catch{failed=true;log(labelPrefix+'fixture cleanup '+f.role+' = failed');try{await revokeFixtureSessions(f)}catch{}}
  }
  if(A){
   // Retain the precisely pinned administrator only when needed for explicit
   // recovery; always revoke its active genuine sessions on exit.
   const retain=preserveAdmin||mode!=='setup'&&(failed||evidence.some(x=>x.label==='isolated preflight, genuine verification or fixture setup'&&x.status==='failed'));
   try{
    if(retain){await revokeFixtureSessions(A);log(labelPrefix+'exact setup administrator retained without sessions = passed')}
    else await cleanupUser(A);
   }catch{failed=true;log(labelPrefix+'administrator fixture cleanup = failed')}
  }
  tell('synthetic fixture cleanup or retained exact setup administrator',failed?'failed':'passed');
  }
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
