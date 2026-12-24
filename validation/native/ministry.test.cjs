const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { act,create } = require('react-test-renderer');
const { loadScreen,mount } = require('./harness.cjs');

const id = '12345678-1234-4000-8000-123456789012';
const permission = (code,status=403)=>Object.assign(Error('Request failed'),{code,status});
const privateMessage = 'Private prayer request for my brother.';
const row = status=>({id,status,createdAt:'2026-12-14T12:00:00Z',message:privateMessage});

async function fixture(t, respond) {
  const listeners=new Set(),calls=[],alerts=[],leaves=[],writing=[];
  const backRef={current:null};
  const appState={currentState:'active',addEventListener(type,fn){
    assert.equal(type,'change');listeners.add(fn);return {remove:()=>listeners.delete(fn)};
  }};
  const rn={
    ActivityIndicator:'ActivityIndicator',AppState:appState,Pressable:'Pressable',Text:'Text',TextInput:'TextInput',View:'View',
    Alert:{alert(title,message,choices){alerts.push({title,message,choices});}},StyleSheet:{create:styles=>styles}
  };
  const {MinisterConsole}=loadScreen('MinisterConsole',{react:React,'react-native':rn,'@expo/vector-icons/Feather':'Icon'});
  const account={userId:'minister-01',signOut:()=>leaves.push('signed-out'),api(path,method,body,signal){
    assert.equal(path,'/api/ministry');
    const call={path,method,body,signal};calls.push(call);
    return Promise.resolve().then(()=>respond(call));
  }};
  let tree;
  await act(async()=>{tree=create(React.createElement(MinisterConsole,{account,backRef,
    onBack:()=>leaves.push('back'),onBusy:value=>writing.push(value)}));});
  t.after(async()=>{
    await act(async()=>tree.unmount());
    assert.equal(listeners.size,0);
    assert.equal(backRef.current,null);
  });
  const text=node=>node.findAllByType('Text').flatMap(item=>item.children).join(' ');
  const read=()=>text(tree.root);
  const find=label=>tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel===label||text(n).trim().startsWith(label));
  const tap=async label=>{
    const button=find(label);assert.ok(button,'Missing '+label+' in '+read());assert.ok(!button.props.disabled);
    await act(async()=>button.props.onPress());
  };
  const choose=async label=>{
    const action=alerts.at(-1)?.choices.find(choice=>choice.text===label);
    assert.ok(action,'Missing '+label);await act(async()=>action.onPress?.());
  };
  const input=async (label,value)=>{
    const field=tree.root.findAllByType('TextInput').find(n=>n.props.accessibilityLabel===label);
    assert.ok(field,'Missing '+label);await act(async()=>field.props.onChangeText(value));
  };
  const state=async next=>{
    appState.currentState=next;
    await act(async()=>{for(const listener of listeners)listener(next);});
  };
  return {leaves,calls,read,find,tap,input,choose,state,writing,back:()=>act(async()=>backRef.current())};
}

test('assigned ministry case only reveals its message after acceptance and preserves reply on both Back controls',async t=>{
  let status='open';
  const app=await fixture(t,({method,body})=>{
    if(method==='GET')return {cases:[row(status)],resources:[]};
    if(body.action==='accept')status='accepted';
    if(body.action==='reply'){
      assert.deepEqual(body,{action:'reply',id,reply:'Thank you for sharing.'});
      status='responded';
    }
    return {id,status};
  });
  await app.tap('Request 12345678');
  assert.doesNotMatch(app.read(),/Private prayer request/);
  assert.equal(app.find('In-app reply'),undefined);
  await app.tap('Accept request');
  assert.match(app.read(),/Private prayer request/);
  await app.input('In-app reply','Thank you for sharing.');
  await app.tap('Review reply');
  assert.match(app.read(),/Review your reply/);
  await app.back();
  await app.tap('Review reply');
  await app.tap('Back to reply');
  await app.tap('Review reply');
  assert.match(app.read(),/Thank you for sharing/);
  await app.tap('Send reply');
  assert.match(app.read(),/Reply sent/);
  assert.doesNotMatch(app.read(),/Private prayer request|Thank you for sharing/);
  assert.deepEqual(app.calls.filter(c=>c.method==='POST').map(c=>c.body.action),['accept','reply']);
  assert.deepEqual(app.writing,[true,false,true,false]);
});

