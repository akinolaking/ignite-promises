const test=require('node:test');
const assert=require('node:assert/strict');
const React=require('react');
const {act,create}=require('react-test-renderer');
const {loadScreen}=require('./harness.cjs');
const id='5346a8e1-7a27-4799-b342-11ab38d51672';
const row=(status='assigned')=>({id,status,level:['intervention','not_resolved'].includes(status)?3:2,reason:'pressure',
  timeline:(status==='assigned'?['assigned']:status==='in_review'?['assigned','in_review']:['assigned','in_review',status])
    .map((s,i)=>({status:s,at:new Date(1765000000000+i*60000).toISOString()})),
  liaison:{name:'Sam Reed',email:'sam@example.invalid'},member:'secret identity',content:'secret message'});
const list=status=>({role:'independent',reviewers:[],cases:status?[row(status)]:[]});
const failure=(status,code)=>Object.assign(Error('secret error'),{status,code});
const open='Open Case 5346A8E1';

async function mountReview(t,respond){
  const calls=[],events=[];
  let back,listener,tree;
  const {CaseReview}=loadScreen('CaseReview',{
    react:React,
    'react-native':{
      ActivityIndicator:'ActivityIndicator',Pressable:'Pressable',View:'View',ScrollView:'ScrollView',Text:'Text',
      AppState:{currentState:'active',addEventListener(kind,fn){listener=fn;return {remove(){listener=null;}};}},
      BackHandler:{addEventListener(kind,fn){back=fn;return {remove(){back=null;}};}},
      StyleSheet:{create:s=>s}
    },
    'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},'@expo/vector-icons/MaterialIcons':'Icon'
  });
  function page(userId){
    const account={userId,name:'Jordan Smith',signOut:()=>events.push('logout'),
      api:async(path,method,body,signal)=>{
        calls.push({path,method,body,signal,userId});
        return respond({path,method,body,signal,userId});
      }};
    return React.createElement(CaseReview,{account,onBack:()=>events.push('exit')});
  }
  await act(async()=>{tree=create(page('reviewer'));});
  t.after(async()=>{
    await act(async()=>tree.unmount());
    assert.equal(listener,null);
    assert.equal(back,null);
    assert.ok(calls.every(c=>c.path==='/api/reviews'&&['GET','POST'].includes(c.method)));
  });
  const button=label=>{
    const saved=tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel===label);
    assert.ok(saved,'Missing '+label);
    return saved.props.onPress;
  };
  return {calls,events,
    text:()=>tree.root.findAllByType('Text').map(t=>t.children.join('')).join(' '),
    tap:label=>act(async()=>button(label)()),
    twice:label=>act(async()=>{const fn=button(label);fn();fn();}),
    identity:user=>act(async()=>tree.update(page(user))),
    background:()=>act(async()=>listener('background')),
    back:()=>act(async()=>{back();})};
}

for(const [selection,outcome,label] of [
  ['Resolved','resolved','Resolved'],['Not resolved','not_resolved','Not resolved'],
  ['Request further intervention','intervention','Further intervention']
]){
  test('assigned review → checked start → '+outcome+' → read-only status confirmed by GET',async t=>{
    let status='assigned';
    const app=await mountReview(t,({method,body})=>{
      if(method==='GET')return list(status);
      status=body.action==='start'?'in_review':body.outcome;
      return {id,status};
    });
    assert.match(app.text(),/Jordan Smith.*Independent reviewer.*1 assigned/);
    assert.doesNotMatch(app.text(),/secret|Sam Reed|sam@example/);
    await app.tap(open);
    assert.match(app.text(),/Pressure or coercion.*Sam Reed.*sam@example.invalid/);
    await app.twice('Begin review');
    assert.match(app.text(),/In review.*You began your review/);
    await app.tap('Referral and liaison');
    assert.match(app.text(),/Sam Reed/);
    await app.tap(selection);
    await app.tap('Cancel');
    assert.equal(status,'in_review');
    await app.tap(selection);
    await app.twice('Record outcome');
    assert.match(app.text(),new RegExp(label));
    if(outcome==='intervention')assert.match(app.text(),/Who takes it from here/);
    assert.doesNotMatch(app.text(),/secret|Record the outcome|Begin review/);
    assert.deepEqual(app.calls.filter(c=>c.body).map(c=>c.body),[{action:'start',id},{action:'outcome',id,outcome}]);
    assert.equal(app.calls.at(-1).method,'GET');
    await app.tap('Leave case');
    assert.deepEqual(app.events,['exit']);
    assert.equal(app.text(),'');
  });
}

test('independent reviewer handles empty, disabled, expired MFA and wrong-role responses without disclosing cases',async t=>{
  for(const [reply,check] of [
    [list(),/No cases need/],
    [failure(404),/Reviews unavailable/],
    [failure(403,'mfa_required'),/Two-step verification required/],
    [failure(403,'staff_required'),/Access unavailable/],
    [{...list('assigned'),role:'admin'},/Access unavailable/],
    [{...list('assigned'),reviewers:[{name:'private'}]},/Access unavailable/],
    [{...list(),cases:[{...row(),reason:'extra'}]},/Unable to load/]
  ]){
    const app=await mountReview(t,()=>{if(reply instanceof Error)throw reply;return reply;});
    assert.match(app.text(),check);
    assert.doesNotMatch(app.text(),/secret|private|5346A8E1|Sam Reed/);
    if(reply?.code==='mfa_required'){
      await app.tap('Sign out');
      assert.deepEqual(app.events,['logout']);
    }
  }
});

