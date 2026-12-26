const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { transformSync } = require('esbuild');
const React = require('react');
const { act, create } = require('react-test-renderer');

global.IS_REACT_ACT_ENVIRONMENT = true;
const mobile = path.resolve(__dirname, '../../mobile');
const env = {
  EXPO_PUBLIC_API_URL: 'https://promises.invalid',
  EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY: 'pk_test_fake',
};
const compiled = new Map();

// Each mount gets its own Expo, Clerk, network and app-state boundaries. Import
// the original JSX, shared ranking code and catalogue from the same checkout.
function loadScreen(name, mocks, fetch, config=env) {
  if (!compiled.has(name)) {
    const sourcefile = path.join(mobile, name + '.js');
    const { code } = transformSync(readFileSync(sourcefile, 'utf8'), {
      loader: 'jsx', format: 'cjs', sourcefile, sourcemap: 'inline',
    });
    compiled.set(name, new Function('require', 'module', 'fetch', 'process', code));
  }
  const mod = {};
  compiled.get(name)(id => {
    if(id==='./ScreenIcon'&&!mocks[id])return 'Icon';
    if(id==='react-native-safe-area-context'&&!mocks[id])return {SafeAreaProvider:'SafeAreaProvider',SafeAreaView:'SafeAreaView'};
    if(id==='react-native-svg'&&!mocks[id])return {__esModule:true,default:'Svg',SvgXml:'SvgXml',Circle:'circle',Ellipse:'ellipse',Line:'line',ClipPath:'clipPath',Defs:'defs',LinearGradient:'linearGradient',Rect:'rect',Stop:'stop',G:'g',Path:'path'};
    if(id==='expo-network'&&!mocks[id])return {};
    if(id==='@react-native-community/datetimepicker'&&!mocks[id])return 'DateTimePicker';
    if(id==='@clerk/expo/google'&&!mocks[id])return {useSignInWithGoogle:()=>({})};
    if(id==='@clerk/expo/resource-cache')return {resourceCache:()=>({})};
    if(id==='@clerk/expo'&&mocks[id])return {useClerk:()=>null,...mocks[id]};
    if((id==='expo-secure-store'||id==='expo-web-browser')&&!mocks[id])return {};
    if (id.startsWith('@expo-google-fonts/')) return {};
    if (Object.hasOwn(mocks, id)) return mocks[id];
    if (id.endsWith('.mjs')) return require(path.resolve(mobile, id));
    if (id.endsWith('.ttf')) return 1;
    if (id.startsWith('./assets/promises-artwork/')&&id.endsWith('.png')) {assert.match(id,/^\.\/assets\/promises-artwork\/[a-z0-9-]+\.png$/);readFileSync(path.resolve(mobile,id));return {uri:'asset://'+id.split('/').at(-1)};}
    if (id.endsWith('.m4a'))return 123;
    if (['./artworkAssets','./Splash','./SpiritualRhythms','./PrayerBoard','./FaithDecision','./BibleReader','./BibleReaderV2','./OnlineScripture','./Soundtrack','./HomeWidgets','./voiceInstall','./typography','./Glyph','./SettingsMenu','./Reminders','./AccountHome','./Explore','./ScriptureInvitation','./DeviceGate','./Arrival','./RoomMusic','./MemberProfile','./Feelings','./WorshipPlayer','./Activity','./Billing','./Account', './Today','./Notifications','./Feedback','./FaithHub','./DailyDevotional','./ModelPack', './Live','./LiveControls','./LiveConsole','./GatheringPassagePicker','./StudioV2','./PhoneBroadcast','./Welcome','./Journal','./MemberCare','./TechnicalSupport','./Safeguarding','./CaseReview','./MinisterConsole','./Partners'].includes(id)) return mocks[id]=loadScreen(id, mocks, fetch,config);
    throw Error('Unhandled mobile import: ' + id);
  }, mod, fetch, { env:config });
  return mod.exports;
}

