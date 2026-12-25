import {test} from 'node:test';
import assert from 'node:assert/strict';
import {identityService} from './server/modules/identity/service.mjs';
import {createStaffMfa} from './server/modules/identity/staff-mfa.mjs';

const headers={'x-promises-staff-mfa':'1'};
const env={PROMISES_SUPER_ADMINS:'user_Admin,user_Protected',PROMISES_STAFF_EMAIL_SIGNIN:'true',
 PROMISES_ASSIGNED_STAFF_EMAIL_SIGNIN:'true',PROMISES_STAFF_ADMIN_EMAILS:JSON.stringify({user_Admin:'admin@example.test'})};
function fixture(overrides={},quiet=true){
 const calls=[];
 const staffMfa=createStaffMfa({eligible:async()=>true},env);
 const account={userId:'user_Admin',sessionId:'sess_test',firstFactorAge:0,user:{primaryEmailAddressId:'email',emailAddresses:[
  {id:'email',emailAddress:'admin@example.test',verification:{status:'verified'}}]},
 sessionActive:async()=>true,emailCodeSessionAge:async()=>0,
 memberPage:async(offset,query)=>{calls.push([offset,query]);return {total:27,users:[{id:'user_Protected'},{id:'user_Member'}]}},
 memberExists:async id=>id==='user_Member',memberStatus:async(id,banned)=>{calls.push([id,banned]);return {id,banned}},...overrides};
 const service=identityService({verify:async()=>account,billingEnabled:()=>false},{env,staffMfa,privacy:{
  staffAudit:async(_,event,id)=>calls.push([event,id]),endSharing:async id=>{calls.push(['quiet',id]);return quiet}
 }});
 return {members:service.members,calls};
}
const suspend={action:'suspend',confirmation:'SUSPEND',id:'user_Member'};
test('directory enforces verified admin access and forwards search and page offset',async()=>{
 const {members,calls}=fixture();
 const page=await members(headers,new URLSearchParams('offset=25&search=example'));
 assert.deepEqual(page.users.map(x=>x.protected),[true,false]);
 assert.deepEqual(calls,[['members.read',undefined],[25,'example']]);
 for(const params of ['offset=-1','search=a&search=b','offset=0.5','role=admin']){
  await assert.rejects(members(headers,new URLSearchParams(params)),{status:400});
 }
 for(const identity of [{userId:'user_Contributor'},{userId:'user_Protected'},{sessionActive:async()=>false},{emailCodeSessionAge:async()=>60}]){
  const other=fixture(identity);
  await assert.rejects(other.members(headers,new URLSearchParams()),{status:403});
  assert.deepEqual(other.calls,[]);
 }
});
test('account changes require explicit confirmation and a fresh code, and protect every super admin',async()=>{
 for(const [credentials,change,overrides,status] of [[{},suspend,{},403],[headers,suspend,{firstFactorAge:5},403],
 [headers,{...suspend,confirmation:'RESTORE'},{},400],[headers,{...suspend,id:'user_Admin'},{},403],
 [headers,{...suspend,id:'user_Protected'},{},403],[headers,{...suspend,id:'user_Absent'},{},404]]){
  const {members,calls}=fixture(overrides);
  await assert.rejects(members(credentials,new URLSearchParams(),change),{status});
  assert.deepEqual(calls,[]);
 }
});
test('suspend ends sharing first and restore never reactivates sharing',async()=>{
 const {members,calls}=fixture();
 await members(headers,new URLSearchParams(),suspend);
 await members(headers,new URLSearchParams(),{...suspend,action:'restore',confirmation:'RESTORE'});
 assert.deepEqual(calls,[['members.suspend.requested','user_Member'],['quiet','user_Member'],['user_Member',true],['members.suspended','user_Member'],
 ['members.restore.requested','user_Member'],['user_Member',false],['members.restored','user_Member']]);
 const failed=fixture({},false);
 await assert.rejects(failed.members(headers,new URLSearchParams(),suspend),{status:503});
 assert.deepEqual(failed.calls,[['members.suspend.requested','user_Member'],['quiet','user_Member']]);
});
