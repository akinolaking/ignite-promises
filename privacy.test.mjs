import assert from 'node:assert/strict';
import test from 'node:test';
import {identityService} from './server/modules/identity/service.mjs';
import {initAccount,api,deleteAccount} from './web/identity/index.mjs';

test('account closure rechecks roles, recent verification, paid plans and active session before touching storage',async()=>{
  const userId='user_member';
  const env={};
  let writes=0,removals=0;
  const verified={
    userId,sessionId:'test-session',user:{privateMetadata:{selfPaused:true}},firstFactorAge:0,
    sessionActive:async()=>true,remove:async()=>{removals++;return true;},
    subscription:async()=>({status:'active',subscriptionItems:[{status:'active',plan:{isDefault:true}}]})
  };
  const store={
    request:async()=>{writes++;return 'issued';},
    confirm:async()=>{throw new Error('rollback');}
  };
  const service=identityService({
    verify:async()=>verified,
    publicKey:()=>null,
    billingEnabled:()=>true
  },{env,privacy:store});
  const request=()=>service.erase({},{action:'deleteRequest'});
  env.PROMISES_SUPER_ADMINS=userId;
  await assert.rejects(request,{code:'handover_required'});
  env.PROMISES_SUPER_ADMINS='';
  env.PROMISES_MINISTERS=JSON.stringify([{id:userId}]);
  await assert.rejects(request,{code:'handover_required'});
  env.PROMISES_MINISTERS='[]';
  verified.user.privateMetadata.suspended=true;
  await assert.rejects(request,{code:'account_paused'});
  verified.user.privateMetadata.suspended=false;
  verified.sessionActive=async()=>false;
  await assert.rejects(request,{code:'recent_login_required'});
  verified.sessionActive=async()=>true;
  const free=verified.subscription;
  for(const subscription of [
    async()=>({status:'past_due',subscriptionItems:[]}),
    async()=>({status:'active',subscriptionItems:[{status:'upcoming',plan:{isDefault:false}}]}),
    async()=>({status:'active',subscriptionItems:[{status:'active',plan:{isDefault:false,slug:'another-plan'}}]}),
    async()=>{throw Error('unavailable');}
  ]){
    verified.subscription=subscription;
    await assert.rejects(request,{code:'billing_unresolved'});
  }
  assert.equal(writes,0);
  verified.subscription=free;
  const {challenge}=await request();
  assert.equal(writes,1);
  await assert.rejects(service.erase({},{action:'deleteConfirm',challenge,confirmation:'DELETE'}),/rollback/);
  assert.equal(removals,0);
});

test('config exposes generated availability only when enabled, with a safe outage response',async()=>{
  for(const [policy,expected] of [
    [undefined,{}],
    [async()=>({generated:true}),{generated:true}],
    [async()=>{throw new Error('unavailable');},{generated:false}]
  ]){
    const identity=identityService({publicKey:()=>null},{policy});
    assert.deepEqual(await identity.config(),{clerkPublishableKey:null,...expected});
  }
});

test('browser confirms account removal only after exact typed confirmation and keeps chapter access same-origin',async t=>{
  const challenge='e'.repeat(64);
  const key='pk_test_'+btoa('example.clerk.accounts.dev$');
  const bodies=[],messages=[];
  let input=null,signedOut=0,reloaded=0;
  const clerk={
    user:{id:'user_test'},session:{id:'session_test',getToken:async()=>'token'},
    load:async()=>{},addListener:()=>()=>{},signOut:async()=>{signedOut++;}
  };
  globalThis.window={Clerk:clerk,location:{origin:'https://test.invalid',reload:()=>{reloaded++}},
    prompt:()=>input,alert:value=>messages.push(value)};
  globalThis.document={createElement:()=>({setAttribute(){}}),head:{appendChild:el=>el.onload()}};
  t.after(()=>{delete globalThis.window;delete globalThis.document});
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if(url==='/api/config')return Response.json({clerkPublishableKey:key});
    assert.equal(url.origin,'https://test.invalid');
    assert.equal(options.headers.Authorization,'Bearer token');
    if(url.pathname==='/api/me')return Response.json({sync:true,adFree:true});
    if(url.pathname==='/api/media')return Response.json({chapter:'WEB'});
    assert.equal(url.pathname,'/api/account');
    const body=JSON.parse(options.body);
    bodies.push(body);
    if(body.action==='deleteRequest')return Response.json({challenge});
    assert.deepEqual(body,{action:'deleteConfirm',challenge,confirmation:'DELETE'});
    return Response.json({deleted:true});
  });
  await initAccount(()=>{});
  assert.equal((await api('/api/media?id=worried&chapter=WEB')).chapter,'WEB');
  await assert.rejects(api('/api/media?id=worried&chapter=WEB&redirect=evil'),/Unknown/);
  const abort=new AbortController();
  abort.abort();
  await assert.rejects(api('/api/media?id=sad&chapter=WEB','GET',undefined,abort.signal),{name:'AbortError'});
  const run=()=>deleteAccount({notice:value=>messages.push(value)});
  await run();
  input='Delete';await run();
  assert.ok(bodies.every(body=>body.action==='deleteRequest'));
  assert.equal(signedOut,0);
  input='DELETE';await run();
  assert.equal(bodies.filter(b=>b.action==='deleteConfirm').length,1);
  assert.equal(signedOut,1);assert.equal(reloaded,1);
});
