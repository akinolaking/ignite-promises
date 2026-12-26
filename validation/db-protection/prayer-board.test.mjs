import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {createOperations} from '../../server/modules/operations/index.mjs';
import {prayerBoard} from '../../server/modules/prayerboard/index.mjs';
import {createNotifications} from '../../server/modules/notifications/index.mjs';
import {router} from '../../server/shared/http.mjs';
import {gatheringPassageId} from '../../modules/scripture/gathering.mjs';
import {privacyRepository} from '../../server/modules/identity/repository.mjs';
import {Problem} from '../../server/shared/errors.mjs';
const {PGlite}=createRequire(new URL('../native/package.json',import.meta.url))('@electric-sql/pglite');
async function setup(t){
 const db=new PGlite();t.after(()=>db.close());
 for(const name of ['schema','live','production','journal','billing','live-audio','operations','partners','transport','today','staff-mfa','notifications','prayer-board','privacy','prayer-board']){
  await db.exec(await readFile(new URL('../../db/'+name+'.sql',import.meta.url),'utf8'));
 }
 for(const [id,age] of [['user_Reader',24],['user_Warrior',33],['user_Other',30],['user_Youth',17],['user_Admin',40],['user_Minister',35]]){
  await db.query('INSERT INTO promises_profiles(owner_id,profile) VALUES($1,$2)',[id,{name:id,age}]);
 }
 const connect=({userId})=>{
  const prepared=new WeakMap();
  const execute=queries=>db.transaction(async tx=>{await tx.exec('SET LOCAL ROLE promises_runtime');await tx.query("SELECT public.promises_set_context($1,'','')",[userId]);const result=[];for(const query of queries){const {sql,values}=prepared.get(query);result.push((await tx.query(sql,values)).rows);}return result;});
  const sql=(parts,...values)=>{const operation={then(resolve,reject){return execute([operation]).then(([r])=>r).then(resolve,reject);}};prepared.set(operation,{sql:parts.reduce((s,p,i)=>s+(i?'$'+i:'')+p,''),values});return operation;};
  sql.transaction=execute;return sql;
 };
 const env={PROMISES_PRAYER_BOARD_V3:'true',PROMISES_DECISION_V3:'true',PROMISES_SUPER_ADMINS:'user_Admin',PROMISES_MINISTERS:JSON.stringify([{id:'user_Minister',name:'Minister fixture',ministry:'Church fixture'}])};
 const authenticate=async headers=>{if(!headers.authorization)throw new Problem(401,'Sign in');return {userId:headers.authorization,factorAge:headers.authorization==='user_Admin'?1:undefined};};
 const run=router([prayerBoard({connect,authenticate,env}),createNotifications({connect,authenticate,enabled:true,boardEnabled:true}).routes],{env:{}});
 const call=async(user,action,body={},status=200,staff=false)=>{let result,code;await run({url:action==='notifications'?'/v1/notifications?board=1':staff?'/v1/prayerBoardStaff':'/v1/prayerBoard',method:action==='GET'||action==='notifications'?'GET':'POST',headers:{authorization:user,'content-type':'application/json'},body:action==='GET'?undefined:{action,...body}},{setHeader(){},status(n){code=n;return this;},json(x){result=x;}});assert.equal(code,status,JSON.stringify(result));return result;};
 return {db,connect,call};
}
test('actual runtime role: anonymous intention, volunteer review, Scripture, private receive/finish/link/answered, revoke, notifications, erasure and follow-up',async t=>{
 const {db,connect,call}=await setup(t);
 const R='user_Reader',W='user_Warrior',A='user_Admin',O='user_Other',Y='user_Youth',M='user_Minister';
 const staff=(action,body,status)=>call(A,action,body,status,true);
 const id=randomUUID(),replyId=randomUUID(),ref=gatheringPassageId('BSB','JHN',3,16,17);
 await call('', 'GET',{},401);
 await call(O,'board',{},403);await call(Y,'applyWarrior',{conduct:true,safeguarding:true},403);
 await call(R,'submit',{id,intention:'Please pray for patience.',category:'faith',confirmed:true,notify:true});
 await call(R,'submit',{id,intention:'Please pray for patience.',category:'faith',confirmed:true,notify:true});
 await call(W,'applyWarrior',{conduct:true,safeguarding:true});
 const queue=await staff('GET');assert.equal(queue.requests[0].intention,'Please pray for patience.');assert.equal(queue.warriors.length,1);
 await call(W,'approveWarrior',{id:queue.warriors[0].id,checked:true},403);
 await staff('approveWarrior',{id:queue.warriors[0].id,checked:true});
 assert.equal((await call(W,'board')).board.length,0);
 await staff('returnRequest',{id,reason:'Use a more general intention.'});
 assert.equal((await call(R,'GET')).requests[0].status,'correction');
 await call(R,'revise',{id,intention:'Please pray for peace.',confirmed:true});
 await staff('approveRequest',{id,checked:true});await staff('pin',{id});
 const list=await call(W,'board');
 assert.deepEqual(Object.keys(list.board[0]).sort(),['category','expiresAt','id','intention','pinned']);
 assert.equal(list.board[0].intention,'Please pray for peace.');assert.equal(list.board[0].pinned,true);
 assert.doesNotMatch(JSON.stringify(list),/user_Reader|Please pray for patience/);
 assert.equal((await call(O,'GET')).requests.length,0);await call(O,'reply',{id,replyId,prayer:'Peace and comfort.',refs:[ref],confirmed:true},403);
 await call(W,'reply',{id,replyId,prayer:'Peace and comfort.',refs:['scripture:NKJV:JHN:3:16:16'],confirmed:true},400);
 await call(W,'reply',{id,replyId,prayer:'Peace and comfort.',refs:[ref],confirmed:true});
 await call(W,'reply',{id,replyId,prayer:'Peace and comfort.',refs:[ref],confirmed:true});
 assert.equal((await call(R,'GET')).requests[0].replies.length,0);
 await staff('returnReply',{id:replyId,reason:'Review the prayer.'});
 await call(W,'reviseReply',{id:replyId,prayer:'May you know peace.',refs:[ref],confirmed:true});
 await staff('approveReply',{id:replyId,checked:true});
 const received=(await call(R,'GET')).requests[0].replies[0];assert.equal(received.prayer,'May you know peace.');assert.deepEqual(received.refs,[ref]);assert.equal(received.finishedAt,null);assert.equal(received.linkedId,null);
 assert.doesNotMatch(JSON.stringify(received),/user_Warrior/);
 assert.equal((await call(R,'notifications')).items.find(x=>x.kind==='boardPrayer').thread,id);
 assert.equal((await call(O,'notifications')).items.filter(x=>x.kind==='boardPrayer').length,0);
 await call(O,'finish',{id:replyId},403);await call(R,'link',{id:replyId,linkId:'board-'+replyId},409);
 await call(R,'finish',{id:replyId});await call(R,'finish',{id:replyId});
 await call(R,'link',{id:replyId,linkId:'board-'+replyId});await call(R,'link',{id:replyId,linkId:'board-'+replyId});
 await call(O,'answered',{id,date:'2026-12-20',testimony:'Private',close:false},403);
 await call(R,'answered',{id,date:'2026-12-20',testimony:'Private',close:false});
 assert.equal((await call(R,'GET')).requests[0].testimony,'Private');assert.doesNotMatch(JSON.stringify(await call(W,'board')),/Private|linkedId|answered/);
 await call(R,'undo',{id});assert.equal((await call(R,'GET')).requests[0].answered,null);
 await call(R,'report',{id:replyId,reason:'Inappropriate'});await staff('resolveReport',{id:replyId});
 await call(R,'withdraw',{id});assert.equal((await call(W,'board')).board.length,0);await call(W,'reply',{id,replyId:randomUUID(),prayer:'Other',refs:[],confirmed:true},403);
 await staff('revokeWarrior',{id:queue.warriors[0].id});await call(W,'board',{},403);
 // Milestone optional backup and actual pending-to-existing care assignment.
 await call(R,'decisionSave',{date:'2026-12-20',confirmed:true});assert.equal((await call(R,'decisionLoad')).milestone.recorded,true);
 assert.equal((await call(O,'decisionLoad')).milestone,null);
 await call(R,'decisionDelete');assert.equal((await call(R,'decisionLoad')).milestone,null);
 const follow=randomUUID();await call(Y,'salvationFollowup',{id:randomUUID(),message:'Follow-up',window:'Any',confirmed:true},403);
 await call(R,'salvationFollowup',{id:follow,message:'Please help me grow in faith.',window:'Morning',confirmed:true});
 assert.equal((await staff('GET')).followups[0].id,follow);
 await staff('assignFollowup',{id:follow,recipient:M,checked:true});
 const cases=await db.query('SELECT kind,recipient,payload FROM promises_cases WHERE request_id=$1',[follow]);
 assert.equal(cases.rows[0].kind,'care');assert.equal(cases.rows[0].recipient,M);assert.equal(cases.rows[0].payload.purpose,'salvation_followup');
 await call(R,'withdrawFollowup',{id:follow});
 assert.equal((await db.query('SELECT status FROM promises_cases WHERE request_id=$1',[follow])).rows[0].status,'withdrawn');
 await assert.rejects(async()=>await connect({userId:O})`SELECT intention FROM public.promises_board_requests`,/permission denied/);
 const privacy=privacyRepository(connect),proof='d'.repeat(64);
 assert.equal(await privacy.request(R,proof),'issued');assert.equal(await privacy.confirm(R,proof),'erased');
 assert.equal((await db.query('SELECT count(*)::int AS n FROM promises_board_requests WHERE owner_id=$1',[R])).rows[0].n,0);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM promises_board_replies WHERE request_id=$1',[id])).rows[0].n,0);
 assert.equal((await db.query("SELECT count(*)::int AS n FROM promises_board_audit WHERE actor_hash=sha256(convert_to($1,'UTF8'))",[R])).rows[0].n,0);
});

