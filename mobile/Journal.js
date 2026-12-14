import React, {useMemo, useState} from 'react';
import {Alert, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View} from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import {moods} from '../modules/recommendations/index.mjs';
import {downloadJourney, recap, feelingNames, filterJourney} from '../modules/journey/index.mjs';

const colours = {ink:'#121A34', blue:'#3343CA', mist:'#F3F6FC', muted:'#51607C'};
const periods = {week:'7 days',month:'30 days',year:'This year'};
const name = moodId => moods.find(m => m.id === moodId)?.label || 'Check-in';

export function Journey({confirmation,filters,entries,day,pro,lockedCount,before,busy,load,open,check}) {
  const {width,fontScale}=useWindowDimensions();
  const stacked=width/fontScale<320;
  const [view,setView] = useState(filters.current);
  const [limit,setLimit] = useState(30);
  const {period,search,year} = view;
  const update = patch => {
    const next={...filters.current,...patch};
    filters.current=next;
    setView(next);setLimit(30);
  };
  const years = useMemo(()=>[...new Set(entries.map(e=>e.day.slice(0,4)))],[entries]);
  const results = useMemo(()=>pro?filterJourney(entries,search,year,name):entries,[entries,pro,search,year]);
  const summary = useMemo(() => recap(entries,period,day), [entries,period,day]);
  async function change(next) {
    const from = recap([],next,day).from;
    if (before && before > from && !await load(from)) return;
    update({period:next});
  }
  return <>
    <Text style={s.title} accessibilityRole="header">Your days.</Text>
    {!!confirmation&&<Text style={s.note} accessibilityLiveRegion="polite">{confirmation}</Text>}
    {!pro && <Text style={s.note}>Last 30 days · {recap([], 'month', day).from} – {day}{' '}{lockedCount > 0 ?
      ' · '+lockedCount+' older '+(lockedCount===1?'entry is':'entries are')+' retained. You can export your history in You.' : ''}</Text>}
    {pro && !!entries.length && <View style={s.summary}>
      <Text style={s.label} accessibilityRole="header">Your reflection recap</Text>
      <View style={s.segments} accessibilityRole="radiogroup" accessibilityLabel="Recap period">
        {Object.entries(periods).map(([id,title]) => <Pressable key={id} accessibilityRole="radio"
          disabled={busy} accessibilityState={{checked:id===period}} onPress={()=>change(id)} style={[s.period,id===period&&s.selected]}>
          <Text style={[s.label,id===period&&s.light]}>{title}</Text>
        </Pressable>)}
      </View>
      <Text style={s.note}>{summary.from} – {summary.to}</Text>
      <Text style={s.total} accessibilityLiveRegion="polite">{summary.count} {summary.count===1?'day':'days'} saved</Text>
      {summary.feelings.map(item => <View style={s.line} key={item.moodId}>
        <Text style={[s.label,s.grow]}>{name(item.moodId)}</Text>
        <Text style={s.label}>{item.count}</Text>
      </View>)}
      {!!summary.reference && <>
        <Text style={s.note}>Most recent reading · {summary.reference}</Text>
        <Text style={s.prompt}>{
          summary.feelings.length>1
            ? 'When you felt '+name(summary.feelings[0].moodId).toLowerCase()+' or '+name(summary.feelings[1].moodId).toLowerCase()+', what helped you turn to God?'
            : 'As you return to '+summary.reference+', what would you like to bring to God?'
        }</Text>
      </>}
    </View>}
    {!entries.length && <>
      <Text style={s.label}>Save a Promise to see it here.</Text>
      <Pressable accessibilityRole="button" onPress={check} style={s.button}><Text style={[s.label,s.light]}>Check in</Text></Pressable>
    </>}
    {pro && !!entries.length && <>
      <Text style={s.label} accessibilityRole="header">Saved Promises</Text>
      <TextInput value={search} onChangeText={text=>update({search:text})} maxLength={120}
        style={s.search} placeholder="Search your journey" placeholderTextColor={colours.muted}
        accessibilityLabel="Search reflections, feelings, prayers and passages" autoCorrect={false} spellCheck={false}
        autoCapitalize="none" returnKeyType="search"/>
      <View style={s.segments} accessibilityRole="radiogroup" accessibilityLabel="Filter by year">
        {['',...years].map(value=><Pressable key={value} accessibilityRole="radio"
          onPress={()=>update({year:value})} accessibilityState={{checked:year===value}}
          style={[s.period,year===value&&s.selected]}>
          <Text style={[s.label,year===value&&s.light]}>{value||'All years'}</Text>
        </Pressable>)}
      </View>
      <Text style={s.note} accessibilityLiveRegion="polite">{results.length||'No matching'} {results.length===1?'entry':'entries'}{before?' in loaded days':''}</Text>
      {!!before&&<Pressable accessibilityRole="button" disabled={busy} style={s.period}
        onPress={()=>load('0001-01-01')}>
        <Text style={[s.label,{color:colours.blue}]}>{busy?'Loading…':'Search all years'}</Text>
      </Pressable>}
      {(!!search||!!year)&&<Pressable accessibilityRole="button" style={s.period}
        onPress={()=>update({search:'',year:''})}><Text style={s.label}>Clear filters</Text></Pressable>}
    </>}
    {results.slice(0,limit).map(e=><Pressable key={e.day} style={[s.line,s.row]} onPress={()=>open(e.moodId,e)} accessibilityRole="button">
      <View style={s.grow}><Text style={s.label}>{feelingNames(e,name)}</Text>
        <Text style={s.note}>{e.ref}{e.reflection?' · Reflection':''}</Text>
        {stacked&&<Text style={s.note}>{e.day}</Text>}</View>
      {!stacked&&<Text style={s.note}>{e.day}</Text>}
      <Feather name="chevron-right" color={colours.blue} size={20}/>
    </Pressable>)}
    {pro && (results.length>limit || !!before) && <Pressable accessibilityRole="button"
      onPress={async()=>{if(results.length>limit||await load(''))setLimit(n=>n+30);}} style={s.button} disabled={busy}>
      <Text style={[s.label,s.light]}>{busy?'Loading…':'Earlier days'}</Text>
    </Pressable>}
  </>;
}

