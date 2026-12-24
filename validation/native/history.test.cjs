const test=require('node:test');
const assert=require('node:assert/strict');
const {mount}=require('./harness.cjs');
const {moods}=require('../../modules/recommendations/index.mjs');
const {
  localDay,validDay,weekday,shiftDay,moveWindow,monthRows,dayLabel,monthName,bounds,dateStatus,indexDays,caption,
}=require('../../mobile/historyCalendar.mjs');

test('history uses local days, Monday grids, leap years and calendar boundaries',()=>{
  assert.equal(localDay(new Date(2024,1,29,23,58)),'2024-02-29');
  assert.equal(validDay('2026-02-29'),false);
  assert.equal(validDay('2026-13-01'),false);
  assert.equal(validDay('2026-02-01T09:00:00Z'),false);
  assert.equal(moveWindow('2024-01-31','month',1),'2024-02-29');
  assert.equal(moveWindow('2024-02-29','year',1),'2025-02-28');
  assert.equal(moveWindow('2026-03-28','week',1),'2026-04-04');
  assert.equal(moveWindow('2026-10-27','week',-1),'2026-10-20');
  assert.equal(caption('2026-12-15','week'),'9 – 15 December');
  assert.equal(caption('2026-01-01','week'),'26 December 2025 – 1 January 2026');
  assert.deepEqual(bounds('2024-02-03','month'),{from:'2024-02-01',to:'2024-02-29'});
  assert.deepEqual(monthRows('2026-12-15')[0],[null,...Array.from({length:6},(_,i)=>'2026-12-0'+(i+1))]);
  assert.equal(monthRows('2026-03-02').length,6);
  assert.equal(monthRows('2024-02-03').flat().filter(Boolean).length,29);
  assert.equal(indexDays([{day:'2024-03-01',ref:'new'},{day:'2024-03-01',ref:'old'},{day:'invalid'}]).get('2024-03-01').ref,'new');
});

test('calendar distinguishes locked, unloaded and future days at exact history cutoffs',()=>{
  const day='2026-12-15', edge=shiftDay(day,-29), earlier=shiftDay(day,-30);
  assert.equal(dateStatus(day,day,false),'available');
  assert.equal(dateStatus(edge,day,false),'available');
  assert.equal(dateStatus(earlier,day,false),'locked');
  assert.equal(dateStatus(earlier,day,true,edge),'unloaded');
  assert.equal(dateStatus(edge,day,true,edge),'available');
  assert.equal(dateStatus(earlier,day,true,null),'available');
  assert.equal(dateStatus(shiftDay(day,1),day,true),'future');
});

test('all catalogue feelings toggle, four is the maximum, and the confirmed lead guides the reading',async t=>{
  const app=await mount(t,{width:320,fontScale:1.5,respond:()=>Response.json(null,{status:503})});
  await app.tap('Check in');app.has('How are you feeling today?');
  await app.tap('Choose feelings');
  const checkboxes=()=>app.root.findAllByProps({accessibilityRole:'checkbox'});
  assert.deepEqual(checkboxes().map(n=>n.props.accessibilityLabel).sort(),moods.map(m=>m.label).sort());
  assert.equal(app.disabled('Review my feelings'),true);
  for(const mood of moods){
    await app.tap(mood.label);
    assert.equal(checkboxes().find(n=>n.props.accessibilityLabel===mood.label).props.accessibilityState.checked,true);
    await app.tap(mood.label);app.has('0 of 4');
  }
  for(const mood of ['Tired','Worried','Hopeful','Sad'])await app.tap(mood);
  await app.tap('Lost');app.has('4 of 4');
  assert.equal(app.alerts.at(-1).title,'Unselect one feeling before choosing another.');
  await app.tap('Sad');await app.tap('Hopeful');
  await app.tap('Review my feelings');app.has('Worried and tired');app.has('Worried will guide your reading.');
  app.has('You can keep both feelings in Journey.');
  await app.tap('Change feelings');app.has('2 of 4');
  await app.tap('Worried');await app.tap('Grateful');await app.tap('Review my feelings');
  app.has('Grateful and tired');assert.equal(app.calls.length,0);
  await app.tap('Open my Promise');assert.equal(typeof app.root.findByProps({accessibilityLabel:'Make a card'}).props.onPress,'function');
  assert.match(app.calls[0].url,/^\/v1\/media\?id=grateful/);
});

