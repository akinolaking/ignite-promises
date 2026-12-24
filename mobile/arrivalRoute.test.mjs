import test from 'node:test';
import assert from 'node:assert/strict';
import {canAuthenticate, registrationAge, nativeAccess, authIssue, startEntryAuth} from './arrivalRoute.mjs';
const guest = {configured:true,ready:true,userId:null};

test('only a configured, connected sign-in screen can start hosted authentication', async () => {
  assert.equal(canAuthenticate(guest),true);
  for (const status of [{ready:false},{configured:false},{userId:'u'},{paused:true},{expired:true},{offline:true}]) {
    const ref = {current:null};
    assert.equal(await startEntryAuth({...guest,...status}, 'signup', ref), 'unavailable');
    assert.equal(ref.current, null);
  }
  assert.equal(await startEntryAuth(guest, 'unknown', {current:null}), 'unavailable');
});

test('provider activation leaves exactly one public destination and timestamp', async () => {
  for (const mode of ['login','signup']) {
    const calls = [];
    const account = {...guest,
      signIn:async()=>{calls.push('login');return true;},
      signUp:async()=>{calls.push('signup');return true;}};
    const ref = {current:null};
    const before = Date.now();
    assert.equal(await startEntryAuth(account, mode, ref), 'activated');
    assert.deepEqual(calls, [mode]);
    assert.ok(ref.current.at >= before && ref.current.at <= Date.now());
    assert.deepEqual(ref.current,{page:mode==='signup'?'firstProfile':'today',at:ref.current.at});
  }
});

test('cancel and provider errors never authorize a route and can retry', async () => {
  const ref = {current:null};
  const account = {...guest,signUp:async()=>false,signIn:async()=>{throw Error('provider unavailable');}};
  assert.equal(await startEntryAuth(account,'login',ref),'failed');
  assert.equal(ref.current,null);
  assert.equal(await startEntryAuth(account,'signup',ref),'cancelled');
  assert.equal(ref.current,null);
  assert.equal(await startEntryAuth({...guest,signIn:async()=>true},'login',ref),'activated');
});

test('ignore extra taps, preserve later Live intent and do not reopen its sign-in', async () => {
  const ref = {current:null};
  let cancel;
  const account = {...guest,signIn:()=>new Promise(resolve=>{cancel=resolve;})};
  const first = startEntryAuth(account,'login',ref);
  assert.equal(await startEntryAuth(account,'signup',ref),'pending');
  const invite = {page:'live',code:'XR34ET',at:Date.now()};
  ref.current = invite;
  cancel(false);
  assert.equal(await first,'cancelled');
  assert.equal(ref.current,invite);
  assert.equal(await startEntryAuth(account,'login',ref),'pending');
  assert.equal(ref.current,invite);
});

test('only whole ages between 16 and 120 can start registration', async () => {
  for (const value of ['', null, '  ', '12', '15.9', '01', '3e1', '-30', 121, '150']) {
    assert.equal(registrationAge(value), null);
  }
  assert.equal(registrationAge('16'),16);
  assert.equal(registrationAge(120),120);
  let created=false;
  const auth=nativeAccess({signUp:{create:()=>{created=true;}},active:()=>true});
  await assert.rejects(auth.send('signup','someone@example.org','15'));
  assert.equal(created,false);
});

test('email registration sends and verifies a code before associating age with its verified session', async () => {
  const calls=[],setup={current:null},result={error:null}, address='someone@example.org';
  const signUp={
    create: async payload=>{calls.push(payload);signUp.id='attempt';return result;},
    verifications:{
      emailAddress:{expireAt:new Date(123456)},
      sendEmailCode:async()=>{calls.push('send');return result;},
      verifyEmailCode:async({code})=>{
        calls.push('verify');
        if (code!=='000123')return {error:{code:'form_code_incorrect'}};
        signUp.status='complete';signUp.createdSessionId='new-session';return result;
      }
    },
    finalize:async()=>{calls.push('activate');return result;}
  };
  const auth=nativeAccess({signUp,setup,active:()=>true});
  const challenge=await auth.send('signup',address,'28');
  assert.equal(challenge.expiresAt,123456);
  await challenge.resend();
  await assert.rejects(challenge.verify('100000'),e=>authIssue(e)==='incorrect');
  assert.equal(setup.current,null);
  const verified=await challenge.verify('000123');
  assert.equal(await verified.activate(15),false);
  assert.equal(setup.current,null);
  assert.equal(await verified.activate(28),true);
  assert.deepEqual(setup.current,{sessionId:'new-session',age:28});
  assert.deepEqual(calls,[{emailAddress:address},'send','send','verify','verify','activate']);
});

