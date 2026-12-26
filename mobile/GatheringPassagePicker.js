import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Text,TextInput,View} from 'react-native';
import {Action,grey,styles} from './LiveControls';


export const gatheringsV2=process.env.EXPO_PUBLIC_PROMISES_GATHERINGS_V2==='true';
const registry=gatheringsV2?require('../modules/scripture/gathering.mjs'):null;

export function GatheringPassagePicker({selected,onSelect,disabled,userId,preferred}){
  const [query,setQuery]=useState('');
  const [submitted,setSubmitted]=useState('');
  const [edition,setEdition]=useState(registry?.gatheringPassage(selected)?.edition||registry?.gatheringEditions.find(item=>item.id===preferred)?.id||'BSB');
  const changed=useRef(false);
  useEffect(()=>{
    if(!gatheringsV2||process.env.EXPO_PUBLIC_PROMISES_SCRIPTURE_V2!=='true'||!userId||registry?.gatheringPassage(selected))return;
    let cancelled=false;
    const secure=require('expo-secure-store');
    const {makeScriptureStore}=require('./scriptureState.mjs');
    void makeScriptureStore(userId,{get:secure.getItemAsync,set:secure.setItemAsync,remove:secure.deleteItemAsync}).load().then(state=>{
      if(!cancelled&&!changed.current&&registry.gatheringEditions.some(item=>item.id===state.edition))setEdition(state.edition);
    }).catch(()=>{});
    return ()=>{cancelled=true;};
  },[userId]);
  const hits=useMemo(()=>registry?.gatheringPassageSearch(submitted,edition)??[],[submitted,edition]);
  const preview=registry?.gatheringPassage(selected);
  if(!gatheringsV2)return null;
  return <View style={styles.section}>
    <Text style={styles.bold}>Find a Bible passage</Text>
    <Text style={styles.note}>Select an offline edition with redistributable text. Search a word or enter a reference, e.g. John 3:16–18.</Text>
    <View style={styles.grid}>{registry.gatheringEditions.map(item=><Action key={item.id} label={item.id+' · '+item.kind} subtle={edition!==item.id} disabled={disabled} onPress={()=>{changed.current=true;setEdition(item.id);}}/>)}</View>
    <TextInput value={query} onChangeText={setQuery} editable={!disabled} maxLength={120} accessibilityLabel="Search Bible passage or reference"
      placeholder="John 3:16" placeholderTextColor={grey} onSubmitEditing={()=>setSubmitted(query)} style={styles.input}/>
    <Action label="Search Scripture" subtle disabled={disabled||query.trim().length<2} onPress={()=>setSubmitted(query)}/>
    {submitted&&!hits.length&&<Text style={styles.note}>No passages found. Try a book, chapter, verse or a shorter word.</Text>}
    {hits.map(hit=><Action key={hit.id} label={'Choose '+hit.ref} subtle disabled={disabled} onPress={()=>onSelect(hit.id)}/>)}
    {preview&&<View style={styles.section}>
      <Text style={styles.bold}>Selected · {preview.ref} · {preview.version}</Text>
      <Text selectable style={styles.note}>{preview.verse}</Text>
      <Text style={styles.note}>{preview.attribution}</Text>
      <Action subtle label="Clear selected passage" disabled={disabled} onPress={()=>onSelect(null)}/>
    </View>}
  </View>;
}
