import test from 'node:test';
import assert from 'node:assert/strict';
import {emailCodeSessionAge} from './server/modules/identity/providers/clerk.mjs';
test('require email_code, a single active matching session and both age bounds',()=>{
 const now=Date.now();
 const session={id:'sess_A',userId:'user_A',clientId:'client_A',status:'active',createdAt:now-180000};
 const client={id:session.clientId,lastActiveSessionId:session.id,lastAuthenticationStrategy:'email_code',sessionIds:[session.id],sessions:[session]};
 assert.equal(emailCodeSessionAge(session,client,0,now),3);
 assert.equal(emailCodeSessionAge(session,client,4,now),4);
 for(const strategy of ['password','oauth_google','email_link',null,undefined])
  assert.equal(emailCodeSessionAge(session,{...client,lastAuthenticationStrategy:strategy},0,now),undefined);
 for(const invalid of [{id:'other'},{lastActiveSessionId:'sess_B'},{sessionIds:['sess_A','sess_B']},{sessions:[{...session,userId:'user_B'}]},{sessions:[{...session,actor:{}}]},{sessions:[]}]){
   assert.equal(emailCodeSessionAge(session,{...client,...invalid},0,now),undefined);
 }
 for(const invalid of [{status:'revoked'},{actor:{}},{createdAt:now+1000},{createdAt:now-3600000}]){
   assert.equal(emailCodeSessionAge({...session,...invalid},client,0,now),undefined);
 }
 for(const age of [undefined,null,-1,60,0.5])assert.equal(emailCodeSessionAge(session,client,age,now),undefined);
});
