import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Keyboard,KeyboardAvoidingView,Modal,Platform,Pressable,ScrollView,StyleSheet,Text,TextInput,useWindowDimensions,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {useDeviceVisible} from './DeviceGate';
import {moods} from '../modules/recommendations/catalogue.mjs';
import {Action,blue,grey,ink,mist,styles} from './LiveControls';

export const gatheringsV2=process.env.EXPO_PUBLIC_PROMISES_GATHERINGS_V2==='true';
const registry=gatheringsV2?require('../modules/scripture/gathering.mjs'):null;

export function GatheringPassagePicker({selected,onSelect,disabled,userId,preferred}){
  const {height,width,fontScale}=useWindowDimensions();
  const visible=useDeviceVisible();
  const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[submitted,setSubmitted]=useState('');
  const legacy=registry&&moods.find(item=>item.id===selected);
  const preview=registry?.gatheringPassage(selected)||(legacy?{id:legacy.id,ref:legacy.ref,verse:legacy.verse,edition:'WEB',version:'World English Bible'}:null);
  const [edition,setEdition]=useState(preview?.edition||registry?.gatheringEditions.find(item=>item.id===preferred)?.id||'BSB');
  const changed=useRef(false);
  useEffect(()=>{
    if(!gatheringsV2||process.env.EXPO_PUBLIC_PROMISES_SCRIPTURE_V2!=='true'||!userId||preview)return;
    let cancelled=false;
    const secure=require('expo-secure-store');
    const {makeScriptureStore}=require('./scriptureState.mjs');
    void makeScriptureStore(userId,{get:secure.getItemAsync,set:secure.setItemAsync,remove:secure.deleteItemAsync}).load().then(state=>{
      if(!cancelled&&!changed.current&&registry.gatheringEditions.some(item=>item.id===state.edition))setEdition(state.edition);
    }).catch(()=>{});
    return ()=>{cancelled=true;};
  },[userId]);
  useEffect(()=>{if((disabled||!visible)&&open){Keyboard?.dismiss?.();setOpen(false);setSubmitted('');setQuery('');}},[disabled,visible,open]);
  const hits=useMemo(()=>open?registry?.gatheringPassageSearch(submitted,edition)??[]:[],[open,submitted,edition]);
  if(!gatheringsV2)return null;

  function show(){
    if(disabled||!visible)return;
    if(preview)setEdition(preview.edition);
    setQuery('');setSubmitted('');setOpen(true);
  }
  function close(){Keyboard?.dismiss?.();setOpen(false);setSubmitted('');}
  function search(){
    if(disabled||!visible||query.trim().length<2)return;
    setSubmitted(query.trim());Keyboard?.dismiss?.();
  }
  function choose(hit){
    if(disabled||!visible||!registry.gatheringPassage(hit.id))return;
    onSelect(hit.id);close();
  }

  return <View style={styles.section}>
    {preview&&<View style={sheet.selected}>
      <Text accessibilityRole="header" style={styles.bold}>{preview.ref}</Text>
      <Text style={styles.note}>{preview.version} · {preview.edition}</Text>
      <Text style={styles.note} numberOfLines={2}>{preview.verse}</Text>
    </View>}
    <View style={sheet.actions}>
      <View style={sheet.grow}><Action label={preview?'Change passage':'Find a Bible passage'} accessibilityLabel="Find a Bible passage" subtle disabled={disabled} onPress={show}/></View>
      {preview&&<Pressable accessibilityRole="button" accessibilityLabel="Clear selected passage" accessibilityState={{disabled:!!disabled}}
        disabled={disabled} onPress={()=>onSelect(null)} style={sheet.clear}><Text style={[styles.bold,{color:blue}]}>Clear</Text></Pressable>}
    </View>
    {open&&visible&&<Modal visible transparent animationType="slide" presentationStyle="overFullScreen" onRequestClose={close}>
      <KeyboardAvoidingView style={sheet.overlay} behavior={Platform.OS==='ios'?'padding':'height'}>
        <SafeAreaView accessibilityViewIsModal={true} style={[sheet.panel,{height:Math.min(680,Math.floor(height*.86))}]} edges={['bottom']}>
          <View style={sheet.handle}/>
          <View style={sheet.head}>
            <Text accessibilityRole="header" style={[styles.title,sheet.grow]}>Choose Scripture</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close Scripture search" onPress={close} style={sheet.close}>
              <Text style={[styles.bold,{color:blue}]}>Close</Text>
            </Pressable>
          </View>
          <ScrollView accessibilityLabel="Scripture search and results" keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
            style={sheet.scroll} contentContainerStyle={sheet.content}>
            <View style={sheet.editions} accessibilityRole="radiogroup" accessibilityLabel="Bible translation">
              {registry.gatheringEditions.map(item=><Pressable key={item.id} accessibilityRole="radio" accessibilityLabel={item.id+' · '+item.kind}
                accessibilityState={{checked:edition===item.id,disabled:!!disabled}} disabled={disabled} onPress={()=>{changed.current=true;setEdition(item.id);}}
                style={[sheet.edition,{flexBasis:(width-48)/(fontScale||1)<300?'100%':'48%'},edition===item.id&&sheet.chosen]}>
                <Text style={[styles.bold,{color:edition===item.id?blue:ink}]}>{item.id}</Text><Text style={styles.note}>{item.kind}</Text>
              </Pressable>)}
            </View>
            <TextInput value={query} onChangeText={value=>{setQuery(value);setSubmitted('');}} editable={!disabled}
              maxLength={120} accessibilityLabel="Search Bible passage or reference" placeholder="Search a word or John 3:16"
              placeholderTextColor={grey} autoCorrect={false} returnKeyType="search" onSubmitEditing={search} style={styles.input}/>
            <Action label="Search Scripture" disabled={disabled||query.trim().length<2} onPress={search}/>
            {submitted&&<Text style={styles.note} accessibilityLiveRegion="polite">{hits.length?hits.length+(hits.length===30?' matches · refine search':hits.length===1?' match':' matches'):'No matches found.'}</Text>}
            {hits.map(hit=><Pressable key={hit.id} accessibilityRole="button" accessibilityLabel={'Choose '+hit.ref}
              accessibilityState={{selected:selected===hit.id,disabled:!!disabled}} disabled={disabled} onPress={()=>choose(hit)}
              style={[sheet.result,selected===hit.id&&sheet.chosen]}>
              <Text style={[styles.bold,{color:blue}]}>{hit.ref} · {hit.edition}</Text>
              <Text numberOfLines={2} style={styles.note}>{hit.verse}</Text>
            </Pressable>)}
            {!submitted&&preview&&<View style={sheet.selected}>
              <Text accessibilityRole="header" style={styles.bold}>Selected · {preview.ref}</Text>
              <Text style={styles.note}>{preview.version} · {preview.edition}</Text>
              <Text selectable style={styles.note}>{preview.verse}</Text>
            </View>}
            {!submitted&&!preview&&<Text style={styles.note}>Search a reference, verse range or word.</Text>}
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>}
  </View>;
}
const sheet=StyleSheet.create({
  grow:{flex:1},actions:{flexDirection:'row',alignItems:'center',gap:12},
  clear:{minHeight:48,minWidth:58,justifyContent:'center',alignItems:'center'},
  selected:{backgroundColor:mist,padding:14,borderRadius:16,gap:5},
  overlay:{flex:1,backgroundColor:'rgba(17,22,43,0.46)',justifyContent:'flex-end'},
  panel:{backgroundColor:'white',borderTopLeftRadius:26,borderTopRightRadius:26,width:'100%',maxWidth:640,maxHeight:'100%',flexShrink:1,alignSelf:'center',overflow:'hidden'},
  handle:{height:4,width:38,alignSelf:'center',borderRadius:2,backgroundColor:'#D1D6E4',marginTop:10},
  head:{flexDirection:'row',alignItems:'center',gap:10,paddingHorizontal:20,paddingTop:2,borderBottomWidth:1,borderColor:'#E2E5EF'},
  close:{minWidth:58,minHeight:48,alignItems:'center',justifyContent:'center'},
  scroll:{flex:1},content:{padding:20,paddingBottom:24,gap:12},
  editions:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',gap:8},
  edition:{minHeight:58,padding:10,borderRadius:14,borderWidth:1,borderColor:'#D9DFEC',justifyContent:'center',backgroundColor:'#F7F8FC'},
  chosen:{backgroundColor:'#E8EBFF',borderColor:blue},
  result:{borderWidth:1,borderColor:'#D9DFEC',borderRadius:14,padding:12,gap:4,minHeight:56}
});
