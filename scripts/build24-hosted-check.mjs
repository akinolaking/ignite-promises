// One-shot, explicitly armed Build23 QA on the existing isolated Vercel
// project. This file never accepts an arbitrary host, real member identity,
// live Clerk key, or production admin role. Only fixed synthetic text is sent.
import {randomUUID,randomBytes} from 'node:crypto';
import {pathToFileURL} from 'node:url';

export const BUILD23_QA_HOST='https://ignite-promises-testing.vercel.app';
export const BUILD23_QA_BRANCH='feature/promises-build24-acceptance-20261226';
const gates=['PROMISES_FEEDBACK_V1','PROMISES_TODAY_V2','PROMISES_DECISION_V3','PROMISES_MINISTRY_APPLICATION_V3','PROMISES_PRAYER_BOARD_V3','PROMISES_FAITH_V3'];
export const build23HostedEligible=env=>{
 try{
  return env.VERCEL_ENV==='production'&&env.VERCEL_PROJECT_ID==='prj_tmpdz7K6wMb7018FhHJ84eKOAO4b'&&
   env.VERCEL_PROJECT_PRODUCTION_URL==='ignite-promises-testing.vercel.app'&&env.NEON_PROJECT_ID==='rough-queen-87958143'&&
   env.VERCEL_GIT_COMMIT_REF===BUILD23_QA_BRANCH&&env.PROMISES_BUILD23_STAGE==='true'&&env.PROMISES_BUILD24_STAGE_QA==='true'&&env.PROMISES_BUILD23_HOSTED_QA==='true'&&
   gates.every(k=>env[k]==='true')&&env.CLERK_SECRET_KEY?.startsWith('sk_test_')&&env.CLERK_PUBLISHABLE_KEY?.startsWith('pk_test_')&&
   URL.parse(env.DATABASE_URL)?.hostname.endsWith('.neon.tech')&&env.PROMISES_BILLING_MODE!=='live'&&env.CLERK_BILLING_ENABLED!=='true'&&
   (/^[a-f0-9]{40}$/.test(env.PROMISES_BUILD23_QA_EXPECTED_SHA||'')&&env.VERCEL_GIT_COMMIT_SHA===env.PROMISES_BUILD23_QA_EXPECTED_SHA);
 }catch{return false;}
};
const paths=/^\/v1\/(config|operations|me|feedback(?:Staff)?|prayerBoard(?:Staff)?|ministry|faith(?:Editorial)?|today(?:Editorial)?)(?:\?scope=(?:public|votes))?$/;
const isId=x=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const ensure=(condition)=>{if(!condition)throw Error('Assertion failed');};
const expect=(result,status)=>{ensure(result.status===status);return result.data;};
const deny=(result,allowed=[401,403])=>ensure(allowed.includes(result.status));
const singleton={ran:false};
const fixed={
 feedback:'Synthetic Build23 verification feedback. No response is needed.',
 prayer:'Please pray for patience.',
 followup:'Please help me grow in faith.'
};
async function makeDependencies(env){
 const [{createClerkClient},{neon},{scopedNeon},{privacyRepository}]=await Promise.all([
  import('@clerk/backend'),import('@neondatabase/serverless'),import('../db/scoped-neon.mjs'),import('../server/modules/identity/repository.mjs')
 ]);
 const sql=neon(env.DATABASE_URL),connect=async context=>scopedNeon(sql,context,env);
 const preflight=async()=>{
   const scoped=await connect({userId:'build23_qa_binding_probe'});
   const [actual]=await scoped`SELECT current_schema() AS schema,current_user AS role`;
   ensure(actual?.schema==='promises_edge'&&actual?.role==='promises_edge_app');
 };
 return {clerk:createClerkClient({secretKey:env.CLERK_SECRET_KEY,publishableKey:env.CLERK_PUBLISHABLE_KEY}),privacy:privacyRepository(connect),preflight};
}
export async function checkBuild23Hosted(env=process.env,{fetcher=fetch,dependencies=makeDependencies,log=console.log,once=singleton}={}){
 if(!build23HostedEligible(env))return {status:'not-armed',passed:0,failed:0,blocked:0};
 if(once.ran)throw Error('Build23 hosted QA already ran in this process');
 once.ran=true;
 const evidence=[],fixtures=[];
 let cleanupFailures=0;
 const tell=(label,status)=>{evidence.push({label,status});log('Build24 hosted QA: '+label+' = '+status);};
 let clerk,privacy;
 // Only fixed labels are ever printed. Errors from external APIs or private
 // responses can include identity or payload data and are not logged.
 const step=async(label,fn)=>{
   try{const result=await fn();tell(label,result==='blocked'?'blocked':'passed');return result;}
   catch{tell(label,'failed');return undefined;}
 };
 async function call(fixture,path,method='GET',body){
   if(!paths.test(path))throw Error('Unexpected QA endpoint');
   let headers={'content-type':'application/json','x-time-zone':'UTC'};
   if(fixture){
     const {jwt}=await clerk.sessions.getToken(fixture.session.id,undefined,300);
     ensure(typeof jwt==='string'&&jwt.split('.').length===3);
     headers={...headers,authorization:'Bearer '+jwt};
     fixture.touched=true;
   }
   const response=await fetcher(BUILD23_QA_HOST+path,{method,headers,redirect:'error',cache:'no-store',
     ...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});
   return {status:response.status,data:await response.json().catch(()=>null)};
 }
 const post=(fixture,path,action,fields={})=>call(fixture,path,'POST',{action,...fields});
 async function createFixture(){
   const marker=randomUUID(),email='build23-qa-'+marker+'+clerk_test@example.com';
   const user=await clerk.users.createUser({emailAddress:[email],firstName:'QA',lastName:'Fixture',skipPasswordRequirement:true,privateMetadata:{promisesBuild23Fixture:marker}});
   // Never erase an identity that cannot be proved to be this invocation's
   // returned synthetic fixture. A marker allows manual review on failure.
   if(!(user?.id&&user.emailAddresses?.some(e=>e.emailAddress===email)&&user.privateMetadata?.promisesBuild23Fixture===marker)){if(user?.id)cleanupFailures++;throw Error('Synthetic fixture identity could not be confirmed');}
   const fixture={user,session:null,touched:false};
   fixtures.push(fixture);
   const session=await clerk.sessions.createSession({userId:user.id});
   ensure(session?.id&&session.userId===user.id&&session.status==='active'&&!session.actor);
   fixture.session=session;
   const terms=expect(await call(fixture,'/v1/operations'),200);
   ensure(typeof terms?.version==='string'&&terms.version.length>0);
   expect(await post(fixture,'/v1/operations','consent',{version:terms.version,accepted:true,privacy:true,training:false}),200);
   const profile=expect(await call(fixture,'/v1/me','PUT',{profile:{name:'QA Fixture',age:30,country:'GB',gender:'undisclosed'}}),200);
   ensure(profile?.profile?.name==='QA Fixture'&&profile.profile.age===30);
   return fixture;
 }
 try{
   const deps=await dependencies(env);({clerk,privacy}=deps);
   await deps.preflight();tell('restricted staging schema and role','passed');
   const config=expect(await call(null,'/v1/config'),200);
   ensure(config?.clerkPublishableKey===env.CLERK_PUBLISHABLE_KEY&&config.clerkPublishableKey.startsWith('pk_test_'));
   tell('live staging hostname and exact Clerk test instance','passed');
   const a=await createFixture(),b=await createFixture();
   tell('two disposable signed-in Clerk test members and consent/profile readback','passed');

   await step('feedback authentication',async()=>deny(await call(null,'/v1/feedback')));
   await step('feedback submit, repeat receipt, member readback, owner isolation and withdraw',async()=>{
     const requestKey='fixture-'+randomUUID(),body={requestKey,category:'issue',message:fixed.feedback,replyAllowed:false,build:'24',platform:'android',screen:'reading'};
     const first=expect(await post(a,'/v1/feedback','submit',body),200)?.item;
     ensure(isId(first?.id)&&first.message===body.message&&first.replyAllowed===false);
     const again=expect(await post(a,'/v1/feedback','submit',body),200)?.item;
     ensure(again?.id===first.id);
     const own=expect(await call(a,'/v1/feedback'),200);
     ensure(own.items.filter(item=>item.id===first.id).length===1);
     const other=expect(await call(b,'/v1/feedback'),200);
     ensure(!other.items.some(item=>item.id===first.id));
     deny(await post(b,'/v1/feedback','withdraw',{id:first.id}),[403,404]);
     const removed=expect(await post(a,'/v1/feedback','withdraw',{id:first.id}),200)?.item;
     ensure(removed?.id===first.id&&removed.status==='withdrawn'&&removed.message===null&&removed.reply===null);
   });
   await step('ordinary member denied feedback staff queue',async()=>deny(await call(a,'/v1/feedbackStaff')));

   await step('anonymous prayer request authentication and pending private lifecycle',async()=>{
     deny(await call(null,'/v1/prayerBoard'));
     const id=randomUUID(),body={id,intention:fixed.prayer,category:'faith',confirmed:true,notify:false};
     const created=expect(await post(a,'/v1/prayerBoard','submit',body),200);
     ensure(created?.saved===true&&created.id===id);
     const repeat=expect(await post(a,'/v1/prayerBoard','submit',body),200);
     ensure(repeat?.saved===true&&repeat.id===id);
     const own=expect(await call(a,'/v1/prayerBoard'),200),other=expect(await call(b,'/v1/prayerBoard'),200);
     const row=own.requests.find(item=>item.id===id);
     ensure(row?.status==='pending'&&own.requests.filter(item=>item.id===id).length===1&&!other.requests.some(item=>item.id===id));
     deny(await post(b,'/v1/prayerBoard','board'),[403]);
     deny(await post(b,'/v1/prayerBoard','answered',{id,date:new Date().toISOString().slice(0,10),testimony:'',close:false}),[403,404]);
     deny(await post(b,'/v1/prayerBoard','withdraw',{id}),[403,404]);
     expect(await post(a,'/v1/prayerBoard','withdraw',{id}),200);
     const after=expect(await call(a,'/v1/prayerBoard'),200);
     ensure(!after.requests.some(item=>item.id===id)||after.requests.find(item=>item.id===id)?.status==='withdrawn');
   });
   await step('prayer warrior application pending without self-approval or board access',async()=>{
     expect(await post(b,'/v1/prayerBoard','applyWarrior',{conduct:true,safeguarding:true}),200);
     const warrior=expect(await call(b,'/v1/prayerBoard'),200)?.warrior;
     ensure(isId(warrior?.id)&&warrior.status==='pending');
     deny(await post(b,'/v1/prayerBoard','board'),[403]);
     deny(await post(b,'/v1/prayerBoard','approveWarrior',{id:warrior.id,checked:true}),[403]);
     expect(await post(b,'/v1/prayerBoard','withdrawWarrior'),200);
     const result=expect(await call(b,'/v1/prayerBoard'),200);
     ensure(!result.warrior||result.warrior.status!=='pending');
   });
   await step('private decision backup and voluntarily requested follow-up withdrawal',async()=>{
     const date=new Date().toISOString().slice(0,10);
     expect(await post(a,'/v1/prayerBoard','decisionSave',{date,confirmed:true}),200);
     const own=expect(await post(a,'/v1/prayerBoard','decisionLoad'),200);
     ensure(own.milestone?.recorded===true&&own.milestone.date===date);
     ensure(expect(await post(b,'/v1/prayerBoard','decisionLoad'),200).milestone===null);
     const id=randomUUID();
     expect(await post(a,'/v1/prayerBoard','salvationFollowup',{id,message:fixed.followup,window:'Morning',confirmed:true}),200);
     const result=expect(await post(a,'/v1/prayerBoard','decisionLoad'),200);
     ensure(result.followups.some(item=>item.id===id));
     deny(await post(b,'/v1/prayerBoard','withdrawFollowup',{id}),[403,404,409]);
     expect(await post(a,'/v1/prayerBoard','withdrawFollowup',{id}),200);
     ensure(expect(await post(a,'/v1/prayerBoard','decisionLoad'),200).followups.find(item=>item.id===id)?.status==='withdrawn');
     expect(await post(a,'/v1/prayerBoard','decisionDelete'),200);
     ensure(expect(await post(a,'/v1/prayerBoard','decisionLoad'),200).milestone===null);
   });
   await step('ordinary member denied prayer board staff queue',async()=>deny(await call(a,'/v1/prayerBoardStaff')));
   await step('synthetic backend session cannot bypass ministry application verification',async()=>deny(await post(a,'/v1/ministry','application'),[401,403]));

   await step('faith public and private member routes and unavailable item denial',async()=>{
     const pub=expect(await call(null,'/v1/faith?scope=public'),200);
     ensure(Array.isArray(pub.items)&&Array.isArray(pub.bookmarks)&&pub.bookmarks.length===0&&Array.isArray(pub.followed)&&pub.followed.length===0&&pub.canAuthor!==true);
     deny(await call(null,'/v1/faith'));
     const home=expect(await call(a,'/v1/faith'),200);
     ensure(Array.isArray(home.items)&&Array.isArray(home.bookmarks)&&Array.isArray(home.followed));
     deny(await post(a,'/v1/faith','save',{id:randomUUID()}),[403,404,409]);
   });
   await step('faith published item save, follow and account-only readback',async()=>{
     const home=expect(await call(a,'/v1/faith'),200);
     const item=home.items.find(item=>isId(item.id)&&isId(item.contributorId));
     if(!item)return 'blocked';
     ensure(expect(await post(a,'/v1/faith','save',{id:item.id}),200).bookmarks.includes(item.id));
     ensure(expect(await post(a,'/v1/faith','save',{id:item.id}),200).bookmarks.filter(id=>id===item.id).length===1);
     ensure(expect(await post(a,'/v1/faith','follow',{id:item.contributorId}),200).followed.includes(item.contributorId));
     const outsider=expect(await call(b,'/v1/faith'),200);
     ensure(!outsider.bookmarks.includes(item.id)&&!outsider.followed.includes(item.contributorId));
     ensure(!expect(await post(a,'/v1/faith','unsave',{id:item.id}),200).bookmarks.includes(item.id));
     ensure(!expect(await post(a,'/v1/faith','unfollow',{id:item.contributorId}),200).followed.includes(item.contributorId));
   });
   await step('ordinary member denied faith editorial workspace',async()=>deny(await call(a,'/v1/faithEditorial')));

   await step('Today member vote authentication, unavailable card denial and seven-slot feed',async()=>{
     deny(await post(null,'/v1/today','voteUp',{id:randomUUID()}));
     deny(await post(a,'/v1/today','voteUp',{id:randomUUID()}),[409]);
     const feed=expect(await call(a,'/v1/today'),200);
     ensure(Array.isArray(feed.slots)&&feed.slots.length===7);
   });
   await step('Today delivered card vote, duplicate, change, own readback and clear',async()=>{
     const feed=expect(await call(a,'/v1/today'),200);
     const card=feed.slots.map(slot=>slot.card).find(card=>isId(card?.id));
     if(!card)return 'blocked';
     let voted=expect(await post(a,'/v1/today','voteUp',{id:card.id}),200);
     ensure(voted.votes.some(v=>v.id===card.id&&v.direction==='up'));
     voted=expect(await post(a,'/v1/today','voteUp',{id:card.id}),200);
     ensure(voted.votes.filter(v=>v.id===card.id&&v.direction==='up').length===1);
     voted=expect(await post(a,'/v1/today','voteDown',{id:card.id}),200);
     ensure(voted.votes.some(v=>v.id===card.id&&v.direction==='down')&&!voted.votes.some(v=>v.id===card.id&&v.direction==='up'));
     const own=expect(await call(a,'/v1/today?scope=votes'),200),other=expect(await call(b,'/v1/today?scope=votes'),200);
     ensure(own.votes.some(v=>v.id===card.id&&v.direction==='down')&&!other.votes.some(v=>v.id===card.id));
     const cleared=expect(await post(a,'/v1/today','clearVote',{id:card.id}),200);
     ensure(!cleared.votes.some(v=>v.id===card.id));
   });
   await step('ordinary member denied Today contributor insights workspace',async()=>deny(await call(a,'/v1/todayEditorial')));
   tell('staff-verified workflow approvals, editorial aggregates and full prayer responder delivery require authorized role fixtures','blocked');
 }catch{tell('staging preflight or synthetic identity setup','failed');}
 finally{
   for(const f of fixtures.reverse()){
     let erased=!f.touched;
     try{
       if(f.touched){
         const proof=randomBytes(32).toString('hex');
         ensure(['issued','retry'].includes(await privacy.request(f.user.id,proof)));
         ensure(await privacy.confirm(f.user.id,proof)==='erased');
         erased=true;
       }
     }catch{erased=false;}
     try{if(f.session?.id)await clerk.sessions.revokeSession(f.session.id);}catch{if(!erased)cleanupFailures++;}
     if(erased){
       try{await clerk.users.deleteUser(f.user.id);}catch{cleanupFailures++;}
     }else{
       // Preserve the reviewed synthetic fixture identity for a scoped
       // retry via the private marker, rather than orphaning its DB rows.
       cleanupFailures++;
     }
   }
   tell('synthetic privacy erasure and Clerk fixture cleanup',cleanupFailures?'failed':'passed');
 }
 const result={status:evidence.some(x=>x.status==='failed')?'failed':evidence.some(x=>x.status==='blocked')?'partial':'passed',
   passed:evidence.filter(x=>x.status==='passed').length,failed:evidence.filter(x=>x.status==='failed').length,
   blocked:evidence.filter(x=>x.status==='blocked').length,evidence};
 log('Build24 hosted QA: '+result.status+' ('+result.passed+' passed, '+result.failed+' failed, '+result.blocked+' blocked)');
 if(result.failed)throw Error('Build23 hosted QA failed; review fixed check labels and cleanup before release');
 return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const result=await checkBuild23Hosted();
 if(result.status==='not-armed')throw Error('Build23 hosted QA is not explicitly armed for the exact isolated project');
}
