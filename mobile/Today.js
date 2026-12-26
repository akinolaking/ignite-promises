import {Artwork,artworkEnabled} from './artworkAssets';
import {sansFamily} from './typography';
import React, {useMemo, useRef, useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import {Glyph} from './Glyph';
import {moods} from '../modules/recommendations/index.mjs';
import {MoodFace, moodName} from './Feelings';
import {dayLabel, localDay, monthName, shiftDay} from './historyCalendar.mjs';
import {dashboardSummary, entryTime, firstJourneyEligible, weekEnding} from './recap.mjs';

export {MoodFace};

const ink='#11162B', blue='#4148E8', link='#343DD2', muted='#60677D', surface='#F1F3F9', white='#FFFFFF';
const quick=['worried','sad','tired','peaceful','grateful'];
const promise=moods.find(item=>item.ref==='Psalm 56:3');
const barColors=[white,'#D7DDFF','#B5C2FF'];
const pressed=({pressed})=>pressed&&s.pressed;
const elevated=process.env.EXPO_PUBLIC_PROMISES_DASHBOARD_V2==='true';
const refined=process.env.EXPO_PUBLIC_PROMISES_REFINEMENT_V4==='true';

function Section({title,action,label,press,busy}) {
  return <View style={s.section}>
    <Text style={s.heading} accessibilityRole="header">{title}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={label||action} onPress={press}
      disabled={busy} style={p=>[s.linkAction,pressed(p)]}>
      <Text style={s.link}>{action}</Text>
      <Glyph name="ChevronRight" size={16}/>
    </Pressable>
  </View>;
}

function Choices({onQuickCheck,go,busy}) {
  const {width,fontScale}=useWindowDimensions();
  const compact=(width-32)/fontScale<286;
  return <View style={s.choices}>
    {quick.map(id=><Pressable key={id} accessibilityRole="button" accessibilityLabel={moodName(id)}
      accessibilityHint="Check in with this feeling" disabled={busy}
      onPress={()=>onQuickCheck?onQuickCheck(id):go('check')}
      style={p=>[s.choice,compact&&s.largeChoice,pressed(p)]}>
      <MoodFace id={id} size={48}/>
      <Text style={[s.faceLabel,width<350&&s.narrowLabel]}>{moodName(id)}</Text>
    </Pressable>)}
  </View>;
}

function DailyPromise({onReadPromise,bookmarked,onBookmark,busy,selected,compact,dailyPassage}) {
  const foreground=compact?link:white;
  const displayed=selected||dailyPassage||promise;
  return <View style={[s.promise,compact&&s.compactPromise,elevated&&s.noVerticalMargin]}>
    <View style={s.row}>
      <Glyph name="BookOpen" size={19} color={foreground}/>
      <Text style={[s.small,compact?s.blue:s.white,s.grow]}>Your personal promise</Text>
      {!!onBookmark&&!selected&&<Pressable accessibilityRole="button" disabled={busy}
        accessibilityHint={bookmarked?'Psalm 56:3':undefined} accessibilityLabel={bookmarked?'Remove saved verse':'Save verse'} accessibilityState={{selected:!!bookmarked}}
        onPress={onBookmark} style={p=>[s.bookmark,pressed(p)]}>
        <Glyph name="Bookmark" color={foreground} filled={bookmarked}/>
      </Pressable>}
    </View>
    <Pressable onPress={onReadPromise} disabled={busy} accessibilityRole="button"
      accessibilityLabel="Read & pray" accessibilityHint={displayed.ref+' · '+displayed.verse} style={p=>[s.verse,compact&&s.compactRead,pressed(p)]}>
      <Text style={[s.verseText,compact&&s.compactVerse]}>{displayed.verse}</Text>
      <View style={s.readRow}>
        <Text style={[s.small,compact?s.blue:s.white]}>{displayed.ref}{(dailyPassage||displayed.scriptureEdition)&&displayed.version?' · '+displayed.version:''}</Text>
        <View style={s.row}><Text style={[s.body,compact?s.blue:s.white]}>Read &amp; pray</Text>
          <Glyph name="ArrowRight" color={foreground}/></View>
      </View>
    </Pressable>
  </View>;
}

function Week({summary,partial=false}) {
  const {width,fontScale}=useWindowDimensions();
  const narrow=(width-67)/fontScale<255;
  const first=summary.feelings[0];
  return <>
    <View style={s.weekTitle} accessibilityLiveRegion="polite">
      {first?<><Text style={s.emphasis}>{moodName(first.moodId)}</Text>
        <Text style={[s.small,s.white]}>{summary.count===1?'·  One check-in':'on '+first.count+' of '+summary.count+' check-in days'}</Text>
      </>:<Text style={[s.body,s.white]}>{partial?'No check-ins in available history.':'No check-ins in the last 7 days.'}</Text>}
    </View>
    <View style={s.weekDays}>
      {summary.days.map(({day,weekday,moodId})=><View key={day} style={s.weekDay} accessible
        accessibilityLabel={dayLabel(day)+', '+(moodId?moodName(moodId):'no check-in')}>
        <View style={s.dayIcon}>{moodId?<MoodFace id={moodId} inverse size={Math.min(35,(width-88)/7)}/>:
          <View style={s.emptyDay}><View style={s.dash}/></View>}</View>
        <Text style={s.weekLabel}>{weekday.slice(0,narrow?1:3)}</Text>
      </View>)}
    </View>
  </>;
}

function Month({summary,partial=false}) {
  const {width,fontScale}=useWindowDimensions();
  const compact=(width-88)/fontScale<226||summary.feelings.some(item=>moodName(item.moodId).length>11);
  if(!summary.count)return <View style={s.emptyMonth}>
    <Text style={s.total}>Your last 30 days</Text>
    <Text style={[s.small,s.white]}>{partial?'Older history is not loaded yet.':'Check in to see which feelings come up most often.'}</Text>
  </View>;
  return <View accessibilityLiveRegion="polite">
    <Text style={s.total}>{summary.count+(summary.count===1?' day':' days')+' checked in'}</Text>
    {summary.feelings.map(({moodId,count},i)=><View key={moodId} style={[s.stat,compact&&s.statColumn]}>
      <Text style={[s.small,s.white,!compact&&s.statName]}>{moodName(moodId)}</Text>
      <View style={[s.meterRow,compact&&s.fillWidth]}>
        <View style={s.track}><View style={[s.fill,{width:count/summary.count*100+'%',backgroundColor:barColors[i]}]}/></View>
        <Text style={[s.small,s.white,s.count]}>{count}</Text>
      </View>
    </View>)}
  </View>;
}

const ranges=['week','month'];
const localDayOfPeriod=(today,days)=>shiftDay(today,1-days);
function RecapCard({entries,today,go,busy,first,before,lockedCount}) {
  const {width}=useWindowDimensions();
  const pager=useRef(null);
  const [index,setIndex]=useState(0);
  const [pageWidth,setPageWidth]=useState(Math.min(width-40,512)-48);
  const summaries=useMemo(()=>ranges.map(range=>dashboardSummary(entries,range,today)),[entries,today]);
  const hasEntries=summaries[index].count>0;
  // The pagination cursor is the oldest loaded day. Only claim a whole
  // period if all days in the interval are within the loaded extent.
  const partial=refined&&((!!before&&before>localDayOfPeriod(today,index===0?7:30))||!!lockedCount);
  const historyPage=first?'history':'journey';
  function syncPage({nativeEvent:{contentOffset,layoutMeasurement}}) {
    const selected=contentOffset.x>=(layoutMeasurement.width||pageWidth)/2?1:0;
    if(index!==selected)setIndex(selected);
  }
  function measure({nativeEvent:{layout}}) {
    if(layout.width>0&&layout.width!==pageWidth){
      setPageWidth(layout.width);
      pager.current?.scrollTo({x:layout.width*index,animated:false});
    }
  }
  function choose(next) {
    setIndex(next);
    pager.current?.scrollTo({x:pageWidth*next,animated:true});
  }
  return <View style={[s.recap,elevated&&s.noVerticalMargin]}>
    <View style={s.recapHeader}>
      <Text style={s.cardTitle} accessibilityRole="header">Your feelings</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel="Recap period" style={s.segment}>
        {['7 days','30 days'].map((label,i)=><Pressable key={label} onPress={()=>choose(i)} disabled={busy}
          accessibilityRole="radio" accessibilityState={{checked:index===i,disabled:busy}} accessibilityLabel={label}
          hitSlop={{top:6,bottom:6}} style={p=>[s.period,width<350&&s.narrowPeriod,index===i&&s.chosen,pressed(p)]}>
          <Text style={[s.periodText,index===i&&s.blue]}>{label}</Text>
        </Pressable>)}
      </View>
    </View>
    <ScrollView ref={pager} horizontal pagingEnabled directionalLockEnabled scrollEnabled={!busy}
      showsHorizontalScrollIndicator={false} onLayout={measure} style={s.pager}
      onScrollEndDrag={syncPage} onMomentumScrollEnd={syncPage}>
      {summaries.map((summary,i)=><View key={ranges[i]} style={{width:pageWidth}}
        accessibilityElementsHidden={index!==i} importantForAccessibility={index===i?'auto':'no-hide-descendants'}>
        {i===0?<Week summary={summary} partial={partial&&index===i}/>:<Month summary={summary} partial={partial&&index===i}/>}
      </View>)}
    </ScrollView>
    {partial&&<Text style={[s.small,s.white]}>From available history · More in Journey</Text>}
    <View style={s.recapFooter}>
      <View style={s.dots} accessible={false}>
        {ranges.map((key,i)=><View key={key} style={[s.dot,index===i&&s.activeDot]}/>)}
      </View>
      <Pressable onPress={()=>go(hasEntries||partial?historyPage:'check')} disabled={busy}
        accessibilityRole="button" accessibilityLabel={hasEntries||partial?'View feeling history':'Start a check-in'}
        style={p=>[s.linkAction,pressed(p)]}>
        <Text style={[s.small,s.white]}>{hasEntries||partial?'View history':'Start a check-in'}</Text>
        <Glyph name="ArrowRight" size={17} color={white}/>
      </Pressable>
    </View>
  </View>;
}

function Activities({go,live,onGoLive,busy}) {
  const {width,fontScale}=useWindowDimensions();
  const compact=(width-48)/fontScale<303;
  const items=[
    ['Headphones','Music',()=>go('listen')],
    ['Radio',live?'Return to Live':'Go live',live?()=>go('live'):onGoLive||(()=>go('live')),
      live?'Return to Ignite Live':onGoLive?'Go live':'Join a live session'],
    ['BookHeart','Pray',()=>go('prayer')],
  ];
  return <View style={[s.activities,elevated&&s.noVerticalMargin]}>
    {items.map(([icon,name,press,label])=><Pressable key={icon} disabled={busy}
      onPress={press} accessibilityRole="button" accessibilityLabel={label||name}
      style={p=>[s.activity,compact&&s.column,pressed(p)]}>
      <Glyph name={icon} size={21}/>
      <Text style={[s.body,s.center,s.shrink]}>{name}</Text>
    </Pressable>)}
  </View>;
}

function SoFar({entry,first,openEntry,go,busy,synced,reading}) {
  const feeling=entry&&moodName(entry.moodId);
  const time=entryTime(entry?.createdAt);
  return <View>
    <Section title="Today so far" action="Open journey" label="Open my journey" press={()=>go('journey')} busy={busy}/>
    {entry?<Pressable accessibilityRole="button" accessibilityLabel={'Felt '+feeling.toLowerCase()+(time?' at '+time:'')}
      accessibilityHint="Open this check-in’s Promise"
      disabled={busy} onPress={()=>openEntry(entry)} style={pressed}>
      <View style={s.event}>
        <Glyph name="Heart" color={muted}/>
        <Text style={[s.eventText,s.grow]}>{'Felt '+feeling.toLowerCase()}</Text>
        {!!time&&<Text style={s.time}>{time}</Text>}
      </View>
      {first&&<View style={s.saved}>
        <Glyph name="Check" size={17}/>
        <Text style={s.link}>{synced?'Saved to your journey':'Saved for this session'}</Text>
      </View>}
    </Pressable>:<Pressable onPress={()=>go('check')} disabled={busy} accessibilityRole="button"
      accessibilityLabel={first?'Start your first check-in':'Check in for today'}
      style={p=>[s.event,s.first,pressed(p)]}>
      <Glyph name="CalendarDays" color={muted} size={24}/>
      <Text style={[s.body,s.soft,s.grow]}>{first?'Your first check-in will appear here.':'No check-in yet today.'}</Text>
    </Pressable>}
    {!!reading&&<Pressable accessibilityRole="button" accessibilityLabel={'Read '+reading.title}
      onPress={reading.onOpen}
      disabled={busy} style={p=>[s.event,pressed(p)]}>
      <Glyph name="BookOpen" color={muted}/>
      <View style={[s.row,s.grow,s.reading]}>
        <Text style={[s.eventText,s.grow]}>{'Read '+reading.title}</Text>
        <Text style={s.time}>{entryTime(reading.createdAt)}</Text>
      </View>
    </Pressable>}
  </View>;
}

function Shortcuts({go,busy,partner,staff,hasDraft}){
  const items=[
    hasDraft&&['NotebookPen','Continue reflection','offlineDraft'],
    partner&&['HeartHandshake','Prayer partners','partners'],
    ['Bookmark','Saved verses','savedVerses'],
    ['BookOpen','Explore faith','explore'],
    ['Bell','Reminders','reminders'],
    staff&&['LayoutGrid','Mobile Console','staff']
  ].filter(Boolean);
  return <View style={[s.shortcuts,elevated&&s.noVerticalMargin]}>
    {items.map(([icon,label,route],i)=><Pressable key={route} accessibilityRole="button" accessibilityLabel={label}
      onPress={()=>go(route)} disabled={busy} style={p=>[s.quickRow,i>0&&s.divide,pressed(p)]}>
      <View style={s.quickIcon}><Glyph name={icon} size={19}/></View>
      <Text style={[s.body,s.grow]}>{label}</Text>
      <Glyph name="ChevronRight" color={muted} size={17}/>
    </Pressable>)}
  </View>;
}

export function Today({partner=false,staff=false,hasDraft=false,signedIn=false,name='',entries=[],go,open,openEntry,live=false,miniPlayer,showScore=true,busy=false,
  onQuickCheck,onEditProfile,onGoLive,promise:selected,bookmarked,onBookmark,onReadPromise,before,lockedCount,dailyPassage,
  synced=true,today=localDay(),reading,devotional,notificationEnabled=false,notificationCount=null,spiritualLinks}) {
  const {width}=useWindowDimensions();
  const hour=new Date().getHours();
  const greeting=hour<12?'morning':hour<18?'afternoon':'evening';
  const firstName=name?.trim().split(/\s+/)[0];
  const saved=entries.find(row=>row.day===today);
  const first=firstJourneyEligible(entries,today,lockedCount,before);
  const read=onReadPromise||(()=>open?open(promise.id):go('psalm'));
  const inspect=openEntry||(entry=>open?open(entry.moodId,entry):go('journey'));
  const verse=<DailyPromise selected={selected} dailyPassage={dailyPassage} compact={showScore} onReadPromise={selected&&saved?()=>inspect(saved):read}
    onBookmark={onBookmark} bookmarked={bookmarked} busy={busy}/>;
  return <View style={[s.page,elevated&&s.elevatedPage]}>
    <View style={[s.welcome,elevated&&s.elevatedWelcome]}>
      <View style={s.grow}>
        <Text style={[s.small,s.soft]}>{dayLabel(today)}</Text>
        <Text accessibilityRole="header" style={[s.greeting,width<350&&s.narrowGreeting,elevated&&(width<350?s.smallGreeting:s.refinedGreeting)]}>
          {'Good '+greeting+(firstName?', '+firstName:'')}
        </Text>
      </View>
      {signedIn&&<Pressable accessibilityRole="button" accessibilityLabel={notificationEnabled?('Notifications'+(notificationCount===null?'':notificationCount?' · '+notificationCount+' unread':' · No unread')):'Recent activity'} disabled={busy}
        onPress={()=>go(notificationEnabled?'notifications':'activity')} style={p=>[s.bell,pressed(p)]}><Glyph name="Bell" size={21} color={ink}/>
        {notificationEnabled&&notificationCount>0&&<View style={s.notificationBadge}><Text style={s.notificationCount}>{notificationCount>99?'99+':notificationCount}</Text></View>}
      </Pressable>}
      <Pressable accessibilityRole="button" disabled={busy} accessibilityLabel={onEditProfile?'Edit profile':'Your account'}
        onPress={onEditProfile||(()=>go('you'))} style={p=>[s.avatar,pressed(p)]}>
        {firstName?<Text style={s.initial}>{Array.from(firstName)[0].toLocaleUpperCase()}</Text>:
          <Glyph name="UserRound" size={22}/>}
        <View style={s.edit}><Glyph name="Pencil" size={10} strokeWidth={2} color={white}/></View>
      </Pressable>
    </View>
    {!refined&&devotional}
    {elevated?<View style={s.feelingFold}>
      <Section title="How are you feeling?" action="Check in" press={()=>go('check')} busy={busy}/>
      <Choices go={go} onQuickCheck={onQuickCheck} busy={busy}/>
    </View>:<>
      <Section title="How are you feeling?" action="Check in" press={()=>go('check')} busy={busy}/>
      <Choices go={go} onQuickCheck={onQuickCheck} busy={busy}/>
    </>}
    {showScore?<RecapCard today={today} entries={entries} go={go} busy={busy} first={first} before={before} lockedCount={lockedCount}/>:verse}
    <Activities go={go} live={live} onGoLive={onGoLive} busy={busy}/>
    {showScore&&verse}
    {selected&&bookmarked&&<View style={s.savedVerse}>
      <Pressable accessibilityRole="button" accessibilityLabel={'Saved verse, '+promise.ref}
        style={p=>[s.grow,s.row,{minHeight:44},pressed(p)]} onPress={read} disabled={busy}>
        <Text style={s.link}>{'Saved     ·     '+promise.ref}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Remove saved verse" disabled={busy}
        onPress={onBookmark} style={p=>[s.bookmark,pressed(p)]}>
        <Glyph name="Bookmark" color={blue} filled/>
      </Pressable>
    </View>}
    <SoFar entry={saved} first={first} go={go} openEntry={inspect} busy={busy} synced={synced}
      reading={reading?.day===today?reading:null}/>
    {refined&&devotional}
    {spiritualLinks}
    {signedIn&&<Shortcuts go={go} busy={busy} partner={partner} staff={staff} hasDraft={hasDraft}/>}
    {miniPlayer}
  </View>;
}

export function FirstJourney({entries=[],today=localDay(),go,busy,onQuickCheck,openEntry,onReflect,onHistory,
  bookmarked,onReadPromise}) {
  const {width,fontScale}=useWindowDimensions();
  const entry=entries.find(row=>row.day===today);
  const days=weekEnding(today);
  const first=days[0].day;
  const range=Number(first.slice(8))+(first.slice(0,7)===today.slice(0,7)?'':' '+monthName(first).slice(0,3))+' – '+Number(today.slice(8));
  const inspect=()=>openEntry(entry);
  return <View style={[s.page,s.journey]}>
    <View style={s.row}>
      <View style={s.grow}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to Today" disabled={busy}
          onPress={()=>go('today')} style={p=>[s.back,pressed(p)]}>
          <Glyph name="ChevronLeft" size={22} color={ink}/>
        </Pressable>
      </View>
      <Text style={[s.heading,s.center]} accessibilityRole="header">Journey</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="History" disabled={busy}
        accessibilityHint="Browse the calendar, journal, music and Scripture"
        onPress={onHistory||(()=>go('history'))} style={p=>[s.grow,s.linkAction,pressed(p)]}>
        {width/fontScale<245?<Glyph name="CalendarDays" size={21}/>:<Text style={s.link}>History</Text>}
      </Pressable>
    </View>
    <View style={s.month}>
      <Text style={[s.dateTitle,s.shrink]}>{monthName(today)}</Text>
      <Text style={[s.small,s.soft]}>{range}</Text>
    </View>
    <View style={s.calendar}>
      {days.map(item=><View key={item.day} accessible accessibilityLabel={dayLabel(item.day)}
        style={[s.date,width/fontScale<265&&s.wrapDate,item.day===today&&s.current]}>
        <Text style={[s.dateLetter,item.day===today&&s.white]}>{item.weekday[0]}</Text>
        <Text style={[s.body,item.day===today&&s.white]}>{Number(item.day.slice(8))}</Text>
      </View>)}
    </View>
    <Text style={[s.body,s.soft,s.when]}>{dayLabel(today)}</Text>
    <Text style={s.question}>{entry?'Your first check-in':'How are you feeling?'}</Text>
    {entry?<><Pressable accessibilityRole="button" disabled={busy} onPress={inspect}
      accessibilityLabel={moodName(entry.moodId)+(entryTime(entry.createdAt)?' at '+entryTime(entry.createdAt):'')}
      accessibilityHint="Open this check-in’s Promise" style={p=>[s.firstEntry,pressed(p)]}>
      <MoodFace id={entry.moodId} size={48}/>
      <View style={[s.grow,s.detail]}>
        <Text style={s.heading}>{moodName(entry.moodId)}</Text>
        {!!entryTime(entry.createdAt)&&<Text style={[s.small,s.soft]}>{entryTime(entry.createdAt)}</Text>}
      </View>
      <Glyph name="ChevronRight" size={17}/>
    </Pressable>
    <Text style={[s.body,s.soft,s.description]}>Read the verse for this check-in or write a few words about your day.</Text>
    </>:<>
      {artworkEnabled&&<Artwork id="journey-notebook" style={{height:80,width:80,borderRadius:16,alignSelf:"center"}}/>}<Text style={[s.intro,s.soft]}>Choose a feeling to start your Journey.</Text>
      <Choices go={go} onQuickCheck={onQuickCheck} busy={busy}/>
    </>}
    <View style={s.footer}>
      {bookmarked&&<Pressable onPress={onReadPromise} disabled={busy} accessibilityRole="button"
        accessibilityLabel={'Saved verse, '+promise.ref} style={p=>[s.savedVerse,pressed(p)]}>
        <Text style={[s.link,s.grow]}>{'Saved     ·     '+promise.ref}</Text><Glyph name="ChevronRight" size={17}/>
      </Pressable>}
      <Pressable accessibilityRole="button" disabled={busy} accessibilityLabel={entry?'Write a reflection':'See all feelings'}
        onPress={entry?()=>onReflect?onReflect(entry):inspect():()=>go('check')}
        style={p=>[s.action,entry&&s.current,pressed(p)]}>
        <Text style={[s.actionText,entry&&s.white]}>{entry?'Write a reflection':'See all feelings'}</Text>
      </Pressable>
    </View>
  </View>;
}

const text={fontFamily:sansFamily,fontWeight:'400',color:ink,letterSpacing:-.3};
const serif={fontFamily:'Newsreader',fontWeight:'400',letterSpacing:-.7,color:ink};
const body={...text,fontSize:15,lineHeight:21};
const small={...text,fontSize:14,lineHeight:20};
const row={flexDirection:'row',alignItems:'center'};
const card={backgroundColor:blue,borderRadius:24,minHeight:207,marginVertical:24,paddingHorizontal:20};
const s=StyleSheet.create({
  page:{width:'100%',maxWidth:512,alignSelf:'center',paddingHorizontal:4,paddingTop:12},
  row:{...row,gap:9},grow:{flex:1},shrink:{flexShrink:1},center:{textAlign:'center'},
  white:{color:white},soft:{color:muted},blue:{color:link},pressed:{opacity:.68},
  body,small,heading:{...text,fontSize:18,lineHeight:24,letterSpacing:-.6,flexShrink:1},
  bell:{width:44,height:44,alignItems:'center',justifyContent:'center'},
  shortcuts:{marginVertical:18,borderColor:'#E2E4EE',borderWidth:1,borderRadius:20,paddingHorizontal:16,backgroundColor:white},
  quickRow:{...row,gap:12,minHeight:60,paddingVertical:10},
  quickIcon:{height:36,width:36,borderRadius:12,backgroundColor:surface,alignItems:'center',justifyContent:'center'},
  divide:{borderTopWidth:1,borderTopColor:'#EDF0F6'},
  welcome:{...row,justifyContent:'space-between',gap:12,marginBottom:14},
  greeting:{...text,fontSize:27,lineHeight:34,letterSpacing:-1.15,marginTop:7},
  narrowGreeting:{fontSize:23,letterSpacing:-.8},
  // Keep existing cards and order; spacing scales naturally with content.
  elevatedPage:{gap:24,paddingTop:14,paddingBottom:10},
  elevatedWelcome:{marginBottom:0},
  feelingFold:{gap:4,paddingBottom:4},
  noVerticalMargin:{marginVertical:0},
  refinedGreeting:{fontSize:27*.85,lineHeight:34*.85,letterSpacing:-.9},
  smallGreeting:{fontSize:23*.85,lineHeight:34*.85,letterSpacing:-.7},
  notificationBadge:{position:'absolute',top:1,right:0,minWidth:18,height:18,borderRadius:9,backgroundColor:blue,alignItems:'center',justifyContent:'center',paddingHorizontal:3},
  notificationCount:{...text,color:white,fontSize:10,lineHeight:14},
  avatar:{alignItems:'center',justifyContent:'center',width:50,minHeight:50,borderRadius:25,backgroundColor:'#E8EBFF'},
  initial:{...serif,color:link,fontSize:21.6,letterSpacing:-.5},
  edit:{position:'absolute',bottom:-1,right:-1,backgroundColor:ink,borderRadius:11,borderWidth:2,borderColor:white,
    width:21,height:21,justifyContent:'center',alignItems:'center'},
  section:{...row,justifyContent:'space-between',flexWrap:'wrap',minHeight:44,columnGap:10},
  linkAction:{...row,gap:5,minHeight:44,justifyContent:'flex-end'},
  link:{...small,color:link,flexShrink:1},
  choices:{...row,flexWrap:'wrap',marginHorizontal:-8,marginTop:8,justifyContent:'center',rowGap:16},
  choice:{alignItems:'center',width:'20%',gap:9},
  largeChoice:{minWidth:'33%',flexGrow:1,flexBasis:85},
  faceLabel:{...text,fontSize:13.5,lineHeight:19,textAlign:'center'},
  narrowLabel:{fontSize:13},
  promise:{...card,paddingTop:10,paddingBottom:25,paddingHorizontal:21},
  bookmark:{width:44,height:44,justifyContent:'center',alignItems:'center',marginRight:-7},
  verse:{flexGrow:1,justifyContent:'space-between',paddingTop:10,gap:18},
  verseText:{...serif,fontSize:22.5,lineHeight:30,color:white,maxWidth:292},
  readRow:{...row,flexWrap:'wrap',gap:8,justifyContent:'space-between'},
  compactPromise:{backgroundColor:'#F0F2FF',marginTop:0,marginBottom:15,minHeight:0,paddingTop:12,paddingBottom:15,borderRadius:19},
  compactRead:{paddingTop:3,gap:9},
  compactVerse:{fontSize:19,lineHeight:26,color:ink,maxWidth:'100%'},
  recap:{...card,paddingTop:14,paddingBottom:4,marginVertical:18,elevation:3,
    shadowColor:'#222993',shadowOpacity:.16,shadowOffset:{width:0,height:5},shadowRadius:10},
  pager:{flexGrow:0,minHeight:116},
  recapFooter:{...row,justifyContent:'space-between',flexWrap:'wrap',gap:6},
  dots:{...row,gap:5},dot:{height:6,width:6,borderRadius:4,backgroundColor:'#9199FF'},
  activeDot:{width:17,backgroundColor:white},
  emptyMonth:{paddingTop:10,gap:6},
  recapHeader:{...row,justifyContent:'space-between',gap:10,flexWrap:'wrap',marginRight:-2},
  cardTitle:{...text,fontSize:16,lineHeight:23,color:white},
  segment:{...row,flexWrap:'wrap',padding:3,backgroundColor:'#2F36BC',borderRadius:20},
  period:{minHeight:32,minWidth:67,paddingHorizontal:10,borderRadius:16,alignItems:'center',justifyContent:'center'},
  narrowPeriod:{minWidth:58,paddingHorizontal:5},
  periodText:{...text,fontSize:13.5,lineHeight:19,color:white,textAlign:'center'},
  chosen:{backgroundColor:white},
  weekTitle:{flexDirection:'row',alignItems:'baseline',flexWrap:'wrap',columnGap:10,marginTop:10,minHeight:35,justifyContent:'flex-start'},
  emphasis:{...serif,fontSize:23,lineHeight:32,color:white,letterSpacing:-.8},
  weekDays:{...row,marginTop:8},
  weekDay:{flex:1,alignItems:'center',gap:7},
  dayIcon:{height:35,alignItems:'center',justifyContent:'center'},
  emptyDay:{height:25,width:25,borderRadius:13,backgroundColor:'#5C64F0',alignItems:'center',justifyContent:'center'},
  dash:{height:1.5,width:7,backgroundColor:white,borderRadius:1},
  weekLabel:{...text,fontSize:12.5,lineHeight:18,color:white,textAlign:'center'},
  total:{...serif,fontSize:19,lineHeight:25,letterSpacing:-.55,marginTop:7,marginBottom:3,color:white},
  stat:{...row,minHeight:27,gap:6},
  statColumn:{flexDirection:'column',alignItems:'flex-start',marginTop:8},
  statName:{width:84},meterRow:{...row,flex:1,gap:10},
  fill:{height:7,borderRadius:4},
  track:{flex:1,height:7,borderRadius:4,backgroundColor:'#6068EF'},
  count:{minWidth:26,textAlign:'right'},fillWidth:{width:'100%',flex:0},
  activities:{...row,alignItems:'stretch',gap:9,marginBottom:20},
  activity:{...row,gap:9,justifyContent:'center',minHeight:52,flex:1,borderRadius:16,backgroundColor:surface,padding:6},
  column:{flexDirection:'column',gap:5},
  event:{...row,paddingHorizontal:3,gap:17,minHeight:51},
  first:{paddingHorizontal:12,gap:13,minHeight:63,backgroundColor:surface,borderRadius:16},
  eventText:{...text,fontSize:15.5,lineHeight:22},
  time:{...text,fontSize:13.5,lineHeight:19,color:muted},
  reading:{minHeight:51,borderTopColor:'#DCE0EB',borderTopWidth:1},
  saved:{...row,paddingLeft:44,gap:9,minHeight:38},

  journey:{flexGrow:1,paddingTop:6,paddingBottom:10},
  back:{height:44,width:44,alignItems:'center',justifyContent:'center',backgroundColor:surface,borderRadius:22},
  month:{...row,marginTop:37,justifyContent:'space-between',flexWrap:'wrap',gap:12},
  dateTitle:{...serif,fontSize:22,lineHeight:30},
  calendar:{...row,justifyContent:'space-between',flexWrap:'wrap',rowGap:6,marginTop:23},
  date:{width:'12%',borderRadius:22,minHeight:75,justifyContent:'center',alignItems:'center',gap:10,paddingVertical:8},
  current:{backgroundColor:blue},wrapDate:{width:'24%'},
  dateLetter:{...text,fontSize:13,lineHeight:18,color:muted},
  when:{marginTop:45},question:{...serif,fontSize:23,lineHeight:31,marginTop:22},
  firstEntry:{...row,paddingHorizontal:18,marginTop:22,gap:20,minHeight:114,paddingVertical:12,
    backgroundColor:'#F0F2FF',borderRadius:21},
  detail:{gap:8},description:{lineHeight:24,marginTop:35},
  intro:{...text,fontSize:16,lineHeight:22,marginTop:17,marginBottom:33},
  footer:{marginTop:'auto',paddingTop:16,gap:9},
  action:{backgroundColor:surface,minHeight:55,borderRadius:28,alignItems:'center',justifyContent:'center',padding:10},
  actionText:{...text,fontSize:16,lineHeight:22,textAlign:'center'},
  savedVerse:{...row,minHeight:44,paddingHorizontal:20,borderRadius:15,backgroundColor:surface},
});