export async function exportJournal(api,current) {
  const {File,Paths}=require('expo-file-system');
  const {randomUUID}=require('expo-crypto');
  const Sharing=require('expo-sharing');
  let file;
  try {
    if (!await Sharing.isAvailableAsync()) throw Error('Files unavailable');
    const result = await downloadJourney(api,current);
    if (!current()) return;
    file = new File(Paths.cache,'Promises-'+randomUUID()+'.json');
    file.create({overwrite:false});
    await file.write(JSON.stringify(result,null,2));
    if (current()) await Sharing.shareAsync(file.uri,{mimeType:'application/json',UTI:'public.json',dialogTitle:'Save your Journey'});
  } catch {
    if(current()) Alert.alert('Couldn’t export your Journey.', 'Please try again.');
  } finally {
    if (file?.exists) file.delete();
  }
}

const s=StyleSheet.create({
  search:{fontFamily:'DMSans',fontSize:16,color:colours.ink,paddingHorizontal:16,minHeight:52,borderRadius:16,
    backgroundColor:colours.mist,borderWidth:1,borderColor:colours.muted},
  prompt:{color:colours.ink,fontFamily:'DMSans',fontSize:16,lineHeight:24},
  title:{fontFamily:'Newsreader',fontSize:32,lineHeight:39,color:colours.ink,marginVertical:12},
  summary:{backgroundColor:colours.mist,padding:16,borderRadius:22,gap:12},
  segments:{flexDirection:'row',flexWrap:'wrap',gap:8},period:{padding:10,minHeight:48,justifyContent:'center',borderRadius:24},
  total:{fontFamily:'Newsreader',fontSize:28,lineHeight:34,color:colours.ink},
  selected:{backgroundColor:colours.blue},label:{color:colours.ink,fontFamily:'DMBold',fontSize:16,lineHeight:23},
  light:{color:'#FFF'},note:{fontFamily:'DMSans',fontSize:14,lineHeight:21,color:colours.muted,fontVariant:['tabular-nums']},
  line:{flexDirection:'row',alignItems:'center',gap:12},row:{borderTopWidth:1,borderColor:'#E2E7F2',paddingVertical:14},
  grow:{flex:1},button:{backgroundColor:colours.blue,padding:14,minHeight:52,alignItems:'center',justifyContent:'center',borderRadius:28}
});
