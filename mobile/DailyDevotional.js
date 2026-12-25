import React,{useEffect,useRef,useState} from 'react';
import {View,Text,Pressable,ScrollView,StyleSheet,useWindowDimensions,Image,Modal} from 'react-native';
import {SvgXml} from 'react-native-svg';
import {morning} from './readingArt.mjs';
import {Glyph} from './Glyph';
import {sansFamily} from './typography';
const ink='#11162B',blue='#4148E8',link='#343DD2',muted='#60677D',mist='#F0F2FF';
const dateLabel=(day,weekday='short')=>new Date(day+'T12:00:00Z').toLocaleDateString('en-GB',{weekday,day:'numeric',month:'short',timeZone:'UTC'});
const weekday=day=>dateLabel(day).split(' ')[0];
function Avatar({name,avatar}){const [failed,setFailed]=useState(false);return avatar&&!failed?<Image accessibilityLabel={name} onError={()=>setFailed(true)} source={{uri:avatar}} style={s.avatar}/>:<View style={s.avatar}><Text style={s.initial}>{(name||'P').split(' ').map(x=>x[0]).slice(0,2).join('')}</Text></View>}
function Author({card}){return <View style={s.row}><Avatar name={card.contributor} avatar={card.avatar}/><View style={s.flex}><Text style={s.bold}>{card.contributor}</Text><Text style={s.small}>{card.ministry}</Text></View></View>}
export function TodayCard({feed,open,retry,error}){
  const card=feed?.slots?.find(x=>x.day===feed.today)?.card;
  return <View style={s.home}>
    <View style={s.row}><Text style={s.heading}>Battle Today</Text><Text style={s.eyebrow}>DAILY DEVOTIONAL</Text></View>
    <Pressable disabled={!card&& !error} accessibilityRole="button" accessibilityLabel={card?'Read Battle Today, '+card.title:'Refresh Battle Today'} onPress={card?open:retry} style={s.hero}>
      <View style={s.art}><SvgXml xml={morning} width="100%" height="100%"/></View>
      <View style={s.heroCopy}><Text style={s.eyebrow}>{card?.topic||'TODAY'}</Text><Text style={s.title}>{card?.title||(error?'Couldn’t load today':'A new word each day')}</Text>
        <Text style={s.small}>{card?.reference||(error?'Tap to try again.':'Your next devotional will appear here.')}</Text>
        {!!card&&<><Author card={card}/><View style={s.row}><Text style={[s.eyebrow,s.flex]}>READ TODAY</Text><Glyph name="ArrowRight" size={20}/></View></>}
      </View>
    </Pressable>
    {!!feed&&<View style={s.progress}>{feed.slots.map(x=><View key={x.day} style={[s.bar,x.card&&s.barReady,x.day===feed.today&&s.barCurrent]}/>)}</View>}
  </View>;
}
function Action({label,press,disabled,secondary=false}){return <Pressable accessibilityRole="button" accessibilityState={{disabled:!!disabled}} disabled={disabled} onPress={press} style={[s.button,secondary&&s.secondary,disabled&&{opacity:.55}]}><Text style={[s.buttonText,secondary&&{color:link}]}>{label}</Text></Pressable>}
export function SavedToday({feed,open,filter,setFilter}){
  return <View style={s.saved}>
    <View style={s.row}><Text style={s.heading}>Journal</Text><Text style={s.small}>{feed?.saved?.length||0} from Today</Text></View>
    <View style={s.row}>{[['personal','Personal'],['today','From Today']].map(([k,label])=><Pressable key={k} accessibilityRole="tab" accessibilityState={{selected:k===filter}} onPress={()=>setFilter(k)} style={[s.pill,k===filter&&s.pillActive]}><Text style={[s.bold,k===filter&&{color:'white'}]}>{label}</Text></Pressable>)}</View>
    {filter==='today'&&(feed?.saved?.length?feed.saved.map(card=><Pressable key={card.id} accessibilityRole="button" onPress={()=>open(card)} style={s.savedCard}>
      <Text style={s.eyebrow}>FROM TODAY · {dateLabel(card.day)}</Text><Text style={s.title}>{card.title}</Text><Text style={s.small}>{card.reference} · {card.contributor}</Text></Pressable>):<Text style={s.small}>Save a devotional to find it here, even after the week resets.</Text>)}
  </View>;
}
export function DevotionalReader({feed,snapshot,onClose,onAction,signedIn,onSignIn}){
  const [day,setDay]=useState(snapshot?.day||feed.today),[step,setStep]=useState(0),[expanded,setExpanded]=useState(false),[directory,setDirectory]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const scroll=useRef(null),touch=useRef(null);const {width}=useWindowDimensions();const card=snapshot||feed.slots.find(x=>x.day===day)?.card;
  const slots=feed.slots.filter(x=>!!x.card);const dayIndex=slots.findIndex(x=>x.day===day);
  const saved=feed.saved?.some(x=>x.id===card?.id),following=feed.followed?.includes(card?.contributorId);
  useEffect(()=>{setStep(0);scroll.current?.scrollTo({x:0,animated:false});setExpanded(false)},[day]);
  function panel(i){setStep(i);scroll.current?.scrollTo({x:i*width,animated:true})}
  async function act(action,id){if(!signedIn){onSignIn();return}if(busy)return;setBusy(true);setNotice('');try{await onAction(action,id);setNotice(action==='save'?'Saved in Journey · From Today':action==='follow'?'You’ll see this contributor more often.':'Change saved.')}catch{setNotice('Could not confirm the change. Please try again.')}finally{setBusy(false)}}
  return <View style={s.reader}>
    <View style={[s.row,s.header]}><Pressable accessibilityRole="button" accessibilityLabel="Close Battle Today" onPress={onClose} style={s.icon}><Glyph name="ArrowLeft" size={23} color={ink}/></Pressable><Text style={[s.heading,s.flex]}>{snapshot?'From Today':'Battle Today'}</Text><Text style={s.small}>{dateLabel(day)}</Text></View>
    {!snapshot&&<View style={s.days} onTouchStart={e=>{touch.current=e.nativeEvent.pageX}} onTouchEnd={e=>{const delta=e.nativeEvent.pageX-touch.current;touch.current=null;if(Math.abs(delta)>45){const next=slots[dayIndex+(delta<0?1:-1)];if(next)setDay(next.day)}}}>{feed.slots.map(x=><Pressable key={x.day} accessibilityRole="button" accessibilityLabel={dateLabel(x.day,'long')+(x.locked?', not released':'')} disabled={!x.card} accessibilityState={{disabled:!x.card,selected:x.day===day}} onPress={()=>setDay(x.day)} style={[s.day,x.day===day&&s.dayActive,!x.card&&{opacity:.4}]}><Text style={[s.small,x.day===day&&{color:'white'}]}>{weekday(x.day)}</Text><Text style={[s.bold,x.day===day&&{color:'white'}]}>{Number(x.day.slice(-2))}</Text></Pressable>)}</View>}
    {card?<><View style={[s.progress,s.header]}>{[0,1,2].map(i=><Pressable accessibilityRole="button" accessibilityLabel={['Devotional','Full scripture','Prayer'][i]} key={i} onPress={()=>panel(i)} style={[s.bar,i<=step&&s.barCurrent]}/>)}</View>
      <ScrollView ref={scroll} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={e=>setStep(Math.max(0,Math.min(2,Math.round(e.nativeEvent.contentOffset.x/width))))} style={s.flex}>
        <ScrollView style={{width}} contentContainerStyle={s.slide}>
          <View style={s.storyArt}><SvgXml xml={morning} width="100%" height="100%"/></View>
          <Text style={s.eyebrow}>{card.topic} · {card.series}</Text><Text style={s.storyTitle}>{card.title}</Text>
          <Text style={s.reference}>{card.reference}</Text>
          <Text style={s.verse} numberOfLines={3}>{card.scripture}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Read the full reflection" onPress={()=>setExpanded(true)} style={s.reflection}><Text style={s.body} numberOfLines={4}>{card.excerpt}</Text><Text style={s.link}>Read reflection</Text></Pressable>
          <Author card={card}/>{!!card.sourceSpeaker&&<Text style={s.small}>Inspired by {card.sourceSpeaker} · editorial adaptation</Text>}
          <Action secondary label={following?'Subscribed':'Subscribe to contributor'} disabled={busy} press={()=>act(following?'unfollow':'follow',card.contributorId)}/>
          <Action secondary label="Browse contributors" press={()=>setDirectory(true)}/>
          <Action label="Read full scripture" press={()=>panel(1)}/>
        </ScrollView>
        <ScrollView style={{width}} contentContainerStyle={s.slide}><Text style={s.eyebrow}>SCRIPTURE</Text><Text style={s.storyTitle}>{card.reference}</Text><Text style={s.verse} selectable>{card.scripture}</Text><Action label="Continue to prayer" press={()=>panel(2)}/><Action secondary label="Back to reflection" press={()=>panel(0)}/></ScrollView>
        <ScrollView style={{width}} contentContainerStyle={s.slide}><Text style={s.eyebrow}>LET US PRAY</Text><Text style={s.storyTitle}>Take this into your day</Text><Text style={s.verse}>{card.prayer}</Text><Author card={card}/><Action label={saved?'Remove from Journey':'Save to Journey'} disabled={busy} press={()=>act(saved?'unsave':'save',card.id)}/><Text style={s.small}>Saved separately from your personal journal.</Text></ScrollView>
      </ScrollView>
      {!!notice&&<Text accessibilityLiveRegion="polite" style={[s.small,s.header]}>{notice}</Text>}
      <View style={[s.row,s.footer]}>
        {!snapshot&&<Action secondary disabled={dayIndex<=0} label="Previous day" press={()=>setDay(slots[dayIndex-1].day)}/>}
        <View style={s.flex}/><Action secondary disabled={step===0} label="Back" press={()=>panel(step-1)}/><Action label={step<2?'Next':dayIndex<slots.length-1&&!snapshot?'Next day':'Finish'} press={()=>step<2?panel(step+1):!snapshot&&dayIndex<slots.length-1?setDay(slots[dayIndex+1].day):onClose()}/>
      </View>
      <Modal visible={directory} transparent animationType="slide" onRequestClose={()=>setDirectory(false)}><View style={s.modal}><View style={[s.sheet,{maxHeight:'80%'}]}><Text style={s.heading}>Contributors</Text><Text style={s.small}>Subscriptions are free. Followed contributors appear more often, alongside the shared devotional.</Text><ScrollView>{feed.contributors?.map(p=><View key={p.id} style={[s.row,{paddingVertical:12}]}><Avatar name={p.name} avatar={p.avatar}/><View style={s.flex}><Text style={s.bold}>{p.name}</Text><Text style={s.small}>{p.ministry}</Text></View><Action secondary disabled={busy} label={feed.followed?.includes(p.id)?'Subscribed':'Subscribe'} press={()=>act(feed.followed?.includes(p.id)?'unfollow':'follow',p.id)}/></View>)}</ScrollView><Action label="Close" press={()=>setDirectory(false)}/></View></View></Modal>
      <Modal visible={expanded} transparent animationType="slide" onRequestClose={()=>setExpanded(false)}><View style={s.modal}><View style={s.sheet}><Text style={s.heading}>Reflection</Text><Text style={s.body} selectable>{card.excerpt}</Text><Author card={card}/><Action label="Close" press={()=>setExpanded(false)}/></View></View></Modal>
    </>:<View style={s.slide}><Text style={s.heading}>Today is not available yet.</Text><Action label="Back" press={onClose}/></View>}
  </View>;
}
const s=StyleSheet.create({
  flex:{flex:1},row:{flexDirection:'row',alignItems:'center',gap:10,justifyContent:'space-between'},home:{gap:10,marginBottom:18},heading:{fontFamily:'Newsreader',fontSize:24,color:ink},eyebrow:{fontFamily:sansFamily,fontSize:11,color:link,fontWeight:'700',letterSpacing:1},hero:{backgroundColor:mist,borderRadius:24,overflow:'hidden'},art:{height:118,overflow:'hidden'},heroCopy:{padding:16,gap:9},title:{fontFamily:'Newsreader',fontSize:24,color:ink},small:{fontFamily:sansFamily,color:muted,fontSize:12,lineHeight:18},bold:{fontFamily:sansFamily,fontWeight:'600',fontSize:14,color:ink},avatar:{width:36,height:36,borderRadius:18,backgroundColor:'#DDE1FF',alignItems:'center',justifyContent:'center'},initial:{color:link,fontWeight:'700'},progress:{flexDirection:'row',gap:4},bar:{flex:1,height:5,backgroundColor:'#D9DDE9',borderRadius:5},barReady:{backgroundColor:'#A5ABF9'},barCurrent:{backgroundColor:blue},reader:{flex:1,backgroundColor:'white'},header:{paddingHorizontal:16,paddingVertical:10},icon:{minWidth:44,minHeight:44,justifyContent:'center'},days:{flexDirection:'row',gap:4,paddingHorizontal:12},day:{flex:1,alignItems:'center',paddingVertical:8,borderRadius:10,backgroundColor:mist},dayActive:{backgroundColor:blue},slide:{padding:22,gap:18,paddingBottom:28},storyArt:{height:142,borderRadius:20,overflow:'hidden',backgroundColor:mist},storyTitle:{fontFamily:'Newsreader',fontSize:36,lineHeight:42,color:ink},reference:{color:link,fontFamily:sansFamily,fontSize:14,fontWeight:'700'},verse:{fontFamily:'Newsreader',fontSize:25,lineHeight:35,color:ink},reflection:{padding:16,backgroundColor:mist,borderRadius:16,gap:10},body:{fontFamily:sansFamily,fontSize:16,lineHeight:25,color:ink},link:{color:link,fontSize:14,fontWeight:'600'},button:{paddingHorizontal:14,paddingVertical:12,borderRadius:24,backgroundColor:blue,alignItems:'center'},secondary:{backgroundColor:mist},buttonText:{fontFamily:sansFamily,fontSize:13,fontWeight:'600',color:'white',textAlign:'center'},footer:{padding:12,borderTopWidth:1,borderColor:'#E4E7F1',flexWrap:'wrap'},modal:{flex:1,backgroundColor:'#11162B66',justifyContent:'flex-end'},sheet:{backgroundColor:'white',borderTopLeftRadius:26,borderTopRightRadius:26,padding:24,gap:18},saved:{gap:10,marginBottom:14},pill:{flex:1,alignItems:'center',padding:12,borderRadius:24,backgroundColor:mist},pillActive:{backgroundColor:blue},savedCard:{padding:16,backgroundColor:mist,borderRadius:15,gap:7}
});
