const test=require('node:test');
const assert=require('node:assert/strict');
const React=require('react');
const {act,create}=require('react-test-renderer');
const {loadScreen,mount}=require('./harness.cjs');

const id='12345678-0000-4000-a000-000000000000',trace='abcdef01-1234-4000-a000-000000000000';
const read={action:'staffQueue',scope:'technical'};
const incident={id,category:'audio',priority:'urgent',claimed:false,mine:null,trace};
const mine={...incident,claimed:true,mine:true};
const event={id:trace,at:'2026-12-15T08:00:30Z',route:'live',method:'POST',status:504,ms:310,message:'PRIVATE'};
const queue=(incidents=[incident])=>({role:'technical',incidents,
  health:[{route:'live',total:10,ok:8,denied:0,throttled:1,failures:1,p95:310}],
  events:[event,{...event,id,at:'2026-12-15T08:01:30Z',status:200,ms:17},{...event,route:'PRIVATE'}],
  alerts:[{name:'PRIVATE'}],audit:[{id:'PRIVATE'}]});

async function mountSupport(t,respond,{initial={},backRef}={}){
  const listeners=new Set(),handlers=new Set(),requests=[];
  const app={currentState:'active',addEventListener(name,fn){
    listeners.add(fn);return {remove:()=>listeners.delete(fn)};
  }};
  const {TechnicalSupport}=loadScreen('TechnicalSupport',{
    react:React,'./DeviceGate':{useDeviceVisible:()=>true},
    'react-native':{ActivityIndicator:'ActivityIndicator',View:'View',Text:'Text',ScrollView:'ScrollView',Pressable:'Pressable',
      StyleSheet:{create:s=>s},AppState:app,BackHandler:{addEventListener(name,fn){handlers.add(fn);return {remove:()=>handlers.delete(fn)};}}},
    'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},
    'react-native-svg':{__esModule:true,default:'Svg',Path:'Path',Circle:'Circle'},
    '@expo/vector-icons/MaterialIcons':'Icon'
  });
  const api=async(path,method,body,signal)=>{
    requests.push({path,method,body,signal});
    return respond(body,requests.length);
  };
  let tree,exits=0;
  const render=account=>act(async()=>{
    const element=React.createElement(TechnicalSupport,{account:{api,userId:'user_tech',...account},backRef,onBack:()=>exits++});
    if(tree)tree.update(element);else tree=create(element);
  });
  await render(initial);
  t.after(async()=>{
    await act(async()=>tree.unmount());
    assert.equal(listeners.size+handlers.size,0);
    if(backRef)assert.equal(backRef.current,null);
    for(const {path,method,signal} of requests){
      assert.equal(path,'/api/cockpit');assert.equal(method,'POST');assert.ok(signal instanceof AbortSignal);
    }
  });
  const text=node=>node.findAllByType('Text').map(t=>t.children.join('')).join(' ');
  const screen=()=>text(tree.root);
  function button(label){
    const node=tree.root.findAllByType('Pressable').find(n=>text(n).startsWith(label)||n.props.accessibilityLabel===label);
    assert.ok(node,'Missing '+label+' on '+screen());return node.props.onPress;
  }
  const tap=label=>act(async()=>{await button(label)();});
  const back=()=>act(async()=>{assert.equal((backRef?.current||[...handlers][0])(),true);});
  const state=next=>act(async()=>{app.currentState=next;for(const fn of listeners)fn(next);});
  return {render,screen,tap,button,back,state,requests,bodies:()=>requests.map(r=>r.body),exits:()=>exits};
}