test('actual ministry application email-only scope, correction, invite, acceptance and unrelated denial',async t=>{
 const {db,connect}=await setup(t);
 const applicant='user_Reader',admin='user_Admin',other='user_Other',youth='user_Youth';
 for(const id of [applicant,admin,other,youth])await db.query('INSERT INTO promises_consents(owner_id,version,training) VALUES($1,$2,false)',[id,'2026-12-14.2']);
 let inviteFactor=false,stale=false;
 const authenticate=async h=>({userId:h.authorization,factorAge:h.authorization===admin||inviteFactor&&h.authorization===applicant?1:undefined});
 const authenticateApplicant=async h=>({userId:h.authorization,applicationVerificationAge:stale?61:0});
 const op=createOperations({connect,authenticate,authenticateApplicant,env:{PROMISES_MINISTRY_APPLICATION_V3:'true',PROMISES_SUPER_ADMINS:admin}});
 const handler=router([op.routes],{env:{}});
 async function send(user,path,body,expected=200){
  let status,result;await handler({url:'/v1/'+path,method:body?'POST':'GET',headers:{authorization:user,'content-type':'application/json'},body},{setHeader(){},status(n){status=n;return this;},json(x){result=x;}});assert.equal(status,expected,JSON.stringify(result));return result;
 }
 const application={action:'apply',name:'Applicant fixture',ministry:'River church',proof:'letter',training:true,conduct:true};
 assert.equal((await send(applicant,'ministry',{action:'application'})).application,null);
 stale=true;await send(applicant,'ministry',application,403);stale=false;
 await send(youth,'ministry',application,400);
 const first=await send(applicant,'ministry',application);assert.ok(first.id);
 await send(applicant,'ministry',application,409);
 await send(other,'ministry',{action:'cancelApplication',id:first.id},409);
 await send(applicant,'cockpit',undefined,403);
 await send(admin,'cockpit',{action:'returnApplication',id:first.id,reason:'affiliation'});
 assert.equal((await send(applicant,'ministry',{action:'application'})).application.correction,'affiliation');
 await send(applicant,'ministry',{action:'cancelApplication',id:first.id});
 const revised=await send(applicant,'ministry',{...application,proof:'directory'});
 const invitation=await send(admin,'cockpit',{action:'invite',user:applicant,scope:'minister',name:application.name,ministry:application.ministry,verified:true,checked:true,days:7,application:revised.id});
 await send(applicant,'ministry',{action:'acceptInvite',id:invitation.id,induction:true},403);
 inviteFactor=true;
 const read=await send(applicant,'ministry');assert.equal(read.invitation.id,invitation.id);
 await send(applicant,'ministry',{action:'acceptInvite',id:invitation.id,induction:true});
 const inbox=await send(applicant,'ministry');assert.deepEqual(inbox.cases,[]);
 await send(other,'ministry',undefined,403);
});
