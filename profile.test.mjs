import test from 'node:test';
import assert from 'node:assert/strict';
import {memberDetails,saveMemberProfile,validAge,validGender} from './modules/journey/index.mjs';
import {preferences} from './server/modules/journey/service.mjs';
import {contract} from './scripts/contracts.mjs';

const example={name:'Jordan',age:28,gender:'undisclosed'};
test('first name, whole years and explicit gender align across clients, service and API contract',()=>{
  assert.deepEqual(memberDetails({...example,name:'  Tóbi  ',age:'28',admin:true}),{profile:{...example,name:'Tóbi'}});
  assert.equal(validAge(15),false);
  assert.equal(validAge(16),true);
  for(const age of [0,-1,1,15,16,18,119,120,121,null,true,28.1,'28',Infinity]) {
    if(validAge(age))assert.deepEqual(preferences({age}),{age});
    else assert.throws(()=>preferences({age}),{status:400});
  }
  for(const gender of ['male','female','undisclosed',undefined,'','other',false,null,'constructor']) {
    if(validGender(gender))assert.deepEqual(preferences({gender}),{gender});
    else assert.throws(()=>preferences({gender}),{status:400});
  }
  for(const age of ['', '0','-1','1.2','3e1','121','24years',null]) {
    assert.equal(memberDetails({...example,age}).field,'age');
  }
  for(const name of [' ', 'a\nb', 'a\u202eb', 'a'.repeat(81)]) {
    assert.equal(memberDetails({...example,name}).field,'name');
    assert.throws(()=>preferences({...example,name}),{status:400});
  }
  assert.deepEqual(preferences({name:''}),{name:''});
  assert.equal(memberDetails({name:'Jordan',age:28}).field,'gender');
  const schema=contract().paths['/v1/me'].put.requestBody.content['application/json'].schema.properties.profile;
  assert.deepEqual(schema.required,[]);
  assert.deepEqual(schema.properties.gender.enum,['male','female','undisclosed']);
  assert.deepEqual(schema.properties.age,{type:'integer',minimum:16,maximum:120});
  assert.equal(schema.additionalProperties,false);
});

test('a client can confirm only an owner-scoped save matching a separate read',async()=>{
  await assert.rejects(saveMemberProfile(example),/Sign in/);
  let calls=0;
  await assert.rejects(saveMemberProfile(example,async()=>{
    ++calls;
    return {profile:{name:example.name}};
  }),/verify/);
  assert.equal(calls,1);
  for(const stale of [{sync:false,profile:example},{sync:true,profile:{...example,age:12}},{sync:true,profile:{}}]){
    await assert.rejects(saveMemberProfile(example,async(_,method)=>method==='PUT'?{profile:example}:stale),/verify/);
  }
  let current=true;
  await assert.rejects(saveMemberProfile(example,async(_,method)=>{
    assert.equal(method,'PUT');
    current=false;
    return {profile:example};
  },()=>current),/session changed/);
});
