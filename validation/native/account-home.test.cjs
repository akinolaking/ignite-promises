const test=require('node:test');
const assert=require('node:assert/strict');
const React=require('react');
const {act,create}=require('react-test-renderer');
const {loadScreen}=require('./harness.cjs');
const {localDay,shiftDay}=require('../../mobile/historyCalendar.mjs');
const {AccountHome,Activity}=loadScreen('AccountHome',{
  react:React,'react-native':{
    View:'View',Pressable:'Pressable',Text:'Text',StyleSheet:{create:styles=>styles},
    useWindowDimensions:()=>({width:320,height:680,fontScale:1.6})
  },'@expo/vector-icons/MaterialIcons':'Icon'
});
const account={userId:'sample',access:'free',history:[{reflection:'private journal'}],error:'private diagnostic'};
const song={day:localDay(),key:'still',title:'Still waters',artist:'Promises',reflection:'private note',invite:'secret code'};

async function view(t,Component,props={}) {
  const calls=[];
  const destinations=['Today','Profile','Plan','Settings','Privacy','Activity','Listen'];
  const routes=Object.fromEntries(destinations.map(name=>['on'+name,key=>calls.push([name,key])]));
  const render=extra=>React.createElement(Component,{...routes,account,...props,...extra});
  let tree;
  await act(async()=>{tree=create(render({}));});
  t.after(async()=>{await act(async()=>tree.unmount());});
  const text=node=>node.findAllByType('Text').map(n=>n.children.join('')).join(' ');
  return {calls,text:()=>text(tree.root),
    update:extra=>act(async()=>tree.update(render(extra))),
    tap:async label=>{
      const button=tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel===label||text(n)===label);
      assert.ok(button,'Missing '+label+' in '+text(tree.root));
      assert.ok(!button.props.disabled);
      await act(async()=>button.props.onPress());
    }
  };
}

test('the signed account landing names the current member and opens all five destinations and Today',async t=>{
  const home=await view(t,AccountHome,{profile:{name:'Ari',gender:'female',age:44}});
  assert.match(home.text(),/Ari/);
  assert.doesNotMatch(home.text(),/private|female|44/);
  for(const label of ['Profile details','Plan and billing','Account settings','Your data choices','Activity','Back to Today','Return to Today']){
    await home.tap(label);
  }
  assert.deepEqual(home.calls.map(([route])=>route),['Profile','Plan','Settings','Privacy','Activity','Today','Today']);
  await home.update({account:{userId:null}});
  assert.equal(home.text(),'');
});

test('Activity shows only preview metadata in local day order and can reopen the selected song',async t=>{
  const previous={...song,day:shiftDay(song.day,-1),key:'rise',title:'Lift',artist:'Promises'};
  const feed=await view(t,Activity,{musicHistory:[
    previous, {...previous,key:'invalid key',title:'malformed'},song,
    {...song,day:shiftDay(song.day,1),title:'future'}, {...song,day:'not a day',title:'undated'}, null,
    {...song,key:'spotify:Still',title:'Still',artist:'Hillsong Worship'},
    {...song,title:'private reflection'}, {...song,artist:'private member name'},
    ...[2,3].map(i=>({...song,day:shiftDay(song.day,-i)})),
    {...song,key:'rest',title:'Rest',day:shiftDay(song.day,-4)}
  ]});
  assert.match(feed.text(),/Today Still waters Promises Earlier Lift Promises/);
  assert.doesNotMatch(feed.text(),/private|secret|malformed|future|undated|Rest Promises|invitation|unread|Hillsong/i);
  await feed.tap('View earlier activity');
  assert.match(feed.text(),/Rest Promises/);
  await feed.tap('Listen to Lift by Promises');
  assert.deepEqual(feed.calls,[['Listen','rise']]);
  await feed.tap('Show less activity');
  assert.doesNotMatch(feed.text(),/Rest Promises/);
  await feed.update({account:{...account,paused:true}});
  assert.equal(feed.text(),'');
});

test('Activity reopens verified in-app music, ignores unverifiable metadata and leaves private text out',async t=>{
  const {originals}=require('../../mobile/soundtrack.mjs');
  const songs=originals.map(track=>({...track,day:localDay(),reflection:'Private reflection'}));
  assert.ok(songs.length>32);
  const feed=await view(t,Activity,{musicHistory:[
    ...songs,{...songs[0],key:'hymn-12345',title:'Unknown title'},
    {...songs[0],title:'Edited title'}, {...songs[0],artist:'Hidden artist'},
    {...songs[0],key:'__proto__',title:'Bad key'}
  ]});
  const screen=feed.text();
  assert.doesNotMatch(screen,/Private reflection|Unknown title|Edited title|Hidden artist|Bad key/);
  for(const track of songs){
    assert.ok(screen.includes(track.title+' Promises'));
    await feed.tap('Listen to '+track.title+' by Promises');
  }
  assert.deepEqual(feed.calls,songs.map(track=>['Listen',track.key]));
  await feed.update({account:{...account,expired:true}});
  assert.equal(feed.text(),'');
});

test('the empty and offline inbox offer real navigation while hiding stale account alerts',async t=>{
  const feed=await view(t,Activity);
  assert.match(feed.text(),/No activity yet/);
  await feed.tap('Open player');
  const unavailable={...account,access:'unavailable'};
  await feed.update({account:unavailable});
  assert.match(feed.text(),/Check your access/);
  await feed.tap('Review account access');
  await feed.update({offline:true,account:unavailable,musicHistory:[song]});
  assert.match(feed.text(),/offline.*Today Still/);
  assert.doesNotMatch(feed.text(),/Check your access|private|secret/);
  await feed.tap('Back to Today');
  assert.deepEqual(feed.calls,[['Listen',undefined],['Plan',undefined],['Today',undefined]]);
  await feed.update({account:{...account,expired:true},musicHistory:[song]});
  assert.equal(feed.text(),'');
});
