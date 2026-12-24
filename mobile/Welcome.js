import {sansFamily} from './typography';
import Svg, {Defs, LinearGradient, Rect, Stop} from 'react-native-svg';
import React, {useCallback,useEffect,useRef,useState} from 'react';
import {AccessibilityInfo, Animated, AppState, BackHandler, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import Feather from '@expo/vector-icons/Feather';
import {Landscape} from './Art';

const scenes=[
  {scene:'blue',title:'Come as you are.',description:'Name what’s on your heart, in your own words.'},
  {scene:'green',title:'A quiet moment.',description:'Find a passage, a prayer and music for today.'},
  {scene:'night',title:'Take it with you.',description:'Keep a reflection or join others in worship.'}
];
const duration=5400;

export function Welcome({done,options=false,still=false}) {
  const {width,height,fontScale}=useWindowDimensions();
  // Short screens and larger fonts need time to read and scroll each scene.
  const compact=height<520||width/fontScale<300;
  const [step,setStep] = useState(0);
  const [held,setHeld] = useState(false);
  const [active,setActive] = useState(AppState.currentState!=='background');
  const [reader,setReader] = useState(true);
  const [reduced,setReduced] = useState(true);
  const [progress,setProgress] = useState(0);
  const elapsed=useRef(0), pointer=useRef(null);
  const opacity=useRef(new Animated.Value(1)).current;
  const page=scenes[step];
  const automatic=!still&&!reader&&!reduced&&!compact;
  const advance=useCallback(delta=>{
    if(step+delta>=scenes.length) return done();
    pointer.current=null;setHeld(false);elapsed.current=0;setProgress(0);
    setStep(Math.max(0,step+delta));
  },[step,done]);
  useEffect(()=>{
    let live=true;
    AccessibilityInfo.isReduceMotionEnabled().then(value=>{if(live)setReduced(value);}).catch(()=>{});
    AccessibilityInfo.isScreenReaderEnabled().then(value=>{if(live)setReader(value);}).catch(()=>{});
    const subscriptions=[
      AccessibilityInfo.addEventListener('reduceMotionChanged',setReduced),
      AccessibilityInfo.addEventListener('screenReaderChanged',setReader),
      AppState.addEventListener('change',state=>{
        if(state!=='active'){pointer.current=null;setHeld(false);}
        setActive(state==='active');
      }),
    ];
    return ()=>{live=false;subscriptions.forEach(s=>s.remove());};
  },[]);
  useEffect(()=>{
    const back=BackHandler.addEventListener('hardwareBackPress',()=>{
      if(step===0)return false;
      advance(-1);return true;
    });
    return ()=>back.remove();
  },[step,advance]);
  useEffect(()=>{
    if(!automatic){opacity.setValue(1);return;}
    opacity.setValue(.15);
    const fade=Animated.timing(opacity,{toValue:1,duration:360,useNativeDriver:true});
    fade.start();
    return ()=>fade.stop();
  },[automatic,step,opacity]);
  useEffect(()=>{
    // The final screen waits for an intentional start. Resume the same
    // elapsed time after holding a scene or backgrounding the app.
    if(!automatic||held||!active||step===scenes.length-1)return;
    const start=Date.now()-elapsed.current;
    const timer=setInterval(()=>{
      elapsed.current=Math.max(0,Date.now()-start);
      if(elapsed.current>=duration){clearInterval(timer);advance(1);}
      else setProgress(elapsed.current/duration);
    },50);
    return ()=>clearInterval(timer);
  },[held,active,step,automatic,advance]);
  function release(e) {
    setHeld(false);
    if(reader||!pointer.current)return;
    const {pageX,pageY}=e.nativeEvent, dx=pageX-pointer.current.x, dy=pageY-pointer.current.y;
    pointer.current=null;
    if(Math.abs(dx)<55 || Math.abs(dx)<Math.abs(dy)*1.5)return;
    if(dx<0 && step<scenes.length-1)advance(1);
    else if(dx>0 && step>0)advance(-1);
  }
  return <SafeAreaView style={s.page}>
      <StatusBar style="light"/>
      <View style={[s.wrap,compact&&s.compact]}>
        <View style={s.bar}><Text style={s.name}>Promises</Text>
          {step<scenes.length-1&&<Pressable accessibilityRole="button" onPress={done}
            style={({pressed})=>[s.touch,pressed&&s.pressed]}><Text style={s.label}>Skip</Text></Pressable>}
        </View>
        <View style={s.steps} accessible accessibilityRole="progressbar" accessibilityLabel="Welcome" accessibilityValue={{min:1,max:scenes.length,now:step+1}}>
          {scenes.map((item,i)=><View key={item.scene} style={s.track}>
            <View style={[s.fill,{width:(i<step?100:i>step?0:automatic&&step!==2?100*progress:100)+'%'}]}/>
          </View>)}
        </View>
        <ScrollView key={step} style={s.flex} contentContainerStyle={[s.art,compact&&{paddingVertical:12}]}
          onTouchStart={e=>{setHeld(true);pointer.current={x:e.nativeEvent.pageX,y:e.nativeEvent.pageY};}}
          onTouchEnd={release} onTouchCancel={()=>{pointer.current=null;setHeld(false);}}>
          <View style={[s.illustration,{height:compact?125:Math.min(310,Math.max(164,height*.37))}]}
            accessible={false} importantForAccessibility="no-hide-descendants">
            <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill,{opacity}]}>
              <Landscape scene={page.scene}/>
              <Svg width="100%" height="100%">
                <Defs><LinearGradient id="headerFade" x1="0" x2="0" y1="0" y2="1">
                  <Stop offset="0" stopColor="#061335" stopOpacity={0}/>
                  <Stop offset=".68" stopColor="#061335" stopOpacity={0}/>
                  <Stop offset="1" stopColor="#061335" stopOpacity={.34}/>
                </LinearGradient></Defs>
                <Rect width="100%" height="100%" fill="url(#headerFade)"/>
              </Svg>
            </Animated.View>
          </View>
          <View style={s.copy}>
            <Text style={s.kicker}>{step+1} of {scenes.length}</Text>
            <Text accessibilityLiveRegion="polite" accessibilityRole="header" style={s.title}>{page.title}</Text>
            <Text style={s.body}>{page.description}</Text>
            {options&&step===2&&<Pressable accessibilityRole="button" onPress={()=>done('you')} style={s.touch}>
              <Text style={[s.label,{textAlign:'center'}]}>Sign in or create an account</Text>
            </Pressable>}
          </View>
        </ScrollView>
        <View style={[s.actions,compact&&{paddingBottom:0}]}>
          {step>0&&<Pressable accessibilityLabel="Previous scene" accessibilityRole="button" onPress={()=>advance(-1)} style={({pressed})=>[s.circle,pressed&&s.pressed]}>
            <Feather name="arrow-left" size={21} color="white"/>
          </Pressable>}
          <Pressable accessibilityRole="button" style={({pressed})=>[s.button,pressed&&s.pressed]} onPress={()=>advance(1)}>
            <Text style={[s.label,{color:'#152251'}]}>{step===2?options?'Begin as guest':'Begin':'Next'}</Text>
          </Pressable>
        </View>
      </View>
  </SafeAreaView>;
}

