const test=require('node:test');
const assert=require('node:assert/strict');
const React=require('react');
const {create, act}=require('react-test-renderer');
const {loadScreen}=require('./harness.cjs');

const media={
  verse:'The Lord is my shepherd. '.repeat(12), ref:'Psalm 23:1',version:'KJV',
  prayer:'Private words',reflection:'Private notes',transcript:'Private recording',mood:'Private mood'
};
async function studio(t,{platform='android',available=true,scene='blue',capture}={}){
  const alerts=[],saved=[],released=[],handedOff=[],exits=[];
  const backRef={current:null};
  const rn={
    Alert:{alert:title=>alerts.push(title)},PixelRatio:{get:()=>3},
    StyleSheet:{absoluteFill:{},create:x=>x},Platform:{OS:platform},
    useWindowDimensions:()=>({width:320,height:670,fontScale:2}),
    Pressable:'Pressable',ScrollView:'ScrollView',Text:'Text',Switch:'Switch',View:'View'
  };
  const {CardStudio}=loadScreen('Art',{
    react:React,'react-native':rn,'react-native-svg':{__esModule:true,default:'Svg',Path:'Path',SvgXml:'SvgXml'},
    'expo-sharing':{
      isAvailableAsync:async()=>available,
      shareAsync:async(...args)=>{handedOff.push(args);}
    },
    'react-native-view-shot':{
      captureRef:async(ref,options)=>{
        const card=tree.root.findByProps({collapsable:false});
        saved.push({label:card.props.accessibilityLabel,content:text(card),options});
        if(capture)await capture;
        return 'file:///card.png';
      },
      releaseCapture:uri=>released.push(uri)
    }
  });
  let tree;
  await act(async()=>{
    tree=create(React.createElement(CardStudio,{media,name:'Ada '.repeat(20),scene,backRef,onBack:()=>exits.push('reading')}),{
      createNodeMock:element=>({label:element.props.accessibilityLabel})
    });
  });
  const unmount=async()=>{if(tree){await act(async()=>tree.unmount());tree=null;}};
  t.after(unmount);
  const text=node=>node.findAllByType('Text').flatMap(n=>n.children).join(' ');
  const findButton=label=>tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel===label||text(n).includes(label));
  const tap=async (label,background=false)=>act(async()=>{
    const button=findButton(label);
    assert.ok(button,label);
    assert.ok(!button.props.disabled,'Disabled '+label);
    if(background)void button.props.onPress();else await button.props.onPress();
  });
  const include=()=>act(async()=>tree.root.findByType('Switch').props.onValueChange(true));
  return {alerts,saved,released,handedOff,tap,include,unmount,exits,
    backDisabled:()=>findButton('Back').props.disabled,
    nativeBack:()=>act(async()=>{assert.equal(typeof backRef.current,'function');backRef.current();})};
}

test('two formats and four scenes preserve attribution and keep personal inputs out of the share target',async t=>{
  for(const scene of ['blue','night','green','purple']){
    const app=await studio(t,{scene});
    await app.tap('Share card');
    await app.tap('Square');await app.include();await app.tap('Share card');
    const [story,square]=app.saved;
    assert.equal(story.options.width,1080);
    assert.equal(story.options.height,1920);
    assert.equal(square.options.height,1080);
    assert.match(story.label,/Psalm 23:1 +· +KJV/);
    assert.doesNotMatch(story.label,/Ada/);assert.match(square.label,/Ada/);
    assert.doesNotMatch(JSON.stringify(app.saved),/Private/);
    assert.equal(app.handedOff.length,2);
    assert.equal(app.handedOff[0][1].mimeType,'image/png');
    assert.deepEqual(app.alerts,[]);
    await app.unmount();
  }
});
test('an unavailable mobile share target is explained and no temporary file is made',async t=>{
  const app=await studio(t,{platform:'ios',available:false});
  await app.tap('Share card');
  assert.deepEqual(app.alerts,['Sharing unavailable']);assert.equal(app.saved.length,0);
});
test('leaving Card studio during capture discards the image before opening another app',async t=>{
  let finish;
  const capture=new Promise(resolve=>{finish=resolve;});
  const app=await studio(t,{platform:'ios',capture});
  await app.tap('Share card',true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(app.saved[0].options.width,360);
  await app.unmount();finish();await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(app.released,['file:///card.png']);assert.equal(app.handedOff.length,0);
});
test('Card studio header and Android Back both wait for an active capture',async t=>{
  let finish;
  const capture=new Promise(resolve=>{finish=resolve;});
  const app=await studio(t,{capture});
  await app.tap('Share card',true);
  assert.equal(app.backDisabled(),true);
  try{
    await app.nativeBack();
    assert.deepEqual(app.exits,[]);
  }finally{await act(async()=>finish());}
  assert.equal(app.handedOff.length,1);
  assert.equal(app.backDisabled(),false);
  await app.nativeBack();await app.tap('Back');
  assert.deepEqual(app.exits,['reading','reading']);
});
