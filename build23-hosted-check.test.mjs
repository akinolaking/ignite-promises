import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {build23HostedEligible,checkBuild23Hosted,BUILD23_QA_BRANCH,BUILD23_QA_HOST} from './scripts/build23-hosted-check.mjs';

const eligible={
 VERCEL_ENV:'production',VERCEL_PROJECT_ID:'prj_tmpdz7K6wMb7018FhHJ84eKOAO4b',VERCEL_PROJECT_PRODUCTION_URL:'ignite-promises-testing.vercel.app',
 NEON_PROJECT_ID:'rough-queen-87958143',VERCEL_GIT_COMMIT_REF:BUILD23_QA_BRANCH,PROMISES_BUILD23_STAGE:'true',PROMISES_BUILD23_HOSTED_QA:'true',
 PROMISES_FEEDBACK_V1:'true',PROMISES_TODAY_V2:'true',PROMISES_DECISION_V3:'true',PROMISES_MINISTRY_APPLICATION_V3:'true',PROMISES_PRAYER_BOARD_V3:'true',PROMISES_FAITH_V3:'true',
 CLERK_SECRET_KEY:'sk_test_synthetic_only',CLERK_PUBLISHABLE_KEY:'pk_test_synthetic_only',DATABASE_URL:'postgresql://fixture@fixture.neon.tech/test',
 PROMISES_BUILD23_QA_EXPECTED_SHA:'a'.repeat(40),VERCEL_GIT_COMMIT_SHA:'a'.repeat(40)
};
test('hosted QA guard refuses wrong project/host/branch, live credentials, unchecked source, disabled flags and live billing without creating any fixture',async()=>{
 assert.ok(build23HostedEligible(eligible));
 const refused=[{VERCEL_PROJECT_PRODUCTION_URL:'mypromises.xyz'},{VERCEL_PROJECT_ID:'production'},{NEON_PROJECT_ID:'production'},
   {VERCEL_GIT_COMMIT_REF:'main'},{VERCEL_GIT_COMMIT_SHA:'b'.repeat(40)},{PROMISES_BUILD23_HOSTED_QA:'false'},{PROMISES_BUILD23_STAGE:'false'},
   {PROMISES_FAITH_V3:'false'},{CLERK_SECRET_KEY:'sk_live_redacted'},{CLERK_PUBLISHABLE_KEY:'pk_live_redacted'},{VERCEL_ENV:'preview'},
   {DATABASE_URL:'postgresql://fixture@elsewhere.invalid/test'},{PROMISES_BILLING_MODE:'live'}];
 for(const patch of refused){
   const env={...eligible,...patch};
   assert.equal(build23HostedEligible(env),false);
   assert.equal((await checkBuild23Hosted(env,{dependencies:()=>assert.fail('No provider calls'),fetcher:()=>assert.fail('No HTTP calls')})).status,'not-armed');
 }
});
function fake({seeded=true,configMismatch=false,failCleanup=false}={}){
 const identities=new Map(),members=new Map(),deleted=[],erased=[],revoked=[],calls=[],logs=[];
 const resource={id:randomUUID(),contributorId:randomUUID()},card={id:randomUUID()};
 const dependencies=async()=>({
   preflight:async()=>{},
   clerk:{
    users:{
      createUser:async data=>{const user={id:'user_'+randomUUID().replaceAll('-',''),emailAddresses:[{emailAddress:data.emailAddress[0]}],privateMetadata:data.privateMetadata};identities.set(user.id,user);members.set(user.id,{feedback:new Map(),requests:new Map(),warrior:null,milestone:null,followups:new Map(),bookmarks:[],followed:[],votes:[]});return user;},
      deleteUser:async id=>{ensureMember(id);deleted.push(id);}
    },
    sessions:{
      createSession:async ({userId})=>({id:userId,userId,status:'active'}),
      getToken:async id=>({jwt:'header.'+id+'.signature'}),
      revokeSession:async id=>{ensureMember(id);revoked.push(id);}
    }
   },
   privacy:{request:async id=>{ensureMember(id);return 'issued';},confirm:async id=>{ensureMember(id);if(failCleanup)return 'failed';erased.push(id);return 'erased';}}
 });
 function ensureMember(id){assert.ok(identities.has(id));}
 const fetcher=async(url,opts)=>{
   assert.equal(new URL(url).origin,BUILD23_QA_HOST);assert.equal(opts.redirect,'error');
   const p=new URL(url),path=p.pathname,body=opts.body?JSON.parse(opts.body):null,action=body?.action;
   const uid=opts.headers.authorization?.split('.')[1],member=members.get(uid);
   const response=(data,status=200)=>Response.json(data,{status});
   calls.push({path,method:opts.method,action});
   if(path==='/v1/config')return response({clerkPublishableKey:configMismatch?'pk_live_wrong':eligible.CLERK_PUBLISHABLE_KEY});
   if(path==='/v1/faith'&&p.searchParams.get('scope')==='public')return response({items:seeded?[resource]:[],bookmarks:[],followed:[],canAuthor:false});
   if(!member)return response({},401);
   if(path==='/v1/operations')return response({version:'fixture-version',accepted:true});
   if(path==='/v1/me')return response({profile:body.profile});
   if(['feedbackStaff','prayerBoardStaff','faithEditorial','todayEditorial','ministry'].some(name=>path==='/v1/'+name))return response({},403);
   if(path==='/v1/feedback'){
     if(!action)return response({items:[...member.feedback.values()]});
     if(action==='submit'){
       let found=[...member.feedback.values()].find(x=>x.requestKey===body.requestKey);
       if(!found){found={...body,id:randomUUID(),status:'new',reply:null};member.feedback.set(found.id,found);}
       return response({item:found});
     }
     const row=member.feedback.get(body.id);
     if(!row)return response({},404);
     Object.assign(row,{status:'withdrawn',message:null,reply:null});return response({item:row});
   }
   if(path==='/v1/prayerBoard'){
     if(!action)return response({requests:[...member.requests.values()],warrior:member.warrior,canRespond:false});
     if(action==='submit'){member.requests.set(body.id,{...body,status:'pending'});return response({saved:true,id:body.id});}
     if(action==='board'||action==='approveWarrior'||action==='answered')return response({},403);
     if(action==='withdraw'){const row=member.requests.get(body.id);if(!row)return response({},403);row.status='withdrawn';return response({saved:true});}
     if(action==='applyWarrior'){member.warrior={id:randomUUID(),status:'pending'};return response({saved:true});}
     if(action==='withdrawWarrior'){member.warrior.status='withdrawn';return response({saved:true});}
     if(action==='decisionSave'){member.milestone={recorded:true,date:body.date};return response({saved:true});}
     if(action==='decisionDelete'){member.milestone=null;return response({saved:true});}
     if(action==='decisionLoad')return response({milestone:member.milestone,followups:[...member.followups.values()]});
     if(action==='salvationFollowup'){member.followups.set(body.id,{id:body.id,status:'pending'});return response({saved:true});}
     if(action==='withdrawFollowup'){const row=member.followups.get(body.id);if(!row)return response({},409);row.status='withdrawn';return response({saved:true});}
   }
   if(path==='/v1/faith'){
     if(action==='save'&&(!seeded||resource.id!==body.id))return response({},409);
     if(action==='save')member.bookmarks=[body.id];if(action==='unsave')member.bookmarks=[];
     if(action==='follow')member.followed=[body.id];if(action==='unfollow')member.followed=[];
     return response({items:seeded?[resource]:[],bookmarks:member.bookmarks,followed:member.followed,canAuthor:false});
   }
   if(path==='/v1/today'){
     if(action==='voteUp'&&(!seeded||card.id!==body.id))return response({},409);
     if(action==='voteUp'||action==='voteDown')member.votes=[{id:body.id,direction:action==='voteUp'?'up':'down'}];
     if(action==='clearVote')member.votes=[];
     return response({slots:Array.from({length:7},(_,i)=>({card:seeded&&i===0?card:null})),votes:member.votes,next:null});
   }
   assert.fail('Unexpected path');
 };
 return {dependencies,fetcher,logs,erased,deleted,revoked,identities,calls,log:text=>logs.push(text),once:{ran:false}};
}
test('all member workflows and denials run once with separate simulated fixtures, cleanup and fixed-label logging',async()=>{
 const f=fake(),result=await checkBuild23Hosted(eligible,f);
 assert.equal(result.status,'partial'); // staff MFA operations intentionally blocked
 assert.equal(result.failed,0);assert.equal(result.blocked,1);
 assert.equal(f.identities.size,2);assert.equal(f.erased.length,2);assert.equal(f.deleted.length,2);assert.equal(f.revoked.length,2);
 assert.ok(f.calls.some(x=>x.path==='/v1/feedback'&&x.action==='submit'));
 assert.ok(f.calls.some(x=>x.path==='/v1/faith'&&x.action==='save'));
 assert.ok(f.calls.some(x=>x.path==='/v1/today'&&x.action==='voteDown'));
 assert.ok(f.calls.some(x=>x.path==='/v1/prayerBoard'&&x.action==='withdraw'));
 assert.doesNotMatch(f.logs.join('\n'),/sk_test|pk_test|user_[a-z]|Synthetic Build23 verification feedback|Please pray for patience|Please help me grow in faith|@example/);
 await assert.rejects(checkBuild23Hosted(eligible,f),/already ran/);
 assert.equal(f.identities.size,2);
});
test('no stage seed is reported as blocked, never fabricate an item to obtain a positive workflow',async()=>{
 const f=fake({seeded:false}),result=await checkBuild23Hosted(eligible,f);
 assert.equal(result.status,'partial');assert.equal(result.failed,0);assert.equal(result.blocked,3);
 assert.equal(f.erased.length,2);assert.equal(f.deleted.length,2);
 assert.ok(!f.calls.some(x=>x.path==='/v1/today'&&x.action==='voteDown'));
 assert.ok(!f.calls.some(x=>x.path==='/v1/faith'&&x.action==='follow'));
});
test('mismatched deployed Clerk instance fails before any account creation; cleanup failure does not orphan identities',async()=>{
 const config=fake({configMismatch:true});
 await assert.rejects(checkBuild23Hosted(eligible,config),/failed/);
 assert.equal(config.identities.size,0);
 const cleanup=fake({failCleanup:true});
 await assert.rejects(checkBuild23Hosted(eligible,cleanup),/failed/);
 assert.equal(cleanup.deleted.length,0);assert.equal(cleanup.revoked.length,2);
 assert.ok(cleanup.logs.some(x=>x.includes('cleanup = failed')));
});