const s=StyleSheet.create({
  page:{flex:1,backgroundColor:'#0B1538'},flex:{flex:1},
  wrap:{flex:1,width:'100%',maxWidth:600,alignSelf:'center',paddingHorizontal:22,paddingTop:6,paddingBottom:12},
  compact:{paddingHorizontal:16,paddingVertical:8},pressed:{opacity:.72},
  steps:{flexDirection:'row',gap:7,marginVertical:12},
  track:{flex:1,height:3,borderRadius:3,overflow:'hidden',backgroundColor:'#FFFFFF59'},
  fill:{backgroundColor:'#BFCFFF',height:3},bar:{minHeight:48,gap:8,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  touch:{minWidth:72,minHeight:48,paddingHorizontal:12,paddingVertical:10,borderRadius:15,backgroundColor:'#1A2A53',alignItems:'center',justifyContent:'center'},
  name:{color:'white',flexShrink:1,fontFamily:sansFamily,fontSize:20,lineHeight:26},label:{color:'white',fontFamily:sansFamily,fontSize:17},
  art:{gap:20,paddingTop:5,paddingBottom:14},
  illustration:{width:'100%',overflow:'hidden',borderRadius:26,backgroundColor:'#1A2A53'},
  copy:{gap:10,paddingHorizontal:2},
  title:{fontFamily:'Newsreader',fontSize:27,lineHeight:34,letterSpacing:-.45,color:'#FFF'},
  body:{fontFamily:sansFamily,fontSize:17,lineHeight:26,color:'#D5E2FF'},
  kicker:{fontFamily:sansFamily,fontSize:13,lineHeight:19,fontVariant:['tabular-nums'],color:'#AFC2FA'},
  actions:{flexDirection:'row',alignItems:'center',gap:12,paddingTop:10,paddingBottom:6},
  button:{backgroundColor:'#E8EDFF',padding:14,borderRadius:16,minHeight:56,justifyContent:'center',alignItems:'center',flex:1},
  circle:{width:56,height:56,borderRadius:16,alignItems:'center',justifyContent:'center',backgroundColor:'#1A2A53'}
});
