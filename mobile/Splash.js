import React from 'react';
import {ActivityIndicator,StyleSheet,Text,View} from 'react-native';
import Svg,{Circle,Path} from 'react-native-svg';
import {sansFamily} from './typography';

const blue='#4148E8',ink='#11162B';

// Quiet, static geometry derived from the sun mark. No movement, loading
// delay, interaction, or data. The generous negative space around headlines
// keeps the original introduction layout and accessibility unchanged.
export function SplashPattern({light=false}){
  const line=light?'#4148E8':'#FFFFFF';
  return <View style={StyleSheet.absoluteFill} pointerEvents="none"
    accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <Svg width="100%" height="100%" viewBox="0 0 402 874" preserveAspectRatio="xMidYMid slice">
      {[122,155,188].map((r,i)=><Circle key={'halo-'+r} cx="373" cy="72" r={r}
        stroke={line} strokeWidth="1.3" strokeOpacity={light ? .075-i*.012 : .12-i*.022} fill="none"/>)}
      {[140,176,212].map((r,i)=><Circle key={'orbit-'+r} cx="24" cy="786" r={r}
        stroke={line} strokeWidth="1.25" strokeOpacity={light ? .075-i*.012 : .10-i*.018} fill="none"/>)}
      <Path d="M315 733h12m-6-6v12 M81 187h10m-5-5v10" stroke={line} strokeWidth="1.4"
        strokeLinecap="round" strokeOpacity={light ? .12 : .17} fill="none"/>
    </Svg>
  </View>;
}

// Used only while the existing bootstrap gate awaits initialization. The
// timeout and retry action belong to the caller; no new asynchronous state.
export function SplashFrame({title,label='Opening Promises'}){
  return <View style={s.page}>
    <SplashPattern light/>
    {!!title&&<Text accessibilityRole="header" style={s.title}>{title}</Text>}
    <ActivityIndicator accessibilityLabel={label} color={blue} style={s.indicator}/>
  </View>;
}

const s=StyleSheet.create({
  page:{flex:1,backgroundColor:'#FFFFFF',alignItems:'center',justifyContent:'center',padding:24},
  title:{fontFamily:sansFamily,fontSize:28,lineHeight:36,letterSpacing:-1,color:ink,textAlign:'center'},
  indicator:{marginVertical:14},
});
