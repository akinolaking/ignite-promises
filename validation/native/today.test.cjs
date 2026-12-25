const {mountMember}=require('./member-session.cjs');
const test=require('node:test');
const assert=require('node:assert/strict');
const React=require('react');
const {act,create}=require('react-test-renderer');
const {loadScreen,mount}=require('./harness.cjs');

const today='2026-12-24';
const peaceful={day:today,moodId:'peaceful',ref:'Isaiah 26:3',reflection:'private note',createdAt:new Date(2026,11,24,9,12)};
const week=[peaceful,{day:'2026-12-23',moodId:'peaceful'},{day:'2026-12-21',moodId:'grateful'},
  {day:'2026-12-20',moodId:'worried'},{day:'2026-12-18',moodId:'peaceful'},
  {day:'2026-12-17',moodId:'tired'}];

async function render(t,props={},component='Today',dimensions={width:402,height:874,fontScale:1}) {
  const screen=loadScreen(component==='Feelings'?'Feelings':'Today',{
    react:React,
    'react-native':{View:'View',ScrollView:'ScrollView',Pressable:'Pressable',Text:'Text',useWindowDimensions:()=>dimensions,
      StyleSheet:{create:s=>s}},
    '@expo/vector-icons/Feather':'Icon',
    'react-native-svg':{default:'Svg',SvgXml:'SvgXml',Path:'Path',__esModule:true},
  })[component];
  const routes=[],actions=[];
  let tree;
  const predefined={
    today,name:'Ada N',go:id=>routes.push(id),onQuickCheck:id=>actions.push(id),
    onBookmark:()=>actions.push('bookmark'),onReadPromise:()=>actions.push('promise'),
    onEditProfile:()=>actions.push('edit'),onReflect:entry=>actions.push(['write',entry]),onHistory:()=>actions.push('history'),
    openEntry:entry=>actions.push(['open',entry]),
  };
  const update=async extra=>act(async()=>{
    const next=React.createElement(screen,{...predefined,...props,...extra});
    if(tree)tree.update(next);else tree=create(next);
  });
  await update({});
  t.after(()=>act(async()=>tree.unmount()));
  const checkLabels=()=>assert.ok(tree.root.findAllByType('Pressable').every(n=>
    n.props.accessibilityRole&&n.props.accessibilityLabel?.trim()),'Every action must have a role and label');
  checkLabels();
  const words=node=>node.findAllByType('Text').map(n=>n.children.join('')).join(' ');
  const tap=async label=>{
    const target=tree.root.findAllByType('Pressable').find(n=>
      n.props.accessibilityLabel===label||words(n).startsWith(label));
    assert.ok(target,'Missing '+label+' in '+words(tree.root));
    assert.ok(!target.props.disabled);
    await act(async()=>{target.props.onPress();});
    checkLabels();
  };
  const swipe=async(dx,dy=0)=>{
    const pager=tree.root.findByType('ScrollView');
    assert.ok(pager.props.horizontal&&pager.props.pagingEnabled&&pager.props.directionalLockEnabled);
    const width=dimensions.width-88;
    await act(async()=>pager.props.onLayout({nativeEvent:{layout:{width}}}));
    if(Math.abs(dx)>Math.abs(dy))await act(async()=>pager.props.onMomentumScrollEnd({
      nativeEvent:{contentOffset:{x:dx<0?width:0},layoutMeasurement:{width}}
    }));
  };
  const visible=()=>tree.root.findAllByType('Text').filter(n=>{
    for(let parent=n.parent;parent;parent=parent.parent)if(parent.props.accessibilityElementsHidden)return false;
    return true;
  }).map(n=>n.children.join('')).join(' ');
  return {tap,swipe,update,screen:visible,root:tree.root,routes,actions};
}

test('first visit uses the actual daily verse and five distinct single-tap check-ins',async t=>{
  const home=await render(t);
  assert.match(home.screen(),/Thursday, 24 December Good (morning|afternoon|evening), Ada/);
  assert.match(home.screen(),/Your personal promise When I am afraid, I will put my trust in you. Psalm 56:3 Read & pray/);
  assert.match(home.screen(),/Your first check-in will appear here/);
  assert.match(home.screen(),/Your feelings 7 days 30 days No check-ins in the last 7 days/);
  assert.doesNotMatch(home.screen(),/Saved to your journey/);
  await home.swipe(-70);
  assert.match(home.screen(),/Your last 30 days Check in to see/);
  await home.tap('Start a check-in');
  assert.deepEqual(home.routes.splice(0),['check']);
  for(const action of ['Edit profile','Save verse','Read & pray','Worried','Sad','Tired','Peaceful','Grateful',
    'Check in','Music','Go live','Pray','Open my journey'])await home.tap(action);
  assert.deepEqual(home.actions,['edit','bookmark','promise','worried','sad','tired','peaceful','grateful']);
  assert.deepEqual(home.routes,['check','listen','live','prayer','journey']);
  const vectors=home.root.findAllByType('SvgXml');
  assert.equal(vectors.filter(n=>n.props.width===48).length,5);
  assert.ok(vectors.every(n=>n.props.xml.includes('viewBox')&&!/undefined|<text/.test(n.props.xml)));
});

