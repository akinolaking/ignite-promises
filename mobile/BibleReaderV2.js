import React,{useEffect,useRef,useState} from 'react';
import {Alert,Appearance,Clipboard,KeyboardAvoidingView,Modal,Platform,Pressable,ScrollView,Share,StyleSheet,Text,TextInput,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import {sansFamily} from './typography';
import {books,bookCodes,editions,defaultEdition,chapterRows,displayChapterRows,chapterCount,verseSearch,validVerse,nextChapter,verseRef,referenceArray,referenceText,referenceVerse,validEdition} from '../modules/scripture/index.mjs';
import {parseOnlineReference,approvedOnlineResponse,validOnlinePassage,bibleMode} from './scriptureOnline.mjs';
import {bibleLicenseRows} from '../modules/scripture/editions.mjs';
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

export function BibleReaderV2({initial,close,userId,display,bookmark,bookmarked,preferredEdition,onPreferredEditionChange,api,offline=false}){
  const requested=useRef(typeof initial==='object'?parseOnlineReference(initial?.reference):null).current;
  const fixedEdition=useRef(typeof initial==='object'&&validEdition(initial?.fixedEdition)?initial.fixedEdition:null).current;
  const startPage=typeof initial==='string'?initial:requested?'read':'books';
  const startPos=requested?.position||[0,0,1];
  const requestedEnd=Number(requested?.id.match(/-(\d+)$/)?.[1]||startPos[2]);
  const [data,setData]=useState(null),[failure,setFailure]=useState(''),[saving,setSaving]=useState(false),[unsaved,setUnsaved]=useState(false);
  const [large,size]=useState(!!display?.large),[activeEdition,setActiveEdition]=useState(fixedEdition),[page,setPage]=useState(startPage),[pos,move]=useState(startPos);
  const [query,input]=useState(''),[hits,results]=useState(null),[selected,setSelected]=useState(emptySelection),[panel,setPanel]=useState('');
  const [onlineAvailable,setOnlineAvailable]=useState(null),[onlineMode,setOnlineMode]=useState(false),[onlineContent,setOnlineContent]=useState(null),[onlineBusy,setOnlineBusy]=useState(false),[onlineProblem,setOnlineProblem]=useState('');
  const onlineTask=useRef(null),onlineInitialized=useRef(false),sessionOffline=useRef(!!fixedEdition||['saved','recent','editions','legal'].includes(startPage)),initialPassage=useRef(requested?.id||null),legalOrigin=useRef('editions'),onlineApi=useRef(api);onlineApi.current=api;
  const [draft,noteDraft]=useState(''),[filter,setFilter]=useState('all'),[bookFilter,setBookFilter]=useState(''),[colourFilter,setColourFilter]=useState(''),[emojiFilter,setEmojiFilter]=useState('');
  const origin=useRef(startPage==='read'?'books':startPage),editionOrigin=useRef(startPage), scroll=useRef(null),active=useRef(true),stateRef=useRef(null),pending=useRef(0),chosenPreference=useRef(null),scrollFocus=useRef(requested?.position[2]||null),positions=useRef(new Map());
  const store=useRef(makeScriptureStore(userId,storage));
  const edition=activeEdition||data?.edition||defaultEdition;
  const [b,c,v]=pos;
  const chapter=displayChapterRows(edition,pos);
  const dark=data?.theme==='dark'||(data?.theme==='system'&&Appearance?.getColorScheme?.()==='dark');
  const t=dark?dim:bright;
  useEffect(()=>{
    active.current=true;
    store.current.load().then(value=>{if(active.current){const next=preferredEdition&&!value.editionChosen?{...value,edition:preferredEdition}:value;stateRef.current=next;setData(next);}}).catch(()=>{if(active.current)setFailure('Your private Scripture library could not be opened. Close the reader and try again. No saved data has been changed.');});
    return()=>{active.current=false;onlineTask.current?.abort();};
  },[userId]);
  useEffect(()=>{
    const request=onlineApi.current;
    const task=new AbortController();
    if(offline||!request){setOnlineAvailable(false);onlineInitialized.current=false;if(onlineMode)setOnlineProblem('Connection lost · showing offline Bible');setOnlineMode(false);setOnlineContent(null);setOnlineBusy(false);onlineTask.current?.abort();return()=>task.abort();}
    setOnlineAvailable(null);
    request('/api/media?edition=NKJV&access=1','GET',undefined,task.signal).then(value=>{if(!task.signal.aborted&&active.current)setOnlineAvailable(approvedOnlineResponse(value));})
      .catch(()=>{if(!task.signal.aborted&&active.current)setOnlineAvailable(false);});
    return()=>{task.abort();onlineTask.current?.abort();};
  },[offline,userId]);
  useEffect(()=>{
    if(!offline&&!onlineInitialized.current&&data&&onlineAvailable===true){
      onlineInitialized.current=true;
      if(!sessionOffline.current&&bibleMode({onlinePreferred:data.onlinePreferred,onlineAvailable,offline,fixedEdition:!!fixedEdition})==='NKJV'){
        setOnlineMode(true);
        if(page==='read')void openOnline(initialPassage.current||bookCodes[b]+'.'+(c+1),pos);
      }
    }
  },[data,onlineAvailable,offline]);
  function clearOnline(){onlineTask.current?.abort();onlineTask.current=null;setOnlineContent(null);setOnlineBusy(false);setOnlineProblem('');}
  function leaveOnline(){clearOnline();setOnlineMode(false);}
  function beginOnline(prefer=false){
    if(offline||onlineAvailable!==true)return;
    clear();clearOnline();sessionOffline.current=false;onlineInitialized.current=true;setOnlineMode(true);
    setPage('books');
    if(prefer)update({...stateRef.current,onlinePreferred:true,onlinePreferenceChosen:true});
  }
  async function openOnline(id,row){
    if(offline||onlineAvailable!==true||!onlineApi.current){setOnlineProblem('NKJV unavailable · showing offline Bible');setOnlineMode(false);return;}
    clear();clearOnline();initialPassage.current=id;const task=onlineTask.current=new AbortController();setOnlineBusy(true);setOnlineMode(true);move(row);
    if(page!=='read')origin.current=page;
    setPage('read');
    try{
      const payload=await onlineApi.current('/api/media?edition=NKJV&passage='+encodeURIComponent(id),'GET',undefined,task.signal);
      if(task.signal.aborted||!active.current)return;
      const result=validOnlinePassage(payload,id);
      if(!result)throw Error('Unexpected passage response');
      setOnlineContent(result);
    }catch{if(!task.signal.aborted&&active.current){setOnlineContent(null);setOnlineMode(false);setOnlineProblem('NKJV unavailable · showing offline Bible');scrollFocus.current=row[2];}}
    finally{if(!task.signal.aborted&&active.current){setOnlineBusy(false);onlineTask.current=null;}}
  }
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
    if(next===edition&&data?.edition===next&&data.editionChosen)return;
    leaveOnline();onlineInitialized.current=true;
    // Verse numbering may differ between editions; start at the chapter,
    // rather than pretending that numeric verse identity maps perfectly.
    const row=[b,c,firstVerse(next,pos)];
    clear();results(null);move(row);
    setActiveEdition(next);
    scrollFocus.current=row[2];positions.current.clear();
    chosenPreference.current=next;update({...stateRef.current,edition:next,editionChosen:true});
  }
  function read(row,version=edition,asOnline=onlineMode){
    if(!data||!row)return;
    const [i,j,n=firstVerse(version,row)]=row;
    if(asOnline)return openOnline(bookCodes[i]+'.'+(j+1),[i,j,n]);
    initialPassage.current=null;
    if(!validVerse(version,[i,j,n])){setFailure('That verse is not present in this edition.');return;}
    if(page!=='read')origin.current=page;
    clear();move([i,j,n]);setPage('read');scrollFocus.current=n;positions.current.clear();
    setActiveEdition(version);
    update(addRecent(stateRef.current,verseRef(version,[i,j,n])));
  }
  function go(next){
    clear();clearOnline();
    if(['saved','recent'].includes(next)){sessionOffline.current=true;setOnlineMode(false);}
    if(next==='books'&&!['editions','legal'].includes(page)&&!fixedEdition&&data?.onlinePreferred){
      sessionOffline.current=false;
      if(bibleMode({onlinePreferred:data.onlinePreferred,onlineAvailable,offline})==='NKJV')setOnlineMode(true);
    }
    setPage(next);
  }
  function back(){
    if(panel){setPanel('');return;}
    if(unsaved){setFailure(saving?'Your private changes are being saved…':'Retry saving before leaving. Your changes have not been stored.');return;}
    if(page==='legal'&&startPage!=='legal')go(legalOrigin.current);
    else if(page==='editions'&&editionOrigin.current!=='editions'&&editionOrigin.current==='read'&&data?.onlinePreferred&&!sessionOffline.current&&onlineAvailable===true)read(pos,edition,true);
    else if(page==='editions'&&editionOrigin.current!==page)go(editionOrigin.current);
    else if(page==='read'&&startPage==='read'&&origin.current==='books'){clearOnline();close();}
    else if(page==='read')go(origin.current==='read'?'books':origin.current);
    else if(page==='chapters')go('books');
    else {clearOnline();close();}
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
    onPress={()=>{const row=referenceArray(ref);if(!row){setFailure('Your saved reference is from an unavailable edition revision. Its note and markers remain intact.');return;}sessionOffline.current=true;leaveOnline();read(row,ref.edition,false);}} style={[s.item,{borderColor:t.line}]}>
    <View style={s.itemTop}><Text style={[s.action,{color:t.accent}]}>{referenceText(ref)}</Text>{note(ref.edition)}{!!mark?.emoji&&<Text accessibilityLabel={emojis[mark.emoji]}>{mark.emoji}</Text>}</View>
    <Text numberOfLines={2} style={[s.body,{color:t.text}]}>{referenceVerse(ref)||'Saved edition revision unavailable on this phone.'}</Text>
    {!!mark?.note&&<Text numberOfLines={2} style={[s.note,{color:t.muted}]}>Note: {mark.note}</Text>}
    {!!mark?.colour&&note('Highlight · '+colours[mark.colour])}
  </Pressable>;
  let library=data?.marks||[];
  if(bookmarked&&!library.some(m=>isDaily(m.ref)&&m.saved))library=[{...marksFor(data,verseRef('WEB',daily)),saved:true},...library.filter(m=>!isDaily(m.ref))];
  library=library.filter(m=>(filter==='all'||(filter==='saved'&&m.saved)||(filter==='notes'&&m.note)||(filter==='marks'&&(m.colour||m.emoji)))&&(!bookFilter||m.ref.book===bookFilter)&&(!colourFilter||m.colour===colourFilter)&&(!emojiFilter||m.emoji===emojiFilter));
  const headerTitle=page==='read'?(onlineMode&&!offline&&onlineContent?.reference||titleOf(pos)):page==='saved'?'My Scripture':page==='recent'?'Reading history':page==='chapters'?books[b]:page==='editions'?'My default Bible':page==='legal'?'Bible translations':'Bible';
  const preview=panel==='share'?shareMessage(selection):'';
  return <Modal visible presentationStyle="fullScreen" onRequestClose={back}>
    <SafeAreaView style={[s.safe,{backgroundColor:t.surface}]}>
      <KeyboardAvoidingView style={s.flex} behavior={Platform.OS==='ios'?'padding':undefined}>
        <View style={[s.header,{borderColor:t.line}]}>
          {btn('Back',back)}<Text accessibilityRole="header" style={[s.title,{color:t.text}]}>{headerTitle}</Text>{btn('Tt',()=>size(x=>!x),large)}
        </View>
        {data&&!['editions','legal'].includes(page)&&<View style={[s.toolbar,{borderColor:t.line}]}>
          <View style={s.itemTop}><Text numberOfLines={2} style={[s.body,{color:t.text,fontWeight:'700',flex:1}]}>{onlineMode&&!offline?'New King James Version':editions[edition].name}</Text>{btn(onlineMode&&!offline?'NKJV · Online':edition+' · Offline',()=>{editionOrigin.current=page;go('editions');})}</View>
          {!!onlineProblem&&note(onlineProblem)}
          <View style={s.wrap}>{[['books','Books'],['search','Search'],['saved','Library'],['recent','History']].map(([id,name])=>btn(name,()=>go(id),page===id))}</View>
        </View>}
        {!!failure&&<View style={[s.alert,{backgroundColor:t.soft}]}><Text accessibilityRole="alert" style={[s.note,{color:t.text}]}>{failure}</Text>{unsaved&&btn('Retry save',()=>update(stateRef.current),false,'retry',saving)}{unsaved&&!saving&&btn('Close without saving',()=>Alert.alert('Leave unsaved changes?','The last private saved version will be kept.',[{text:'Keep editing',style:'cancel'},{text:'Leave',style:'destructive',onPress:close}]))}</View>}
        {!data&&note(failure?'':'Opening your Scripture library…',{padding:20})}
        {data&&<ScrollView ref={scroll} key={page==='read'?edition+':'+b+':'+c:page} keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}
          onContentSizeChange={()=>{const target=scrollFocus.current,y=positions.current.get(target);if(page==='read'&&y!=null){scrollFocus.current=null;scroll.current?.scrollTo?.({y:Math.max(0,y-10),animated:false});}}}>
          {page==='editions'&&<>
            <Text style={[s.heading,{color:t.text}]}>Available offline</Text>{note('Choose the Bible you want to use offline.')}
            {Object.values(editions).map(e=><Pressable key={e.id} accessibilityRole="radio" accessibilityState={{checked:data.edition===e.id}} accessibilityLabel={e.name} onPress={()=>changeEdition(e.id)} style={[s.item,{borderColor:t.line,backgroundColor:data.edition===e.id?t.soft:t.surface}]}>
              <Text style={[s.body,{color:t.text,fontWeight:'700'}]}>{e.name} ({e.id})</Text>{note(e.kind+' · '+(data.edition===e.id?'Selected':'Full Bible'))}
            </Pressable>)}
            <Text style={[s.heading,{color:t.text}]}>When online</Text>
            <Pressable accessibilityRole="radio" accessibilityLabel="Prefer NKJV when available" accessibilityState={{checked:!!data.onlinePreferred}} style={[s.item,{borderColor:t.line,backgroundColor:data.onlinePreferred?t.soft:t.surface}]} onPress={()=>{sessionOffline.current=false;update({...stateRef.current,onlinePreferred:true,onlinePreferenceChosen:true});}}>
              <Text style={[s.body,{color:t.text,fontWeight:'700'}]}>New King James Version (NKJV)</Text>
              {note(offline?'Connect to check availability':onlineAvailable===true?'Available online':onlineAvailable===null?'Checking availability…':'Not currently available to this app')}
              {note(data.onlinePreferred?'Preferred when available':'Use when available')}
            </Pressable>
            <Pressable accessibilityRole="radio" accessibilityLabel="Use offline Bible only" accessibilityState={{checked:!data.onlinePreferred}} style={[s.item,{borderColor:t.line,backgroundColor:!data.onlinePreferred?t.soft:t.surface}]} onPress={()=>{sessionOffline.current=true;leaveOnline();update({...stateRef.current,onlinePreferred:false,onlinePreferenceChosen:true});}}>
              <Text style={[s.body,{color:t.text,fontWeight:'700'}]}>Use {data.edition} only</Text>
            </Pressable>
            {onlineAvailable===true&&!offline&&btn('Open NKJV online',()=>beginOnline(false))}
            {btn('Bible translation licences',()=>{legalOrigin.current=page;go('legal');})}
            <Text style={[s.heading,{color:t.text}]}>Reading theme</Text><View style={s.wrap}>{['system','light','dark'].map(theme=>btn(theme[0].toUpperCase()+theme.slice(1),()=>update({...stateRef.current,theme}),theme===data.theme))}</View>
            {btn('Done',back,true,'edition-done',saving)}
          </>}
          {page==='legal'&&<>{bibleLicenseRows.map((row,i)=>typeof row==='string'?<Text key={i} selectable style={[s.body,{color:t.text}]}>{row}</Text>:<Text key={i} accessibilityRole="header" style={[s.heading,{color:t.text}]}>{row.heading}</Text>)}</>}
          {page==='books'&&<>
            {!onlineMode&&!!data.recent[0]&&!!referenceArray(data.recent[0])&&btn('Continue at '+referenceText(data.recent[0])+' · '+data.recent[0].edition,()=>read(referenceArray(data.recent[0]),data.recent[0].edition,false))}
            {books.map((name,i)=><View key={name}>
              {(i===0||i===39)&&<Text style={[s.heading,{color:t.text}]}>{i===0?'Old Testament':'New Testament'}</Text>}
              <Pressable accessibilityRole="button" accessibilityLabel={name} style={[s.item,{borderColor:t.line}]} onPress={()=>{move([i,0,firstVerse(edition,[i,0])]);go('chapters');}}><Text style={[s.body,{color:t.text}]}>{name}</Text></Pressable>
            </View>)}
          </>}
          {page==='chapters'&&<><Text style={[s.heading,{color:t.text}]}>{books[b]}</Text><View style={s.wrap}>{Array.from({length:chapterCount(edition,b)},(_,j)=>btn(String(j+1),()=>read([b,j])))}</View></>}
          {page==='search'&&<>
            <TextInput accessibilityLabel="Search Scripture" style={[s.input,{borderColor:t.line,color:t.text,backgroundColor:t.panel}]} placeholderTextColor={t.muted} placeholder={onlineMode?'Exact reference, e.g. John 3:16':'Word, phrase or John 3:16'} value={query} maxLength={140} autoCorrect={false} returnKeyType="search" onChangeText={q=>{input(q);results(null);}} onSubmitEditing={()=>{if(onlineMode){const parsed=parseOnlineReference(query);if(parsed)openOnline(parsed.id,parsed.position);else setFailure('Enter an exact reference such as John 3:16.');}else results(verseSearch(edition,query));}}/>
            {btn(onlineMode?'Open reference':'Find verses',()=>{if(onlineMode){const parsed=parseOnlineReference(query);if(parsed)openOnline(parsed.id,parsed.position);else setFailure('Enter an exact reference such as John 3:16.');}else results(verseSearch(edition,query));},true)}{onlineMode&&note('Online NKJV supports explicit references only. No free-text search is sent.')}{!onlineMode&&hits&&note(!hits.length?'No matches in '+edition:hits.length>=60?'First 60 matches':hits.length+' found')}
            {!onlineMode&&hits&&hits.map(row=>item(verseRef(edition,row)))}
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
          {page==='read'&&onlineMode&&!offline&&<>

            {onlineBusy&&note('Opening passage…')}
            {!!onlineProblem&&<Text accessibilityRole="alert" style={[s.note,{color:t.muted}]}>{onlineProblem}</Text>}
            {!!onlineContent&&<><Text accessibilityRole="header" style={[s.chapterTitle,{color:t.text}]}>{onlineContent.reference}</Text>
              <Text selectable={false} style={[s.verseText,large&&s.big,{color:t.text}]}>{onlineContent.text}</Text>{note(onlineContent.attribution)}</>}
            <View style={s.wrap}>
              {onlineContent?.id.includes('.')&&onlineContent.id.split('.').length===3&&btn('Read whole chapter',()=>openOnline(bookCodes[b]+'.'+(c+1),[b,c,1]))}
              {[-1,1].map(d=>{const next=nextChapter(edition,pos,d);return next&&btn(d<0?'Previous chapter':'Next chapter',()=>read(next));})}
              {btn('Use offline Bible',()=>{sessionOffline.current=true;leaveOnline();read([b,c,firstVerse(edition,[b,c])],edition,false);})}
            </View>
          </>}
          {page==='read'&&(!onlineMode||offline)&&<>
            <Text style={[s.chapterTitle,{color:t.text}]}>{books[b]} {c+1}</Text>
            {chapter.map(([n,text])=>{
              const ref=verseRef(edition,[b,c,n]),m=ref?marked(ref):null,chosen=selected.includes(n),background=m?.colour?palette[m.colour]:chosen?t.selected:n===v||requested&&b===startPos[0]&&c===startPos[1]&&n>=startPos[2]&&n<=requestedEnd?t.panel:t.surface;
              return <Pressable key={n} accessibilityRole="button" accessibilityLabel={labelOf([b,c,n])+(m?.saved?', saved':'')+(m?.colour?', '+colours[m.colour]:'')+(m?.emoji?', '+emojis[m.emoji]:'')+(m?.note?', has private note':'')+(text?'':' not printed in this edition')}
                disabled={!text} accessibilityState={{selected:chosen,disabled:!text}} onPress={()=>select(n)} onLongPress={()=>select(n)} onLayout={e=>{positions.current.set(n,e.nativeEvent.layout.y);}}
                style={[s.verse,{backgroundColor:background,borderColor:chosen?t.accent:'transparent',borderWidth:chosen?2:2}]}>
                <Text style={[s.verseNum,{color:m?.colour?bright.accent:t.accent}]}>{n}</Text>
                <View style={s.flex}><Text style={[s.verseText,large&&s.big,{color:m?.colour?bright.text:t.text},!text&&s.italic]}>{text||'Not printed under this number in this edition.'}</Text>
                  {(!!m?.note||!!m?.emoji||!!m?.colour||m?.saved)&&<Text style={[s.note,{color:m?.colour?bright.muted:t.muted}]}>{[m?.saved?'★ Saved':'',m?.note?'Private note':'',m?.colour?colours[m.colour]:'',m?.emoji?m.emoji+' '+emojis[m.emoji]:''].filter(Boolean).join(' · ')}</Text>}
                </View>
              </Pressable>;
            })}
            <View style={s.wrap}>{[-1,1].map(d=>{const next=nextChapter(edition,pos,d);return next&&btn(d<0?'Previous chapter':'Next chapter',()=>read(next));})}</View>
          </>}
        </ScrollView>}
        {page==='read'&&(!onlineMode||offline)&&selection.length>0&&<View style={[s.actions,{backgroundColor:t.panel,borderColor:t.line}]}>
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
