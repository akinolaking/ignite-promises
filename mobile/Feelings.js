import {Artwork,artworkEnabled} from './artworkAssets';
import {sansFamily} from './typography';
import React, {useState} from 'react';
import {Pressable, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import Svg, {Path, SvgXml} from 'react-native-svg';
import Feather from './ScreenIcon';
import {faces} from './todayArt.mjs';
import {moods} from '../modules/recommendations/index.mjs';
import {indexDays, localDay, shiftDay, weekday} from './historyCalendar.mjs';

const blue='#4148E8', ink='#11162B', soft='#60677D', pale='#F1F3F9';
const labels=new Map(moods.map(m=>[m.id,m.label]));
const chipOrder=['overwhelmed','uncertain','angry','financial','lonely','hopeful'];
const chipRank=id=>chipOrder.includes(id)?chipOrder.indexOf(id):chipOrder.length;
const moreFeelings=moods.slice(6).sort((a,b)=>chipRank(a.id)-chipRank(b.id));
export const moodName = id => labels.get(id) || 'Check-in';

const secondary={
  lost:['compass','#6866A5'],
  overwhelmed:['layers','#8756A1'], uncertain:['help-circle','#496AA4'], financial:['credit-card','#96541F'],
  lonely:['user','#6866A5'], hopeful:['sunrise','#197466'], angry:['zap','#B45141'],
};
const dayColour={worried:'#AAA7EC',tired:'#F4A48B',grateful:'#F3C34F',peaceful:'#71CBB0',lost:'#C1B2D5',sad:'#93BFE6'};
export const moodColour = id => dayColour[id] || secondary[id]?.[1] || soft;

export function moodPhrase(ids) {
  const names=ids.map((id,i)=>i?moodName(id).toLowerCase():moodName(id));
  return names.length===1?names[0]:names.slice(0,-1).join(', ')+' and '+names.at(-1);
}

// Today, check-in and history share the same marks at different sizes.
// Secondary feelings retain their own distinct symbol, never a substitute mood.
function LegacyMoodFace({id,size=46,inverse=false}) {
  if(!Object.hasOwn(faces,id))return <View style={[s.symbol,{width:size,height:size,borderRadius:size/2}]}>
    <Feather name={secondary[id]?.[0]||'circle'} color={moodColour(id)} size={Math.round(size*.66)}/>
  </View>;
  const face=inverse?faces[id].replaceAll('#F0F1FF','#4148E8').replaceAll('#343DD2','#FFFFFF'):faces[id];
  return <SvgXml width={size} height={size} accessible={false}
    xml={'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-23 -23 46 46">'+face+'</svg>'}/>;
}

export function MoodFace({id,size=46,inverse=false}) {
  const legacy=<LegacyMoodFace id={id} size={size} inverse={inverse}/>;
  if(!artworkEnabled||!labels.has(id))return legacy;
  const border=inverse?'#DFE3FF':'#FFFFFF';
  return <View accessible={false} importantForAccessibility="no-hide-descendants" style={{width:size,height:size,borderRadius:size/2,overflow:'hidden',borderWidth:size>42?2:1,borderColor:border,backgroundColor:pale}}>
    <Artwork id={'mood-'+id} style={{width:'100%',height:'100%'}} resizeMode="cover" fallback={legacy}/>
  </View>;
}
export function MoodMark({id,size=22}) {
  return <MoodFace id={id} size={size}/>;
}

export function MoodPair({ids, size=100}) {
  const shown=ids.slice(0,4).reverse();
  return <View style={s.pair} accessible={false} importantForAccessibility="no-hide-descendants">
    {shown.map((id,i)=><View key={id} style={i?{marginLeft:-size*.44,marginTop:size*.2}:null}>
      <MoodMark id={id} size={size}/>
    </View>)}
  </View>;
}

export function WeekStrip({end,selected,index,pick,status}) {
  const {fontScale,width}=useWindowDimensions();
  const tight=width/fontScale<330;
  return <View style={s.week}>
    {Array.from({length:7},(_,i)=>{
      const day=shiftDay(end,i-6);
      const entry=index.get(day), current=day===selected;
      const availability=status?.(day)||'available';
      const label=weekday(day)+' '+day+(entry?', '+moodName(entry.moodId):availability==='locked'?', outside your plan':
        availability==='unloaded'?', not loaded':', no check-in');
      const body=<>
        <Text style={s.weekLetter}>{weekday(day).slice(0,1)}</Text>
        <Text style={[s.weekNumber,current&&s.blue,tight&&s.tight]}>{Number(day.slice(8))}</Text>
        {entry?<MoodMark id={entry.moodId} size={22}/>:availability==='locked'?
          <Feather name="lock" color={soft} size={13}/>:availability==='unloaded'?
          <Feather name="more-horizontal" color={soft} size={17}/>:<View style={s.dot}/>}
      </>;
      const style=[s.day,current&&s.selected];
      return pick?<Pressable key={day} accessibilityRole="button" accessibilityLabel={label}
        accessibilityState={{selected:current,disabled:availability!=='available'}} disabled={availability!=='available'}
        onPress={()=>pick(day)} style={style}>{body}</Pressable>:
        <View key={day} accessible accessibilityLabel={label} style={style}>{body}</View>;
    })}
  </View>;
}

const arcs=[
  ['grateful','#F9C452','M161 24A121 121 0 0 1 239 69'],
  ['tired','#F3A587','M256 98A121 121 0 0 1 256 190'],
  ['lost','#C3A7DC','M239 219A121 121 0 0 1 161 264'],
  ['worried','#918FDC','M127 264A121 121 0 0 1 49 219'],
  ['sad','#8DBCE7','M32 190A121 121 0 0 1 32 98'],
  ['peaceful','#74CDB0','M49 69A121 121 0 0 1 127 24']
];

function FeelingRing({start,busy}) {
  const {width,fontScale}=useWindowDimensions();
  const size=Math.max(180,Math.min(width-40,288));
  const outside=size/fontScale<218;
  return <Pressable disabled={busy} accessibilityRole="button" accessibilityLabel="Choose feelings" onPress={start}>
    <View
      style={{alignSelf:'center',width:size,height:size,justifyContent:'center',alignItems:'center'}}>
      <Svg width={size} height={size} viewBox="0 0 288 288" style={StyleSheet.absoluteFill} pointerEvents="none">
        {arcs.map(([id,colour,d])=><Path key={id} d={d} fill="none" stroke={colour} strokeWidth={26} strokeLinecap="round"/>)}
      </Svg>
      <View style={[s.centre,{width:size*.54,maxHeight:size*.54}]}>
        <View style={s.plus}><Feather name="plus" color={blue} size={28}/></View>
        {!outside&&<Text style={s.centreText}>Choose feelings</Text>}
      </View>
    </View>
    {outside&&<Text style={[s.label,s.centered]}>Choose feelings</Text>}
  </Pressable>;
}

export function Feelings({choices,choose,go,show,busy,entries=[],day=localDay(),onSupport,choosePrimary,ownFeeling}) {
  const {width,fontScale}=useWindowDimensions();
  const [stage,setStage]=useState(choices.length?'review':'start');
  const time=new Date().toLocaleTimeString('en-GB',{hour:'numeric',minute:'2-digit',hour12:true});
  const compact=width/fontScale<328;
  const ready=!!choices.length&&!busy;
  const refined=process.env.EXPO_PUBLIC_PROMISES_EXPERIENCE_V3==='true';
  if(stage==='review'&&choices.length) {
    return <View style={s.review}>
      <MoodPair ids={choices} size={Math.min(167,(width-60)/(1+(choices.length-1)*.56))}/>
      <Text style={[s.heading,s.centered]} accessibilityRole="header">{refined&&ownFeeling?.trim()?ownFeeling.trim():moodPhrase(choices)}</Text>
      <Text style={s.note}>Today at {time}</Text>
      {refined?<><Text style={[s.label,s.centered]}>A Scripture and prayer for this moment.</Text>{choices.length>1&&<><Text style={s.note}>Which feeling is most present?</Text><View style={s.pills}>{choices.map(id=><Pressable key={id} accessibilityRole="radio" accessibilityLabel={moodName(id)+' is most present'} accessibilityState={{checked:id===choices[0]}} disabled={busy} onPress={()=>choosePrimary?.(id)} style={[s.pill,id===choices[0]&&s.chosen]}><Text style={s.pillText}>{moodName(id)}</Text>{id===choices[0]&&<Feather name="check" size={16} color={blue}/>}</Pressable>)}</View></>}</>:<Text style={[s.label,s.centered,s.lead]}>{moodName(choices[0])} will guide your reading.</Text>}
      {choices.length>1&&<Text style={[s.note,s.centered]}>You can keep {choices.length===2?'both':'these'} feelings in Journey.</Text>}
      <Pressable accessibilityRole="button" accessibilityLabel="Change feelings"
        onPress={()=>setStage('pick')} style={s.secondary} disabled={busy}>
        <Text style={s.link}>Change feelings</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Open my Promise"
        onPress={()=>show(choices[0])} style={s.primary} disabled={busy}>
        <Text style={s.primaryText}>Open my Promise</Text>
      </Pressable>
    </View>;
  }
  if(stage==='pick') return <>
    <Text accessibilityRole="header" style={s.heading}>What feels closest?</Text>
    <Text style={s.note}>{refined?'Choose up to four feelings.':'Choose up to four. Your last choice leads.'}</Text>
    <View style={s.grid}>
      {moods.slice(0,6).map(m=>{
        const checked=choices.includes(m.id);
        return <Pressable key={m.id} accessibilityRole="checkbox" accessibilityLabel={m.label}
          accessibilityHint={m.hint} accessibilityState={{checked}} disabled={busy} onPress={()=>choose(m.id)}
          style={[s.tile,{width:width/fontScale<240?'100%':compact?'48%':'31%'},checked&&s.chosen]}>
          <MoodMark id={m.id} size={65}/>
          {checked&&<View style={s.tick}><Feather name="check" size={15} color="white"/></View>}
          <Text style={[s.label,s.centered]}>{m.label}</Text>
        </Pressable>;
      })}
    </View>
    <Text style={s.note}>More feelings</Text>
    <View style={s.pills}>
      {moreFeelings.map(m=>{
        const checked=choices.includes(m.id);
        return <Pressable key={m.id} accessibilityRole="checkbox" accessibilityLabel={m.label}
          accessibilityHint={m.hint} accessibilityState={{checked}} disabled={busy} onPress={()=>choose(m.id)}
          style={[s.pill,checked&&s.chosen]}>
          {artworkEnabled&&<MoodMark id={m.id} size={30}/>}
          {checked&&<Feather name="check" size={16} color={blue}/>}
          <Text style={s.pillText}>{m.label}</Text>
        </Pressable>;
      })}
    </View>
    <View style={s.editLine}>
      <Pressable accessibilityRole="button" accessibilityLabel="Use my own words" disabled={busy} onPress={()=>go('type')} style={s.option}>
        <Feather name="edit-3" size={21} color={blue}/><Text style={s.link}>Use my own words</Text>
      </Pressable>
      <Text style={s.note} accessibilityLiveRegion="polite">{choices.length} of 4</Text>
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel="Review my feelings" disabled={!ready} accessibilityState={{disabled:!ready}}
      onPress={()=>setStage('review')} style={[s.primary,!ready&&s.disabled]}>
      <Text style={[s.primaryText,!ready&&s.muted]}>Review my feelings</Text>
    </Pressable>
  </>;
  return <>
    <WeekStrip end={day} index={indexDays(entries)}/>
    <Text accessibilityRole="header" style={[s.heading,s.centered,s.question]}>How are you feeling today?</Text>
    <FeelingRing start={()=>setStage('pick')} busy={busy}/>
    <Text style={[s.note,s.centered,s.own]}>Or use your own words</Text>
    <View style={[s.inputs,compact&&s.column]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Type it out" disabled={busy} style={s.option} onPress={()=>go('type')}>
        <Feather name="edit-3" size={21} color={blue}/><Text style={s.link}>Type it out</Text>
      </Pressable>
      <View style={compact?s.dividerHorizontal:s.divider}/>
      <Pressable accessibilityRole="button" accessibilityLabel="Use voice" disabled={busy} style={s.option} onPress={()=>go('voice')}>
        <Feather name="mic" size={21} color={blue}/><Text style={s.link}>Use voice</Text>
      </Pressable>
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel="I’d like some support" disabled={busy}
      onPress={onSupport||(()=>go('support'))} style={s.option}>
      <Text style={s.link}>I’d like some support</Text>
    </Pressable>
  </>;
}

const regular={fontFamily:sansFamily,color:ink,fontSize:16,lineHeight:23};
const s=StyleSheet.create({
  label:regular, centered:{textAlign:'center'}, heading:{...regular,fontSize:21,lineHeight:29},
  note:{...regular,color:soft,fontSize:15,lineHeight:22},blue:{color:blue},muted:{color:soft},
  week:{flexDirection:'row',justifyContent:'space-between',marginVertical:6},
  day:{width:'13.5%',minHeight:84,paddingVertical:5,gap:4,alignItems:'center',borderRadius:23},
  selected:{backgroundColor:'#EDF0FF'}, weekLetter:{...regular,fontSize:12,lineHeight:17,color:soft},
  weekNumber:{...regular,fontSize:15,lineHeight:21}, tight:{fontSize:13},dot:{width:10,height:10,borderRadius:5,borderWidth:1.5,borderColor:'#A4AFC8',marginTop:6},
  question:{marginTop:16,marginBottom:16},centre:{alignItems:'center',justifyContent:'center',gap:12},
  centreText:{...regular,textAlign:'center'},plus:{width:50,height:50,borderRadius:25,backgroundColor:pale,alignItems:'center',justifyContent:'center'},
  inputs:{backgroundColor:pale,borderRadius:30,flexDirection:'row',alignItems:'center',minHeight:60,padding:5},
  option:{flexGrow:1,minHeight:48,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:10,flexShrink:1},
  divider:{width:1,height:30,backgroundColor:'#D0D8EC'}, dividerHorizontal:{height:1,width:'90%',backgroundColor:'#D0D8EC'},
  link:{...regular,color:blue,fontSize:15,flexShrink:1,textAlign:'center'},own:{marginTop:22,marginBottom:8},column:{flexDirection:'column'},
  grid:{flexDirection:'row',justifyContent:'space-between',flexWrap:'wrap',rowGap:12,marginVertical:10},
  tile:{gap:7,paddingVertical:10,paddingHorizontal:4,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:'transparent',borderRadius:21},
  tick:{backgroundColor:blue,alignItems:'center',justifyContent:'center',position:'absolute',top:4,right:9,width:25,height:25,borderRadius:13,borderWidth:2,borderColor:'white'},
  symbol:{alignItems:'center',justifyContent:'center',backgroundColor:pale},
  pills:{flexDirection:'row',flexWrap:'wrap',gap:8},pill:{minHeight:44,backgroundColor:pale,borderWidth:1,borderColor:'transparent',borderRadius:22,
    flexDirection:'row',alignItems:'center',justifyContent:'center',gap:5,paddingVertical:7,paddingHorizontal:14,maxWidth:'100%'},
  pillText:{...regular,fontSize:14,flexShrink:1},chosen:{backgroundColor:'#F1F2FE',borderColor:'#C4C9F6'},
  editLine:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:16,marginVertical:8},
  review:{alignItems:'center',paddingTop:42,gap:15,flexGrow:1},pair:{flexDirection:'row',alignItems:'flex-start',alignSelf:'center',marginBottom:16},
  lead:{marginTop:44},primary:{backgroundColor:blue,borderRadius:27,paddingVertical:14,paddingHorizontal:16,
    width:'100%',minHeight:54,alignItems:'center',justifyContent:'center',marginTop:'auto'},
  disabled:{backgroundColor:'#E7EBF5'},primaryText:{...regular,fontSize:15,color:'white',textAlign:'center'},
  secondary:{alignItems:'center',justifyContent:'center',minHeight:54,paddingVertical:10,paddingHorizontal:34,borderRadius:27,backgroundColor:pale,marginVertical:20},
});
