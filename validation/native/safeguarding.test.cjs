const test=require('node:test');
const assert=require('node:assert/strict');
const React=require('react');
const {act,create}=require('react-test-renderer');
const {loadScreen,mount}=require('./harness.cjs');

const id='12345678-1234-4000-8000-123456789012',second='25891234-1234-4000-8000-123456789012';
const reviewer={key:'a'.repeat(32),name:'Alex Taylor'};
const liaison={name:'Sam Green',email:'liaison@example.invalid'};
const at='2026-12-15T12:15:00Z';
const alert={id,escalated:at,status:'closed',concern:'pressure',evidence:'Private reply',owner:'Private owner'};
const assigned=(status='assigned')=>({id,status,level:['not_resolved','intervention'].includes(status)?3:2,
  reason:'pressure',timeline:[{status:'assigned',at},{status,at}],liaison,evidence:'Private reply'});
const permission=(status,code)=>Object.assign(Error('Hidden backend detail'),{status,code});
const intake=(alerts=[alert])=>({role:'safeguarding',alerts});
const results=(cases=[])=>({role:'safeguarding',cases,reviewers:[reviewer]});

async function fixture(t,{account={},get=()=>results(),queue=()=>intake(),submit=()=>assert.fail('Unexpected assignment')}={}){
  const calls=[],listeners=new Set(),backs=new Set(),backRef={current:null},errors=[];
  let exits=0,visible=true,tree;
  function subscribe(list,type,expected,fn){
    assert.equal(type,expected);list.add(fn);return {remove:()=>list.delete(fn)};
  }
  const rn={
    View:'View',ActivityIndicator:'ActivityIndicator',ScrollView:'ScrollView',Pressable:'Pressable',Text:'Text',
    StyleSheet:{create:value=>value},
    AppState:{currentState:'active',addEventListener:(type,fn)=>subscribe(listeners,type,'change',fn)},
    BackHandler:{addEventListener:(type,fn)=>subscribe(backs,type,'hardwareBackPress',fn)}
  };
  const {Safeguarding}=loadScreen('Safeguarding',{react:React,'react-native':rn,'@expo/vector-icons/MaterialIcons':'Icon',
    './DeviceGate':{useDeviceVisible:()=>visible},'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'}});
  const api=async(path,method,body,signal)=>{
    calls.push({path,method,body,signal});
    try{
      assert.ok(signal&&!signal.aborted);
      if(path==='/api/reviews?scope=staff'){
        assert.equal(method,'GET');assert.equal(body,undefined);
        return await get();
      }
      assert.equal(method,'POST');
      if(path==='/api/cockpit'){
        assert.deepEqual(body,{action:'staffQueue',scope:'safeguarding'});
        return await queue();
      }
      assert.equal(path,'/api/reviews');assert.equal(body.action,'assign');
      return await submit(body);
    }catch(error){if(error.code==='ERR_ASSERTION')errors.push(error);throw error;}
  };
  let identity={userId:'user_staff',api,...account};
  const screen=()=>React.createElement(Safeguarding,{account:identity,onBack:()=>{exits++;},backRef});
  await act(async()=>{tree=create(screen());});
  t.after(async()=>{
    await act(async()=>tree.unmount());
    assert.equal(listeners.size+backs.size,0);
    assert.equal(backRef.current,null);
    if(errors.length)throw errors[0];
  });
  const text=node=>node.findAllByType('Text').map(t=>t.children.join('')).join(' ');
  const read=()=>text(tree.root);
  const find=label=>tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel===label);
  const tap=async label=>{
    const item=find(label);
    assert.ok(item,'Missing '+label+' in '+read());assert.ok(!item.props.disabled);
    await act(async()=>{item.props.onPress();});
  };
  const state=async next=>act(async()=>{rn.AppState.currentState=next;for(const fn of listeners)fn(next);});
  const change=async(props,shown=true)=>act(async()=>{visible=shown;identity={...identity,...props};tree.update(screen());});
  const back=async()=>act(async()=>{assert.equal([...backs][0](),true);});
  return {read,find,tap,calls,state,change,back,backRef,exits:()=>exits,commands:()=>calls.filter(c=>c.path==='/api/reviews')};
}