test('only scoped reads, redacted rows and explicit verified claim / resolve transitions',async t=>{
  const replies=[queue(),{id},queue([mine]),{id},queue([])];
  const ui=await mountSupport(t,()=>replies.shift());
  assert.deepEqual(ui.bodies(),[read]);assert.match(ui.screen(),/95% within 310 ms/);
  assert.match(ui.screen(),/08:00 POST Live  ·  504  ·  310 ms/);
  assert.doesNotMatch(ui.screen(),/PRIVATE|abcdef01|0000-4000/);
  await ui.tap('Audio');
  assert.match(ui.screen(),/Peak 310 ms/);
  await ui.tap('Claim incident');
  assert.match(ui.screen(),/Assigned to you/);
  await ui.tap('Mark incident resolved');
  assert.doesNotMatch(ui.screen(),/Confirm resolution/);
  await ui.tap('Recovered');await ui.back();
  assert.equal(ui.requests.length,3);
  await ui.tap('Mark incident resolved');await ui.tap('Mitigated');await ui.tap('Confirm resolution');
  assert.match(ui.screen(),/Resolved  ·  Mitigated/);
  assert.deepEqual(ui.bodies(),[read,{action:'claimIncident',id},read,{action:'resolveIncident',id,resolution:'mitigated'},read]);
  await ui.tap('Return to incidents');assert.match(ui.screen(),/No open incidents/);
  await ui.back();assert.equal(ui.exits(),1);
});

test('a colleague’s incident is read-only and delegated Back exits in order',async t=>{
  const ui=await mountSupport(t,()=>queue([{...mine,mine:false}]),{backRef:{current:null}});
  await ui.tap('Audio');assert.match(ui.screen(),/Assigned to a colleague/);
  assert.doesNotMatch(ui.screen(),/Claim incident|Mark incident resolved/);
  await ui.back();assert.match(ui.screen(),/Open incidents/);
  await ui.back();assert.equal(ui.exits(),1);assert.deepEqual(ui.bodies(),[read]);
});

test('other roles, malformed incidents, staff revocation and MFA errors disclose no diagnostics',async t=>{
  const results=[...['admin','reviewer','safeguarding','invited','member'].map(role=>({...queue(),role})),
    queue([{...incident,category:'PRIVATE'}]),{status:403,code:'mfa_required'},{status:401}];
  const ui=await mountSupport(t,()=>{const value=results.shift();if(value.status)throw value;return value;});
  for(let i=0;i<8;i++){
    if(i)await ui.tap('Refresh access');
    assert.doesNotMatch(ui.screen(),/PRIVATE|live|Audio|12345678/);
    if(i===6)assert.match(ui.screen(),/two-step/);
    if(i===7)assert.match(ui.screen(),/session ended/);
  }
});

test('background aborts an in-flight write, discards stale callbacks and rechecks revoked access on return',async t=>{
  const pending=Promise.withResolvers();
  const ui=await mountSupport(t,(_,n)=>{if(n===1)return queue();if(n===2)return pending.promise;throw {status:403};});
  await ui.tap('Audio');
  const claim=ui.button('Claim incident');
  await act(async()=>{void claim();void claim();});
  assert.equal(ui.requests.length,2);
  await ui.state('background');assert.ok(ui.requests[1].signal.aborted);
  assert.doesNotMatch(ui.screen(),/Audio|live/);
  await ui.state('active');await act(async()=>{pending.resolve({id});await claim();});
  assert.match(ui.screen(),/doesn’t have technical support access/);
  assert.deepEqual(ui.bodies(),[read,{action:'claimIncident',id},read]);
});

test('account switch ignores the old response and suspended or offline sessions cannot read',async t=>{
  const pending=Promise.withResolvers();
  const ui=await mountSupport(t,(_,n)=>n===1?pending.promise:queue([]));
  await ui.render({userId:'user_next'});assert.ok(ui.requests[0].signal.aborted);
  await act(async()=>pending.resolve(queue()));
  assert.match(ui.screen(),/No open incidents/);assert.doesNotMatch(ui.screen(),/Audio/);
  for(const change of [{paused:true},{expired:true},{offline:true},{connected:false},{userId:null}]){
    await ui.render(change);assert.doesNotMatch(ui.screen(),/live|Open incidents/);
  }
  assert.equal(ui.requests.length,2);
});