test('network failures, missing assignments, permission loss and lost receipts clear all case data',async t=>{
  let error=failure(503);
  const app=await mountReview(t,({method})=>{
    if(error)throw error;
    return method==='GET'?list('assigned'):{id,status:'in_review'};
  });
  assert.match(app.text(),/Unable to load/);
  error=null;
  await app.tap('Reload assignments');
  await app.tap(open);
  await app.tap('Begin review');
  assert.match(app.text(),/Update not confirmed/);
  assert.doesNotMatch(app.text(),/Sam Reed|5346A8E1/);
  await app.tap('Reload assignments');
  error=failure(409);
  await app.tap(open);
  assert.match(app.text(),/Assignment changed/);
  error=null;
  await app.tap('Reload assignments');
  await app.tap(open);
  error=failure(403,'staff_required');
  await app.tap('Begin review');
  assert.match(app.text(),/Access unavailable/);
  assert.doesNotMatch(app.text(),/Sam Reed|5346A8E1/);
});

test('account changes, backgrounding and Back abort pending reads and a late reply cannot reopen the screen',async t=>{
  for(const action of ['identity','background','back']){
    let resolve;
    const app=await mountReview(t,({userId})=>userId==='reviewer'?new Promise(done=>{resolve=done;}):list());
    assert.match(app.text(),/Checking assignments/);
    await app[action]('other');
    assert.ok(app.calls[0].signal.aborted);
    await act(async()=>resolve(list('assigned')));
    assert.doesNotMatch(app.text(),/5346A8E1/);
    if(action==='identity')assert.match(app.text(),/No cases need/);
    else {assert.deepEqual(app.events,['exit']);assert.equal(app.text(),'');}
  }
});

test('an idle reviewer loses visibility at the next permission check, including during confirmation',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let revoked=false;
  const app=await mountReview(t,()=>{
    if(revoked)throw failure(403,'staff_required');
    return list('in_review');
  });
  await app.tap(open);
  await app.tap('Resolved');
  assert.match(app.text(),/Confirm outcome/);
  revoked=true;
  await act(async()=>t.mock.timers.tick(60000));
  assert.match(app.text(),/Access unavailable/);
  assert.doesNotMatch(app.text(),/Sam Reed|Confirm outcome|5346A8E1/);
  assert.equal(app.calls.filter(c=>c.method==='POST').length,0);
});

test('a backgrounded outcome cannot resurface a case on a delayed write acknowledgement',async t=>{
  let release;
  const app=await mountReview(t,({method})=>method==='POST'?new Promise(done=>{release=done;}):list('in_review'));
  await app.tap(open);
  await app.tap('Request further intervention');
  await app.twice('Record outcome');
  const post=app.calls.at(-1);
  assert.equal(post.method,'POST');
  await app.background();
  assert.ok(post.signal.aborted);
  await act(async()=>release({id,status:'intervention'}));
  assert.equal(app.calls.at(-1),post);
  assert.equal(app.text(),'');
  assert.deepEqual(app.events,['exit']);
});

test('You → Mobile Console → Independent reviewer uses only assigned review endpoints and exits on background',async t=>{
  const {mount}=require('./harness.cjs');
  let mfa=false;
  let status='assigned';
  const app=await mount(t,{signedIn:true,platform:'android',respond:({url,method,headers,body})=>{
    assert.equal(headers.authorization,'Bearer test-token');
    if(url==='/v1/me'||url==='/v1/me?access=1')return Response.json({access:'free',adFree:false,sync:true,profile:{name:'Ada',age:32,gender:'undisclosed'},history:[],journalLimit:140});
    if(url==='/v1/operations')return Response.json({workspaces:['reviewer'],version:'current',consent:{version:'current'},ministers:[],requests:[],resources:[]});
    assert.equal(url,'/v1/reviews');
    if(mfa)return Response.json({code:'mfa_required'},{status:403});
    if(method==='GET')return Response.json(list(status));
    assert.equal(method,'POST');
    assert.deepEqual(body,{action:'start',id});
    status='in_review';
    return Response.json({id,status});
  }});
  await app.tap('you');await app.tap('Account settings');
  await app.tap('Mobile Console');
  assert.doesNotMatch(app.screen(),/Minister inbox|Technical support|Safeguarding/);
  await app.tap('Independent reviewer');
  app.has('Assigned cases');
  app.has('Case 5346A8E1');
  await app.tap(open);
  app.has('Case 5346A8E1');
  app.has('Sam Reed');
  await app.tap('Begin review');
  app.has('You began your review');
  await app.back();
  app.has('Needs review');
  await app.back();
  app.has('Staff access');
  await app.tap('Independent reviewer');
  await app.tap(open);
  await app.setAppState('background');
  assert.doesNotMatch(app.screen(),/5346A8E1|Sam Reed|You began your review/);
  await app.setAppState('active');
  app.has('Staff access');
  mfa=true;
  await app.tap('Independent reviewer');
  app.has('Two-step verification required');
  assert.doesNotMatch(app.screen(),/5346A8E1|Sam Reed/);
  await app.tap('Back to Mobile Console');
  app.has('Staff access');
  await app.back();
  app.has('Account settings');
  assert.doesNotMatch(JSON.stringify([...app.stored]),/5346a8e1|Sam Reed|secret/i);
  assert.deepEqual(app.links,[]);
});
