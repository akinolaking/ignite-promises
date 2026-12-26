import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { JSDOM } from 'jsdom';

const html=readFileSync(new URL('./Promises.html', import.meta.url),'utf8');
const origin='https://promises.test';
const room={code:'F7H43Q',title:'<img src="bad">',moodId:'worried',ended:false,total:5,counts:{hope:3,peace:2}};

// initAccount caches the Clerk SDK as a singleton, like the real browser.
const clerk={
  async load(){},
  addListener(fn){this.notify=fn;return ()=>{};},
  mountPricingTable(node){node.textContent='Choose a plan';this.picker=node;},
  unmountPricingTable(node){this.removed=node;},
  openUserProfile(){this.managed=true;}
};
async function openApp(t,{signed=false,hash='',consoleRoot=false,testing=false}={}){
  const fixture=consoleRoot?readFileSync(new URL('./Console.html',import.meta.url),'utf8'):html;
  const {window}=new JSDOM(fixture,{url:(consoleRoot?'https://console.mypromises.xyz/':(testing?'https://ignite-promises-testing.vercel.app':origin)+'/Promises.html')+hash,pretendToBeVisual:true});
  const { document } = window;
  if(!hash)window.localStorage.setItem('promises.intro','1');
  const app=document.querySelector('#app');
  const calls=[];
  const mock={
    me:()=>Response.json({adFree:false,billingEnabled:true,access:'free',sync:true}),
    billing:()=>Response.json({mode:'test',providers:['stripe','paystack'],currency:'USD',amount:299,interval:'month',plan:'free',ready:true}),
    live:()=>Response.json(room)
  };
  if(signed){
    window.Clerk=clerk;
    clerk.user={id:'user_one',firstName:'Ruth'};
    clerk.session={id:'session_one',getToken:async()=>'host-token'};
    t.mock.method(document.head,'appendChild',el=>{queueMicrotask(()=>el.onload());return el;});
  }
  window.fetch=async(input,options={})=>{
    const url=new URL(input,origin);
    if(consoleRoot){
      assert.equal(url.origin,'https://api.mypromises.xyz');
      url.pathname=url.pathname.replace(/^\/v1\//,'/api/');
    }
    if(testing)url.pathname=url.pathname.replace(/^\/v1\//,'/api/');
    if(url.pathname==='/api/config')return Response.json({
      clerkPublishableKey:signed?'pk_test_'+btoa('example.clerk.accounts.dev$'):null
    });
    if(url.pathname==='/api/billing')return mock.billing();
    if(url.pathname==='/api/me')return mock.me();
    const data=options.body&&JSON.parse(options.body);
    calls.push({path:url.pathname+url.search,options,data});
    return url.pathname==='/api/live'?mock.live(data):Response.json({},{status:404});
  };
  t.after(()=>{
    window.dispatchEvent(new window.Event('pagehide'));
    window.close();
  });
  for(const key of ['window','document','navigator','location','fetch','history']){
    const saved=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value:window[key]});
    t.after(()=>saved?Object.defineProperty(globalThis,key,saved):delete globalThis[key]);
  }
  await import('./app.mjs?live-ui='+encodeURIComponent(t.name));
  await wait(0);
  const find=selector=>app.querySelector(selector);
  async function click(action,value=''){
    const node=find('[data-act="'+action+'"]'+(value?'[data-value="'+value+'"]':''));
    assert.ok(node&&!node.disabled,action+' unavailable on '+app.dataset.screen);
    node.click();
    await wait(0);
  }
  async function submit(){
    find('form').requestSubmit();
    await wait(0);
  }
  return {mock,app,window,find,click,calls,submit};
}