test('stale claim, mismatched receipt and unverified resolution never report success',async t=>{
  const ui=await mountSupport(t,(_,n)=>{
    if(n===2)throw {status:409};
    return [queue(),null,queue(),{id:trace},queue([mine]),{id},queue([mine])][n-1];
  });
  await ui.tap('Audio');await ui.tap('Claim incident');
  assert.match(ui.screen(),/incident changed/);
  await ui.tap('Refresh access');await ui.tap('Audio');await ui.tap('Claim incident');
  assert.match(ui.screen(),/Couldn’t verify/);
  await ui.tap('Refresh access');await ui.tap('Audio');await ui.tap('Mark incident resolved');
  await ui.tap('False alarm');await ui.tap('Confirm resolution');
  assert.match(ui.screen(),/Couldn’t verify/);assert.doesNotMatch(ui.screen(),/Resolved|Audio|live/);
});

test('a timed-out queue is erased, and refreshing starts a new scoped read',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1000});
  const ui=await mountSupport(t,()=>queue());
  const open=ui.button('Audio');
  await act(async()=>t.mock.timers.tick(60001));
  await act(async()=>open());
  assert.match(ui.screen(),/view has expired/);assert.doesNotMatch(ui.screen(),/Audio|live/);
  await ui.tap('Refresh access');assert.match(ui.screen(),/Audio/);
  assert.deepEqual(ui.bodies(),[read,read]);
});

test('the native transport matches the real operations service and rejects a revoked grant before a write',async t=>{
  const {operationsService}=require('../../server/modules/operations/service.mjs');
  const principal={userId:'user_tech',factorAge:0};
  let grant={id:trace,scope:'technical',accepted:'2026-12-15'};
  let row=incident;
  const calls=[];
  const service=operationsService({
    assignment:async()=>grant,
    reviewer:async()=>false,
    technical:async ctx=>{
      calls.push(ctx);
      return {incidents:[row],events:[event],health:[]};
    },
    incident:async(ctx,command)=>{
      calls.push(ctx);
      if(command.id===id&&command.action==='claimIncident'){
        row=mine;return {id};
      }
      throw Error('Unexpected incident write');
    }
  },{});
  const ui=await mountSupport(t,command=>service.cockpit(principal,command));
  await ui.tap('Audio');await ui.tap('Claim incident');
  assert.match(ui.screen(),/Assigned to you/);
  grant=null;
  await ui.tap('Mark incident resolved');await ui.tap('Recovered');await ui.tap('Confirm resolution');
  assert.match(ui.screen(),/doesn’t have technical support access/);
  assert.doesNotMatch(ui.screen(),/Audio|Resolved/);
  assert.deepEqual(calls,Array(3).fill({userId:principal.userId,role:'technical',assignment:trace}));
});

test('Android You → Mobile Console → Technical support uses only authenticated scoped requests and returns on Back',async t=>{
  const version='2026-12-14.2';
  const replies=[queue(),{id},queue([mine]),{id},queue([])];
  const app=await mount(t,{signedIn:true,platform:'android',respond:({url,headers,method})=>{
    assert.equal(headers.authorization,'Bearer test-token');
    if(url==='/v1/me')return Response.json({sync:true,history:[],profile:{name:'Ada',age:32,gender:'undisclosed'},journalLimit:140,adFree:false,access:'free'});
    if(url==='/v1/operations')return Response.json({workspaces:['technical'],version,consent:{version},resources:[],ministers:[],requests:[]});
    assert.equal(url,'/v1/cockpit');assert.equal(method,'POST');
    return Response.json(replies.shift());
  }});
  const bodies=()=>app.calls.filter(call=>call.url==='/v1/cockpit').map(call=>call.body);
  await app.tap('you');await app.tap('Account settings');await app.tap('Mobile Console');app.has('Staff access');
  assert.doesNotMatch(app.screen(),/Minister inbox|Independent reviewer|Safeguarding/);
  assert.deepEqual(bodies(),[]);
  await app.tap('Technical support');app.has('Open incidents');
  await app.tap('Audio');await app.tap('Claim incident');app.has('Assigned to you');
  await app.tap('Mark incident resolved');await app.tap('Recovered');await app.tap('Confirm resolution');
  app.has('Resolved  ·  Recovered');
  await app.back();app.has('No open incidents');
  await app.back();app.has('Staff access');
  await app.back();app.has('Account settings');
  await app.tap('Done');app.has('Edit profile');
  assert.deepEqual(bodies(),[read,{action:'claimIncident',id},read,{action:'resolveIncident',id,resolution:'recovered'},read]);
});
