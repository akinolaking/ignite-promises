const test=require('node:test'),assert=require('node:assert/strict');
const React=require('react'),{act,create}=require('react-test-renderer');
const {mount,loadScreen}=require('./harness.cjs');
const {moods}=require('../../modules/recommendations/index.mjs');
const env={EXPO_PUBLIC_API_URL:'https://promises.invalid',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',
 EXPO_PUBLIC_PROMISES_EXPERIENCE_V3:'true',EXPO_PUBLIC_PROMISES_REFINEMENT_V4:'true',EXPO_PUBLIC_PROMISES_ARTWORK_V5:'true',
 EXPO_PUBLIC_PROMISES_SCRIPTURE_V2:'true',EXPO_PUBLIC_PROMISES_FAITH_V3:'true',EXPO_PUBLIC_PROMISES_NOTIFICATIONS_V2:'true',
 EXPO_PUBLIC_PROMISES_PRAYER_BOARD_V3:'true',EXPO_PUBLIC_PROMISES_PRAYER_JOURNEY_V2:'true',EXPO_PUBLIC_PROMISES_JOURNEY_INSIGHTS_V2:'true'};
const assets=node=>node.findAllByType('Image').map(n=>n.props.source?.uri||'').filter(x=>x.startsWith('asset://'));
const contains=(node,id)=>assert.ok(assets(node).includes('asset://'+id+'.png'),id+' not mounted: '+assets(node).join(', '));
const text=node=>node.findAllByType('Text').map(n=>n.children.join('')).join(' ');
function backend(){
 return ({url})=>{
   if(url==='/v1/me')return Response.json({sync:true,access:'included',adFree:true,profile:{name:'Ada',age:33,gender:'undisclosed'},journalLimit:2000,history:[]});
   if(url==='/v1/operations')return Response.json({version:'v1',consent:{version:'v1'},ministers:[],requests:[]});
   if(url==='/v1/partners')return Response.json({links:[]});
   if(url.startsWith('/v1/notifications'))return Response.json({items:[],unread:0,next:null});
   if(url.startsWith('/v1/faith'))return Response.json({items:[],bookmarks:[],followed:[]});
   if(url==='/v1/prayerShares')return Response.json({shares:[]});
   if(url==='/v1/prayerBoard')return Response.json({requests:[],canRespond:false});
   return Response.json({},{status:503});
 };
}
test('all twelve original feelings show bundled art without replacing readable labels or check semantics',async t=>{
 const app=await mount(t,{signedIn:true,environment:env,respond:backend(),width:320,fontScale:1.5});
 contains(app.root,'mood-worried');
 await app.tap('Check in');await app.tap('Choose feelings');
 assert.equal(moods.length,12);
 for(const mood of moods){
   const option=app.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel===mood.label&&n.props.accessibilityRole==='checkbox');
   assert.ok(option,mood.label);assert.ok(text(option).includes(mood.label));contains(option,'mood-'+mood.id);
   const image=option.findAllByType('Image').find(n=>n.props.source?.uri==='asset://mood-'+mood.id+'.png');
   assert.equal(image.props.accessible,false);assert.equal(image.props.importantForAccessibility,'no-hide-descendants');
   assert.equal(option.props.accessibilityState.checked,false);
 }
 const hopeful=moods.find(x=>x.id==='hopeful');
 await app.tap(hopeful.label);await app.tap('Review my feelings');app.has(hopeful.label);contains(app.root,'mood-hopeful');
 await app.tap('Open my Promise');app.has('Your Promise');await app.tap('Pray');app.has('Finish prayer');
 assert.ok(!assets(app.root).includes('asset://prayer-private.png'),'private prayer canvas stays plain');
});
test('gated off build retains previous depiction and all native controls',async t=>{
 const app=await mount(t,{signedIn:true,environment:{...env,EXPO_PUBLIC_PROMISES_ARTWORK_V5:'false'},respond:backend(),width:320,fontScale:1.5});
 await app.tap('Check in');await app.tap('Choose feelings');assert.equal(assets(app.root).length,0);
 const label=moods[0].label;await app.tap(label);await app.tap('Review my feelings');app.has(label);
});
test('Journey, notifications, faith and prayer support display appropriate entry or empty illustrations and keep private forms clear',async t=>{
 const app=await mount(t,{signedIn:true,environment:env,respond:backend(),width:390,fontScale:1});
 await app.tap('Notifications · No unread');app.has('You’re all caught up.');contains(app.root,'empty-notifications');
 await app.tap('Back');await app.tap('journey');contains(app.root,'journey-notebook');
 await app.tap('Prayer journey');app.has('Your prayers');contains(app.root,'empty-private-requests');
 await app.tap('New private prayer');assert.ok(!assets(app.root).includes('asset://empty-private-requests.png'));
 await app.tap('Back');await app.tap('Request prayer support');app.has('Prayer support');contains(app.root,'prayer-private');
});
function exportMocks(){
 const captures=[],handoffs=[],alerts=[],backs=new Set();
 const rn={Alert:{alert:(title,message,actions)=>alerts.push({title,message,actions})},PixelRatio:{get:()=>1},Platform:{OS:'android'},
  View:'View',Text:'Text',Pressable:'Pressable',Image:'Image',TextInput:'TextInput',ScrollView:'ScrollView',Switch:'Switch',
  StyleSheet:{absoluteFill:{position:'absolute',top:0,bottom:0,left:0,right:0},create:s=>s},
  useWindowDimensions:()=>({width:320,height:650,fontScale:1.5}),BackHandler:{addEventListener:(_n,fn)=>{backs.add(fn);return {remove:()=>backs.delete(fn)};}}};
 const mocks={react:React,'react-native':rn,'expo-status-bar':{StatusBar:'StatusBar'},'react-native-svg':{__esModule:true,default:'Svg',Path:'Path',SvgXml:'SvgXml'},
  'expo-sharing':{isAvailableAsync:async()=>true,shareAsync:async(...args)=>handoffs.push(args)},
  'react-native-view-shot':{captureRef:async(view,options)=>{captures.push({view,options});return 'file:///test.png';},releaseCapture:()=>{}}};
 return {captures,handoffs,alerts,backs,mocks};
}
function button(tree,label){const p=tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel===label||text(n).startsWith(label));assert.ok(p,label);return p;}
const tap=(tree,label)=>act(async()=>{const p=button(tree,label);assert.ok(!p.props.disabled,label+' is disabled');await p.props.onPress();});
test('wallpaper uses square picker and actual local portrait, gates capture on decode and exports only image',async t=>{
 const fixture=exportMocks();const {Wallpaper}=loadScreen('Explore',fixture.mocks,async()=>{},env);
 let tree;await act(async()=>tree=create(React.createElement(Wallpaper,{back:()=>{}}),{createNodeMock:value=>value}));
 t.after(()=>act(async()=>tree.unmount()));
 contains(tree.root,'wallpaper-preview-still-water');contains(tree.root,'wallpaper-preview-first-light');
 await tap(tree,'Still water');assert.ok(button(tree,'Save or share image').props.disabled);
 const art=tree.root.findAllByType('Image').find(n=>n.props.source?.uri==='asset://wallpaper-still-water.png');assert.ok(art);
 await act(async()=>art.props.onLoad());await tap(tree,'Save or share image');
 const capture=fixture.captures[0];
 assert.equal(capture.view.props.children.type,'Image');
 assert.equal(capture.view.props.children.props.source.uri,'asset://wallpaper-still-water.png');
 assert.equal(capture.options.width,1080);assert.equal(capture.options.height,2348);assert.equal(fixture.handoffs.length,1);
 await tap(tree,'Back');await tap(tree,'First light');
 assert.ok(button(tree,'Save or share image').props.disabled);
 const failed=tree.root.findAllByType('Image').find(n=>n.props.source?.uri==='asset://wallpaper-first-light.png');
 await act(async()=>failed.props.onError());assert.match(text(tree.root),/original design is shown/);
 const fallback=tree.root.findByProps({collapsable:false});assert.equal(fallback.findAllByType('Image').length,0);assert.equal(fallback.findAllByType('SvgXml').length,1);
 await tap(tree,'Save or share image');assert.equal(fixture.captures.length,2);
});
test('card preview waits for selected local artwork, preserves verse and edition and optional author only',async t=>{
 const fixture=exportMocks();const {CardStudio}=loadScreen('Art',fixture.mocks,async()=>{},env);
 const media={verse:'The Lord is my shepherd.',ref:'Psalm 23:1',version:'WEB',prayer:'Private prayer',reflection:'Private note'};
 let tree;await act(async()=>tree=create(React.createElement(CardStudio,{media,scene:'blue',name:'Ada'}),{createNodeMock:value=>value}));
 t.after(()=>act(async()=>tree.unmount()));
 assert.ok(button(tree,'Share card').props.disabled);
 const card=()=>tree.root.findByProps({collapsable:false});
 const current=()=>card().findByType('Image');
 assert.equal(current().props.source.uri,'asset://card-landscape-blue.png');
 await act(async()=>current().props.onLoad());await tap(tree,'Share card');
 assert.match(fixture.captures[0].view.props.accessibilityLabel,/Psalm 23:1.*WEB/);
 assert.doesNotMatch(fixture.captures[0].view.props.accessibilityLabel,/Private|Ada/);
 assert.equal(fixture.captures[0].options.height,1920);
 await tap(tree,'Midnight');assert.ok(button(tree,'Share card').props.disabled);
 assert.equal(current().props.source.uri,'asset://card-landscape-night.png');
 await act(async()=>current().props.onLoad());await tap(tree,'Square');await tap(tree,'Share card');
 assert.equal(fixture.captures[1].options.height,1080);assert.equal(fixture.handoffs.length,2);
});