test('a guest follows an invite, shares just one theme, withdraws and continues alone',async t=>{
  const {app,window,find,click,calls,submit}=await openApp(t,{hash:'#live=f7h43q'});
  assert.equal(window.location.hash,'');
  assert.equal(find('#live-code').value,room.code);
  assert.equal(calls.length,0);
  await submit();
  assert.equal(calls[0].path,'/api/live?code='+room.code);
  assert.equal(find('h1').textContent,room.title);
  assert.equal(find('h1 img'),null);
  assert.match(find('.live-verse').textContent,/Psalm 46:1/);
  assert.match(find('[data-live-counts]').textContent,/Hope/);
  assert.doesNotMatch(find('[data-live-counts]').textContent,/Peace/);
  assert.equal(find('[data-act=liveShare]').disabled,true);
  await click('liveSelect','guidance');
  assert.equal(calls.length,1);
  await click('liveShare');
  const {token}=calls[1].data;
  assert.match(token,/^[0-9a-f-]{36}$/);
  assert.deepEqual(calls[1].data,{action:'share',code:room.code,token,theme:'guidance'});
  await click('liveSelect','comfort');
  await click('liveShare');
  assert.deepEqual(calls[2].data,{action:'share',code:room.code,token,theme:'comfort'});
  await click('liveWithdraw');
  assert.deepEqual(calls[3].data,{action:'share',code:room.code,token,theme:null});
  assert.ok(calls.every(({options})=>options.credentials==='omit'&&!options.headers?.Authorization));
  assert.equal(window.localStorage.length+window.sessionStorage.length,0);
  await click('livePersonal');
  assert.equal(app.dataset.screen,'check');
  assert.equal(find('[data-act=manual][aria-pressed=true]'),null);
  window.document.dispatchEvent(new window.Event('visibilitychange'));
  assert.equal(calls.length,4);
});

test('leaving cancels a pending join, and a room closed by the host stops polling',async t=>{
  const {app,window,find,click,submit,calls,mock}=await openApp(t);
  await click('live');
  find('#live-code').value='XX--';
  await submit();
  assert.equal(calls.length,0);
  const deferred=Promise.withResolvers();
  mock.live=()=>deferred.promise;
  find('#live-code').value=room.code;
  await submit();
  await click('today');
  assert.equal(calls[0].options.signal.aborted,true);
  deferred.resolve(Response.json(room));
  await wait(0);
  assert.equal(app.dataset.screen,'today');
  await click('live');
  find('#live-code').value=room.code;
  mock.live=()=>Response.json(room);
  await submit();
  assert.equal(app.dataset.screen,'live-room');
  mock.live=()=>Response.json({...room,ended:true});
  window.document.dispatchEvent(new window.Event('visibilitychange'));
  await wait(0);
  assert.equal(app.dataset.screen,'live-ended');
  assert.equal(find('[data-act=liveShare]'),null);
});

test('signed host retries safely, presents a passage, resumes by code and confirms the end',async t=>{
  const {app,find,click,submit,calls,mock,window}=await openApp(t,{signed:true});
  const clipboard=[];
  window.navigator.clipboard={writeText:async url=>clipboard.push(url)};
  await click('live');
  await click('liveHost');
  find('#live-title').value=' Sunday service ';
  find('#live-passage').value='worried';
  mock.live=()=>Response.json({},{status:503});
  await submit();
  assert.equal(app.dataset.screen,'live-host');
  mock.live=data=>Response.json({...room,ended:data?.action==='end'});
  await submit();
  assert.deepEqual(calls[0].data,calls[1].data);
  const {requestId}=calls[1].data;
  assert.match(requestId,/^[0-9a-f-]{36}$/);
  assert.deepEqual(calls[1].data,{action:'create',title:'Sunday service',moodId:'worried',requestId});
  await click('liveCopy');
  assert.deepEqual(clipboard,[origin+'/Promises.html#live='+room.code]);
  await click('livePresent');
  assert.equal(find('.live-invite strong').textContent,room.code);
  assert.equal(find('[data-act=liveShare]'),null);
  await click('liveRoom');
  await click('today');
  await click('live');
  find('#live-code').value=room.code;
  await click('liveResume');
  assert.deepEqual(calls[2].data,{action:'resume',code:room.code});
  await click('liveEnd');
  assert.equal(calls.length,3);
  await click('liveClose');
  assert.deepEqual(calls[3].data,{action:'end',code:room.code});
  assert.ok(calls.every(({options})=>options.headers.Authorization==='Bearer host-token'));
  assert.equal(app.dataset.screen,'live-ended');
});

