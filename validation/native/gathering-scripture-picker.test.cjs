const test=require('node:test');
const assert=require('node:assert/strict');
const React=require('react');
const {act,create}=require('react-test-renderer');
const {loadScreen}=require('./harness.cjs');
const {gatheringPassage}=require('../../modules/scripture/gathering.mjs');

test('narrow large-text Scripture sheet bounds search results, closes without editing, and selects actual offline ranges',async t=>{
  const selectedIds=[],dismissals=[];let visible=true;
  const {GatheringPassagePicker}=loadScreen('GatheringPassagePicker',{
    react:React,'./DeviceGate':{useDeviceVisible:()=>visible},
    'react-native':{
      View:'View',Text:'Text',TextInput:'TextInput',Pressable:'Pressable',ScrollView:'ScrollView',Modal:'Modal',
      KeyboardAvoidingView:'KeyboardAvoidingView',Keyboard:{dismiss:()=>dismissals.push('keyboard')},Platform:{OS:'android'},
      StyleSheet:{create:value=>value,absoluteFill:{}},useWindowDimensions:()=>({height:540,width:320,fontScale:1.6})
    },
    'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'}
  },undefined,{EXPO_PUBLIC_PROMISES_GATHERINGS_V2:'true'});
  let tree;
  function Screen({disabled=false}){
    const [selected,setSelected]=React.useState(null);
    return React.createElement(GatheringPassagePicker,{selected,disabled,preferred:'FBV',onSelect:id=>{selectedIds.push(id);setSelected(id);}});
  }
  await act(async()=>{tree=create(React.createElement(Screen));});
  t.after(()=>act(async()=>tree.unmount()));
  const nodes=type=>tree.root.findAllByType(type);
  const text=node=>node.findAllByType('Text').map(n=>n.children.join('')).join(' ');
  const tab=label=>nodes('Pressable').find(n=>n.props.accessibilityLabel===label||text(n)===label);
  async function tap(label){const n=tab(label);assert.ok(n,'Missing '+label);assert.ok(!n.props.disabled);await act(async()=>n.props.onPress());}
  async function input(value){await act(async()=>nodes('TextInput')[0].props.onChangeText(value));}
  assert.equal(nodes('Modal').length,0);assert.equal(nodes('TextInput').length,0);
  await tap('Find a Bible passage');
  assert.equal(nodes('Modal').length,1);
  assert.equal(nodes('KeyboardAvoidingView')[0].props.behavior,'height');
  const panel=nodes('SafeAreaView')[0];assert.equal(panel.props.accessibilityViewIsModal,true);
  assert.ok(panel.props.style.some(s=>s.height===Math.floor(540*.86)));
  const scroll=nodes('ScrollView')[0];assert.equal(scroll.props.keyboardShouldPersistTaps,'handled');
  assert.equal(scroll.props.style.flex,1);
  assert.equal(tab('FBV · Meaning-focused').props.accessibilityState.checked,true);
  await input('God');await tap('Search Scripture');
  assert.equal(nodes('Pressable').filter(n=>n.props.accessibilityLabel?.startsWith('Choose ')).length,30);
  assert.match(text(tree.root),/30 matches/);
  assert.equal(selectedIds.length,0);
  await act(async()=>nodes('Modal')[0].props.onRequestClose());assert.equal(nodes('Modal').length,0);
  assert.equal(selectedIds.length,0);assert.equal(nodes('TextInput').length,0);
  await tap('Find a Bible passage');await tap('LSV · Literal');
  assert.equal(tab('LSV · Literal').props.accessibilityState.checked,true);
  await input('John 3:16–18');await tap('Search Scripture');await tap('Choose John 3:16–18');
  assert.deepEqual(selectedIds,['scripture:LSV:JHN:3:16:18']);
  assert.equal(nodes('Modal').length,0);
  assert.match(text(tree.root),/John 3:16–18.*Literal Standard Version/);
  assert.equal(gatheringPassage(selectedIds[0]).edition,'LSV');
  await tap('Find a Bible passage');assert.match(text(tree.root),/Selected · John 3:16–18/);
  await tap('Close Scripture search');assert.equal(nodes('Modal').length,0);
  assert.equal(selectedIds.length,1);
  await tap('Find a Bible passage');await input('Private search');
  visible=false;await act(async()=>tree.update(React.createElement(Screen)));
  assert.equal(nodes('Modal').length,0);assert.doesNotMatch(text(tree.root),/Private search/);
  visible=true;await act(async()=>tree.update(React.createElement(Screen)));
  assert.equal(nodes('Modal').length,0);await tap('Clear selected passage');assert.deepEqual(selectedIds,['scripture:LSV:JHN:3:16:18',null]);
  await act(async()=>tree.update(React.createElement(Screen,{disabled:true})));
  assert.equal(tab('Find a Bible passage').props.disabled,true);
  assert.ok(dismissals.length>=3);
});