test('the assigned category is preserved through explicit handoff and both Back controls',async t=>{
  let sent=false;
  const app=await fixture(t,{get:()=>results(sent?[assigned()]:[]),submit:body=>{
    assert.deepEqual(body,{action:'assign',id,reason:'pressure',reviewer:reviewer.key});
    sent=true;return {id,status:'assigned'};
  }});
  assert.doesNotMatch(app.read(),/Private reply|Private owner|Sam Green/);
  await app.tap('Case 12345678');
  assert.match(app.read(),/Pressure or coercion/);
  assert.equal(app.find('Another concern'),undefined);
  assert.equal(app.find('Review referral').props.disabled,true);
  await app.tap(reviewer.name);await app.tap('Review referral');
  assert.match(app.read(),/Escalate to level 2/);
  assert.doesNotMatch(app.read(),/Private reply|Private owner|Sam Green/);
  await app.back();assert.equal(app.find('Review referral').props.disabled,false);
  await app.tap('Review referral');
  assert.equal(app.commands().length,0);
  const send=app.find('Escalate and assign case').props.onPress;
  await act(async()=>{send();send();});
  assert.equal(app.commands().length,1);
  assert.match(app.read(),/Case assigned/);assert.match(app.read(),/0 awaiting referral/);
  await app.tap('Case 12345678');
  assert.match(app.read(),/Case history/);assert.match(app.read(),/liaison@example.invalid/);
  assert.doesNotMatch(app.read(),/Private reply|Reassign|Close case/);
  await app.tap('Back');await act(async()=>{app.backRef.current();});
  assert.equal(app.exits(),1);
});

test('unassigned care requires a category and reviewer, excludes unrelated and previously reviewed alerts',async t=>{
  const open={...alert,id:second,concern:null,status:'accepted'};
  const other=(prefix,values)=>({...open,id:prefix+second.slice(1),...values});
  const app=await fixture(t,{get:()=>results([assigned('intervention')]),queue:()=>intake([
    alert,open,other('3',{escalated:null}),other('4',{kind:'prayer'}),other('5',{concern:'unknown'}),other('6',{status:'closed'})
  ])});
  assert.match(app.read(),/1 awaiting referral/);
  assert.match(app.read(),/Further intervention/);
  await app.tap('Case 25891234');await app.tap(reviewer.name);
  assert.equal(app.find('Review referral').props.disabled,true);
  await app.tap('Inappropriate behaviour');await app.tap('Review referral');
  assert.match(app.read(),/Inappropriate behaviour/);
  await app.tap('Back');await app.back();assert.equal(app.commands().length,0);
});

test('statuses and liaison remain read-only for the safeguarding role',async t=>{
  let status='in_review';
  const app=await fixture(t,{get:()=>results([assigned(status)])});
  for(const [code,name] of Object.entries({in_review:'In review',resolved:'Resolved',not_resolved:'Not resolved',intervention:'Further intervention'})){
    status=code;await app.tap('Refresh intake');await app.tap('Case 12345678');
    assert.ok(app.read().includes(name));assert.ok(app.read().includes(liaison.name));
    assert.equal(app.find('Review referral'),undefined);await app.back();
  }
  assert.equal(app.commands().length,0);
});

test('a guest, paused identity, locked device or mismatched role has no access',async t=>{
  const app=await fixture(t,{account:{userId:null},get:()=>({...results([assigned()]),role:'admin'})});
  assert.equal(app.calls.length,0);
  await app.change({userId:'other',paused:true});assert.equal(app.calls.length,0);
  await app.change({paused:false},false);assert.equal(app.calls.length,0);
  await app.change({});
  assert.equal(app.calls.length,1);
  assert.doesNotMatch(app.read(),/12345678|Sam Green/);assert.match(app.read(),/current safeguarding assignment/);
});

test('permission expiry and consent checks clear all case data before refresh',async t=>{
  let response=()=>intake();
  const app=await fixture(t,{queue:()=>response()});
  for(const [code,expected] of [['mfa_required',/two-step verification/],['consent_required',/privacy choices/],['staff_required',/safeguarding assignment/]]){
    response=()=>{throw permission(403,code);};
    await app.tap('Refresh intake');assert.match(app.read(),expected);
    assert.doesNotMatch(app.read(),/12345678|Hidden backend detail/);
  }
  response=()=>({...intake(),role:'admin'});
  await app.tap('Refresh intake');assert.doesNotMatch(app.read(),/12345678/);
});

test('backgrounding cancels a read and rejects stale data on identity change or lock',async t=>{
  let resolve,reading=true;
  const app=await fixture(t,{queue:()=>reading?new Promise(yes=>{resolve=yes;}):intake([])});
  const pending=app.calls.at(-1);
  await app.state('background');assert.equal(pending.signal.aborted,true);assert.equal(app.read(),'');
  reading=false;
  await app.state('active');await act(async()=>resolve(intake()));
  assert.doesNotMatch(app.read(),/12345678/);
  await app.change({},false);assert.equal(app.read(),'');
  await app.change({userId:'new-user'});
  assert.match(app.read(),/No escalated cases/);
});

