import test from 'node:test';
import assert from 'node:assert/strict';
import {pinnedStaffVerificationAge,identityService} from './server/modules/identity/service.mjs';
import {requireMfa} from './server/modules/operations/service.mjs';
const id='user_TestAdmin';
const email='admin@example.test';
const env={PROMISES_STAFF_EMAIL_SIGNIN:'true',PROMISES_SUPER_ADMINS:id,PROMISES_STAFF_ADMIN_EMAILS:JSON.stringify({[id]:email})};
const baseline=()=>({userId:id,sessionId:'session',firstFactorAge:0,factorAge:-1,user:{primaryEmailAddressId:'primary',emailAddresses:[{id:'primary',emailAddress:email,verification:{status:'verified'}}]},sessionActive:async()=>true,emailCodeSessionAge:async()=>0});
test('only an opted-in, exactly pinned super-admin with a fresh active non-impersonated session receives the alternate age',async()=>{
 assert.equal(await pinnedStaffVerificationAge(baseline(),env),0);
 for(const overrides of [{PROMISES_STAFF_EMAIL_SIGNIN:'false'},{PROMISES_SUPER_ADMINS:'user_Other'},{PROMISES_STAFF_ADMIN_EMAILS:'{}'},{PROMISES_STAFF_ADMIN_EMAILS:'invalid'}])assert.equal(await pinnedStaffVerificationAge(baseline(),{...env,...overrides}),undefined);
 for(const overrides of [{userId:'user_Other'},{sessionId:null},{emailCodeSessionAge:undefined},{emailCodeSessionAge:async()=>undefined},{emailCodeSessionAge:async()=>60},{firstFactorAge:61},{firstFactorAge:-1},{firstFactorAge:0.5},{sessionActive:async()=>false},{sessionActive:async()=>{throw Error()}},{user:{primaryEmailAddressId:'primary',emailAddresses:[{id:'primary',emailAddress:email,verification:{status:'unverified'}}]}},{user:{primaryEmailAddressId:'other',emailAddresses:baseline().user.emailAddresses}}])assert.equal(await pinnedStaffVerificationAge({...baseline(),...overrides},env),undefined);
});
test('privileged writes use five minutes; true MFA remains supported; first factor is never relabelled as MFA',async()=>{
 const a=baseline();a.firstFactorAge=6;
 const service=identityService({verify:async()=>a,billingEnabled:()=>false},{env});
 const p=await service.authenticate({});
 assert.deepEqual(p,{userId:id,staffVerificationAge:6,staffVerificationMethod:'clerk_email_code'});
 assert.doesNotThrow(()=>requireMfa(p,60));
 assert.throws(()=>requireMfa(p,5),e=>e.code==='mfa_required'||e.status===403);
 assert.throws(()=>requireMfa({staffVerificationAge:0},5));
 assert.doesNotThrow(()=>requireMfa({factorAge:1},5));
});
test('suspended and self-paused accounts are still denied',async()=>{
 for(const flags of [{banned:true},{privateMetadata:{selfPaused:true}}]){
  const a=baseline();Object.assign(a.user,flags);
  const service=identityService({verify:async()=>a,billingEnabled:()=>false},{env});
  await assert.rejects(service.authenticate({}),e=>e.status===403);
 }
});
