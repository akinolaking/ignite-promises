const test=require('node:test');
const assert=require('node:assert/strict');
const {act}=require('react');
const {mount}=require('./harness.cjs');
const {verseRef,chapterRows,referenceText}=require('../../modules/scripture/index.mjs');
const {makeScriptureStore,normalizeState}=require('../../mobile/scriptureState.mjs');
const env={
  EXPO_PUBLIC_API_URL:'https://promises.invalid',
  EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',
  EXPO_PUBLIC_PROMISES_SCRIPTURE_V2:'true',
  EXPO_PUBLIC_PROMISES_REFINEMENT_V4:'true',
};
const respond=()=>Response.json({proEnabled:false,access:'included',adFree:true,history:[],profile:{name:'Ella'},sync:true});
const control=(app,label)=>app.root.findAllByType('Pressable').find(node=>node.props.accessibilityLabel===label);
const markRows=app=>app.root.findAllByType('Pressable').filter(node=>/\d+:\d+ · (?:BSB|LSV|WEB|FBV)$/.test(node.props.accessibilityLabel||''));
async function seed(app,marks){
  const storage={get:async k=>app.stored.get(k),set:async(k,value)=>app.stored.set(k,value),remove:async k=>app.stored.delete(k)};
  const store=makeScriptureStore('test-user',storage);
  await store.save(normalizeState({edition:'BSB',editionChosen:true,marks}));
  return store;
}
function refs(book,count,edition='BSB'){
  const result=[];
  for(let chapter=0;result.length<count;chapter++){
    for(const [verse,text] of chapterRows(edition,[book,chapter])){
      if(text)result.push(verseRef(edition,[book,chapter,verse]));
      if(result.length===count)break;
    }
  }
  return result;
}
test('Build24 Library bounds 100 saved marks, filters together and returns from exact-edition reading with filters and loaded page intact',async t=>{
  const app=await mount(t,{signedIn:true,respond,environment:env,platform:'android',width:320,height:550,fontScale:1.5,confirm:false});
  const genesis=refs(0,40,'BSB'),john=refs(42,30,'LSV'),psalms=refs(18,30,'WEB');
  const marks=[...genesis,...john,...psalms].map((ref,i)=>({ref,saved:true,colour:i<30?'amber':i<70?'sky':'mint',emoji:i<30?'🙏':'✨',note:i===25?'A private saved annotation':''}));
  assert.equal(marks.length,100);
  const store=await seed(app,marks);await app.setOnline(false);const requests=app.calls.length;
  await app.tap('Saved verses');app.has('100 passages');assert.equal(markRows(app).length,20);
  assert.equal(!!control(app,'Warm amber'),false,'colour choices hidden until requested');
  assert.equal(!!control(app,'Filter Scripture'),true);
  assert.equal(control(app,'Back').findAllByType('Text').length,0,'icon-only Back with accessible label');
  for(let i=0;i<4;i++)await app.tap('Show more');
  assert.equal(markRows(app).length,100,'every mark is reachable without arbitrary truncation');
  await app.tap('Filter Scripture');app.has('Highlight colour');await app.tap('Genesis');await app.tap('Warm amber');await app.tap('🙏 Prayer');await app.tap('Apply filters');
  app.has('30 passages');assert.equal(markRows(app).length,20);
  app.has('Genesis');app.has('Warm amber');app.has('🙏 Prayer');
  await app.tap('Show more');assert.equal(markRows(app).length,30);
  const target=referenceText(genesis[25])+' · BSB';
  await app.tap(target);app.has('Berean Standard Bible');
  await app.back();app.has('30 passages');assert.equal(markRows(app).length,30);assert.ok(control(app,target));
  await app.tap('Filter Scripture');assert.ok(control(app,'Genesis').props.accessibilityState.selected);assert.ok(control(app,'Warm amber').props.accessibilityState.selected);assert.ok(control(app,'🙏 Prayer').props.accessibilityState.selected);
  await app.tap('All books');await app.back();app.has('30 passages');assert.equal(markRows(app).length,30);
  await app.tap('Notes');app.has('1 passage');app.has('A private saved annotation');assert.equal(markRows(app).length,1);
  await app.tap('Clear filters');await app.tap('All');app.has('100 passages');
  await app.tap('Filter Scripture');await app.tap('John');await app.tap('Apply filters');app.has('30 passages');
  await app.tap(referenceText(john[0])+' · LSV');app.has('Literal Standard Version');await app.tap('Back');
  app.has('30 passages');assert.ok(control(app,referenceText(john[0])+' · LSV'));
  const state=await store.load();assert.equal(state.marks.length,100);assert.equal(state.edition,'BSB','reading another edition does not change default');
  assert.equal(state.marks.find(m=>m.note).note,'A private saved annotation');
  assert.equal(app.calls.length,requests,'all filter interactions and reading remained local while offline');
  await app.back();await app.changeIdentity('another');await app.tap('Saved verses');assert.doesNotMatch(app.screen(),/A private saved annotation/);
});
test('Build24 Bible header and Android Back protect a draft note; explicit discard keeps the last saved note and exact verse',async t=>{
  const app=await mount(t,{signedIn:true,respond,environment:env,platform:'android',confirm:false});
  const ref=verseRef('BSB',[42,2,16]);const store=await seed(app,[{ref,saved:true,note:'Original private note'}]);
  await app.tap('Saved verses');await app.tap('John 3:16 · BSB');await app.tap('John 3:16, saved, has private note');
  await app.tap('Note');await app.input('Edited but not saved');
  await app.back();assert.equal(app.alerts.at(-1).title,'Discard this note edit?');await app.chooseAlert('Keep editing');
  assert.equal(app.field(),'Edited but not saved');
  await app.tap('Library');assert.equal(app.alerts.at(-1).title,'Discard this note edit?');await app.chooseAlert('Keep editing');
  assert.equal(app.field(),'Edited but not saved');
  await app.tap('Back');assert.equal(app.alerts.at(-1).title,'Discard this note edit?');await app.chooseAlert('Discard');
  assert.ok(control(app,'Note'),'selection remains on original exact verse');
  await app.tap('Note');assert.equal(app.field(),'Original private note');await app.input('Saved edit');await app.tap('Save note');
  await app.back();app.has('My Scripture');app.has('Saved edit');assert.equal((await store.load()).marks[0].note,'Saved edit');
});

