import {sansFamily} from './typography';
import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {Glyph} from './Glyph';
import {SvgXml} from 'react-native-svg';
import {Artwork} from './artworkAssets';
import {gatheringCoverId,playerArt} from './playerArt.mjs';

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

export const liveRoomV3=process.env.EXPO_PUBLIC_PROMISES_LIVE_ROOM_V3==='true';
export const refinementV4=process.env.EXPO_PUBLIC_PROMISES_REFINEMENT_V4==='true';
export function RoomSheet({shown,title,close,children}){
  if(!shown)return null;
  return <Modal visible transparent animationType="slide" onRequestClose={close}>
    <View style={roomLayout.overlay}>
      <SafeAreaView style={roomLayout.sheet} accessibilityViewIsModal>
        <View style={roomLayout.sheetHeader}>
          <Text accessibilityRole="header" style={[styles.title,{flex:1,marginVertical:0}]}>{title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={'Close '+title.toLowerCase()} onPress={close} style={roomLayout.icon}><Glyph name="X" size={22}/></Pressable>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:12,paddingBottom:20}}>{children}</ScrollView>
      </SafeAreaView>
    </View>
  </Modal>;
}
// Covers are decorative, never indicators of attendance or live audio.
export function RoomCover({room,wide=false,size=62,style,testID='gathering-cover'}){
  const frame=wide?{width:'100%',aspectRatio:2,borderRadius:18}:{width:size,height:size,borderRadius:12,flexShrink:0};
  return <View accessible={false} importantForAccessibility="no-hide-descendants" style={[frame,{overflow:'hidden',backgroundColor:'#0C1433'},style]}>
    <Artwork id={gatheringCoverId(room)} testID={testID} resizeMode="cover" style={{width:'100%',height:'100%'}}
      fallback={<SvgXml xml={playerArt.original} width="100%" height="100%"/>}/>
  </View>;
}
export function RoomTile({title,detail,icon='UserRound',selected=false,disabled=false,onPress}){
  return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{disabled,selected}} disabled={disabled} onPress={onPress}
    style={[roomLayout.tile,selected&&roomLayout.tileActive,disabled&&{opacity:.5}]}>
    <View style={roomLayout.icon}><Glyph name={icon} color={blue} size={22}/></View>
    <View style={{flex:1,minWidth:0}}><Text style={styles.bold}>{title}</Text>{!!detail&&<Text style={styles.note}>{detail}</Text>}</View>
    <Glyph name="ChevronRight" color={blue} size={19}/>
  </Pressable>;
}
export function RoomPerson({name,status,active=false,mic=false}){
  return <View style={roomLayout.person} accessible accessibilityLabel={name+' · '+status}>
    <View style={[roomLayout.avatar,active&&roomLayout.avatarActive]}>
      <Glyph name={mic?(active?'Mic':'MicOff'):'UserRound'} color={active?'#16695A':blue} size={30}/>
    </View>
    <Text style={[styles.bold,roomLayout.personText]} numberOfLines={1}>{name}</Text>
    <Text style={[styles.note,roomLayout.personText]}>{status}</Text>
  </View>;
}
export const roomLayout=StyleSheet.create({
  overlay:{flex:1,justifyContent:'flex-end',backgroundColor:'#0C143366'},
  sheet:{maxHeight:'88%',borderTopLeftRadius:28,borderTopRightRadius:28,backgroundColor:'white',paddingHorizontal:20,paddingTop:18,flexShrink:1},
  sheetHeader:{flexDirection:'row',gap:10,alignItems:'center',marginBottom:14},
  icon:{height:46,width:46,borderRadius:23,backgroundColor:mist,alignItems:'center',justifyContent:'center',flexShrink:0},
  tile:{minHeight:refinementV4?58:66,flexDirection:'row',gap:12,alignItems:'center',borderRadius:18,padding:10,backgroundColor:'#F7F8FC'},
  tileActive:{backgroundColor:'#E8F1FF'},
  stage:{backgroundColor:'#F3F5FB',borderRadius:24,padding:18,gap:14},
  people:{flexDirection:'row',flexWrap:'wrap',justifyContent:'center',gap:12},
  person:{width:88,alignItems:'center',gap:5},
  personText:{textAlign:'center',fontSize:13,lineHeight:18,maxWidth:'100%'},
  avatar:{width:64,height:64,borderRadius:32,backgroundColor:'#E3E8F8',justifyContent:'center',alignItems:'center',borderWidth:2,borderColor:'transparent'},
  avatarActive:{backgroundColor:'#E1F4EF',borderColor:'#297C6A'},
  audience:{flexDirection:'row',flexWrap:'wrap',gap:10},
  audienceChoice:{flexGrow:1,flexBasis:130,borderRadius:16,backgroundColor:mist,borderWidth:2,borderColor:'transparent',padding:14,minHeight:70,gap:3},
  audienceSelected:{borderColor:blue,backgroundColor:'#E8EBFF'},
  heading:{fontFamily:sansFamily,fontSize:25,lineHeight:33,color:ink,fontWeight:'600'},
  label:{fontFamily:sansFamily,fontSize:14,lineHeight:21,color:'#16695A',fontWeight:'600'},
  danger:{borderRadius:25,minHeight:50,backgroundColor:'#FFF0EE',alignItems:'center',justifyContent:'center',padding:12},
  dangerText:{fontFamily:sansFamily,fontSize:16,lineHeight:23,color:'#A33249',fontWeight:'600'}
});