test('backgrounding drops private text and a late response cannot restore it after access changes',async t=>{
  let replay;
  let accesses=0;
  const app=await fixture(t,({signal})=>{
    if(++accesses===1)return {cases:[row('accepted')]};
    if(accesses===2){
      assert.equal(signal.aborted,false);
      return new Promise(resolve=>{replay=()=>resolve({cases:[row('accepted')]});});
    }
    throw permission('staff_required');
  });
  await app.tap('Request 12345678');
  await app.input('In-app reply','Unsent private words');
  assert.match(app.read(),/Private prayer request/);
  await app.state('background');
  assert.doesNotMatch(app.read(),/Private prayer request|Unsent private words|Request 12345678/);
  await app.state('active');
  await app.state('background');
  assert.equal(app.calls[1].signal.aborted,true);
  await app.state('active');
  await act(async()=>replay());
  assert.match(app.read(),/no current ministry assignment/);
  assert.doesNotMatch(app.read(),/Private prayer request|Unsent private words|Request 12345678/);
});

test('backgrounding releases only the active mutation and a late receipt cannot release another screen',async t=>{
  let finish;
  const app=await fixture(t,({method})=>{
    if(method==='GET')return {cases:[row('accepted')]};
    return new Promise(resolve=>{finish=()=>resolve({id});});
  });
  await app.tap('Request 12345678');
  await app.input('In-app reply','Draft');
  await app.tap('Review reply');
  const send=app.find('Send reply');
  await act(async()=>{void send.props.onPress();});
  assert.deepEqual(app.writing,[true]);
  await app.state('background');
  assert.deepEqual(app.writing,[true,false]);
  await act(async()=>finish());
  assert.deepEqual(app.writing,[true,false]);
  assert.doesNotMatch(app.read(),/Reply sent|Private prayer request/);
});

test('two-step and induction gates block ministry access independently',async t=>{
  let invited=true,deny=false;
  const app=await fixture(t,({method,body})=>{
    if(deny)throw permission('mfa_required');
    if(method==='GET')return invited?{invitation:{id,name:'Ruth',ministry:'River Church',days:30}}:{cases:[]};
    assert.deepEqual(body,{action:'acceptInvite',id,induction:true});
    invited=false;
    return {id};
  });
  assert.match(app.read(),/Ministry invitation/);
  assert.equal(app.find('Accept invitation').props.disabled,true);
  await app.tap('I completed safeguarding induction and agree to the ministry code of conduct.');
  await app.tap('Accept invitation');
  assert.match(app.read(),/Ministry invitation accepted/);
  deny=true;
  await app.tap('Refresh requests');
  assert.match(app.read(),/Sign in again with two-step verification/);
  assert.equal(app.find('Share a resource'),undefined);
  assert.equal(app.find('Apply or check application'),undefined);
});

test('an unassigned member can apply after declarations and only the server confirms the review',async t=>{
  let application=null;
  const app=await fixture(t,({method,body})=>{
    if(method==='GET')throw permission('staff_required');
    if(body.action==='application')return {application};
    assert.deepEqual(body,{action:'apply',name:'Ruth',ministry:'River Church',proof:'directory',training:true,conduct:true});
    application={id,name:'Ruth',ministry:'River Church'};
    return {id};
  });
  await app.tap('Apply or check application');
  await app.input('Display name','Ruth');
  await app.input('Ministry or church','River Church');
  await app.tap('Church directory');
  assert.equal(app.find('Apply for review').props.disabled,true);
  await app.tap('I have completed safeguarding training and can provide a reference for independent checks.');
  await app.tap('I am 18 or older. I agree to protect confidentiality, use in-app replies and return conflicts.');
  await app.tap('Apply for review');
  assert.equal(app.calls.filter(c=>c.body?.action==='apply').length,0);
  await app.choose('Submit application');
  assert.match(app.read(),/Application submitted/);
  assert.match(app.read(),/Awaiting independent checks/);
});