test('first check-in respects member privacy and only opens the actual saved entry',async t=>{
  const home=await render(t,{entries:[peaceful],synced:true});
  assert.match(home.screen(),/Felt peaceful 9:12 am Saved to your journey/);
  assert.doesNotMatch(home.screen(),/private note|Saved for this session/);
  assert.match(home.screen(),/Your feelings 7 days 30 days Peaceful ·  One check-in/);
  await home.tap('30 days');
  assert.match(home.screen(),/1 day checked in Peaceful 1/);
  await home.tap('View feeling history');
  assert.deepEqual(home.routes,['history']);
  await home.tap('Felt peaceful');
  assert.deepEqual(home.actions,[['open',peaceful]]);
  await home.update({synced:true,bookmarked:true});
  assert.match(home.screen(),/Saved to your journey/);
  await home.tap('Remove saved verse');
  assert.equal(home.actions.at(-1),'bookmark');
});

test('returning dashboard switches periods by tap and directional swipe without stealing vertical scroll',async t=>{
  const home=await render(t,{entries:week,live:true,miniPlayer:React.createElement('Text',null,'Active music')});
  assert.match(home.screen(),/Peaceful on 3 of 5 check-in days Fri Sat Sun Mon Tue Wed Thu/);
  assert.match(home.screen(),/Active music/);
  assert.doesNotMatch(home.screen(),/private note|Read Psalm/);
  assert.match(home.screen(),/Your personal promise/);
  await home.swipe(-80,135);
  assert.doesNotMatch(home.screen(),/6 days checked in/);
  await home.tap('30 days');
  assert.match(home.screen(),/6 days checked in Peaceful 3 Grateful 1 Worried 1/);
  await home.swipe(65);
  assert.match(home.screen(),/3 of 5/);
  await home.swipe(-65);
  assert.match(home.screen(),/6 days checked in/);
  await home.tap('7 days');
  assert.match(home.screen(),/3 of 5/);
  await home.tap('Return to Ignite Live');
  assert.deepEqual(home.routes,['live']);
});

test('a quiet week still gives access to a previous check-in in the 30-day card',async t=>{
  const home=await render(t,{entries:[{...peaceful,day:'2026-11-25'}]});
  assert.match(home.screen(),/No check-ins in the last 7 days/);
  await home.tap('30 days');
  assert.match(home.screen(),/1 day checked in Peaceful 1/);
  await home.tap('View feeling history');
  assert.deepEqual(home.routes,['journey']);
  await home.update({busy:true});
  assert.equal(home.root.findByType('ScrollView').props.scrollEnabled,false);
  assert.ok(home.root.findAllByType('Pressable').every(n=>n.props.disabled));
});

test('dismissed score, earlier reading, narrow layouts and disabled inputs stay safe',async t=>{
  const home=await render(t,{entries:week,showScore:false,reading:{day:'2025-12-03',title:'Psalm 46'}},
    'Today',{width:320,height:640,fontScale:2});
  assert.doesNotMatch(home.screen(),/Your feelings|check-in days|Read Psalm 46|private note/);
  const reads=[];
  await home.update({busy:true,reading:{day:today,title:'Psalm 46',onOpen:()=>reads.push(true)}});
  assert.match(home.screen(),/Read Psalm 46/);
  assert.ok(home.root.findAllByType('Pressable').every(n=>n.props.disabled));
  assert.deepEqual(reads,[]);
});

test('first-day Journey renders no invented history and reopens both the personal and saved verse',async t=>{
  const home=await render(t,{},'FirstJourney');
  assert.match(home.screen(),/18 – 24/);
  assert.match(home.screen(),/Choose a feeling to start your Journey/);
  await home.tap('History');
  await home.tap('Tired');
  await home.tap('See all feelings');
  await home.update({entries:[peaceful],bookmarked:true});
  assert.match(home.screen(),/Your first check-in Peaceful 9:12 am/);
  await home.tap('Peaceful');
  await home.tap('Saved');
  await home.tap('Write a reflection');
  await home.tap('History');
  await home.tap('Back to Today');
  assert.deepEqual(home.actions,['history','tired',['open',peaceful],'promise',['write',peaceful],'history']);
  assert.deepEqual(home.routes,['check','today']);
});

test('full feelings journey has named controls and preserves the selected lead',async t=>{
  const ids=[],shown=[];
  const home=await render(t,{choices:ids,choose:id=>ids.unshift(id),day:today,show:id=>shown.push(id)},
    'Feelings',{width:320,height:640,fontScale:1.7});
  await home.tap('Type it out');
  await home.tap('Use voice');
  await home.tap('I’d like some support');
  await home.tap('Choose feelings');
  await home.tap('Use my own words');
  assert.deepEqual(home.routes,['type','voice','support','type']);
  assert.equal(home.root.findAllByType('SvgXml').length,5);
  await home.tap('Tired');
  await home.tap('Hopeful');
  await home.update({choices:ids.slice()});
  await home.tap('Review my feelings');
  assert.match(home.screen(),/Hopeful and tired.*Hopeful will guide your reading/);
  await home.tap('Change feelings');
  await home.tap('Review my feelings');
  await home.tap('Open my Promise');
  assert.deepEqual(shown,['hopeful']);
});

