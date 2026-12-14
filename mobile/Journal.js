import React, {useMemo, useState} from 'react';
import {Alert, Pressable, StyleSheet, Text, View} from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import {moods} from '../modules/recommendations/index.mjs';
import {downloadJourney, recap} from '../modules/journey/index.mjs';

const colours = {ink:'#121A34', blue:'#3343CA', mist:'#F3F6FC', muted:'#51607C'};
const periods = {week:'7 days',month:'30 days',year:'This year'};
const name = moodId => moods.find(m => m.id === moodId)?.label || 'Check-in';

export function Journey({entries,day,pro,lockedCount,before,busy,load,open,check}) {
  const [period,setPeriod] = useState('week');
  const summary = useMemo(() => recap(entries,period,day), [entries,period,day]);
  async function change(next) {
    const from = recap([],next,day).from;
    if (before && before > from && !await load(from)) return;
    setPeriod(next);
  }
  return <>
    <Text style={s.title} accessibilityRole="header">Your days.</Text>
    {!pro && <Text style={s.note}>Last 30 days{lockedCount > 0 ?
      ' · '+lockedCount+' older '+(lockedCount===1?'entry is':'entries are')+' retained. You can export your history in You.' : ''}</Text>}
    {pro && !!entries.length && <View style={s.summary}>
      <View style={s.segments} accessibilityRole="radiogroup" accessibilityLabel="Recap period">
        {Object.entries(periods).map(([id,title]) => <Pressable key={id} accessibilityRole="radio"
          disabled={busy} accessibilityState={{checked:id===period}} onPress={()=>change(id)} style={[s.period,id===period&&s.selected]}>
          <Text style={[s.label,id===period&&s.light]}>{title}</Text>
        </Pressable>)}
      </View>
      <Text style={s.total} accessibilityLiveRegion="polite">{summary.count} {summary.count===1?'day':'days'} saved</Text>
      {summary.feelings.map(item => <View style={s.line} key={item.moodId}>
        <Text style={[s.label,s.grow]}>{name(item.moodId)}</Text>
        <Text style={s.label}>{item.count}</Text>
      </View>)}
      {!!summary.reference && <Text style={s.note}>Most recent reading · {summary.reference}</Text>}
    </View>}
    {!entries.length && <>
      <Text style={s.label}>Save a Promise to see it here.</Text>
      <Pressable accessibilityRole="button" onPress={check} style={s.button}><Text style={[s.label,s.light]}>Check in</Text></Pressable>
    </>}
    {entries.map(e=><Pressable key={e.day} style={[s.line,s.row]} onPress={()=>open(e.moodId,e)} accessibilityRole="button">
      <View style={s.grow}><Text style={s.label}>{name(e.moodId)}</Text>
        <Text style={s.note}>{e.ref}</Text></View><Text style={s.note}>{e.day}</Text>
      <Feather name="chevron-right" color={colours.blue} size={20}/>
    </Pressable>)}
    {pro && !!before && <Pressable accessibilityRole="button" onPress={()=>load('')} style={s.button} disabled={busy}>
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
  title:{fontFamily:'Newsreader',fontSize:37,lineHeight:43,color:colours.ink,marginVertical:12},
  summary:{backgroundColor:colours.mist,padding:16,borderRadius:22,gap:12},
  segments:{flexDirection:'row',flexWrap:'wrap',gap:8},period:{padding:10,minHeight:44,justifyContent:'center',borderRadius:24},
  total:{fontFamily:'Newsreader',fontSize:28,lineHeight:34,color:colours.ink},
  selected:{backgroundColor:colours.blue},label:{color:colours.ink,fontFamily:'DMBold',fontSize:16},
  light:{color:'#FFF'},note:{fontFamily:'DMSans',fontSize:14,lineHeight:21,color:colours.muted},
  line:{flexDirection:'row',alignItems:'center',gap:12},row:{borderTopWidth:1,borderColor:'#E2E7F2',paddingVertical:14},
  grow:{flex:1},button:{backgroundColor:colours.blue,padding:14,minHeight:52,alignItems:'center',justifyContent:'center',borderRadius:28}
});
