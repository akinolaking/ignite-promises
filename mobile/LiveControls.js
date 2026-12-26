import {sansFamily} from './typography';
import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

export const blue='#4148E8', ink='#11162B', grey='#60677D', mist='#F1F3F9';

export function Action({ label, accessibilityLabel, onPress, subtle=false, disabled=false }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} disabled={disabled} onPress={onPress}
    style={({ pressed })=>[styles.action, subtle && styles.subtle, {opacity:disabled ? .45 : pressed ? .72 : 1}]}>
    <Text style={[styles.bold, {color:subtle ? blue : 'white'}]}>{label}</Text>
  </Pressable>;
}

export const styles=StyleSheet.create({
  title:{fontFamily:sansFamily,fontSize:21,lineHeight:28,letterSpacing:-.3,color:ink,marginVertical:12},
  bold:{fontFamily:sansFamily,fontSize:16,lineHeight:23,color:ink},note:{fontFamily:sansFamily,fontSize:15,lineHeight:22,color:grey},
  input:{borderWidth:1,borderColor:'#7787AA',fontSize:18,padding:16,color:ink,fontFamily:sansFamily,borderRadius:16},
  action:{backgroundColor:blue,borderRadius:32,minHeight:55,padding:12,justifyContent:'center',alignItems:'center'},
  subtle:{backgroundColor:mist},hero:{borderRadius:26,overflow:'hidden',backgroundColor:'#0C1433',alignItems:'center',padding:24,gap:12},
  shade:{...StyleSheet.absoluteFill,backgroundColor:'#09143799'},white:{color:'white'},
  kicker:{fontFamily:sansFamily,fontSize:13,color:'white',letterSpacing:1},
  code:{fontFamily:sansFamily,fontSize:23,letterSpacing:3,fontVariant:['tabular-nums'],color:'white'},
  quote:{fontFamily:sansFamily,fontSize:21,lineHeight:30,textAlign:'center',color:'white'},
  section:{gap:12,paddingVertical:4},row:{flexDirection:'row',alignItems:'center',gap:14},
  themeLabel:{fontFamily:sansFamily,fontSize:15,lineHeight:22,flexShrink:1,minWidth:78,color:ink},
  track:{flex:1,height:7,backgroundColor:'#DFE6FA',borderRadius:6},fill:{height:7,backgroundColor:blue,borderRadius:6},
  grid:{flexDirection:'row',justifyContent:'space-between',flexWrap:'wrap',rowGap:10},
  cell:{width:'48%',alignItems:'center',justifyContent:'center',backgroundColor:mist,borderRadius:16,
    minHeight:54,padding:10,borderWidth:2,borderColor:'transparent'},
  carousel:{gap:12},card:{backgroundColor:mist,width:216,padding:14,gap:8,borderRadius:18,borderWidth:2,borderColor:'transparent'},
  chosen:{borderColor:blue,backgroundColor:'#E8EBFF'}
});