test('a changed identity cannot reopen an old host session',async t=>{
  const {app,find,click,mock}=await openApp(t,{signed:true});
  const pending=Promise.withResolvers();
  mock.live=()=>pending.promise;
  await click('live');
  find('#live-code').value=room.code;
  await click('liveResume');
  clerk.session=null;
  clerk.user=null;
  await clerk.notify(clerk);
  pending.resolve(Response.json(room));
  await wait(0);
  assert.equal(app.dataset.screen,'today');
  await click('live');
  assert.equal(find('[data-act=liveResume]'),null);
  assert.ok(find('[data-act=liveSignIn]'));
});

test('a signed-in guest can join without revealing their account, even on a failed share',async t=>{
  const {find,click,submit,calls,mock,app}=await openApp(t,{signed:true});
  await click('live');
  find('#live-code').value=room.code;
  await submit();
  await click('liveSelect','hope');
  mock.live=()=>Response.json({},{status:410});
  await click('liveShare');
  assert.equal(app.dataset.screen,'live-ended');
  assert.equal(calls.length,2);
  assert.ok(calls.every(({options})=>options.credentials==='omit'&&!options.headers?.Authorization));
  assert.doesNotMatch(JSON.stringify(calls),/Ruth|user_one|session_one|host-token/);
});

test('a subscription refresh after sign-out cannot restore paid access',async t=>{
  const {click,app,mock}=await openApp(t,{signed:true});
  await click('you');
  await click('subscription');
  const picker=app.querySelector('#plan-picker');
  const pending=Promise.withResolvers();
  mock.me=()=>pending.promise;
  await click('syncAccess');
  clerk.session=null;
  clerk.user=null;
  await clerk.notify(clerk);
  pending.resolve(Response.json({adFree:true,billingEnabled:true,access:'subscription'}));
  await wait(0);
  assert.equal(app.dataset.screen,'today');
  assert.equal(picker.childElementCount,0);
  await click('voice');
  assert.equal(app.dataset.screen,'gate');
});

test('plans unmount on navigation, unavailable access prevents checkout, suspension revokes voice',async t=>{
  const {app,find,click,mock}=await openApp(t,{signed:true});
  await click('you');
  await click('subscription');
  const picker=find('#plan-picker');
  assert.match(picker.textContent,/Continue with Stripe/);
  assert.match(picker.textContent,/Continue with Paystack/);
  await click('you');
  assert.equal(picker.childElementCount,0);
  await click('subscription');
  mock.me=()=>Response.json({adFree:false,billingEnabled:true,access:'unavailable'});
  await click('syncAccess');
  assert.equal(find('#plan-picker'),null);
  assert.equal(picker.childElementCount,0);
  mock.me=()=>Response.json({adFree:true,billingEnabled:true,access:'subscription'});
  mock.billing=()=>Response.json({mode:'test',plan:'pro',manager:'clerk'});
  await click('syncAccess');
  const manage=find('#plan-picker button');
  assert.match(manage.textContent,/Manage subscription/);manage.click();
  assert.equal(clerk.managed,true);
  await click('you');
  await click('today');
  await click('voice');
  assert.equal(app.dataset.screen,'voice');
  await click('check');
  await click('today');
  await click('you');
  await click('subscription');
  mock.me=()=>Response.json({code:'account_paused',error:'Account access is paused.'},{status:403});
  await click('syncAccess');
  assert.equal(app.dataset.screen,'you');
  assert.match(app.textContent,/Account access is paused/);
  assert.ok(find('[data-act=out]'));
  assert.equal(find('[data-act=subscription]'),null);
  await click('today');
  await click('voice');
  assert.equal(app.dataset.screen,'gate');
});