async function mount(t, { environment, testingHost=false, authSucceeds=false, nativeGoogle, signedIn = false, configured = signedIn, authLoaded=true, online=true,
  platform = 'ios', apiLevel=36, respond, notificationMocks={}, todayEnabled=false, firstUse=false, initialURL=null, reduced=true,confirm=true, audioCapture, width=390, height=844, fontScale=1 }) {
  const config=environment|| (testingHost?{...env,EXPO_PUBLIC_API_URL:"https://ignite-promises-testing.vercel.app"}:env);
  const stateListeners = new Set(), networkListeners=new Set(), urlListeners=new Set(), links=[], stored=new Map();
  if(!firstUse)stored.set('promises.welcome.v1','done');
  const alerts = [],backHandlers=new Set();
  const deckEvents=[],liveAudio=[], audioStatusListeners=new Set(), authLaunches=[],shares=[],clipboard=[];
  const calls = [];
  const failures = [];
  let speechLoads = 0, alertActions=[];
  const appState = {
    currentState: 'active',
    addEventListener(event, callback) {
      assert.equal(event, 'change');
      stateListeners.add(callback);
      return { remove: () => stateListeners.delete(callback) };
    },
  };
  const rn = {
    View: 'View', Image:'Image', Modal:'Modal', FlatList: 'FlatList', ScrollView: 'ScrollView', Text: 'Text', TextInput: 'TextInput',
    Switch: 'Switch', KeyboardAvoidingView: 'KeyboardAvoidingView',
    Pressable: 'Pressable', ActivityIndicator: 'ActivityIndicator',
    Platform: { OS: platform, Version: apiLevel },
    Share:{share:async value=>{shares.push(value);return {action:'dismissedAction'};}},
    Clipboard:{setString:value=>clipboard.push(value)},
    Alert: {
      alert(title, message, buttons) {
        alerts.push({ title, message });
        alertActions=buttons||[];
        // Confirm the host's destructive end-session dialog.
        if(confirm)return buttons?.find(b => b.style === 'destructive')?.onPress();
      },
    },
    BackHandler: { addEventListener: (type,callback) => {
      backHandlers.add(callback);
      return {remove:()=>backHandlers.delete(callback)};
    } },
    AppState: appState,
    Animated: {
      View:'View',Value:class {setValue(){}},timing:()=>({start(){},stop(){}})
    },
    AccessibilityInfo:{
      isReduceMotionEnabled:async()=>reduced,isScreenReaderEnabled:async()=>false,
      addEventListener:()=>({remove(){}})
    },
    Linking:{
      getInitialURL:async()=>initialURL,
      addEventListener(event,fn){assert.equal(event,'url');urlListeners.add(fn);return {remove:()=>urlListeners.delete(fn)};},
      openURL:async url=>links.push(url),openSettings:async()=>links.push('settings')
    },
    StyleSheet: { absoluteFill: {position:'absolute',top:0,right:0,bottom:0,left:0}, create: obj => obj },
    useWindowDimensions: () => ({ width,height,fontScale }),
  };
  const session = { id: 'test-session', getToken: async () => 'test-token' };
  const user = { id: 'test-user', firstName: 'Ella' };
  const mocks = {
    react: React,
    'expo-application':{nativeBuildVersion:'23'},
    'expo-notifications':{getAllScheduledNotificationsAsync:async()=>[],getPermissionsAsync:async()=>({status:'undetermined'}),...notificationMocks},
    'react-native': rn,
    expo: { isRunningInExpoGo: () => !configured,requireOptionalNativeModule:()=>null },
    '@clerk/expo': {
      useSignIn:()=>({}), useSignUp:()=>({}),
      useClerk:()=>({client:{signIn:{},signUp:{}},session:signedIn?session:null}),
      ClerkProvider: ({ children }) => children,
      useAuth: () => ({ isLoaded: authLoaded, isSignedIn: signedIn, userId: user.id, sessionId: session.id }),
      useSession: () => ({ session: signedIn ? session : null }),
      useUser: () => ({ user: signedIn ? user : null }),
    },
    '@clerk/expo/google': { useSignInWithGoogle:()=>({startGoogleAuthenticationFlow:async (...args)=>{
      authLaunches.push({provider:'google',native:true,args});
      if(nativeGoogle)return nativeGoogle(...args);
      if(!authSucceeds)return {createdSessionId:null};
      const createdSessionId=session.id;
      return {createdSessionId,signIn:{createdSessionId,status:'complete'},
        setActive:async options=>assert.deepEqual(options,{session:createdSessionId})};
    }}) },
    '@clerk/expo/hosted-auth': { useHostedAuth: () => ({startHostedAuth:async options=>{authLaunches.push(options);return authSucceeds?{createdSessionId:session.id}:{};}}) },
    '@clerk/expo/token-cache': { tokenCache: {} },
    'expo-network':{
      getNetworkStateAsync:async()=>({isConnected:online,isInternetReachable:online}),
      addNetworkStateListener(fn){networkListeners.add(fn);return {remove:()=>networkListeners.delete(fn)};},
    },
    'expo-crypto': { randomUUID },
    'expo-file-system':{Paths:{cache:'memory:/'},File:class {
      constructor(root,name){this.uri=root+name;}
      create(){this.exists=true;}
      write(bytes){assert.ok(this.exists&&bytes.byteLength>44);deckEvents.push('write');}
      delete(){this.exists=false;deckEvents.push('delete');}
    }},
    'expo-audio': {
      async setAudioModeAsync(mode){assert.equal(mode.allowsRecording,false);},
      createAudioPlayer(source){
        if(typeof source!=='number')assert.match(source.uri,/^memory:\/promises-score-/);
        let listener;
        return {isLoaded:true,isBuffering:false,currentTime:2,playing:false,...(typeof source==='number'?{currentStatus:{isLoaded:true,duration:104},duration:104}:{}),addListener(name,callback){
            assert.equal(name,'playbackStatusUpdate');listener=callback;return {remove:()=>{listener=null;}};
          },
          setActiveForLockScreen(active,metadata){assert.ok(metadata.title);},
          clearLockScreenControls(){},remove(){deckEvents.push('release');},
          play(){this.playing=true;deckEvents.push('play');listener?.({isLoaded:true,playing:true,currentTime:2});},
          pause(){this.playing=false;deckEvents.push('pause');listener?.({isLoaded:true,playing:false,currentTime:2});}
        };
      },
      requestRecordingPermissionsAsync:()=>audioCapture?.permission()??{granted:false},
      useAudioStream(options){
        assert.ok(audioCapture,'Unexpected microphone capture');
        const [isStreaming,report]=React.useState(false);
        audioCapture.onBuffer=options.onBuffer;
        const stream=React.useMemo(()=>({
          async start(){audioCapture.started++;report(true);},
          stop(){audioCapture.stopped++;report(false);},
        }),[]);
        return {stream,isStreaming};
      },
      useAudioPlayer(url) {
        const player=React.useMemo(()=>({play(){liveAudio.push({play:url});}}),[url]);
        React.useEffect(()=>()=>{liveAudio.push({release:url});},[url]);
        return player;
      },
      useAudioPlayerStatus(player){
        const [status,setStatus]=React.useState({playing:true});
        React.useEffect(()=>{const update=next=>setStatus(next);audioStatusListeners.add(update);return ()=>audioStatusListeners.delete(update);},[player]);
        return status;
      }
    },
    'expo-secure-store':{getItemAsync:async k=>stored.get(k),setItemAsync:async(k,v)=>stored.set(k,v),deleteItemAsync:async k=>{stored.delete(k);}},
    'react-native-safe-area-context': { SafeAreaProvider: 'SafeAreaProvider', SafeAreaView: 'SafeAreaView' },
    'react-native-svg': { __esModule: true, default: 'Svg', SvgXml:'SvgXml',Circle:'circle',Ellipse:'ellipse',Line:'line',ClipPath:'clipPath', Defs:'defs',LinearGradient:'linearGradient',Rect:'rect',Stop:'stop', G: 'g', Path: 'path' },
    '@expo/vector-icons/Feather': 'Icon',
    '@expo/vector-icons/MaterialIcons': 'Icon',
    'expo-font': { useFonts: () => [true, null] },
    'expo-status-bar': { StatusBar: 'StatusBar' },
    './Art': { Landscape: 'Landscape', CardStudio: 'CardStudio' },
    get './speech'() {
      speechLoads++;
      throw Error('Native speech is absent in this test.');
    },
  };

  async function fetch(url, options) {
    try {
      const { origin, pathname, search } = new URL(url);
      assert.equal(origin, config.EXPO_PUBLIC_API_URL);
      const request = {
        url: pathname + search, method: options.method,
        headers: Object.fromEntries(new Headers(options.headers)),
        body: options.body ? JSON.parse(options.body) : undefined,
      };
      if(!todayEnabled&&pathname==='/v1/today')return new Response(JSON.stringify({error:'Not enabled for this fixture'}),{status:404,headers:{'content-type':'application/json'}});
      calls.push(request);
      return await respond(request);
    } catch (error) {
      // The app can recover from network failures. Assertion errors from a
      // mock backend must still fail the test after the screen unmounts.
      failures.push(error);
      throw error;
    }
  }

  const App = loadScreen('App', mocks, fetch,config).default;
  let tree;
  await act(async () => { tree = create(React.createElement(App)); });
  t.after(async () => {
    await act(async () => tree.unmount());
    assert.equal(backHandlers.size,0,'Back handlers leaked after unmount');
    assert.equal(stateListeners.size, 0, 'AppState observers leaked after unmount');
    assert.equal(networkListeners.size, 0, 'Network observers leaked after unmount');
    assert.equal(urlListeners.size, 0, 'Link listeners leaked after unmount');
    if (failures.length) throw failures[0];
  });

  const text = node => node.findAllByType('Text').map(t => t.children.join('')).join(' ');
  const screen = () => text(tree.root);
  const has = value => assert.ok(screen().includes(value), 'Missing ' + value + ' on ' + screen());
  async function tap(label) {
    const controls=tree.root.findAllByType('Pressable');
    const button=controls.find(n=>n.props.accessibilityLabel===label) ||
      controls.find(n=>n.props.accessibilityRole==='tab'&&n.props.accessibilityLabel?.toLowerCase()===label.toLowerCase()) ||
      controls.find(n=>text(n).trim()===label) || controls.find(n=>text(n).trim().startsWith(label));
    assert.ok(button, 'Missing button ' + label + ' on ' + screen());
    assert.ok(!button.props.disabled, 'Disabled button ' + label);
    await act(async () => { await button.props.onPress(); });
  }
  async function input(value) {
    await act(async () => tree.root.findByType('TextInput').props.onChangeText(value));
  }
  async function setAppState(state) {
    appState.currentState = state;
    await act(async () => { for (const fn of stateListeners) fn(state); });
  }
  async function setOnline(value) {
    online=value;
    await act(async()=>{for(const fn of networkListeners)fn({isConnected:online,isInternetReachable:online});});
  }
  function disabled(label) {
    const button=tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel===label||text(n).trim().startsWith(label));
    assert.ok(button,'Missing button '+label+' on '+screen());
    return !!button.props.disabled;
  }
  async function hold(pressed) {
    const scroll=tree.root.findByType('ScrollView');
    const event={nativeEvent:{pageX:50,pageY:100}};
    await act(async()=>scroll.props[pressed?'onTouchStart':'onTouchEnd'](event));
  }
  async function link(url){await act(async()=>{for(const fn of urlListeners)fn({url});});}
  async function back(){
    await act(async()=>{
      const sheet=tree.root.findAllByType('Modal').at(-1);
      if(sheet)return sheet.props.onRequestClose();
      for(const handler of [...backHandlers].reverse())if(handler())break;
    });
  }
  async function changeIdentity(member) {
    signedIn=!!member;
    authLoaded=true;
    session.id='session-'+(member||'signed-out');
    user.id='user-'+(member||'none');
    user.firstName=member||'';
    await act(async()=>tree.update(React.createElement(App)));
  }
  async function chooseAlert(label) {
    const action=alertActions.find(item=>item.text===label);
    assert.ok(action,'Missing alert choice '+label);
    alertActions=[];
    await act(async()=>{await action.onPress?.();});
  }
  const field=()=>tree.root.findByType('TextInput').props.value;
  return { interruptAudio:()=>act(async()=>{for(const update of audioStatusListeners)update({playing:false,didJustFinish:true});}), root:tree.root,deckEvents,back,field,tap, input, has, authLaunches, shares, clipboard, screen, setAppState, setOnline, calls, alerts, changeIdentity, chooseAlert, liveAudio, speechLoads: () => speechLoads, links, stored, disabled, link, hold };
}

module.exports = { mount, loadScreen };