test('Build24 private storage failure blocks exit, explicit retry restores the library scroll on Back',async t=>{
  const React=require('react');
  const {create}=require('react-test-renderer');
  const {loadScreen}=require('./harness.cjs');
  const stored=new Map(),scrolls=[];
  let failNextWrite=false,closed=0,bookmarked=false;
  const storage={get:async k=>stored.get(k),set:async(k,value)=>{if(failNextWrite){failNextWrite=false;throw Error('fixture storage temporarily unavailable');}stored.set(k,value);},remove:async k=>stored.delete(k)};
  const store=makeScriptureStore('private-reader',storage);
  const marks=refs(0,40).map(ref=>({ref,saved:true}));
  await store.save(normalizeState({edition:'BSB',editionChosen:true,marks}));
  const {BibleReaderV2}=loadScreen('BibleReaderV2',{
    react:React,
    'react-native':{
      Alert:{alert:()=>{}},Appearance:{getColorScheme:()=>'light'},
      KeyboardAvoidingView:'KeyboardAvoidingView',Modal:'Modal',Pressable:'Pressable',ScrollView:'ScrollView',
      Text:'Text',TextInput:'TextInput',View:'View',Platform:{OS:'android'},StyleSheet:{create:obj=>obj},
      useWindowDimensions:()=>({width:390,fontScale:1}),
    },
    'expo-secure-store':{getItemAsync:storage.get,setItemAsync:storage.set,deleteItemAsync:storage.remove},
  },undefined,env);
  let tree;
  await act(async()=>{tree=create(React.createElement(BibleReaderV2,{initial:'saved',close:()=>closed++,userId:'private-reader',offline:true,bookmarked,bookmark:()=>bookmarked=!bookmarked}),{
    createNodeMock:element=>element.type==='ScrollView'?{scrollTo:args=>scrolls.push(args)}:null
  });});
  t.after(async()=>{await act(async()=>tree.unmount());});
  const tap=async label=>{
    const button=tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel===label);
    assert.ok(button,'Missing '+label);
    await act(async()=>button.props.onPress());
  };
  const screen=()=>tree.root.findAllByType('Text').map(n=>n.children.join('')).join(' ');
  await tap('Show more');
  const list=tree.root.findByType('ScrollView');
  await act(async()=>list.props.onScroll({nativeEvent:{contentOffset:{y:1274}}}));
  const target=referenceText(marks[34].ref)+' · BSB';
  failNextWrite=true;
  await tap(target);
  assert.match(screen(),/Could not save changes on this phone/);
  await tap('Back');assert.match(screen(),/Retry saving before leaving/);assert.equal(closed,0);
  await tap('Retry save');
  assert.doesNotMatch(screen(),/Retry saving before leaving/);
  await tap('Back');
  assert.match(screen(),/My Scripture/);
  await act(async()=>tree.root.findByType('ScrollView').props.onContentSizeChange(360,3000));
  assert.deepEqual(scrolls.at(-1),{y:1274,animated:false});
  assert.ok(tree.root.findAllByType('Pressable').some(n=>n.props.accessibilityLabel===target));
  assert.equal((await store.load()).marks.length,40);
});

test('Build24 My Scripture preserves the legacy daily WEB star and edition-specific BSB bookmark independently',async t=>{
  const app=await mount(t,{signedIn:true,respond,environment:env,platform:'android'});
  await app.tap('Save verse'); // Actual default BSB daily passage
  await app.tap('Saved verses');app.has('1 passage');
  assert.ok(control(app,'Psalms 56:3 · BSB'));
  await app.tap('BSB · Offline');await app.tap('World English Bible Updated');await app.tap('Back');await app.tap('Back');
  await app.tap('Save verse'); // Distinct legacy WEB preference
  await app.tap('Saved verses');app.has('2 passages');
  await app.tap('Filter Scripture');await app.tap('Psalms');await app.tap('Apply filters');
  assert.ok(control(app,'Psalms 56:3 · WEB'));assert.ok(control(app,'Psalms 56:3 · BSB'));
  await app.tap('Psalms 56:3 · WEB');await app.tap('Psalms 56:3, saved');await app.tap('Remove save');
  await app.back();app.has('1 passage');assert.ok(control(app,'Psalms 56:3 · BSB'));
  assert.ok(!control(app,'Psalms 56:3 · WEB'));
  await app.back();assert.ok(control(app,'Save verse'),'legacy WEB star is cleared but BSB remains');
});
