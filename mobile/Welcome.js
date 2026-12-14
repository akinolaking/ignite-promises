import React, {useCallback,useEffect,useRef,useState} from 'react';
import {AccessibilityInfo, Animated, AppState, BackHandler, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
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

export function Welcome({done}) {
  const [step,setStep] = useState(0);
  const [held,setHeld] = useState(false);
  const [active,setActive] = useState(AppState.currentState!=='background');
  const [reader,setReader] = useState(true);
  const [reduced,setReduced] = useState(true);
  const [progress,setProgress] = useState(0);
  const elapsed=useRef(0), pointer=useRef(null);
  const opacity=useRef(new Animated.Value(1)).current;
  const page=scenes[step];
  const automatic=!reader&&!reduced;
  const advance=useCallback(delta=>{
    if(step+delta>=scenes.length) return done();
    elapsed.current=0;setProgress(0);
    setStep(Math.max(0,step+delta));
  },[step,done]);
  useEffect(()=>{
    let live=true;
    AccessibilityInfo.isReduceMotionEnabled().then(value=>{if(live)setReduced(value);}).catch(()=>{});
    AccessibilityInfo.isScreenReaderEnabled().then(value=>{if(live)setReader(value);}).catch(()=>{});
    const subscriptions=[
      AccessibilityInfo.addEventListener('reduceMotionChanged',setReduced),
      AccessibilityInfo.addEventListener('screenReaderChanged',setReader),
      AppState.addEventListener('change',state=>setActive(state==='active')),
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
  return <View style={s.page}>
    <Animated.View style={[StyleSheet.absoluteFill,{opacity}]}><Landscape scene={page.scene}/></Animated.View>
    <View style={s.tint}/>
    <SafeAreaView style={s.flex}>
      <StatusBar style="light"/>
      <View style={s.wrap}>
        <View style={s.steps} accessible={false}>
          {scenes.map((item,i)=><View key={item.scene} style={s.track}>
            <View style={[s.fill,{width:(i<step?100:i>step?0:automatic&&step!==2?100*progress:100)+'%'}]}/>
          </View>)}
        </View>
        <View style={s.bar}><Text style={s.name}>Promises</Text>
          <Pressable accessibilityRole="button" onPress={done} style={s.touch}><Text style={s.label}>Skip</Text></Pressable>
        </View>
        <ScrollView style={s.flex} contentContainerStyle={s.art}
          onTouchStart={e=>{setHeld(true);pointer.current={x:e.nativeEvent.pageX,y:e.nativeEvent.pageY};}}
          onTouchEnd={release} onTouchCancel={()=>{pointer.current=null;setHeld(false);}}>
          <View style={s.copy}>
            <Text style={s.kicker}>{step+1} of {scenes.length}</Text>
            <Text accessibilityLiveRegion="polite" accessibilityRole="header" style={s.title}>{page.title}</Text>
            <Text style={s.body}>{page.description}</Text>
          </View>
        </ScrollView>
        <View style={s.actions}>
          {step>0&&<Pressable accessibilityLabel="Previous scene" accessibilityRole="button" onPress={()=>advance(-1)} style={s.circle}>
            <Feather name="arrow-left" size={21} color="white"/>
          </Pressable>}
          <Pressable accessibilityRole="button" style={s.button} onPress={()=>advance(1)}>
            <Text style={[s.label,{color:'#152251'}]}>{step===2?'Begin':'Next'}</Text>
          </Pressable>
        </View>
      </View>
    </SafeAreaView>
  </View>;
}

const s=StyleSheet.create({
  page:{flex:1,backgroundColor:'#0B1538'},flex:{flex:1},
  tint:{...StyleSheet.absoluteFillObject,backgroundColor:'#09123350'},
  wrap:{flex:1,width:'100%',maxWidth:600,alignSelf:'center',padding:22},
  steps:{flexDirection:'row',gap:7,marginBottom:14},
  track:{flex:1,height:3,borderRadius:3,overflow:'hidden',backgroundColor:'#FFFFFF59'},
  fill:{backgroundColor:'#FFF',height:3},bar:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  touch:{minWidth:54,minHeight:48,alignItems:'center',justifyContent:'center'},
  name:{color:'white',fontFamily:'DMBold',fontSize:22},label:{color:'white',fontFamily:'DMBold',fontSize:17},
  art:{flexGrow:1,justifyContent:'flex-end',paddingVertical:30},copy:{gap:16,padding:20,borderRadius:26,backgroundColor:'#071333B8'},
  title:{fontFamily:'Newsreader',fontSize:39,lineHeight:44,color:'#FFF'},
  body:{fontFamily:'DMSans',fontSize:18,lineHeight:26,color:'#FFF'},
  kicker:{fontFamily:'DMBold',fontSize:14,color:'#D5E2FF'},
  actions:{flexDirection:'row',gap:16,paddingBottom:10},
  button:{backgroundColor:'#FFF',padding:14,borderRadius:28,minHeight:56,justifyContent:'center',alignItems:'center',flex:1},
  circle:{width:56,height:56,borderRadius:28,alignItems:'center',justifyContent:'center',backgroundColor:'#162246'}
});