test('email login cannot finalize an additional factor or a superseded attempt', async () => {
  const sent=[],signIn={
    id:'current',status:'needs_second_factor',
    emailCode:{sendCode:async params=>{sent.push(params);return {error:null};},verifyCode:async()=>({error:null})},
    finalize:()=>assert.fail('Unverified sign-in must not activate'),
  };
  const auth=nativeAccess({signIn,active:()=>true});
  const attempt=await auth.send('login','member@example.org');
  await attempt.resend();
  assert.deepEqual(sent,[{emailAddress:'member@example.org'},undefined]);
  await assert.rejects(attempt.verify('012345'),e=>authIssue(e)==='additional');
  signIn.id='changed';
  await assert.rejects(attempt.verify('012345'),e=>authIssue(e)==='expired');
  await assert.rejects(attempt.resend(),e=>authIssue(e)==='expired');
});

test('Google registration waits for age, activates only the matching session and clears failed setup', async () => {
  const setup={current:null},calls=[];
  let active=true;
  const auth=nativeAccess({setup,active:()=>active,startSSOFlow:async args=>{
    calls.push(args);
    return {createdSessionId:'new',signUp:{status:'complete',emailAddress:'member@example.org',createdSessionId:'new'},
      setActive:({session})=>{calls.push(session);throw Error('Interrupted');}};
  }});
  const result=await auth.google();
  assert.equal(result.creating,true);
  for(const invalid of ['', '15', '16.5', '121'])assert.equal(await result.activate(invalid),false);
  assert.deepEqual(calls,[{strategy:'oauth_google',oidcPrompt:'select_account',redirectUrl:'ignitepromises://auth-callback'}]);
  await assert.rejects(result.activate('21'));
  assert.equal(setup.current,null);
  active=false;
  await assert.rejects(result.activate('21'));
  assert.equal(calls.length,2);
});

test('Google cancellation and account switching cannot leak a returned identity', async () => {
  for (const response of [
    {authSessionResult:{type:'dismiss'}},
    {createdSessionId:'unconfirmed',signIn:{status:'complete',createdSessionId:'unconfirmed',
      firstFactorVerification:{status:'transferable'}}},
    {createdSessionId:'new',signIn:{status:'complete',createdSessionId:'other'}},
    {createdSessionId:'stale',signIn:{status:'complete',createdSessionId:'new'},
      signUp:{status:'complete',createdSessionId:'stale'}},
    {createdSessionId:'new',signIn:{status:'needs_second_factor',createdSessionId:'new'}}
  ]) {
    const auth=nativeAccess({active:()=>true,startSSOFlow:async()=>({...response,setActive:()=>assert.fail()})});
    await assert.rejects(auth.google());
  }
});

test('public Live return intent excludes room secrets, identifiers, ages and drafts', async () => {
  for (const [request,expected] of [
    [{page:'live',from:'today',code:'7QJ345',pass:'HELLO',age:28,secret:'bad'},{page:'live',from:'today',code:'7QJ345'}],
    [{page:'host',audio:'music',piece:'still',name:'Ada'},{page:'host',audio:'music',piece:'still'}],
    [{page:'gate',reflection:'private'},{page:'gate'}],
    [{page:'live',from:'journey',guestSecret:'private'},{page:'live',from:'journey'}],
    [{page:'live',from:'history',code:'not-a-code'},{page:'live',from:'history'}],
    [{page:'live',from:'psalm',userId:'private'},{page:'live',from:'psalm'}],
  ]){
    const ref={current:null};
    assert.equal(await startEntryAuth(guest,'login',ref,request,async()=>true),'activated');
    assert.deepEqual(ref.current,{...expected,at:ref.current.at});
  }
});

test('OTP expiry and retry errors produce bounded member copy, never a raw provider response',()=>{
  assert.equal(authIssue({errors:[{code:'verification_expired'}]}),'expired');
  assert.equal(authIssue({status:429}),'limited');
  assert.equal(authIssue({message:'contains an email address'}),'failed');
});

test('missing native factors or CAPTCHA tokens offer additional verification without exposing provider details',()=>{
  for(const code of ['factor_not_found','captcha_missing_token']) {
    assert.equal(authIssue({code}),'additional');
    assert.equal(authIssue({errors:[{code,message:'private provider detail'}]}),'additional');
  }
});

test('an abandoned Google enrollment cannot be reactivated by a different Google attempt',async()=>{
  const signUp={status:'complete',createdSessionId:'earlier'};
  const auth=nativeAccess({active:()=>true,signUp,startSSOFlow:async()=>({
    createdSessionId:'earlier',signUp,signIn:{status:'needs_second_factor'},setActive:()=>assert.fail(),
  })});
  await assert.rejects(auth.google(),e=>authIssue(e)==='cancelled');
});

test('an abandoned password step cannot update a different registration or activate a session',async()=>{
  const signUp={id:'one',create:async()=>({}),verifications:{
    sendEmailCode:async()=>({}),
    verifyEmailCode:async()=>{signUp.status='missing_requirements';signUp.missingFields=['password'];return {}}
  },update:async()=>assert.fail('should not have written the new registration')};
  const auth=nativeAccess({signUp,active:()=>true,setup:{current:null}});
  const challenge=await auth.send('signup','member@example.org',21);
  const step=await challenge.verify('654321');
  signUp.id='two';
  await assert.rejects(step.setPassword('a synthetic value for the test'),error=>authIssue(error)==='expired');
});
