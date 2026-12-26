import {sansFamily} from './typography';
import React,{createContext,useContext,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {ActivityIndicator,Alert,AppState,BackHandler,Keyboard,Platform,Pressable,ScrollView,StyleSheet,Text,useWindowDimensions,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import Feather from './ScreenIcon';
import * as SecureStore from 'expo-secure-store';
import {Glyph} from './Glyph';
import {createProtection,initialGate,lockIntervals} from './deviceGate.mjs';

const blue='#4148E8',link='#343DD2',ink='#11162B',grey='#60677D',mist='#F1F3F9';
const refined=process.env.EXPO_PUBLIC_PROMISES_REFINEMENT_V4==='true';
const Context=createContext(null);
export const useDeviceVisible=()=>useContext(Context)?.visible??true;
const oldAndroid=Platform.OS==='android'&&Platform.Version<30;
const local=()=>require('expo-local-authentication');
const settings={keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY};

// The app has one native window. Serialize transitions so a late disable from
// a previous account cannot uncover the current owner's screen.
let windowOwner=null,windowTask=Promise.resolve();
function screenShield(owner,enabled){
  const run=async()=>{
    if(enabled?owner===windowOwner:owner!==windowOwner)return;
    const capture=require('expo-screen-capture');
    if(Platform.OS==='ios'){
      if(enabled)await capture.enableAppSwitcherProtectionAsync(1);
      else await capture.disableAppSwitcherProtectionAsync();
    }else if(Platform.OS==='android'){
      if(enabled)await capture.preventScreenCaptureAsync('promises-app-lock');
      else await capture.allowScreenCaptureAsync('promises-app-lock');
    }else throw Error('App lock unavailable');
    windowOwner=enabled?owner:null;
  };
  const next=windowTask.then(run);
  windowTask=next.catch(()=>{});
  return next;
}
async function authenticate(promptMessage,valid){
  const auth=local();
  const level=await auth.getEnrolledLevelAsync();
  if(!valid())return {success:false,error:'app_cancel'};
  if(![1,2,3].includes(level)||oldAndroid&&level!==3)return {success:false,error:'not_enrolled'};
  return auth.authenticateAsync({promptMessage,biometricsSecurityLevel:'strong',requireConfirmation:true,
    disableDeviceFallback:oldAndroid,cancelLabel:'Cancel',fallbackLabel:'Use device passcode'});
}
function cancel(){
  try{if(Platform.OS==='android')void local().cancelAuthenticate().catch(()=>{});}catch{/* Already dismissed. */}
}

export function DeviceGate({userId,children,onSignOut}){
  if(!userId)return children;
  return <OwnerGate key={userId} userId={userId} onSignOut={onSignOut}>{children}</OwnerGate>;
}
function OwnerGate({userId,onSignOut,children}){
  const [state,commit]=useState(initialGate);
  const gate=useRef(null);
  useLayoutEffect(()=>{
    const owner={};
    const controller=createProtection({userId,initial:AppState.currentState,commit,authenticate,cancel,
      shield:value=>screenShield(owner,value),
      read:async key=>(await SecureStore.getItemAsync(key,settings))??null,
      write:(key,value)=>SecureStore.setItemAsync(key,value,settings)});
    gate.current=controller;
    const sub=AppState.addEventListener('change',controller.change);
    void controller.restore();
    return ()=>{sub.remove();gate.current=null;controller.dispose();};
  },[userId]);
  const visible=state.active&&state.phase==='open'&&!state.pending;
  useEffect(()=>{
    if(visible)return;
    Keyboard?.dismiss?.();
    const back=BackHandler.addEventListener('hardwareBackPress',()=>true);
    return ()=>back.remove();
  },[visible]);
  const touch=()=>gate.current?.touched()===true;
  // Hide the mounted subtree to preserve an in-memory draft on re-entry.
  // A new identity remounts the entire subtree via OwnerGate's key above.
  return <Context.Provider value={{state,gate,visible,userId}}>
    {state.mounted&&<View testID="member-content" style={visible?s.full:s.hidden}
      pointerEvents={visible?'auto':'none'} accessibilityElementsHidden={!visible}
      importantForAccessibility={visible?'auto':'no-hide-descendants'}
      onStartShouldSetResponderCapture={touch} onMoveShouldSetResponderCapture={touch}>
      {children}
    </View>}
    {!visible&&<Curtain onSignOut={onSignOut}/>}
  </Context.Provider>;
}

// Setup and Profile share the same authenticated policy owner as Settings.
// The switch is driven by the confirmed native state, never an optimistic flag.
export function useScreenLock(){
  const context=useContext(Context);
  const enabled=context?.state.minutes!=null;
  const available=!!context?.visible;
  return {
    enabled, available, message:context?.state.message,
    toggle:()=>available&&context.gate.current?.confirm(enabled?null:1)
  };
}

function Action({children,onPress,quiet=false,plain=false,disabled=false}){
  return <Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{disabled}} onPress={onPress}
    style={({pressed})=>[s.action,quiet&&s.quiet,plain&&s.plain,{opacity:disabled?.45:pressed?.8:1}]}>
    <Text style={[s.body,s.center,{color:quiet||plain?link:'#FFFFFF'}]}>{children}</Text>
  </Pressable>;
}

function DevicePage({children,actions,back}){
  const {height,fontScale}=useWindowDimensions();
  const compact=height/fontScale<790;
  return <ScrollView contentContainerStyle={[s.device,compact&&s.compact]} showsVerticalScrollIndicator={false}>
    <View style={s.bar}>
      {back&&<Pressable accessibilityLabel="Back" accessibilityRole="button" style={s.back} onPress={back}>
        <Glyph name="ChevronLeft" size={22} color={ink}/>
      </Pressable>}
      <Text style={s.wordmark}>Promises</Text>
    </View>
    <View style={[s.content,compact&&s.shortContent]}>{children}</View>
    <View style={s.actions}>{actions}</View>
  </ScrollView>;
}

export function DeviceSetup({userId,onDone,onBack}){
  const context=useContext(Context);
  const lock=useScreenLock();
  const current=!!userId&&context?.userId===userId;
  const completed=useRef(false);
  const finish=()=>{
    if(!current||completed.current||!lock.available)return;
    completed.current=true;
    onDone();
  };
  useEffect(()=>{
    if(current&&lock.enabled&&lock.available)finish();
  },[current,lock.enabled,lock.available,userId]);
  useEffect(()=>{
    if(!current||!lock.available)return;
    const subscription=BackHandler.addEventListener('hardwareBackPress',()=>{
      (onBack||finish)();return true;
    });
    return ()=>subscription.remove();
  },[current,lock.available,onBack,onDone]);
  return <SafeAreaView style={s.curtain}>
    <DevicePage back={onBack||finish} actions={<>
      <Action onPress={lock.toggle} disabled={!current||!lock.available||lock.enabled}>Use screen lock</Action>
      <Action plain onPress={finish} disabled={!current||!lock.available}>Skip for now</Action>
    </>}>
      <Glyph name="LockKeyhole" size={48} strokeWidth={1.5} color={blue}/>
      <Text accessibilityRole="header" style={s.title}>Keep Promises private</Text>
      <Text style={s.setupNote}>{oldAndroid?'Unlock Promises with your fingerprint or face on supported phones.':
        'Use your PIN, fingerprint or face\nto unlock Promises on this device.'}</Text>
      <Text style={s.changeLater}>You can change this later in your profile.</Text>
      {!!lock.message&&<Text accessibilityLiveRegion="polite" style={s.changeLater}>{lock.message}</Text>}
    </DevicePage>
  </SafeAreaView>;
}

function Curtain({onSignOut}){
  const {state,gate}=useContext(Context);
  const [exitError,error]=useState('');
  const failed=state.phase==='failed';
  const prompt=state.pending;
  const signOut=()=>{
    const current=gate.current;
    Alert.alert('Sign out on this phone?','Any draft you haven’t saved will be lost.',[
      {text:'Stay locked',style:'cancel'},
      {text:'Sign out',style:'destructive',onPress:async()=>{
        if(!current||current!==gate.current)return;
        try{if(await onSignOut()===true)return;}catch{}
        if(current===gate.current)error('Couldn’t sign out. Your screen stays locked.');
      }}]);
  };
  return <SafeAreaView testID="privacy-curtain" style={refined?[s.curtain,s.privateTint]:s.curtain} accessibilityViewIsModal>
    {!state.active||state.phase==='loading'?
      <View style={s.middle}>
        <Text style={s.wordmark}>Promises</Text>
        {state.active&&<ActivityIndicator color={blue}/>}
      </View>
      :<DevicePage actions={prompt?
        <Action quiet onPress={()=>gate.current?.cancelCheck()}>Cancel</Action>:<>
          <Action onPress={()=>failed?gate.current?.restore():gate.current?.confirm()}>
            {failed?'Retry app lock':state.message?'Try again':'Unlock Promises'}
          </Action>
          {!!onSignOut&&<Action plain onPress={signOut}>Sign in another way</Action>}
        </>}>
        <View style={[s.unlock,refined&&s.unlockRefined]}>
          <View style={refined?s.lockBadge:null} accessible={false}>
            <Glyph name={failed?'LockKeyhole':'Fingerprint'} size={54} strokeWidth={1.4} color={blue}/>
          </View>
          <Text style={[s.title,s.unlockTitle]} accessibilityRole="header">
            {failed?'Check app lock':state.phase==='open'?'Confirm app lock':refined?'Promises is locked':'Welcome back'}
          </Text>
          {!(exitError||state.message||failed)&&<Text style={s.unlockNote}>
            {oldAndroid?'Use your fingerprint or face to open Promises.':'Use your PIN, fingerprint or face\nto open Promises.'}
          </Text>}
          {!!(exitError||state.message)&&<Text style={s.unlockNote} accessibilityLiveRegion="polite">{exitError||state.message}</Text>}
        </View>
      </DevicePage>}
  </SafeAreaView>;
}

const labels=['At once','1 min','5 min','15 min'];
export function ProtectionSettings(){
  const context=useContext(Context);
  if(!context?.visible)return null;
  const {state,gate}=context;
  const enabled=state.minutes!==null;
  const confirm=minutes=>gate.current?.confirm(minutes);
  return <View style={s.panel}>
    {refined?<View style={s.lockIntro}>
      <View style={s.lockBadge} accessible={false}><Glyph name="LockKeyhole" size={44} strokeWidth={1.6} color={blue}/></View>
      <Text style={s.heading} accessibilityRole="header">{enabled?'Protection is on':'Protection is off'}</Text>
    </View>:<View style={s.row}>
      <Feather name="lock" size={22} color={blue}/>
      <Text style={s.heading} accessibilityRole="header">App lock</Text>
      <Text style={[s.note,{marginLeft:'auto'}]}>{enabled?'On':'Off'}</Text>
    </View>}
    <Text style={s.note}>{oldAndroid?'Unlock Promises with your fingerprint or face on supported phones.':
      'Use your phone’s screen lock to open Promises.'}</Text>
    <Text style={s.note}>{Platform.OS==='android'?
      'While app lock is on, Android hides the app preview and blocks screenshots and screen recordings.':
      'While app lock is on, your phone blurs the preview when you switch apps.'}</Text>
    {enabled&&<>
      <Text style={s.body}>Lock after</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel="App lock delay" style={s.times}>
        {lockIntervals.map((minutes,index)=>{
          const checked=state.minutes===minutes;
          return <Pressable key={minutes} accessibilityRole="radio" accessibilityLabel={labels[index]}
            disabled={state.pending} accessibilityState={{checked,disabled:state.pending}}
            onPress={()=>confirm(minutes)} style={[s.option,checked&&s.checked]}>
            <Text style={[s.note,s.center,checked&&{color:blue}]}>{labels[index]}</Text>
          </Pressable>;
        })}
      </View>
      <Text style={s.note}>{state.minutes===0?'Lock as soon as you leave Promises.':
        'The timer starts after your last touch, including time away from the app.'}</Text>
    </>}
    {!!state.message&&<Text style={s.note} accessibilityLiveRegion="polite">{state.message}</Text>}
    {state.pending?<Action quiet onPress={()=>gate.current?.cancelCheck()}>Cancel</Action>:<>
      {enabled&&<Action onPress={()=>gate.current?.lock()}>Lock Promises now</Action>}
      <Action quiet={enabled} onPress={()=>confirm(enabled?null:1)}>{enabled?'Turn off app lock':'Turn on app lock'}</Action>
    </>}
  </View>;
}
const s=StyleSheet.create({
  full:{flex:1},hidden:{display:'none'},
  curtain:{flex:1,backgroundColor:'#FFFFFF'},privateTint:{backgroundColor:'#F4F5FF'},
  lockBadge:{width:96,height:96,borderRadius:28,backgroundColor:'#E8EBFF',alignItems:'center',justifyContent:'center'},
  lockIntro:{alignItems:'center',gap:14,paddingVertical:18},unlockRefined:{marginTop:14},
  device:{flexGrow:1,paddingHorizontal:26,paddingTop:18,paddingBottom:27,width:'100%',maxWidth:560,alignSelf:'center'},
  compact:{paddingTop:10,paddingBottom:14},
  bar:{minHeight:44,justifyContent:'center',paddingHorizontal:44},
  back:{width:44,height:44,borderRadius:22,alignItems:'center',justifyContent:'center',position:'absolute',left:-2,backgroundColor:mist},
  wordmark:{textAlign:'center',fontFamily:'Newsreader',fontSize:25,lineHeight:32,letterSpacing:-.9,color:ink},
  content:{marginTop:105,marginBottom:30},shortContent:{marginTop:52},
  title:{fontFamily:sansFamily,fontSize:29,lineHeight:38,color:ink,marginTop:28,letterSpacing:-1.2},
  setupNote:{fontFamily:sansFamily,fontSize:15,lineHeight:24,color:grey,marginTop:18,letterSpacing:-.3},
  changeLater:{fontFamily:sansFamily,fontSize:15,lineHeight:24,color:grey,marginTop:34,letterSpacing:-.3},
  unlock:{alignItems:'center',marginTop:56},
  unlockTitle:{fontSize:28,letterSpacing:-1.1,textAlign:'center'},
  unlockNote:{fontFamily:sansFamily,fontSize:16,lineHeight:25,color:grey,marginTop:19,letterSpacing:-.3,textAlign:'center'},
  middle:{flex:1,justifyContent:'center',alignItems:'center',gap:22},actions:{marginTop:'auto',gap:16},
  heading:{fontFamily:sansFamily,fontSize:19,lineHeight:27,color:ink},center:{textAlign:'center'},
  body:{fontFamily:sansFamily,fontSize:16,lineHeight:23,color:ink,letterSpacing:-.3},
  note:{fontFamily:sansFamily,fontSize:15,lineHeight:22,color:grey},
  row:{flexDirection:'row',alignItems:'center',gap:12},
  action:{minHeight:55,borderRadius:28,paddingHorizontal:14,paddingVertical:12,
    justifyContent:'center',alignItems:'center',backgroundColor:blue},
  quiet:{backgroundColor:mist},plain:{backgroundColor:'transparent'},panel:{gap:15,paddingVertical:18},
  times:{flexDirection:'row',gap:3,backgroundColor:mist,borderRadius:17,padding:4},
  option:{flex:1,minHeight:46,justifyContent:'center',alignItems:'center',paddingHorizontal:2,paddingVertical:6,borderRadius:13},
  checked:{backgroundColor:'#FFFFFF'}
});