test('the guest waits, enters automatically, reports and gives up the same anonymous seat',async t=>{
  const {app,window,find,click,submit,calls,mock}=await openApp(t,{signed:true,hash:'#live='+room.code});
  let full=true;
  const lobby={...room,admissionRequired:true,moodId:null,counts:{},total:0};
  mock.live=body=>{
    if(!body)return Response.json(lobby);
    if(body.action==='join')return Response.json(full?{...lobby,waiting:true,position:2}:
      {...room,admissionRequired:true,admitted:true,visitor:'b14c32dc-3b9c-4010-a3dc-f2e3d9650b91'});
    return Response.json({code:room.code,ok:true});
  };
  await submit();
  assert.match(app.textContent,/number 2/);
  assert.equal(find('[data-act=liveListen]'),null);
  assert.equal(find('[data-act=liveShare]'),null);
  full=false;
  window.document.dispatchEvent(new window.Event('visibilitychange'));
  await wait(0);
  assert.ok(find('[data-act=liveListen]'));
  assert.match(app.textContent,/Guest b14c32/);
  find('[data-reason]').value='safety';
  await click('liveReport');
  assert.match(app.textContent,/team for review/);
  await click('today');
  const commands=calls.filter(c=>c.data);
  assert.deepEqual(commands.map(c=>c.data.action),['join','join','report','depart']);
  assert.equal(new Set(commands.map(c=>c.data.token)).size,1);
  assert.equal(commands[2].data.reason,'safety');
  assert.ok(commands.every(c=>!c.options.headers.Authorization));
  assert.equal(commands.at(-1).options.keepalive,true);
});

test('a scheduled host can copy an invite and cancel before opening the microphone',async t=>{
  const {app,find,click,submit,calls,mock}=await openApp(t,{signed:true});
  await click('live');
  await click('liveHost');
  find('#live-title').value='Afternoon worship';
  const start=new Date(Date.now()+86400000);
  start.setMinutes(start.getMinutes()-start.getTimezoneOffset());
  find('#live-start').value=start.toISOString().slice(0,16);
  mock.live=body=>Response.json({...room,admissionRequired:true,scheduled:true,startsAt:body.startsAt,ended:body.action==='end'});
  await submit();
  assert.equal(calls[0].data.action,'create');
  assert.ok(Date.parse(calls[0].data.startsAt)>Date.now());
  assert.ok(find('[data-act=liveCopy]'));
  assert.equal(find('[data-act=liveMic]'),null);
  assert.match(app.textContent,/Waiting room/);
  await click('liveEnd');
  await click('liveClose');
  assert.equal(app.dataset.screen,'live-ended');
});

test('the Console root protects drafts and restores the host after display or cancellation',async t=>{
  const {app,window,mock,click,find,calls,submit}=await openApp(t,{signed:true,consoleRoot:true});
  const escape=()=>window.document.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(app.dataset.screen,'live');
  assert.equal(window.document.querySelector('.console-top a').href,'https://app.mypromises.xyz/');
  await click('liveHost');
  find('#live-title').value='Sunday evening';
  window.confirm=()=>false;
  escape();
  assert.equal(find('#live-title').value,'Sunday evening');
  window.confirm=()=>true;
  await click('liveCancelCreate');
  assert.equal(app.dataset.screen,'live');
  assert.equal(calls.length,0);
  await click('liveHost');
  find('#live-title').value='Sunday evening';
  mock.live=data=>Response.json({...room,ended:data.action==='end'});
  await submit();
  await click('livePresent');
  escape();
  assert.equal(app.dataset.screen,'live-room');
  assert.equal(window.document.activeElement.dataset.act,'livePresent');
  await click('liveEnd');escape();
  assert.equal(app.dataset.screen,'live-room');
  assert.equal(window.document.activeElement.dataset.act,'liveEnd');
  assert.equal(calls.length,1);
  await click('liveEnd');await click('liveClose');
  assert.equal(app.dataset.screen,'live-ended');
  assert.equal(find('[data-act=today]'),null);
  await click('live');
  assert.equal(app.dataset.screen,'live');
  assert.ok(find('[data-act=out]'));
});

test('a theme change keeps audio mounted and preserves a pending listener report',async t=>{
  const {mock,find,click,submit}=await openApp(t,{hash:'#live='+room.code});
  const active={...room,admissionRequired:true,admitted:true};
  mock.live=()=>Response.json(active);
  await submit();
  const audio=find('[data-live-audio]');
  const reason=find('[data-reason]');
  reason.closest('details').open=true;reason.value='safety';
  await click('liveSelect','comfort');await click('liveShare');
  assert.equal(find('[data-live-audio]'),audio);
  assert.equal(find('[data-reason]'),reason);
  assert.equal(reason.value,'safety');
  assert.equal(reason.closest('details').open,true);
});

