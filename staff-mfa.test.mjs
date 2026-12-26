import test from 'node:test';
import assert from 'node:assert/strict';
import {createStaffMfa,primaryEmail} from './server/modules/identity/staff-mfa.mjs';
const uid='user_Admin',email='admin@example.test',session='sess_123';
const env={PROMISES_SUPER_ADMINS:uid,PROMISES_STAFF_ADMIN_EMAILS:JSON.stringify({[uid]:email}),PROMISES_STAFF_EMAIL_SIGNIN:'true'};
const account={userId:uid,sessionId:session,sessionActive:async()=>true,emailCodeSessionAge:async()=>0,firstFactorAge:0,user:{primaryEmailAddressId:'email_1',emailAddresses:[{id:'email_1',emailAddress:email,verification:{status:'verified'}}]}};
test('only opt-in recent signed first factor and active pinned verified staff identity can establish step-up',async()=>{
 const svc=createStaffMfa({eligible:async()=>false},env);
 assert.equal(await svc.factorAge(account),0);
 assert.equal((await svc.status(account)).method,'clerk_email_code');
 for(const invalid of [{...account,firstFactorAge:61},{...account,firstFactorAge:-1},{...account,userId:'user_Other'},{...account,sessionActive:async()=>false},{...account,sessionId:null}])assert.equal(await svc.factorAge(invalid),undefined);
 const wrong={...account,user:{...account.user,emailAddresses:[{id:'email_1',emailAddress:'other@example.test',verification:{status:'verified'}}]}};
 assert.equal(await svc.factorAge(wrong),undefined);
 assert.equal(primaryEmail({...account,user:{...account.user,emailAddresses:[{id:'email_1',emailAddress:email,verification:{status:'unverified'}}]}}),null);
 assert.equal(await createStaffMfa({},{}).factorAge(account),undefined);
 assert.equal((await createStaffMfa({},{}).status(account)).state,'unavailable');
 assert.equal((await createStaffMfa({},{}).status({...account,factorAge:0})).method,'clerk_mfa');
});

test('verified fresh ordinary applicant email session cannot become a staff factor',async()=>{
 const fixture={...account,userId:'user_Applicant'};
 const svc=createStaffMfa({eligible:async()=>false},{...env,PROMISES_MINISTRY_APPLICATION_V3:'true'});
 assert.equal(await svc.applicantFactorAge(fixture),0);
 assert.equal(await svc.factorAge(fixture),undefined);
 assert.equal((await svc.status(fixture)).state,'unassigned');
 for(const invalid of [{...fixture,firstFactorAge:60},{...fixture,sessionActive:async()=>false},{...fixture,emailCodeSessionAge:async()=>undefined},{...fixture,user:{...fixture.user,twoFactorEnabled:true}}])assert.equal(await svc.applicantFactorAge(invalid),undefined);
 assert.equal(await createStaffMfa({},env).applicantFactorAge(fixture),undefined);
});