for(const [status,expected] of [[409,/has changed/],[503,/couldn’t be confirmed/],[403,/two-step verification/]]){
  test('a failed assignment clears private choices and never retries the mutation automatically · '+status,async t=>{
    const app=await fixture(t,{submit:()=>{throw permission(status,status===403?'mfa_required':'stale');}});
    await app.tap('Case 12345678');await app.tap(reviewer.name);await app.tap('Review referral');
    await app.tap('Escalate and assign case');assert.match(app.read(),expected);
    assert.doesNotMatch(app.read(),/Alex Taylor|12345678|Private reply/);
    await app.tap('Refresh intake');assert.equal(app.commands().length,1);
  });
}

test('recorded handoff followed by failed refresh is not replayed on resume',async t=>{
  let sent=false;
  const app=await fixture(t,{get:()=>{if(sent)throw permission(403,'staff_required');return results();},
    submit:()=>{sent=true;return {id,status:'assigned'};}});
  await app.tap('Case 12345678');await app.tap(reviewer.name);await app.tap('Review referral');
  await app.tap('Escalate and assign case');assert.match(app.read(),/Assignment recorded/);
  await app.state('background');await app.state('active');
  assert.doesNotMatch(app.read(),/12345678|Alex Taylor/);
  assert.equal(app.commands().length,1);
});

test('You → Mobile Console → Safeguarding uses authenticated scoped reads, assignment and native Back',async t=>{
  let assignedNow=false,revoked=false;
  const commands=[];
  const app=await mount(t,{signedIn:true,width:320,fontScale:1.5,platform:'android',respond:({url,method,body,headers})=>{
    if(url.startsWith('/v1/media'))return Response.json({}, {status:503});
    assert.equal(headers.authorization,'Bearer test-token');
    if(url.startsWith('/v1/me'))return Response.json({adFree:false,access:'free',sync:true,history:[],profile:{name:'Ada',age:32,gender:'undisclosed'},journalLimit:140});
    if(url==='/v1/operations'){
      assert.equal(method,'GET');
      return Response.json({workspaces:['safeguarding'],version:'current',consent:{version:'current'}});
    }
    if(url==='/v1/reviews?scope=staff'){
      assert.equal(method,'GET');assert.equal(body,undefined);
      return revoked?Response.json({code:'staff_required'},{status:403}):Response.json(results(assignedNow?[assigned()]:[]));
    }
    assert.equal(method,'POST');
    if(url==='/v1/cockpit'){
      assert.deepEqual(body,{action:'staffQueue',scope:'safeguarding'});
      return Response.json(intake());
    }
    assert.equal(url,'/v1/reviews');
    commands.push(body);assignedNow=true;
    return Response.json({id,status:'assigned'});
  }});
  await app.tap('you');await app.tap('Account settings');await app.tap('Mobile Console');app.has('Staff access');
  assert.doesNotMatch(app.screen(),/Minister inbox|Technical support|Independent reviewer/);
  await app.tap('Safeguarding');await app.tap('Case 12345678');app.has('Pressure or coercion');
  await app.tap(reviewer.name);await app.tap('Review referral');
  assert.deepEqual(commands,[]);await app.back();app.has('Review referral');
  await app.tap('Review referral');await app.tap('Escalate and assign case');
  assert.deepEqual(commands,[{action:'assign',id,reviewer:reviewer.key,reason:'pressure'}]);
  app.has('Case assigned to an independent reviewer.');
  await app.tap('Case 12345678');app.has(liaison.email);
  assert.doesNotMatch(app.screen(),/Private reply|Private owner/);
  revoked=true;
  await app.setAppState('background');assert.doesNotMatch(app.screen(),/12345678|Sam Green|example.invalid/);
  await app.setAppState('active');app.has('current safeguarding assignment');
  assert.doesNotMatch(app.screen(),/12345678|Sam Green|example.invalid/);
  await app.back();app.has('Staff access');
  assert.equal(commands.length,1);
  assert.deepEqual(app.links,[]);assert.deepEqual(app.shares,[]);
  assert.doesNotMatch(JSON.stringify([...app.stored]),/12345678|Sam Green|Alex Taylor|example.invalid|Private reply/);
});
