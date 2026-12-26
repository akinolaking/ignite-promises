import React,{useEffect,useRef,useState} from 'react';
import {Alert,Appearance,Clipboard,KeyboardAvoidingView,Modal,Platform,Pressable,ScrollView,Share,StyleSheet,Text,TextInput,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import {sansFamily} from './typography';
import {books,bookCodes,editions,defaultEdition,chapterRows,displayChapterRows,chapterCount,verseSearch,validVerse,nextChapter,verseRef,referenceArray,referenceText,referenceVerse} from '../modules/scripture/index.mjs';
import {makeScriptureStore,marksFor,updateMarks,addRecent,shareMessage,colours,emojis,refKey,equalRef} from './scriptureState.mjs';

const daily=[18,55,3], palette={amber:'#F8E6A5',rose:'#F5CBD7',mint:'#C7EBDD',sky:'#CDE3FC',lavender:'#DFD6F9'};
const bright={surface:'#FFFFFF',text:'#11162B',muted:'#576580',line:'#E2E5EF',soft:'#F1F3F9',accent:'#343DD2',selected:'#E3E7FE',panel:'#F7F8FC'};
const dim={surface:'#12182B',text:'#EFF1FC',muted:'#B3C0DD',line:'#3A425B',soft:'#242D44',accent:'#BBC4FF',selected:'#34406B',panel:'#1A2238'};
const storage={get:k=>SecureStore.getItemAsync(k),set:(k,value)=>SecureStore.setItemAsync(k,value,{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY}),remove:k=>SecureStore.deleteItemAsync(k)};
const emptySelection=[];
const isDaily=ref=>ref.edition==='WEB'&&ref.book==='PSA'&&ref.chapter===56&&ref.verse===3;
function titleOf([b,c]){return books[b]+' '+(c+1);}
function labelOf([b,c,v]){return titleOf([b,c])+':'+v;}
function firstVerse(edition,[b,c]){return chapterRows(edition,[b,c]).find(([,text])=>!!text)?.[0]||1;}

export function BibleReaderV2({initial,close,userId,display,bookmark,bookmarked,preferredEdition,onPreferredEditionChange}){
  const [data,setData]=useState(null),[failure,setFailure]=useState(''),[saving,setSaving]=useState(false),[unsaved,setUnsaved]=useState(false);
  const [large,size]=useState(!!display?.large),[activeEdition,setActiveEdition]=useState(null),[page,setPage]=useState(initial||'books'),[pos,move]=useState([0,0,1]);
  const [query,input]=useState(''),[hits,results]=useState(null),[selected,setSelected]=useState(emptySelection),[panel,setPanel]=useState('');
  const [draft,noteDraft]=useState(''),[filter,setFilter]=useState('all'),[bookFilter,setBookFilter]=useState(''),[colourFilter,setColourFilter]=useState(''),[emojiFilter,setEmojiFilter]=useState('');
  const origin=useRef(initial||'books'),editionOrigin=useRef(initial||'books'), scroll=useRef(null),active=useRef(true),stateRef=useRef(null),pending=useRef(0),chosenPreference=useRef(null),scrollFocus=useRef(null),positions=useRef(new Map());
  const store=useRef(makeScriptureStore(userId,storage));
  const edition=activeEdition||data?.edition||defaultEdition;
  const [b,c,v]=pos;
  const chapter=displayChapterRows(edition,pos);
  const dark=data?.theme==='dark'||(data?.theme==='system'&&Appearance?.getColorScheme?.()==='dark');
  const t=dark?dim:bright;
  useEffect(()=>{
    active.current=true;
    store.current.load().then(value=>{if(active.current){const next=preferredEdition?{...value,edition:preferredEdition}:value;stateRef.current=next;setData(next);}}).catch(()=>{if(active.current)setFailure('Your private Scripture library could not be opened. Close the reader and try again. No saved data has been changed.');});
    return()=>{active.current=false;};
  },[userId]);
  // Scroll once to the chosen verse, not repeatedly while annotations redraw.
  const clear=()=>{setSelected(emptySelection);setPanel('');noteDraft('');};
  function update(next){
    stateRef.current=next;setData(next);setUnsaved(true);
    const generation=++pending.current;setSaving(true);
    store.current.save(next).then(()=>{
      if(active.current&&generation===pending.current){setSaving(false);setUnsaved(false);setFailure('');if(chosenPreference.current){onPreferredEditionChange?.(chosenPreference.current);chosenPreference.current=null;}}
    }).catch(()=>{if(active.current&&generation===pending.current){setSaving(false);setFailure('Could not save changes on this phone. Retry before leaving the reader.');}});
  }
  function changeEdition(next){
    if(next===edition&&data?.edition===next)return;
    // Verse numbering may differ between editions; start at the chapter,
    // rather than pretending that numeric verse identity maps perfectly.
    const row=[b,c,firstVerse(next,pos)];
    clear();results(null);move(row);
    setActiveEdition(next);
    scrollFocus.current=row[2];positions.current.clear();
    chosenPreference.current=next;update({...stateRef.current,edition:next,editionChosen:true});
  }
  function read(row,version=edition){
    if(!data)return;
    const [i,j,n=firstVerse(version,row)]=row;
    if(!validVerse(version,[i,j,n])){setFailure('That verse is not present in this edition.');return;}
    if(page!=='read')origin.current=page;
    clear();move([i,j,n]);setPage('read');scrollFocus.current=n;positions.current.clear();
    setActiveEdition(version);
    update(addRecent(stateRef.current,verseRef(version,[i,j,n])));
  }
  function go(page){clear();setPage(page);}
  function back(){
    if(panel){setPanel('');return;}
    if(page==='editions')go(editionOrigin.current);
    else if(page==='read')go(origin.current==='read'?'books':origin.current);
    else if(page==='chapters')go('books');
    else if(unsaved){setFailure(saving?'Your private changes are being saved…':'Retry saving before leaving. Your changes have not been stored.');}
    else close();
  }
  const selection=selected.map(n=>verseRef(edition,[b,c,n])).filter(Boolean);
  const currentMarks=selection.map(ref=>marksFor(data,ref));
  function marked(ref){const m=marksFor(data,ref);return isDaily(ref)?{...m,saved:bookmarked}:m;}
  function apply(patch,refs=selection){
    if(!refs.length)return;
    const dailySelected=refs.find(isDaily);
    // Preserve the separate legacy dashboard daily-star preference.
    const dailyChange=dailySelected&&Object.hasOwn(patch,'saved');
    if(dailyChange)refs=refs.filter(ref=>!isDaily(ref));
    const result=refs.length?updateMarks(stateRef.current,refs,patch):{state:stateRef.current};
    if(result.error){setFailure(result.error);return;}
    if(dailyChange&&Boolean(bookmarked)!==patch.saved)bookmark();
    if(result.state!==stateRef.current)update(result.state);
    setPanel('');
  }
  function select(n){
    if(!validVerse(edition,[b,c,n]))return;
    const isSelected=selected.includes(n);
    if(!isSelected&&selected.length>=30){setFailure('Choose up to 30 verses.');return;}
    setPanel('');setSelected(old=>isSelected?old.filter(i=>i!==n):[...old,n].sort((x,y)=>x-y));
  }
  const btn=(label,press,chosen=false,id=label,disabled=false)=><Pressable key={id} onPress={press} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}
    accessibilityState={{selected:chosen,disabled}} style={[s.button,{backgroundColor:chosen?t.selected:t.soft},disabled&&{opacity:.5}]}><Text style={[s.caption,{color:t.accent,fontWeight:chosen?'700':'600'}]}>{label}</Text></Pressable>;
  const note=(text,style)=><Text style={[s.note,{color:t.muted},style]}>{text}</Text>;
  const item=(ref,mark=null)=><Pressable key={refKey(ref)} accessibilityRole="button" accessibilityLabel={referenceText(ref)+' · '+ref.edition}
    onPress={()=>read(referenceArray(ref),ref.edition)} style={[s.item,{borderColor:t.line}]}>
    <View style={s.itemTop}><Text style={[s.action,{color:t.accent}]}>{referenceText(ref)}</Text>{note(ref.edition)}{!!mark?.emoji&&<Text accessibilityLabel={emojis[mark.emoji]}>{mark.emoji}</Text>}</View>
    <Text numberOfLines={2} style={[s.body,{color:t.text}]}>{referenceVerse(ref)}</Text>
    {!!mark?.note&&<Text numberOfLines={2} style={[s.note,{color:t.muted}]}>Note: {mark.note}</Text>}
    {!!mark?.colour&&note('Highlight · '+colours[mark.colour])}
  </Pressable>;
  let library=data?.marks||[];
  if(bookmarked&&!library.some(m=>isDaily(m.ref)&&m.saved))library=[{...marksFor(data,verseRef('WEB',daily)),saved:true},...library.filter(m=>!isDaily(m.ref))];
  library=library.filter(m=>(filter==='all'||(filter==='saved'&&m.saved)||(filter==='notes'&&m.note)||(filter==='marks'&&(m.colour||m.emoji)))&&(!bookFilter||m.ref.book===bookFilter)&&(!colourFilter||m.colour===colourFilter)&&(!emojiFilter||m.emoji===emojiFilter));
  const headerTitle=page==='read'?titleOf(pos):page==='saved'?'My Scripture':page==='recent'?'Reading history':page==='chapters'?books[b]:'Bible';
  const preview=panel==='share'?shareMessage(selection):'';
  return <Modal visible presentationStyle="fullScreen" onRequestClose={back}>
    <SafeAreaView style={[s.safe,{backgroundColor:t.surface}]}>
      <KeyboardAvoidingView style={s.flex} behavior={Platform.OS==='ios'?'padding':undefined}>
        <View style={[s.header,{borderColor:t.line}]}>
          {btn('Back',back)}<Text accessibilityRole="header" style={[s.title,{color:t.text}]}>{headerTitle}</Text>{btn('Tt',()=>size(x=>!x),large)}
        </View>
        {data&&<View style={[s.toolbar,{borderColor:t.line}]}>
          <View style={s.itemTop}><Text numberOfLines={2} style={[s.body,{color:t.text,fontWeight:'700',flex:1}]}>{editions[edition].name}</Text>{btn(edition+' · Offline',()=>{editionOrigin.current=page;go('editions');})}</View>
          <View style={s.wrap}>{[['books','Books'],['search','Search'],['saved','Library'],['recent','History']].map(([id,name])=>btn(name,()=>go(id),page===id))}</View>
        </View>}
        {!!failure&&<View style={[s.alert,{backgroundColor:t.soft}]}><Text accessibilityRole="alert" style={[s.note,{color:t.text}]}>{failure}</Text>{unsaved&&btn('Retry save',()=>update(stateRef.current),false,'retry',saving)}{unsaved&&!saving&&btn('Close without saving',()=>Alert.alert('Leave unsaved changes?','The last private saved version will be kept.',[{text:'Keep editing',style:'cancel'},{text:'Leave',style:'destructive',onPress:close}]))}</View>}
        {!data&&note(failure?'':'Opening your Scripture library…',{padding:20})}
        {data&&<ScrollView ref={scroll} key={page==='read'?edition+':'+b+':'+c:page} keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}
          onContentSizeChange={()=>{const target=scrollFocus.current,y=positions.current.get(target);if(page==='read'&&y!=null){scrollFocus.current=null;scroll.current?.scrollTo?.({y:Math.max(0,y-10),animated:false});}}}>
          {page==='editions'&&<>
            <Text style={[s.heading,{color:t.text}]}>Your default Bible</Text>{note('Choose an edition for new reading sessions. Saved passages retain their original translation.')}
            {Object.values(editions).map(e=><Pressable key={e.id} accessibilityRole="radio" accessibilityState={{checked:data.edition===e.id}} accessibilityLabel={e.name} onPress={()=>changeEdition(e.id)} style={[s.item,{borderColor:t.line,backgroundColor:data.edition===e.id?t.soft:t.surface}]}>
              <Text style={[s.body,{color:t.text,fontWeight:'700'}]}>{e.name} ({e.id})</Text>{note(e.kind+' · Available offline · '+e.revision)}{note(e.attribution)}
            </Pressable>)}
            {note('NKJV and other protected translations are not included in the offline packs. Edition availability depends on publisher approval.')}
            <Text style={[s.heading,{color:t.text}]}>Reading theme</Text><View style={s.wrap}>{['system','light','dark'].map(theme=>btn(theme[0].toUpperCase()+theme.slice(1),()=>update({...stateRef.current,theme}),theme===data.theme))}</View>
          </>}
          {page==='books'&&<>
            {!!data.recent[0]&&btn('Continue at '+referenceText(data.recent[0])+' · '+data.recent[0].edition,()=>read(referenceArray(data.recent[0]),data.recent[0].edition))}
            {books.map((name,i)=><View key={name}>
              {(i===0||i===39)&&<Text style={[s.heading,{color:t.text}]}>{i===0?'Old Testament':'New Testament'}</Text>}
              <Pressable accessibilityRole="button" accessibilityLabel={name} style={[s.item,{borderColor:t.line}]} onPress={()=>{move([i,0,firstVerse(edition,[i,0])]);go('chapters');}}><Text style={[s.body,{color:t.text}]}>{name}</Text></Pressable>
            </View>)}
          </>}
          {page==='chapters'&&<><Text style={[s.heading,{color:t.text}]}>{books[b]}</Text><View style={s.wrap}>{Array.from({length:chapterCount(edition,b)},(_,j)=>btn(String(j+1),()=>read([b,j])))}</View></>}
          {page==='search'&&<>
            <TextInput accessibilityLabel="Search Scripture" style={[s.input,{borderColor:t.line,color:t.text,backgroundColor:t.panel}]} placeholderTextColor={t.muted} placeholder="Word, phrase or John 3:16" value={query} maxLength={140} autoCorrect={false} returnKeyType="search" onChangeText={q=>{input(q);results(null);}} onSubmitEditing={()=>results(verseSearch(edition,query))}/>
            {btn('Find verses',()=>results(verseSearch(edition,query)),true)}{hits&&note(!hits.length?'No matches in '+edition:hits.length>=60?'First 60 matches':hits.length+' found')}
            {hits&&hits.map(row=>item(verseRef(edition,row)))}
          </>}
          {page==='saved'&&<>
            {note('Your private bookmarks, notes and marks stay on this phone.')}
            <View style={s.wrap}>{[['all','All'],['saved','Saved'],['notes','Notes'],['marks','Highlights & emoji']].map(([id,name])=>btn(name,()=>setFilter(id),filter===id))}</View>
            <Text style={[s.action,{color:t.text}]}>Filter by book</Text><View style={s.wrap}>{btn('All books',()=>setBookFilter(''),!bookFilter)}{[...new Set(data.marks.map(m=>m.ref.book))].map(code=>btn(books[bookCodes.indexOf(code)],()=>setBookFilter(code),bookFilter===code))}</View>
            <View style={s.wrap}>{btn('All colours',()=>setColourFilter(''),!colourFilter)}{Object.entries(colours).map(([id,label])=>btn(label,()=>setColourFilter(id),colourFilter===id))}</View>
            <View style={s.wrap}>{btn('All emoji',()=>setEmojiFilter(''),!emojiFilter)}{Object.entries(emojis).map(([emoji,label])=>btn(emoji+' '+label,()=>setEmojiFilter(emoji),emojiFilter===emoji))}</View>
            {library.length?library.map(m=>item(m.ref,m)):note('Select a verse while reading to save, add a note or mark it.')}
          </>}
          {page==='recent'&&<>{data.recent.length?data.recent.map(ref=>item(ref)):note('Chapters you read will appear here.')}{data.recent.length>0&&btn('Clear reading history',()=>update({...stateRef.current,recent:[]}))}</>}
          {page==='read'&&<>
            <Text style={[s.chapterTitle,{color:t.text}]}>{books[b]} {c+1}</Text>
            {chapter.map(([n,text])=>{
              const ref=verseRef(edition,[b,c,n]),m=ref?marked(ref):null,chosen=selected.includes(n),background=m?.colour?palette[m.colour]:chosen?t.selected:n===v?t.panel:t.surface;
              return <Pressable key={n} accessibilityRole="button" accessibilityLabel={labelOf([b,c,n])+(m?.saved?', saved':'')+(m?.colour?', '+colours[m.colour]:'')+(m?.emoji?', '+emojis[m.emoji]:'')+(m?.note?', has private note':'')+(text?'':' not printed in this edition')}
                disabled={!text} accessibilityState={{selected:chosen,disabled:!text}} onPress={()=>select(n)} onLongPress={()=>select(n)} onLayout={e=>{positions.current.set(n,e.nativeEvent.layout.y);}}
                style={[s.verse,{backgroundColor:background,borderColor:chosen?t.accent:'transparent',borderWidth:chosen?2:2}]}>
                <Text style={[s.verseNum,{color:m?.colour?bright.accent:t.accent}]}>{n}</Text>
                <View style={s.flex}><Text style={[s.verseText,large&&s.big,{color:m?.colour?bright.text:t.text},!text&&s.italic]}>{text||'Not printed under this number in this edition.'}</Text>
                  {(!!m?.note||!!m?.emoji||!!m?.colour||m?.saved)&&<Text style={[s.note,{color:m?.colour?bright.muted:t.muted}]}>{[m?.saved?'★ Saved':'',m?.note?'Private note':'',m?.colour?colours[m.colour]:'',m?.emoji?m.emoji+' '+emojis[m.emoji]:''].filter(Boolean).join(' · ')}</Text>}
                </View>
              </Pressable>;
            })}
            {note(editions[edition].attribution)}
            <View style={s.wrap}>{[-1,1].map(d=>{const next=nextChapter(edition,pos,d);return next&&btn(d<0?'Previous chapter':'Next chapter',()=>read(next));})}</View>
          </>}
        </ScrollView>}
        {page==='read'&&selection.length>0&&<View style={[s.actions,{backgroundColor:t.panel,borderColor:t.line}]}>
          <View style={s.itemTop}><Text accessibilityRole="header" style={[s.body,{color:t.text,flex:1}]}>{selection.length===1?referenceText(selection[0]):selection.length+' verses selected'}</Text>{btn('Clear',clear)}</View>
          {panel==='note'?<>
            <TextInput accessibilityLabel="Private note" multiline placeholder="Your private reflection" placeholderTextColor={t.muted} value={draft} maxLength={500} onChangeText={noteDraft} style={[s.input,s.noteInput,{color:t.text,borderColor:t.line,backgroundColor:t.surface}]}/>
            <View style={s.wrap}>{btn('Save note',()=>apply({note:draft}),true,'save-note',!draft.trim())}{btn('Delete note',()=>apply({note:''}))}{btn('Cancel',()=>setPanel(''))}</View>
          </>:panel==='colour'?<View style={s.wrap}>{Object.entries(colours).map(([id,label])=><Pressable key={id} accessibilityLabel={label} accessibilityRole="button" style={[s.button,{backgroundColor:palette[id]}]} onPress={()=>apply({colour:id})}><Text style={[s.caption,{color:bright.text}]}>{label}</Text></Pressable>)}{btn('Remove colour',()=>apply({colour:''}))}{btn('Cancel',()=>setPanel(''))}</View>
          :panel==='emoji'?<View style={s.wrap}>{Object.entries(emojis).map(([value,label])=>btn(value+' '+label,()=>apply({emoji:value})))}{btn('Remove emoji',()=>apply({emoji:''}))}{btn('Cancel',()=>setPanel(''))}</View>
          :panel==='share'?<><ScrollView style={{maxHeight:135}}><Text selectable style={[s.body,{color:t.text}]}>{preview}</Text></ScrollView><View style={s.wrap}>{btn('Share passage',async()=>{try{await Share.share({message:preview});setPanel('');}catch{setFailure('Could not open sharing.');}},true,'share-ready',!preview)}{btn('Copy passage',()=>{try{if(typeof Clipboard?.setString!=='function')throw Error();Clipboard.setString(preview);setFailure('Passage copied with its attribution.');setPanel('');}catch{setFailure('Could not copy. Use Share passage instead.');}},false,'copy-ready',!preview)}{btn('Cancel',()=>setPanel(''))}</View></>
          :<View style={s.wrap}>
            {btn(selection.every(ref=>marked(ref).saved)?'Remove save':'Save',()=>apply({saved:!selection.every(ref=>marked(ref).saved)}))}
            {btn('Note',()=>{noteDraft(currentMarks.every(m=>m.note===currentMarks[0]?.note)?currentMarks[0]?.note||'':'');setPanel('note');})}
            {btn('Highlight',()=>setPanel('colour'))}{btn('Emoji',()=>setPanel('emoji'))}{btn('Share',()=>setPanel('share'))}
          </View>}
        </View>}
        {saving&&<Text style={[s.note,{color:t.muted,padding:7,textAlign:'center'}]}>Saving privately…</Text>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  </Modal>;
}
const body={fontFamily:sansFamily,fontSize:16,lineHeight:24};
const s=StyleSheet.create({safe:{flex:1,width:'100%',maxWidth:660,alignSelf:'center'},flex:{flex:1},header:{flexDirection:'row',alignItems:'center',gap:10,padding:12,borderBottomWidth:1},title:{...body,fontSize:20,fontWeight:'700',textAlign:'center',flex:1},toolbar:{padding:14,paddingBottom:10,gap:10,borderBottomWidth:1},content:{padding:18,paddingBottom:32,gap:12},body,caption:{...body,fontSize:14,lineHeight:20},note:{...body,fontSize:13,lineHeight:19},action:{...body,fontWeight:'700'},heading:{...body,fontSize:20,lineHeight:28,fontWeight:'700',marginTop:8},chapterTitle:{...body,fontSize:26,lineHeight:36,fontWeight:'700',marginBottom:8},itemTop:{flexDirection:'row',alignItems:'center',gap:8},item:{paddingVertical:14,paddingHorizontal:6,borderBottomWidth:1,gap:5,borderRadius:8},wrap:{flexDirection:'row',flexWrap:'wrap',gap:8},button:{minHeight:44,minWidth:44,borderRadius:14,paddingVertical:10,paddingHorizontal:12,justifyContent:'center',alignItems:'center'},input:{...body,minHeight:46,borderWidth:1,borderRadius:14,padding:12},noteInput:{height:85,textAlignVertical:'top'},verse:{flexDirection:'row',alignItems:'flex-start',paddingHorizontal:10,paddingVertical:12,borderRadius:14,gap:10},verseNum:{...body,fontSize:14,fontWeight:'700',minWidth:21,paddingTop:3},verseText:{...body,fontSize:20,lineHeight:32},big:{fontSize:26,lineHeight:40},italic:{fontStyle:'italic'},actions:{borderTopWidth:1,padding:14,gap:10},alert:{padding:12,gap:8}});