test('new-account handoff requires explicit acknowledgement and opens personal settings without guest details',async t=>{
  const {app,find,click}=await openApp(t,{signed:true});
  clerk.user=clerk.session=null;
  await clerk.notify(clerk);
  let opens=0;
  clerk.openSignUp=()=>{opens++;};
  t.after(()=>{delete clerk.openSignUp;});
  await click('you');
  find('#name').value='Previous guest';
  await click('prefs');assert.equal(find('#name').value,'Previous guest');
  await click('up');
  assert.equal(app.dataset.screen,'signup');
  assert.ok(find('[data-act=register]').disabled);
  assert.equal(opens,0);
  assert.ok(find('[href*="#terms"]'));
  assert.ok(find('[href*="#privacy"]'));
  find('#signup-check').click();await click('register');
  assert.equal(opens,1);
  clerk.user={id:'user_two',firstName:'Ada'};
  clerk.session={id:'session_two',getToken:async()=>'member-token'};
  await clerk.notify(clerk);
  assert.equal(app.dataset.screen,'you');
  assert.equal(find('#name').value,'Ada');
  assert.equal(find('#signup-check'),null);
});

test('private host keeps passes off links, approves the right seat and previews the group cue before publishing',async t=>{
  const {app,window,mock,click,find,calls,submit}=await openApp(t,{signed:true,consoleRoot:true});
  const clipboard=[];
  window.navigator.clipboard={writeText:async v=>clipboard.push(v)};
  const visitor='e76372af-1790-4da5-8f61-0bcf9aff7ef4';
  const until=new Date(Date.now()+1800000).toISOString();
  mock.live=body=>{
    if(body.action==='create')return Response.json({...room,admissionRequired:true,restricted:true,passUntil:until});
    if(body.action==='roleInfo')return Response.json({listeners:[],guests:[],pending:[visitor],waiting:1});
    if(body.action==='approveGuest')return Response.json({listeners:[],guests:[visitor],pending:[],waiting:0});
    if(body.action==='rotatePass')return Response.json({ok:true,until});
    return Response.json({code:room.code,ok:true});
  };
  await click('liveHost');
  find('#live-title').value='Worship';
  find('#live-restricted').checked=true;
  await submit();
  const pass=calls[0].data.pass;
  assert.match(pass,/^[a-f0-9]{12}$/);
  await click('liveCopy');
  assert.equal(clipboard[0],'https://live.mypromises.xyz/j/'+room.code);
  await click('liveCopyPass');
  assert.equal(clipboard[1],pass);
  await click('livePresent');
  assert.ok(!app.innerHTML.includes(pass));
  await click('liveRoom');
  await click('liveRole');
  assert.ok(app.textContent.includes('Guest e76372'));
  await click('liveAdmit',visitor);
  assert.equal(calls.at(-1).data.listener,visitor);
  assert.equal(find('[data-delegate-seat]').options[1].value,visitor);
  await click('liveDraftCue','hope');
  assert.equal(calls.at(-1).data.action,'approveGuest');
  assert.equal(find('[data-live-reading]').value,'hopeful');
  await click('liveCue');
  assert.equal(calls.at(-1).data.moodId,'hopeful');
  assert.match(find('[data-live-cue]').textContent,/Romans 15:13/);
  window.confirm=()=>true;
  await click('liveRotate');
  assert.notEqual(calls.at(-1).data.pass,pass);
  assert.ok(!app.innerHTML.includes(pass));
});