test('native You enters and leaves Minister inbox and sends only an authenticated Ministry request',async t=>{
  const version='terms-2026-12-14';
  const app=await mount(t,{platform:'android',signedIn:true,respond:({url,method,headers})=>{
    assert.equal(headers.authorization,'Bearer test-token');
    if(url==='/v1/me')return Response.json({sync:true,history:[],profile:{name:'Ada',age:32,gender:'undisclosed'},journalLimit:140,adFree:false,access:'free'});
    if(url==='/v1/operations')return Response.json({workspaces:['ministry'],version,consent:{version},resources:[],ministers:[],requests:[]});
    assert.equal(url,'/v1/ministry');
    assert.equal(method,'GET');
    return Response.json({cases:[],resources:[]});
  }});
  assert.equal(app.calls.some(call=>call.url==='/v1/ministry'),false);
  await app.tap('you');await app.tap('Account settings');
  await app.tap('Minister inbox');
  app.has('Your assignments');
  assert.equal(app.calls.filter(call=>call.url==='/v1/ministry').length,1);
  await app.back();
  app.has('Console');
  app.has('Minister inbox');
  assert.equal(app.links.length,0);
});

test('unassigned members can apply from settings without reaching the staff inbox or Console',async t=>{
  const app=await mount(t,{signedIn:true,respond:({url,method,body})=>{
    if(url==='/v1/me')return Response.json({sync:true,profile:{name:'Ada',age:34,gender:'female'},history:[],journalLimit:140});
    if(url==='/v1/operations')return Response.json({version:'v1',consent:{version:'v1'},workspaces:[]});
    assert.equal(url,'/v1/ministry');
    assert.equal(method,'POST');
    assert.deepEqual(body,{action:'application'});
    return Response.json({application:null});
  }});
  await app.tap('you');await app.tap('Account settings');
  assert.doesNotMatch(app.screen(),/Minister inbox|Mobile Console/);
  await app.tap('Ministry application');
  app.has('Ministry or church');
  assert.doesNotMatch(app.screen(),/Your assignments|Share a resource/);
  await app.back();app.has('Account settings');
  assert.equal(app.calls.filter(c=>c.url==='/v1/ministry').length,1);
});

test('a pending minister accepts induction before staff navigation appears and the inbox stays closed until selected',async t=>{
  let accepted=false,read=0;
  const refresh=Promise.withResolvers();
  const app=await mount(t,{signedIn:true,respond:({url,method,body})=>{
    if(url==='/v1/me')return Response.json({sync:true,profile:{name:'Ada',age:34,gender:'female'},history:[],journalLimit:140});
    if(url==='/v1/operations')return accepted?refresh.promise:Response.json({
      version:'v1',consent:{version:'v1'},workspaces:[],ministryInvitation:true
    });
    assert.equal(url,'/v1/ministry');
    if(method==='GET'){
      if(!accepted)return Response.json({invitation:{id,name:'Ada',ministry:'River Church',days:30}});
      read++;return Response.json({cases:[row('open')],resources:[]});
    }
    assert.deepEqual(body,{action:'acceptInvite',id,induction:true});
    accepted=true;
    return Response.json({scope:'minister'});
  }});
  await app.tap('you');await app.tap('Account settings');
  assert.doesNotMatch(app.screen(),/Minister inbox|Mobile Console/);
  await app.tap('Ministry application');app.has('Ministry invitation');
  assert.ok(app.disabled('Accept invitation'));
  await app.tap('I completed safeguarding induction and agree to the ministry code of conduct.');
  let pending;
  await act(async()=>{
    const accept=app.root.findAllByType('Pressable').find(button=>
      button.findAllByType('Text').some(text=>text.children.includes('Accept invitation')));
    pending=accept.props.onPress();
  });
  assert.ok(app.disabled('Back'));
  await app.back();
  assert.doesNotMatch(app.screen(),/Account settings|Minister inbox/);
  await act(async()=>{
    refresh.resolve(Response.json({version:'v1',consent:{version:'v1'},workspaces:['ministry']}));
    await pending;
  });
  app.has('Ministry invitation accepted.');
  assert.equal(read,0);
  await app.tap('Back to account settings');app.has('Mobile Console');
  assert.doesNotMatch(app.screen(),/Ministry application/);
  await app.tap('Minister inbox');app.has('Your assignments');
  assert.equal(read,1);
  await app.back();await app.tap('Mobile Console');
  app.has('Minister inbox');
  assert.doesNotMatch(app.screen(),/Technical support|Safeguarding|Independent reviewer/);
});
