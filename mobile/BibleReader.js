import React,{useEffect,useRef,useState} from 'react';
import {Modal,Pressable,ScrollView,StyleSheet,Text,TextInput,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import {libraryKey,withBookmark} from './bookmark.mjs';
import {Header} from './ScriptureInvitation';
import {sansFamily} from './typography';
import {bible,books,valid,step,search,label} from './webu/index.mjs';

const daily=[books.indexOf('Psalms'),55,3];
const match=(a,b)=>a.every((v,i)=>v===b[i]);
export function BibleReader(props){
  // Keep the original reader and its existing storage/API behavior when disabled.
  // Literal require is lazy so the new offline packs do not affect startup.
  if(process.env.EXPO_PUBLIC_PROMISES_SCRIPTURE_V2==='true'){
    const {BibleReaderV2}=require('./BibleReaderV2');
    return <BibleReaderV2 {...props}/>;
  }
  return <LegacyBibleReader {...props}/>;
}
function LegacyBibleReader({initial,close,userId,display,bookmark,bookmarked}){
  const key=libraryKey(userId),scroll=useRef(null);
  const [large,size]=useState(!!display?.large),[page,set]=useState(initial);
  const [pos,move]=useState([0,0,1]),[query,input]=useState(''),[hits,results]=useState(null);
  const [b,c,v]=pos,chapter=bible[books[b]][c];
  const [data,load]=useState(null),[notice,warn]=useState('');
  const origin=useRef(initial);
  useEffect(()=>{
    let active=true;
    (async()=>{
      let state={};
      try{if(key)state=JSON.parse(await withBookmark(key,k=>SecureStore.getItemAsync(k))||'{}')||{};}
      catch{if(active)warn('Your saved readings could not be opened.');}
      const list=value=>Array.isArray(value)?value.filter(valid):[];
      if(active)load({saved:list(state.saved),recent:list(state.recent)});
    })();
    return ()=>{active=false;};
  },[key]);
  function save(next){
    load(next);
    if(key&&(!notice||notice.startsWith('Remove')))withBookmark(key,k=>SecureStore.setItemAsync(k,JSON.stringify(next),
      {keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY})).catch(()=>warn('Changes will last until you close this reader.'));
  }
  const saved=bookmarked?[daily,...(data?.saved||[])]:data?.saved||[];
  function read([i,j,n=bible[books[i]][j][0][0]]){
    if(page!=='read')origin.current=page;
    const ref=[i,j,n];move(ref);set('read');
    save({...data,recent:[ref,...data.recent.filter(([x,y])=>x!==i||y!==j)].slice(0,15)});
  }
  function toggle(ref){
    if(match(ref,daily))return bookmark();
    const found=data.saved.some(row=>match(row,ref));
    if(!found&&data.saved.length>=100){warn('Remove a saved verse before adding another.');return;}
    if(found&&data.saved.length===100)warn('');
    save({...data,saved:found?data.saved.filter(row=>!match(row,ref)):[ref,...data.saved]});
  }
  const back=()=>page==='read'?set(origin.current):page==='chapters'?set('books'):close();
  const button=(title,action,selected=false,id=title)=><Pressable key={id} accessibilityRole="button"
    accessibilityLabel={title} accessibilityState={{selected}} onPress={action} style={[s.btn,selected&&s.chosen]}>
    <Text style={[s.link,selected&&s.white]}>{title}</Text></Pressable>;
  const list=rows=>rows.map(ref=><Pressable key={label(ref)} accessibilityRole="button" accessibilityLabel={label(ref)}
    onPress={()=>read(ref)} style={s.item}><Text style={s.link}>{label(ref)}</Text>
    <Text numberOfLines={2} style={s.body}>{bible[books[ref[0]]][ref[1]].find(([num])=>num===ref[2])[1]}</Text></Pressable>);
  const run=()=>results(search(query));
  return <Modal visible onRequestClose={back} presentationStyle="fullScreen">
    <SafeAreaView style={s.safe}>
      <Header title={page==='read'?label([b,c]):'Bible'} large={large} changeSize={()=>size(!large)} onBack={back}/>
      <ScrollView keyboardShouldPersistTaps="handled" key={page==='read'?label(pos):page} ref={scroll} contentContainerStyle={s.content}>
        <Text style={s.note}>World English Bible Updated</Text>
        {!!notice&&<Text accessibilityRole="alert" style={s.note}>{notice}</Text>}
        {data&&<>
          <View style={s.wrap}>{[['books','Books'],['search','Search'],['saved','Saved'],['recent','History']].map(([id,name])=>button(name,()=>set(id),page===id))}</View>
          {page==='books'&&<>
            {data.recent[0]&&button('Continue at '+label(data.recent[0]),()=>read(data.recent[0]))}
            {books.map((name,i)=><View key={name}>
              {(i===0||name==='Matthew')&&<Text style={s.heading}>{i===0?'Old Testament':'New Testament'}</Text>}
              <Pressable accessibilityRole="button" accessibilityLabel={name} onPress={()=>{move([i,0,1]);set('chapters');}} style={s.item}><Text style={s.body}>{name}</Text></Pressable>
            </View>)}
          </>}
          {page==='chapters'&&<><Text style={s.heading}>{books[b]}</Text>
            <View style={s.wrap}>{bible[books[b]].map((_,j)=>button(String(j+1),()=>read([b,j])))}</View></>}
          {page==='search'&&<>
            <TextInput style={s.input} accessibilityLabel="Search Scripture" placeholder="Word, phrase or John 3:16" value={query}
              autoCorrect={false} maxLength={140} onChangeText={x=>{input(x);results(null);}} returnKeyType="search" onSubmitEditing={run}/>
            {button('Find verses',run,true)}
            {hits&&<Text style={s.note}>{query.trim().length<2?'Enter at least two characters.':!hits.length?'No verses found.':hits.length===60?'First 60 matches':hits.length+' found'}</Text>}
            {hits&&list(hits)}
          </>}
          {page==='saved'&&(saved.length?list(saved):<Text style={s.note}>Tap the star beside a verse to keep it here.</Text>)}
          {page==='recent'&&(data.recent.length?<>{list(data.recent)}{button('Clear reading history',()=>save({...data,recent:[]}))}</>:<Text style={s.note}>Chapters you read will appear here.</Text>)}
          {page==='read'&&<>
            {chapter.map(([n,text])=>{
              const ref=[b,c,n],marked=saved.some(row=>match(row,ref));
              return <View key={n} onLayout={n===v&&n!==chapter[0][0]?e=>scroll.current?.scrollTo?.({y:e.nativeEvent.layout.y-12,animated:false}):undefined}
                style={[s.verse,n===v&&s.focus]}>
                <Text selectable style={[s.text,large&&s.big,display?.contrast&&{color:'#000'}]}><Text style={s.link}>{n+'  '}</Text>{text}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={(marked?'Remove ':'Save ')+label(ref)}
                  accessibilityState={{selected:marked}} onPress={()=>toggle(ref)} style={s.star}><Text style={s.symbol}>{marked?'★':'☆'}</Text></Pressable>
              </View>;
            })}
            <View style={s.wrap}>{[-1,1].map(d=>step(pos,d)&&button(d===1?'Next chapter':'Previous chapter',()=>read(step(pos,d))))}</View>
          </>}
        </>}
      </ScrollView>
    </SafeAreaView>
  </Modal>;
}
const body={fontFamily:sansFamily,fontSize:17,lineHeight:25,color:'#11162B'};
const s=StyleSheet.create({
  safe:{flex:1,backgroundColor:'white',width:'100%',maxWidth:660,alignSelf:'center'},
  content:{padding:18,gap:9,paddingBottom:50},body,heading:{...body,fontSize:21,lineHeight:30,marginTop:12},
  link:{...body,fontSize:15,color:'#343DD2'},white:{color:'white'},note:{...body,fontSize:14,color:'#555E78'},
  wrap:{flexDirection:'row',flexWrap:'wrap',gap:6},btn:{minWidth:46,minHeight:46,paddingHorizontal:12,borderRadius:18,backgroundColor:'#F1F3F9',justifyContent:'center',alignItems:'center'},
  chosen:{backgroundColor:'#4148E8'},item:{paddingVertical:13,borderBottomWidth:1,borderColor:'#E2E4EE',gap:4},
  input:{...body,padding:14,borderWidth:1,borderColor:'#919AB7',borderRadius:15},
  text:{...body,fontSize:20,lineHeight:30,flex:1},big:{fontSize:25,lineHeight:36},
  verse:{flexDirection:'row',paddingLeft:10,paddingVertical:10},focus:{backgroundColor:'#E9EEFE',borderRadius:14},
  star:{width:44,minHeight:46,alignItems:'center'},symbol:{fontSize:25,color:'#343DD2'}
});