function backend(entries,pro,older=[]) {
  const account={sync:true,adFree:pro,access:pro?'subscription':'free',profile:{}};
  return ({url,headers})=>{
    if(url.startsWith('/v1/media?'))return Response.json(null,{status:503});
    assert.equal(headers.authorization,'Bearer test-token');
    if(url==='/v1/me?access=1')return Response.json(account);
    if(url==='/v1/me')return Response.json({...account,history:entries,nextBefore:older.length?entries.at(-1).day:null});
    if(older.length&&url==='/v1/me?before='+entries.at(-1).day)return Response.json({...account,history:older,nextBefore:null});
    assert.fail('Unexpected call '+url);
  };
}
test('week navigation, month grid, year bars and back to a real dated reflection',async t=>{
  const today=localDay(), prior=shiftDay(today,-7), week=shiftDay(today,-1);
  const app=await mount(t,{signedIn:true,respond:backend([
    {day:today,ref:'Psalm 46:1',moodId:'worried',context:{moodIds:['worried','tired']}},
    {day:week,ref:'Psalm 107:1',moodId:'grateful'},
    {day:prior,ref:'Psalm 147:3',moodId:'sad',reflection:'An earlier note.'},
  ],true)});
  await app.tap('journey');
  assert.equal(app.disabled('Next week'),true);
  await app.tap(weekday(week)+' '+week+', Grateful');app.has('Psalm 107:1');
  await app.tap('Previous week');app.has('Psalm 147:3');
  await app.tap('Month');app.has(monthName(prior)+' '+prior.slice(0,4));
  await app.tap('Year');app.has('Each colour marks a saved feeling.');
  await app.tap(monthName(prior).slice(0,3));await app.tap(dayLabel(prior)+', Sad');
  await app.tap('Sad');await app.tap('Read reflection');assert.equal(app.field(),'An earlier note.');
  await app.tap('Back');await app.tap('Back');app.has(monthName(prior)+' '+prior.slice(0,4));
  // Calendar "Today" stays within Journey. The Today tab goes to the dashboard.
  const reset=app.root.findAllByType('Pressable').find(node=>node.props.accessibilityRole==='button'&&
    node.findAllByType('Text').some(label=>label.children.join('')==='Today'));
  assert.ok(reset,'Missing calendar reset');
  await require('react-test-renderer').act(async()=>reset.props.onPress());
  app.has('Psalm 46:1');
  await app.tap('Recap');app.has('You checked in on 2 days');app.has('Some days have more than one feeling.');
  await app.tap('See the days I saved');app.has(Number(week.slice(8))+' '+monthName(week).slice(0,3)+' '+week.slice(0,4));await app.tap('Done');
  await app.tap('Journal');app.has('An earlier note.');assert.doesNotMatch(app.screen(),/Psalm 46:1/);
  await app.tap('Scripture');app.has('God is our refuge and strength');assert.doesNotMatch(app.screen(),/An earlier note/);
  await app.tap('Music');app.has('Listening history');app.has('Open player');
  await app.tap('Back to Journey');app.has('Check in');
  assert.doesNotMatch(JSON.stringify(app.calls),/An earlier note/);
});

