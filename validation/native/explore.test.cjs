const test=require('node:test');
const assert=require('node:assert/strict');
const React=require('react');
const {act,create}=require('react-test-renderer');
const {loadScreen}=require('./harness.cjs');

async function visit(t,initial={}) {
  const screens=[],events=[],copies=[],images=[],shares=[],dialogs=[],handlers=new Set();
  const draftRef={current:null};
  let tree;
  const {Explore}=loadScreen('Explore',{
    react:React,'react-native':{
      Alert:{alert:(title,copy,actions)=>dialogs.push({title,copy,actions})},
      BackHandler:{addEventListener:(_name,fn)=>{handlers.add(fn);return {remove:()=>handlers.delete(fn)};}},
      KeyboardAvoidingView:'KeyboardAvoidingView',PixelRatio:{get:()=>3},Platform:{OS:'ios'},
      View:'View',Text:'Text',Pressable:'Pressable',TextInput:'TextInput',ScrollView:'ScrollView',
      StyleSheet:{create:styles=>styles},useWindowDimensions:()=>({width:402,height:874,fontScale:1}),
      Share:{share:async value=>{copies.push(value);}},
    },
    'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},'expo-status-bar':{StatusBar:'StatusBar'},
    '@expo/vector-icons/MaterialIcons':'Icon','react-native-svg':{SvgXml:'SvgXml'},
    'react-native-view-shot':{captureRef:async (view,config)=>{
      images.push({child:view.props.children,config});
      return 'file:///test/wallpaper.png';
    },releaseCapture:()=>{}},
    'expo-sharing':{isAvailableAsync:async()=>true,shareAsync:async (...args)=>{shares.push(args);}},
  });
  const screen=(props,key)=>React.createElement(Explore,{
    key,draftRef,go:route=>screens.push(route),onCare:(...args)=>events.push(args),...props
  });
  await act(async()=>{tree=create(screen(initial,'first'),{createNodeMock:value=>value});});
  t.after(async()=>{
    await act(async()=>tree.unmount());
    assert.equal(handlers.size,0);
  });
  const text=node=>node.findAllByType('Text').map(n=>n.children.join('')).join(' ');
  const get=label=>tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel===label||text(n).startsWith(label));
  const tap=async label=>{
    const item=get(label);
    assert.ok(item,'Missing '+label+' on '+text(tree.root));assert.ok(!item.props.disabled);
    await act(async()=>item.props.onPress());
  };
  const choose=async label=>{
    const selected=dialogs.at(-1)?.actions?.find(b=>b.text===label);
    assert.ok(selected,'Missing '+label);
    await act(async()=>selected.onPress?.());
  };
  return {tap,choose,screens,events,copies,images,shares,dialogs,draftRef,
    disabled:label=>get(label)?.props.disabled,
    text:()=>text(tree.root),
    type:v=>act(async()=>tree.root.findByType('TextInput').props.onChangeText(v)),
    field:()=>tree.root.findByType('TextInput').props.value,
    back:()=>act(async()=>{[...handlers].at(-1)();}),
    returnTo:props=>act(async()=>tree.update(screen(props,'return'))),
  };
}

test('Explore keeps a private prayer editable, handles discard and never sends text into care',async t=>{
  const app=await visit(t);
  assert.match(app.text(),/A quiet moment with Jesus/);
  await app.tap('Read Psalm 46');
  await app.tap('Pray in my own words');
  assert.match(app.text(),/Heavenly Father/);
  await app.tap('Edit prayer');
  await app.type('A'.repeat(701));assert.ok(app.disabled('Save'));
  await app.type('Lord, strengthen me. Amen.');
  await app.back();await app.choose('Keep writing');
  assert.equal(app.field(),'Lord, strengthen me. Amen.');
  await app.tap('Save');
  assert.equal(app.draftRef.current.editedPrayer,'Lord, strengthen me. Amen.');
  await app.tap('Edit my prayer');await app.type('Different words');
  await app.tap('Back');await app.choose('Discard edits');
  assert.match(app.text(),/Lord, strengthen me/);
  await app.tap('Back');
  assert.deepEqual(app.events,[]);
  await app.tap('Talk to someone');
  assert.deepEqual(app.events,[[]]);
  assert.deepEqual(app.screens,['psalm']);
  assert.deepEqual(app.copies,[]);
});

test('private note survives the chapter detour, needs an explicit copy and can be erased',async t=>{
  const app=await visit(t,{initialNote:true});
  assert.ok(app.disabled('Done'));
  await app.type('x'.repeat(2001));assert.ok(app.disabled('Done'));
  await app.type('Private example');await app.tap('Done');
  await app.tap('Read Psalm 46');
  assert.deepEqual(app.screens,['psalm']);
  await app.returnTo({initialNote:true});
  assert.match(app.text(),/Private example/);
  await app.tap('Save a private copy');await app.choose('Cancel');
  assert.deepEqual(app.copies,[]);
  await app.tap('Save a private copy');await app.choose('Choose destination');
  assert.deepEqual(app.copies,[{message:'Psalm 46:1\nPrivate example'}]);
  await app.tap('Discard reflection');await app.choose('Discard');
  assert.equal(app.draftRef.current.note,'');
  assert.deepEqual(app.screens,['psalm','today']);
});

test('no automatic contact, upload or mood is inferred when starting or finishing prayer',async t=>{
  const app=await visit(t,{onCare:null});
  await app.tap('Talk to someone');await app.choose('Stay here');
  assert.deepEqual(app.screens,[]);
  await app.tap('Pray in my own words');
  await app.tap('Psalm 46:1');
  await app.tap('Finish prayer');
  assert.deepEqual(app.screens,['psalm','journey']);
  assert.equal(app.draftRef.current,null);
  assert.deepEqual(app.copies,[]);
});

test('wallpaper preview exports artwork alone, with no account, scripture, note or prayer text',async t=>{
  const app=await visit(t,{initialPrayer:true,draftRef:{current:{note:'Private note',editedPrayer:'Private prayer'}}});
  await app.tap('Wallpaper');await app.tap('Still water');
  await app.tap('Back');await app.tap('Choose an image to save');await app.choose('First light');
  assert.equal(app.images.length,0);
  await app.tap('Save or share image');
  assert.equal(app.images.length,1);
  assert.equal(app.images[0].child.type,'SvgXml');
  assert.deepEqual(app.images[0].child.props.xml,require('../../mobile/wallpaperArt.mjs').firstLight);
  assert.doesNotMatch(app.images[0].child.props.xml,/Private|Psalm|<text/);
  assert.equal(app.images[0].config.format,'png');
  assert.equal(app.shares.length,1);
  assert.equal(app.shares[0][0],'file:///test/wallpaper.png');
  assert.deepEqual(app.copies,[]);
});