test('a separate pass and pending approval keep listeners out until a host allows their seat',async t=>{
  const {app,window,mock,click,find,calls,submit}=await openApp(t,{hash:'#live='+room.code});
  const lobby={...room,admissionRequired:true,restricted:true,title:'Private gathering'};
  let approved=false;
  mock.live=body=>{
    if(!body)return Response.json(lobby);
    if(approved)return Response.json({...room,admissionRequired:true,admitted:true,restricted:true});
    return Response.json({...lobby,...(body.pass==='abcde1234567'?{pendingApproval:true,visitor:'998aad'}:{needsPass:true})});
  };
  await submit();
  assert.ok(!find('[data-act=liveListen]'));
  find('[data-pass-entry]').value='abcde1234567';
  await click('liveSubmitPass');
  assert.match(app.textContent,/998aad/);
  assert.ok(!find('[data-act=liveShare]'));
  approved=true;
  window.document.dispatchEvent(new window.Event('visibilitychange'));
  await wait(0);
  assert.ok(find('[data-act=liveListen]'));
  assert.ok(calls.filter(x=>x.data).every(x=>x.data.token===calls[1].data.token&&!x.options.headers.Authorization));
  assert.equal(calls.at(-1).data.pass,undefined);
});

test('protected Console surfaces requests automatically, then distinguishes approval from a confirmed seat',async t=>{
  const {window,mock,click,find,calls,submit}=await openApp(t,{signed:true,consoleRoot:true});
  const active={...room,admissionRequired:true,restricted:true,passUntil:new Date(Date.now()+1800000).toISOString()};
  const guest=crypto.randomUUID(), helper=crypto.randomUUID();
  const poll=async()=>{
    window.document.dispatchEvent(new window.Event('visibilitychange'));
    await wait(0);
  };
  let snapshot={code:room.code,listeners:[],guests:[helper],waiting:0,pending:[]};
  mock.live=body=>{
    if(body.action==='roleInfo')return Response.json(snapshot);
    if(body.action==='approveGuest'){
      snapshot={...snapshot,pending:[]};
      return Response.json(snapshot);
    }
    return Response.json(active);
  };
  await click('liveHost');
  find('#live-title').value='Sunday worship';
  find('#live-restricted').checked=true;
  await submit();
  const count=find('[data-admission-count]'),sound=find('[data-live-audio]');
  const draft=find('[data-live-caption]'),selection=find('[data-delegate-seat]');
  selection.value=helper;
  draft.closest('details').open=true;
  draft.value='Welcome to worship';
  draft.focus();
  assert.match(count.textContent,/1 present · 0 awaiting approval/);
  snapshot={...snapshot,pending:[guest],waiting:1};
  await poll();
  assert.equal(find('[data-moderation]').open,false);
  assert.match(count.textContent,/1 present · 1 awaiting approval/);
  assert.equal(find('[data-act=liveAdmit]').closest('details'),null);
  assert.equal(window.document.activeElement,draft);
  assert.equal(find('[data-live-audio]'),sound);
  await click('liveAdmit',guest);
  assert.equal(find('[data-act=liveAdmit]'),null);
  assert.match(count.textContent,/1 present · 0 awaiting approval · 1 approved, waiting to enter/);
  snapshot={...snapshot,guests:[guest,helper],waiting:0};
  await poll();
  assert.equal(count.textContent,'2 present · 0 awaiting approval');
  assert.equal(selection.value,helper);
  assert.equal(selection.options.length,3);
  assert.equal(find('[data-live-caption]').value,'Welcome to worship');
  assert.equal(find('[data-live-audio]'),sound);
  assert.deepEqual(calls.map(c=>c.data.action),['create','roleInfo','resume','roleInfo','approveGuest','resume','roleInfo']);
  assert.ok(calls.filter(c=>c.data.action==='roleInfo').every(c=>c.options.headers.Authorization==='Bearer host-token'));
  await click('livePresent');
  assert.equal(find('[data-admission-count]'),null);
  await poll();
  assert.equal(calls.at(-1).data.action,'resume');
});

