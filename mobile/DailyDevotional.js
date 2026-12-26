import {Artwork,artworkEnabled} from './artworkAssets';
import React,{useEffect,useRef,useState} from 'react';
import {View,Text,Pressable,ScrollView,StyleSheet,useWindowDimensions,Image,Modal} from 'react-native';
import {SvgXml} from 'react-native-svg';
import {morning} from './readingArt.mjs';
import {Glyph} from './Glyph';
import {sansFamily} from './typography';
const refined=process.env.EXPO_PUBLIC_PROMISES_REFINEMENT_V4==='true';
const ink='#11162B',blue='#4148E8',link='#343DD2',muted='#60677D',mist='#F0F2FF';
const dateLabel=(day,weekday='short')=>new Date(day+'T12:00:00Z').toLocaleDateString('en-GB',{weekday,day:'numeric',month:'short',timeZone:'UTC'});
const weekday=day=>dateLabel(day).split(' ')[0];
function Avatar({name,avatar}){const [failed,setFailed]=useState(false);return avatar&&!failed?<Image accessibilityLabel={name} onError={()=>setFailed(true)} source={{uri:avatar}} style={s.avatar}/>:<View style={s.avatar}><Text style={s.initial}>{(name||'P').split(' ').map(x=>x[0]).slice(0,2).join('')}</Text></View>}
function Author({card}){return <View style={s.row}><Avatar name={card.contributor} avatar={card.avatar}/><View style={s.flex}><Text style={s.bold}>{card.contributor}</Text><Text style={s.small}>{card.ministry}</Text></View></View>}
export function TodayCard({feed,open,error}){
  const card=feed?.slots?.find(x=>x.day===feed.today)?.card;
  const {width,fontScale}=useWindowDimensions();
  const narrow=(width-40)/fontScale<320;
  if(refined)return <View style={s.homeRefined}>
    <View style={[s.row,s.wrap]}><Text style={s.heading}>Today</Text><Text style={s.eyebrow}>DAILY DEVOTIONAL</Text></View>
    <Pressable accessibilityRole="button" accessibilityLabel={card?'Read Today, '+card.title:'Open Today'} onPress={open} style={[s.hero,s.heroCompact,narrow&&s.heroCompactNarrow]}>
      <View style={[s.smallArt,narrow&&s.smallArtNarrow]}><Artwork id="today-dawn" style={{width:"100%",height:"100%"}} resizeMode="cover" fallback={<SvgXml xml={morning} width="100%" height="100%" preserveAspectRatio="xMidYMid slice"/>}/></View>
      <View style={[s.flex,s.heroCompactCopy]}><Text style={s.eyebrow}>{card?.topic||'TODAY'}</Text><Text style={s.title}>{card?.title||(error?'Couldn’t load Today':'A new word each day')}</Text>
        <Text style={s.small}>{card?.reference||(error?'Tap to retry.':'Open today’s reading.')}</Text>
        {!!card&&<Author card={card}/>}<View style={s.row}><Text style={[s.eyebrow,s.flex]}>{error?'TRY AGAIN':'READ TODAY'}</Text><Glyph name="ArrowRight" size={18}/></View>
      </View>
    </Pressable>
    {!!feed&&<View style={s.progress}>{feed.slots.map(x=><View key={x.day} style={[s.bar,x.card&&s.barReady,x.day===feed.today&&s.barCurrent]}/>)}</View>}
  </View>;
  return <View style={[s.home,process.env.EXPO_PUBLIC_PROMISES_DASHBOARD_V2==='true'&&{marginBottom:0}]}>
    <View style={s.row}><Text style={s.heading}>Today</Text><Text style={s.eyebrow}>DAILY DEVOTIONAL</Text></View>
    <Pressable accessibilityRole="button" accessibilityLabel={card?'Read Today, '+card.title:'Open Today'} onPress={open} style={s.hero}>
      <View style={s.art}><Artwork id="today-dawn" style={{width:"100%",height:"100%"}} resizeMode="cover" fallback={<SvgXml xml={morning} width="100%" height="100%"/>}/></View>
      <View style={s.heroCopy}><Text style={s.eyebrow}>{card?.topic||'TODAY'}</Text><Text style={s.title}>{card?.title||(error?'Couldn’t load today':'A new word each day')}</Text>
        <Text style={s.small}>{card?.reference||(error?'Tap to try again.':'Tap to check for today’s reading.')}</Text>
        {!!card&&<><Author card={card}/><View style={s.row}><Text style={[s.eyebrow,s.flex]}>READ TODAY</Text><Glyph name="ArrowRight" size={20}/></View></>}
      </View>
    </Pressable>
    {!!feed&&<View style={s.progress}>{feed.slots.map(x=><View key={x.day} style={[s.bar,x.card&&s.barReady,x.day===feed.today&&s.barCurrent]}/>)}</View>}
  </View>;
}
function Action({label,press,disabled,secondary=false}){return <Pressable accessibilityRole="button" accessibilityState={{disabled:!!disabled}} disabled={disabled} onPress={press} style={[s.button,secondary&&s.secondary,disabled&&{opacity:.55}]}><Text style={[s.buttonText,secondary&&{color:link}]}>{label}</Text></Pressable>}
export function SavedToday({feed,open,filter,setFilter,refined=false}){
  const {width,fontScale}=useWindowDimensions();
  const compact=width/fontScale<285;
  if(refined)return <View style={s.journalTop}>
    <View style={[s.row,compact&&{flexWrap:'wrap'}]}><Text accessibilityRole="header" style={[s.journalTitle,s.flex]}>Journal</Text>
      {feed&&<Text style={s.journalCount}>{feed.saved?.length||0} from Today</Text>}</View>
    {feed&&<View accessibilityRole="tablist" style={[s.journalSegments,compact&&{flexDirection:'column'}]}>{[['personal','Personal'],['today','From Today']].map(([k,label])=>
      <Pressable key={k} accessibilityRole="tab" accessibilityState={{selected:k===filter}} onPress={()=>setFilter(k)} style={[s.journalTab,k===filter&&s.journalTabSelected]}><Text style={[s.bold,k===filter&&{color:link}]}>{label}</Text></Pressable>)}</View>}
    {filter==='today'&&feed&&(feed.saved?.length?feed.saved.map(card=><Pressable key={card.id} accessibilityRole="button" onPress={()=>open(card)} style={s.savedCard}>
      <Text style={s.eyebrow}>FROM TODAY · {dateLabel(card.day)}</Text><Text style={s.title}>{card.title}</Text><Text style={s.small}>{card.reference} · {card.contributor}</Text></Pressable>):<View style={s.savedCard}>{artworkEnabled&&<Artwork id="journey-notebook" style={{width:80,height:80,borderRadius:16,alignSelf:"flex-start"}}/>}<Text style={s.bold}>No devotionals saved yet</Text><Text style={s.small}>Save a devotional from Today to revisit it here.</Text></View>)}
  </View>;
  return <View style={s.saved}>
    <View style={s.row}><Text style={s.heading}>Journal</Text><Text style={s.small}>{feed?.saved?.length||0} from Today</Text></View>
    <View style={s.row}>{[['personal','Personal'],['today','From Today']].map(([k,label])=><Pressable key={k} accessibilityRole="tab" accessibilityState={{selected:k===filter}} onPress={()=>setFilter(k)} style={[s.pill,k===filter&&s.pillActive]}><Text style={[s.bold,k===filter&&{color:'white'}]}>{label}</Text></Pressable>)}</View>
    {filter==='today'&&(feed?.saved?.length?feed.saved.map(card=><Pressable key={card.id} accessibilityRole="button" onPress={()=>open(card)} style={s.savedCard}>
      <Text style={s.eyebrow}>FROM TODAY · {dateLabel(card.day)}</Text><Text style={s.title}>{card.title}</Text><Text style={s.small}>{card.reference} · {card.contributor}</Text></Pressable>):<Text style={s.small}>Save a devotional to find it here, even after the week resets.</Text>)}
  </View>;
}
const thumb='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10v11H3V10zM7 20c2 1 4 1 6 1h4a2 2 0 0 0 2-1.7l2-8a2 2 0 0 0-2-2.3h-5l.8-4A2.5 2.5 0 0 0 12 2L7 10"/></svg>';
function Thumb({direction,selected,onPress,disabled}){
  const color=selected?blue:muted;
  return <Pressable accessibilityRole="button" accessibilityLabel={direction==='up'?'Helpful':'Not helpful'} accessibilityState={{selected,disabled}}
    disabled={disabled} onPress={onPress} style={[s.thumb,selected&&s.thumbSelected,direction==='down'&&{transform:[{rotate:'180deg'}]}]}>
    <SvgXml xml={thumb.replace('currentColor',color)} width={21} height={21}/>
  </Pressable>;
}
export function DevotionalReader({feed,snapshot,onClose,onAction,signedIn,onSignIn,onReadBible,backRef}){
  const [day,setDay]=useState(snapshot?.day||feed.today),[step,setStep]=useState(0),[directory,setDirectory]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const scroll=useRef(null),inFlight=useRef(false);const {width,fontScale}=useWindowDimensions();const card=snapshot||feed.slots.find(x=>x.day===day)?.card;
  const slots=feed.slots.filter(x=>!!x.card&&(!refined||!x.locked));const dayIndex=slots.findIndex(x=>x.day===day);
  const saved=feed.saved?.some(x=>x.id===card?.id),following=feed.followed?.includes(card?.contributorId);
  const vote=signedIn?feed.votes?.find(v=>v.id===card?.id)?.direction:null;
  useEffect(()=>{setStep(0);setNotice('');scroll.current?.scrollTo({y:0,animated:false})},[day]);
  function panel(i){if(refined&&inFlight.current)return;setStep(i);setNotice('');scroll.current?.scrollTo({y:0,animated:false})}
  function localBack(){
    if(refined&&inFlight.current)return true;
    if(refined&&directory){setDirectory(false);return true;}
    if(refined&&step>0){panel(step-1);return true;}
    return false;
  }
  useEffect(()=>{if(!backRef||!refined)return;backRef.current=localBack;return()=>{backRef.current=null;};},[backRef,directory,step,busy]);
  function close(){if(!localBack())onClose();}
  async function act(action,id){
    if(!signedIn){onSignIn();return}
    if(inFlight.current)return;
    inFlight.current=true;setBusy(true);setNotice('');
    try{
      await onAction(action,id);
      setNotice(action==='save'?'Saved to Journey':action==='unsave'?'Removed from Journey':action==='follow'?'Subscribed':action==='unfollow'?'Unsubscribed':action==='clearVote'?'Feedback removed':'Thanks for your feedback');
    }catch{setNotice('Couldn’t save. Please try again.')}
    finally{inFlight.current=false;setBusy(false)}
  }
  const feedback=direction=>act(vote===direction?'clearVote':direction==='up'?'voteUp':'voteDown',card.id);
  return <View style={s.reader}>
    <View style={[s.row,s.header]}><Pressable accessibilityRole="button" accessibilityLabel={refined?'Back':'Close Today'} onPress={close} disabled={refined&&busy} style={s.icon}><Glyph name="ArrowLeft" size={23} color={ink}/></Pressable><Text style={[s.heading,s.flex]}>{snapshot?'From Today':'Today'}</Text><Text style={s.small}>{dateLabel(day)}</Text></View>
    {!snapshot&&<ScrollView horizontal showsHorizontalScrollIndicator={width/fontScale<340} style={s.dayScroll} contentContainerStyle={[s.days,{minWidth:width}]}>{feed.slots.map(x=><Pressable key={x.day} accessibilityRole="button" accessibilityLabel={dateLabel(x.day,'long')+(x.locked?', not released':'')} disabled={!x.card||busy||refined&&x.locked} accessibilityState={{disabled:!x.card||busy||refined&&x.locked,selected:x.day===day}} onPress={()=>setDay(x.day)} style={[s.day,x.day===day&&s.dayActive,(!x.card||refined&&x.locked)&&{opacity:.4}]}><Text style={[s.small,x.day===day&&{color:'white'}]}>{weekday(x.day)}</Text><Text style={[s.bold,x.day===day&&{color:'white'}]}>{Number(x.day.slice(-2))}</Text></Pressable>)}</ScrollView>}
    {refined&&!snapshot&&width/fontScale<340&&<Text style={[s.small,{paddingHorizontal:16,paddingTop:3}]}>Swipe for earlier days</Text>}
    {card?<><View accessibilityRole="tablist" style={s.tabs}>{['Reflection','Scripture','Prayer'].map((label,i)=><Pressable accessibilityRole="tab" accessibilityState={{selected:i===step}} key={label} onPress={()=>panel(i)} style={[s.tab,i===step&&s.activeTab]}><Text style={[s.bold,i===step&&{color:blue}]}>{label}</Text></Pressable>)}</View>
      <ScrollView ref={scroll} key={day} style={s.flex} contentContainerStyle={s.slide}>
        {step===0&&<>
          <View style={[s.storyArt,refined&&width/fontScale<285&&s.narrowStoryArt]}><Artwork id="today-dawn" style={{width:"100%",height:"100%"}} resizeMode="cover" fallback={<SvgXml xml={morning} width="100%" height="100%"/>}/></View>
          <Text style={s.eyebrow}>{card.topic} · {card.series}</Text><Text accessibilityRole="header" style={[s.storyTitle,refined&&width/fontScale<285&&s.narrowStoryTitle]}>{card.title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={'Read full Scripture, '+card.reference} onPress={()=>panel(1)} style={s.scriptureLink}>
            <View style={s.flex}><Text style={s.reference}>{card.reference}</Text><Text style={s.small}>Read full Scripture</Text></View><Glyph name="ArrowRight" size={20} color={link}/>
          </Pressable>
          <Text style={s.body} selectable>{card.reflection||card.excerpt}</Text>
          <Author card={card}/>{!!card.sourceSpeaker&&<Text style={s.small}>{card.sourceSpeaker.includes('(speaker unconfirmed)')?'Based on teaching from '+card.sourceSpeaker.replace(' (speaker unconfirmed)',''):'Based on teaching by '+card.sourceSpeaker} · Promises Editorial</Text>}
          {refined?<View style={[s.row,s.wrap]}><Pressable accessibilityRole="button" accessibilityLabel={following?'Subscribed':'Subscribe to contributor'} disabled={busy} onPress={()=>act(following?'unfollow':'follow',card.contributorId)} style={s.inlineLink}><Text style={s.link}>{following?'Subscribed':'Subscribe to contributor'}</Text></Pressable><Pressable accessibilityRole="button" disabled={busy} onPress={()=>setDirectory(true)} style={s.inlineLink}><Text style={s.link}>Browse contributors</Text></Pressable></View>:<><Action secondary label={following?'Subscribed':'Subscribe to contributor'} disabled={busy} press={()=>act(following?'unfollow':'follow',card.contributorId)}/>
          <Pressable accessibilityRole="button" onPress={()=>setDirectory(true)}><Text style={s.centerLink}>Browse contributors</Text></Pressable></>}
          <Action label="Continue to Scripture" press={()=>panel(1)}/>
        </>}
        {step===1&&<>
          <Text accessibilityRole="header" style={[s.storyTitle,refined&&width/fontScale<285&&s.narrowStoryTitle]}>{card.reference}</Text>
          <Text style={s.verse} selectable>{card.scripture}</Text>
          {!!onReadBible&&<Action secondary label="Read in my Bible" press={()=>onReadBible(card.reference)}/>}
          <Action label="Continue to prayer" press={()=>panel(2)}/>
        </>}
        {step===2&&<>
          <Text style={s.eyebrow}>LET US PRAY</Text><Text accessibilityRole="header" style={[s.storyTitle,refined&&width/fontScale<285&&s.narrowStoryTitle]}>Take this into your day</Text><Text style={s.verse} selectable>{card.prayer}</Text>
          <Author card={card}/>
          <Action label={saved?'Remove from Journey':'Save to Journey'} disabled={busy} press={()=>act(saved?'unsave':'save',card.id)}/>
          {signedIn&&process.env.EXPO_PUBLIC_PROMISES_TODAY_V2==='true'&&Array.isArray(feed.votes)&&<View style={s.feedback}><Text style={s.small}>Was this helpful?</Text><View style={s.thumbRow}>
            {['up','down'].map(direction=><Thumb key={direction} direction={direction} selected={vote===direction} disabled={busy} onPress={()=>feedback(direction)}/>)}
          </View></View>}
          {!!notice&&<Text accessibilityLiveRegion="polite" style={s.small}>{notice}</Text>}
          <Action secondary disabled={busy} label="Finish" press={onClose}/>
        </>}
        {step!==2&&!!notice&&<Text accessibilityLiveRegion="polite" style={s.small}>{notice}</Text>}
      </ScrollView>
      {!snapshot&&<View style={[s.row,s.footer]}><Action secondary disabled={dayIndex<=0||busy} label="Previous day" press={()=>setDay(slots[dayIndex-1].day)}/><Action secondary disabled={dayIndex>=slots.length-1||busy} label="Next day" press={()=>setDay(slots[dayIndex+1].day)}/></View>}
      <Modal visible={directory} transparent animationType="slide" onRequestClose={()=>setDirectory(false)}><View style={s.modal}><View style={[s.sheet,{maxHeight:'85%'}]}><Text style={s.heading}>Contributors</Text><ScrollView>{feed.contributors?.map(p=><View key={p.id} style={[s.row,{paddingVertical:12}]}><Avatar name={p.name} avatar={p.avatar}/><View style={s.flex}><Text style={s.bold}>{p.name}</Text><Text style={s.small}>{p.ministry}</Text></View><Action secondary disabled={busy} label={feed.followed?.includes(p.id)?'Subscribed':'Subscribe'} press={()=>act(feed.followed?.includes(p.id)?'unfollow':'follow',p.id)}/></View>)}</ScrollView><Action label="Close" press={()=>setDirectory(false)}/></View></View></Modal>
    </>:<View style={s.slide}><Text style={s.heading}>Today is not available yet.</Text>{!refined&&<Action label="Back" press={onClose}/>}</View>}
  </View>;
}
const s=StyleSheet.create({
  narrowStoryArt:{height:100},narrowStoryTitle:{fontSize:30,lineHeight:36},wrap:{flexWrap:'wrap'},homeRefined:{gap:10},heroCompact:{flexDirection:'row',gap:0},heroCompactNarrow:{flexDirection:'column'},smallArt:{width:'30%',minWidth:92,maxWidth:126,minHeight:160,overflow:'hidden'},smallArtNarrow:{width:'100%',maxWidth:'100%',minHeight:0,height:78},heroCompactCopy:{padding:14,gap:7},inlineLink:{minHeight:44,justifyContent:'center',paddingVertical:6},
  journalTop:{gap:14,marginTop:8,marginBottom:6},journalTitle:{fontFamily:'Newsreader',fontSize:34,lineHeight:41,color:ink,minWidth:0},
  journalCount:{fontFamily:sansFamily,fontSize:12,color:muted,backgroundColor:'#F1F3F9',paddingVertical:7,paddingHorizontal:10,borderRadius:14,flexShrink:1},
  journalSegments:{flexDirection:'row',gap:3,padding:4,borderRadius:16,backgroundColor:'#F1F3F9'},journalTab:{flex:1,minHeight:44,justifyContent:'center',alignItems:'center',padding:9,borderRadius:12},journalTabSelected:{backgroundColor:'white'},
  flex:{flex:1},row:{flexDirection:'row',alignItems:'center',gap:10,justifyContent:'space-between'},home:{gap:10,marginBottom:18},heading:{fontFamily:'Newsreader',fontSize:24,color:ink},eyebrow:{fontFamily:sansFamily,fontSize:11,color:link,fontWeight:'700',letterSpacing:1},hero:{backgroundColor:mist,borderRadius:24,overflow:'hidden'},art:{height:118,overflow:'hidden'},heroCopy:{padding:16,gap:9},title:{fontFamily:'Newsreader',fontSize:24,color:ink},small:{fontFamily:sansFamily,color:muted,fontSize:12,lineHeight:18},bold:{fontFamily:sansFamily,fontWeight:'600',fontSize:14,color:ink},avatar:{width:36,height:36,borderRadius:18,backgroundColor:'#DDE1FF',alignItems:'center',justifyContent:'center'},initial:{color:link,fontWeight:'700'},progress:{flexDirection:'row',gap:4},bar:{flex:1,height:5,backgroundColor:'#D9DDE9',borderRadius:5},barReady:{backgroundColor:'#A5ABF9'},barCurrent:{backgroundColor:blue},reader:{flex:1,backgroundColor:'white'},header:{paddingHorizontal:16,paddingVertical:10},icon:{minWidth:44,minHeight:44,justifyContent:'center'},dayScroll:{flexGrow:0},days:{flexDirection:'row',gap:4,paddingHorizontal:12},day:{flexGrow:1,minWidth:44,alignItems:'center',paddingHorizontal:6,paddingVertical:8,borderRadius:10,backgroundColor:mist},dayActive:{backgroundColor:blue},tabs:{flexDirection:'row',flexWrap:'wrap',marginHorizontal:16,marginVertical:8,borderBottomWidth:1,borderColor:'#E4E7F1'},tab:{flexGrow:1,minHeight:44,paddingHorizontal:8,alignItems:'center',justifyContent:'center',borderBottomWidth:2,borderColor:'transparent'},activeTab:{borderColor:blue},scriptureLink:{flexDirection:'row',alignItems:'center',gap:12,padding:16,backgroundColor:mist,borderRadius:16},centerLink:{color:link,fontSize:14,fontWeight:'600',textAlign:'center',paddingVertical:12},feedback:{gap:8,marginVertical:4,alignItems:'center'},thumbRow:{flexDirection:'row',alignItems:'center',gap:12},thumb:{minWidth:44,minHeight:44,borderRadius:22,borderWidth:1,borderColor:'#E4E7F1',alignItems:'center',justifyContent:'center'},thumbSelected:{backgroundColor:mist,borderColor:blue},slide:{padding:22,gap:18,paddingBottom:28},storyArt:{height:142,borderRadius:20,overflow:'hidden',backgroundColor:mist},storyTitle:{fontFamily:'Newsreader',fontSize:36,lineHeight:42,color:ink},reference:{color:link,fontFamily:sansFamily,fontSize:14,fontWeight:'700'},verse:{fontFamily:'Newsreader',fontSize:25,lineHeight:35,color:ink},reflection:{padding:16,backgroundColor:mist,borderRadius:16,gap:10},body:{fontFamily:sansFamily,fontSize:16,lineHeight:25,color:ink},link:{color:link,fontSize:14,fontWeight:'600'},button:{minHeight:44,justifyContent:'center',paddingHorizontal:14,paddingVertical:12,borderRadius:24,backgroundColor:blue,alignItems:'center'},secondary:{backgroundColor:mist},buttonText:{fontFamily:sansFamily,fontSize:13,fontWeight:'600',color:'white',textAlign:'center'},footer:{padding:12,borderTopWidth:1,borderColor:'#E4E7F1',flexWrap:'wrap'},modal:{flex:1,backgroundColor:'#11162B66',justifyContent:'flex-end'},sheet:{backgroundColor:'white',borderTopLeftRadius:26,borderTopRightRadius:26,padding:24,gap:18},saved:{gap:10,marginBottom:14},pill:{flex:1,alignItems:'center',padding:12,borderRadius:24,backgroundColor:mist},pillActive:{backgroundColor:blue},savedCard:{padding:16,backgroundColor:mist,borderRadius:15,gap:7}
});