test('a member quick check-in and a saved verse stay distinct after losing connectivity',async t=>{
  const app=await mountMember(t,{save:true});
  await app.tap('Save verse');
  await app.tap('Peaceful');
  app.has('Felt peaceful');
  app.has('Saved to your journey');
  await app.setOnline(false);
  const requests=app.calls.length;
  await app.tap('Open my journey');
  app.has('Your first check-in');
  app.has('Psalm 56:3');
  await app.tap('Write a reflection');
  assert.equal(app.field(),'');
  await app.back();
  app.has('Isaiah 26:3');
  await app.tap('View in Journey');
  await app.tap('Today');
  await app.tap('Remove saved verse');
  await app.tap('Journey');
  assert.doesNotMatch(app.screen(),/Psalm 56:3/);
  assert.deepEqual(app.calls.slice(requests).map(call=>call.url),[]);
  assert.deepEqual(app.calls.filter(call=>call.method!=='GET').map(call=>call.body.moodId),['peaceful']);
  assert.doesNotMatch(JSON.stringify([...app.stored]),/peaceful|Psalm 56:3|Isaiah 26:3/i);
});

test('member quick check-in requires a matching save, preserves an existing day and clears on account switch',async t=>{
  let attempts=0;
  const app=await mount(t,{signedIn:true,respond:({url,body,headers,method})=>{
    assert.equal(headers.authorization,'Bearer test-token');
    if(url==='/v1/me'||url==='/v1/me?access=1')return Response.json({
      sync:true,history:[],profile:{name:'Ada',age:22,gender:'undisclosed'},access:'free',adFree:false,
    });
    assert.equal(url,'/v1/entries');
    assert.equal(method,'POST');
    assert.equal(body.moodId,'peaceful');
    assert.equal(body.ref,'Isaiah 26:3');
    assert.equal(body.reflection,undefined);
    attempts++;
    return Response.json({...body,moodId:attempts===1?'worried':body.moodId,createdAt:new Date().toISOString()});
  }});
  await app.tap('Save verse');
  await app.tap('Peaceful');
  app.has('Your first check-in will appear here');
  assert.match(app.alerts.at(-1).title,/Couldn’t save/);
  await app.tap('Peaceful');
  app.has('Saved to your journey');
  await app.tap('Grateful');
  app.has('Grateful will guide your reading');
  assert.equal(attempts,2,'A new feeling must not silently replace an existing check-in');
  await app.changeIdentity('Sam');
  app.has('Your first check-in will appear here');
  assert.ok(app.root.findByProps({accessibilityLabel:'Save verse'}));
  assert.doesNotMatch(app.screen(),/Felt peaceful|Saved to your journey/);
});

test('member follows empty dashboard through a check-in, history, profile and back home',async t=>{
  const app=await mountMember(t,{save:true});
  await app.tap('Start a check-in');
  app.has('How are you feeling today?');
  await app.back();
  app.has('Your feelings');
  await app.tap('Peaceful');
  app.has('Felt peaceful');
  await app.tap('30 days');
  app.has('1 day checked in');
  await app.tap('View feeling history');
  app.has('Last 30 days');
  await app.tap('Today');
  await app.tap('You');
  app.has('1 check-in in the last 7 days');
  await app.tap('My journey');
  app.has('Your first check-in');
  await app.tap('Back to Today');
  app.has('Felt peaceful');
  assert.deepEqual(app.calls.filter(c=>c.method==='POST').map(c=>c.body.moodId),['peaceful']);
});

test('Build 18 dashboard actions coexist with Battle Today for signed-in returning members',async t=>{
  const devotional=React.createElement('Text',null,'Battle Today');
  const home=await render(t,{entries:week,signedIn:true,partner:true,staff:true,hasDraft:true,devotional});
  assert.match(home.screen(),/Battle Today.*How are you feeling/);
  assert.match(home.screen(),/Your personal promise/);
  for(const label of ['Music','Go live','Pray','Recent activity','Continue reflection','Prayer partners','Saved verses','Explore faith','Reminders','Mobile Console']) await home.tap(label);
  assert.deepEqual(home.routes,['listen','live','prayer','activity','offlineDraft','partners','savedVerses','explore','reminders','staff']);
  await home.update({partner:false,staff:false,hasDraft:false});
  assert.doesNotMatch(home.screen(),/Prayer partners|Mobile Console|Continue reflection/);
  await home.update({signedIn:false});
  assert.doesNotMatch(home.screen(),/Saved verses|Explore faith|Reminders/);
  assert.match(home.screen(),/Battle Today/);
});