test('a slow host roster read cannot overwrite an admission or trigger overlapping reads',async t=>{
  const {window,mock,click,find,calls,submit}=await openApp(t,{signed:true,consoleRoot:true});
  const active={...room,admissionRequired:true,restricted:true,passUntil:new Date(Date.now()+1800000).toISOString()};
  const guest=crypto.randomUUID();
  const old={code:room.code,listeners:[],guests:[],waiting:1,pending:[guest]};
  const stale=Promise.withResolvers();
  let reads=0;
  mock.live=body=>{
    if(body.action==='roleInfo')return ++reads===1?Response.json(old):stale.promise;
    if(body.action==='approveGuest')return Response.json({...old,pending:[],waiting:0,guests:[guest]});
    return Response.json(active);
  };
  await click('liveHost');
  find('#live-title').value='Prayer';
  find('#live-restricted').checked=true;
  await submit();
  for(let i=0;i<2;i++){
    window.document.dispatchEvent(new window.Event('visibilitychange'));
    await wait(0);
  }
  assert.equal(reads,2);
  const request=calls.filter(c=>c.data.action==='roleInfo').at(-1);
  await click('liveAdmit',guest);
  assert.equal(request.options.signal.aborted,true);
  stale.resolve(Response.json(old));
  await wait(0);
  assert.equal(find('[data-act=liveAdmit]'),null);
  assert.equal(find('[data-admission-count]').textContent,'1 present · 0 awaiting approval');
});

test('testing legacy web guest interruption uses fresh signed admission, never replays the old ticket, stops on hidden/revoked/ended',async t=>{
  const {signer}=await import('./services/live-relay-vercel/protocol.mjs');
  const {randomUUID}=await import('node:crypto');
  const visitor=randomUUID(),stream=randomUUID(),signing=signer('a'.repeat(64),'test');
  let clock=Date.now(), mode='open';
  function fresh(){
    clock+=1000;const ticket=signing.issue('listen',room.code,stream,visitor,clock);
    assert.equal(signing.verify('listen',room.code,stream,ticket,clock),visitor);
    return 'https://media-testing.mypromises.xyz/v1/'+room.code+'/'+stream+'.mp3?ticket='+ticket;
  }
  let playback=fresh(); const first=playback;
  const {mock,window,find,click,submit,calls,app}=await openApp(t,{hash:'#live='+room.code,testing:true});
  const plays=[];
  t.mock.method(window.HTMLMediaElement.prototype,'play',function(){plays.push(this.src);return Promise.resolve();});
  t.mock.method(window.HTMLMediaElement.prototype,'pause',()=>{});
  t.mock.method(window.HTMLMediaElement.prototype,'load',()=>{});
  let hidden=false;
  Object.defineProperty(window.document,'hidden',{configurable:true,get:()=>hidden});
  const visibility=async()=>{window.document.dispatchEvent(new window.Event('visibilitychange'));await wait(0);};
  mock.live=body=>{
    if(body?.action==='quality'||body?.action==='depart')return Response.json({ok:true,code:room.code});
    if(!body)return Response.json({...room,admissionRequired:true});
    assert.equal(body.action,'join');
    if(mode==='revoked')return Response.json({error:'revoked'},{status:403});
    if(mode==='ended')return Response.json({...room,ended:true});
    return Response.json({...room,admissionRequired:true,admitted:true,playback,relayResume:true});
  };
  await submit();await click('liveRelayListen');assert.deepEqual(plays,[first]);
  const interrupt=()=>find('[data-broadcast-player]').dispatchEvent(new window.Event('ended'));
  interrupt();assert.equal(find('[data-broadcast-player]').hasAttribute('src'),false);
  await visibility();assert.deepEqual(plays,[first]);
  playback=fresh();const second=playback;await visibility();assert.deepEqual(plays,[first,second]);
  assert.equal(new Set(calls.filter(x=>x.data?.action==='join').map(x=>x.data.token)).size,1);
  interrupt();hidden=true;await visibility();playback=fresh();hidden=false;await visibility();
  assert.deepEqual(plays,[first,second]);
  await click('liveRelayListen');const third=playback;interrupt();mode='revoked';playback=fresh();await visibility();
  assert.match(app.textContent,/You no longer have access/);assert.deepEqual(plays,[first,second,third]);
  mode='open';find('#live-code').value=room.code;await submit();await click('liveRelayListen');
  const fourth=playback;interrupt();mode='ended';playback=fresh();await visibility();
  assert.equal(app.dataset.screen,'live-ended');assert.deepEqual(plays,[first,second,third,fourth]);
});