test('previous year opens a real older page only once and shows the month containing its entry',async t=>{
  const day=localDay(), previous=String(Number(day.slice(0,4))-1)+'-02-01';
  const app=await mount(t,{signedIn:true,respond:backend([{day,moodId:'worried',ref:'Psalm 46:1'}],true,
    [{day:previous,moodId:'grateful',ref:'Psalm 107:1'}])});
  await app.tap('journey');await app.tap('Year');await app.tap('Previous year');
  await app.tap('Feb');await app.tap(dayLabel(previous)+', Grateful');app.has('Psalm 107:1');
  assert.equal(app.calls.filter(c=>c.url.startsWith('/v1/me?before=')).length,1);
  assert.equal(app.calls.find(c=>c.url.startsWith('/v1/me?before=')).url,'/v1/me?before='+day);
});

test('free history cannot reveal a withheld reflection via year, journal, Scripture or week navigation',async t=>{
  const day=localDay();
  const app=await mount(t,{signedIn:true,respond:backend([
    {day,moodId:'sad',ref:'Psalm 147:3',reflection:'Accessible.'},
    {day:shiftDay(day,-30),moodId:'worried',ref:'Psalm 46:1',reflection:'Outside window.'}
  ],false)});
  await app.tap('journey');
  await app.tap('History');
  for(let i=0;i<4;i++)await app.tap('Previous week');
  assert.equal(app.disabled('Previous week'),true);
  await app.tap('Year');app.has('Last 30 days');
  await app.tap('Journal');app.has('Accessible.');assert.doesNotMatch(app.screen(),/Outside window/);
  await app.tap('Scripture');app.has('Psalm 147:3');assert.doesNotMatch(app.screen(),/Psalm 46/);
  assert.equal(app.calls.filter(c=>c.url.includes('before=')).length,0);
});

test('listening history forwards the selected session track key without guessing from a saved reading',async t=>{
  const React=require('react');
  const {act,create}=require('react-test-renderer');
  const {loadScreen}=require('./harness.cjs');
  const {Journey}=loadScreen('Journal',{
    react:React,
    'react-native':{
      Text:'Text',View:'View',Pressable:'Pressable',TextInput:'TextInput',
      StyleSheet:{create:s=>s,absoluteFill:{}},useWindowDimensions:()=>({width:402,fontScale:1}),
    },
    '@expo/vector-icons/Feather':'Icon',
    'react-native-svg':{__esModule:true,default:'Svg',Defs:'Defs',LinearGradient:'LinearGradient',Path:'Path',Stop:'Stop'},
  });
  const day=localDay(),played=[];
  const props={
    filters:{current:{pane:'music'}},day,entries:[{day,moodId:'worried',ref:'Psalm 46:1'}],
    musicHistory:[
      {day,key:'current-song',title:'Song today',artist:'Choir'},
      {day:shiftDay(day,-1),key:'past-song',title:'Earlier song',artist:'Soloist'},
    ],
    onListen:key=>played.push(key),
  };
  let tree;
  await act(async()=>{tree=create(React.createElement(Journey,props));});
  t.after(async()=>{await act(async()=>tree.unmount());});
  assert.equal(tree.root.findAllByType('Svg').length,2);
  await act(async()=>tree.root.findByProps({accessibilityLabel:'Listen to Earlier song by Soloist'}).props.onPress());
  assert.deepEqual(played,['past-song']);
  await act(async()=>tree.update(React.createElement(Journey,{...props,musicHistory:[]})));
  assert.equal(tree.root.findAllByType('Svg').length,0);
  assert.doesNotMatch(JSON.stringify(tree.toJSON()),/Earlier song|Song today|Hillsong Worship/);
});

test('choosing a song without playing it does not add a false listening record',async t=>{
  const app=await mount(t,{respond:()=>assert.fail('A local selection should make no network request')});
  await app.tap('journey');await app.tap('History');await app.tap('Music');await app.tap('Open player');
  await app.tap('Choose Still waters');app.has('Still waters');
  await app.tap('Minimise');app.has('Listening history');app.has('Open player');
  assert.doesNotMatch(app.screen(),/Still waters/);
  assert.deepEqual(app.links,[]);
});
