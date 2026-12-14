import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

export const blue='#414FE7', ink='#121A34', grey='#576580', mist='#F3F6FC';

export function Action({ label, onPress, subtle=false, disabled=false }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={({ pressed })=>[styles.action, subtle && styles.subtle, {opacity:disabled ? .45 : pressed ? .72 : 1}]}>
    <Text style={[styles.bold, {color:subtle ? blue : 'white'}]}>{label}</Text>
  </Pressable>;
}

export const styles=StyleSheet.create({
  title:{fontFamily:'Newsreader',fontSize:25,lineHeight:32,letterSpacing:-.3,color:ink,marginVertical:12},
  bold:{fontFamily:'DMBold',fontSize:16,lineHeight:23,color:ink},note:{fontFamily:'DMSans',fontSize:15,lineHeight:22,color:grey},
  input:{borderWidth:1,borderColor:'#7787AA',fontSize:18,padding:16,color:ink,fontFamily:'DMSans',borderRadius:16},
  action:{backgroundColor:blue,borderRadius:32,minHeight:55,padding:12,justifyContent:'center',alignItems:'center'},
  subtle:{backgroundColor:mist},hero:{borderRadius:26,overflow:'hidden',backgroundColor:'#0C1433',alignItems:'center',padding:24,gap:12},
  shade:{...StyleSheet.absoluteFill,backgroundColor:'#09143799'},white:{color:'white'},
  kicker:{fontFamily:'DMBold',fontSize:13,color:'white',letterSpacing:1},
  code:{fontFamily:'DMBold',fontSize:37,letterSpacing:3,fontVariant:['tabular-nums'],color:'white'},
  quote:{fontFamily:'Newsreader',fontSize:25,lineHeight:35,textAlign:'center',color:'white'},
  section:{gap:12,paddingVertical:4},row:{flexDirection:'row',alignItems:'center',gap:14},
  themeLabel:{fontFamily:'DMSans',fontSize:15,lineHeight:22,flexShrink:1,minWidth:78,color:ink},
  track:{flex:1,height:7,backgroundColor:'#DFE6FA',borderRadius:6},fill:{height:7,backgroundColor:blue,borderRadius:6},
  grid:{flexDirection:'row',justifyContent:'space-between',flexWrap:'wrap',rowGap:10},
  cell:{width:'48%',alignItems:'center',justifyContent:'center',backgroundColor:mist,borderRadius:16,
    minHeight:54,padding:10,borderWidth:2,borderColor:'transparent'},
  carousel:{gap:12},card:{backgroundColor:mist,width:216,padding:14,gap:8,borderRadius:18,borderWidth:2,borderColor:'transparent'},
  chosen:{borderColor:blue,backgroundColor:'#E9EEFF'}
});
