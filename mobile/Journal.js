import {Artwork,artworkEnabled} from './artworkAssets';
import {sansFamily} from './typography';
import React, {useEffect, useMemo, useState} from 'react';
import {Alert, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View} from 'react-native';
import Feather from './ScreenIcon';
import Svg, {Defs, LinearGradient, Path, Stop} from 'react-native-svg';
import {chooseReading} from '../modules/recommendations/index.mjs';
import {downloadJourney, recap, periods, recapPrompt, feelingNames, filterJourney} from '../modules/journey/index.mjs';
import {MoodMark, MoodPair, WeekStrip, moodName, moodColour, moodPhrase} from './Feelings';
import {bounds, caption, dateStatus, dayLabel, daysInMonth, indexDays, monthName, monthRows, moveWindow, shiftDay, validDay} from './historyCalendar.mjs';

const blue='#4148E8', ink='#11162B', soft='#60677D', pale='#F1F3F9';
const modes=['week','month','year'];
const shortDate = day => Number(day.slice(8))+' '+monthName(day).slice(0,3)+' '+day.slice(0,4);
const titleCase = text => text[0].toUpperCase()+text.slice(1);
const moodIds=entry=>entry.context?.moodIds?.length?entry.context.moodIds:[entry.moodId];

function Selection({label,items,value,onChange,busy,period=false}) {
  return <View style={period?s.mode:s.segment} accessibilityRole="radiogroup" accessibilityLabel={label}>
    {items.map(([key,name])=><Pressable accessibilityRole="radio" key={key}
      accessibilityState={{checked:key===value,disabled:busy}} onPress={()=>onChange(key)} disabled={busy}
      style={[s.chip,period&&s.modeItem,key===value&&s.selected]}>
      <Text style={[s.actionText,key===value&&s.blue]}>{name}</Text>
    </Pressable>)}
  </View>;
}

function Month({cursor,pick,index,status}) {
  return <View>
    <View style={s.row}>
      {['M','T','W','T','F','S','S'].map((letter,i)=><Text key={i} style={[s.note,s.dayName]}>{letter}</Text>)}
    </View>
    {monthRows(cursor).map((row,i)=><View style={s.row} key={i}>
      {row.map((day,j)=>{
        if(!day)return <View style={s.cell} key={j}/>;
        const selected=day===cursor, entry=index.get(day), availability=status(day);
        const label=dayLabel(day)+(entry?', '+moodName(entry.moodId):availability==='available'?', no entry':availability==='unloaded'?', earlier history':availability==='locked'?', outside your plan':', future day');
        return <Pressable key={day} style={s.cell} onPress={()=>pick(day)} accessibilityRole="button" accessibilityLabel={label}
          disabled={availability!=='available'} accessibilityState={{selected,disabled:availability!=='available'}}>
          <View style={[s.date,selected&&s.current]}>
            <Text style={[s.dateText,availability!=='available'&&s.muted,selected&&s.light]}>{Number(day.slice(8))}</Text>
            {entry&&<View style={[s.dayDot,{backgroundColor:selected?'white':moodColour(entry.moodId)}]}/>}
            {availability==='locked'&&<Feather name="lock" color={soft} size={11}/>}
            {availability==='unloaded'&&<Feather name="more-horizontal" color={soft} size={12}/>}
          </View>
        </Pressable>;
      })}
    </View>)}
  </View>;
}

// One path per colour, with one dash per day. The view exposes a month and
// its saved-day count as one accessible action, not hundreds of tiny targets.
function Year({cursor,openMonth,index,status}) {
  const year=cursor.slice(0,4);
  const saved=[...index.keys()].filter(day=>day.slice(0,4)===year).length;
  return <View>
    <Text style={[s.note,s.total]}>{saved} saved {saved===1?'day':'days'}</Text>
    <View style={s.row}>
      <Text style={[s.note,s.monthLabel]}>Day</Text>
      <View style={s.legend}>{[1,5,10,15,20,25,31].map(n=><Text key={n} style={s.small}>{n}</Text>)}</View>
    </View>
    {Array.from({length:12},(_,i)=>{
      const first=year+'-'+String(i+1).padStart(2,'0')+'-01';
      const length=daysInMonth(first), last=shiftDay(first,length-1);
      const paths=new Map();
      let count=0;
      for(let d=0;d<length;d++) {
        const date=shiftDay(first,d),entry=index.get(date);
        if(entry)count++;
        const colour=entry?moodColour(entry.moodId):status(date)==='available'?'#E2E4EE':'#F4F6FA';
        paths.set(colour,(paths.get(colour)||'')+'M'+(d*10+5)+' 4v8');
      }
      const locked=status(last)==='locked',future=status(first)==='future';
      const label=monthName(first)+' '+year+(locked?', outside your plan':future?', future month':
        ', '+count+' saved '+(count===1?'day':'days'));
      return <Pressable key={first} accessibilityRole="button" accessibilityLabel={label}
        disabled={locked||future} accessibilityState={{disabled:locked||future}}
        style={s.month} onPress={()=>openMonth(first,last)}>
        <Text style={[s.monthLabel,s.note,!locked&&!future&&s.blue]}>{monthName(first).slice(0,3)}</Text>
        <View style={s.grow}>
          <Svg width="100%" height={16} viewBox="0 0 310 16" preserveAspectRatio="none" accessible={false}>
            {[...paths].map(([colour,d])=><Path key={colour} stroke={colour} strokeWidth={6} strokeLinecap="round" fill="none" d={d}/>)}
          </Svg>
        </View>
        {locked?<Feather name="lock" size={12} color={soft}/>:<Text style={[s.small,s.yearCount]}>{count||''}</Text>}
      </Pressable>;
    })}
    <Text style={[s.small,s.center]}>Each colour marks a saved feeling.</Text>
  </View>;
}

function Calendar({today,entries,view,update,pro,before,busy,load,open}) {
  const scale=modes.includes(view.scale)?view.scale:'week';
  const status=id=>dateStatus(id,today,pro,before);
  const valid=id=>validDay(id)&&status(id)==='available';
  const selected=valid(view.selected)?view.selected:today;
  const end=scale==='week'&&valid(view.weekEnd)&&view.weekEnd>=selected&&shiftDay(view.weekEnd,-6)<=selected?view.weekEnd:selected;
  const anchor=scale==='week'?end:selected;
  const index=useMemo(()=>indexDays(entries),[entries]);
  const item=index.get(selected);
  const firstVisible=shiftDay(today,-29);
  async function change(next,focus) {
    if(busy)return;
    if(focus>today)focus=today;
    if(!pro&&focus<firstVisible)focus=firstVisible;
    const from=bounds(focus,next).from;
    if(pro&&before&&before>from&&!await load(from))return;
    update({scale:next,selected:focus,weekEnd:next==='week'?focus:null});
  }
  const previous=moveWindow(anchor,scale,-1), next=moveWindow(anchor,scale,1);
  const canGoBack=pro||bounds(previous,scale).to>=firstVisible;
  const canGoForward=bounds(anchor,scale).to<today;
  const pick=day=>{if(!busy)update({selected:day,weekEnd:scale==='week'?end:null});};
  const skip=(target,allowed,direction)=><Pressable onPress={()=>change(scale,target)} accessibilityRole="button"
    accessibilityLabel={(direction==='left'?'Previous ':'Next ')+scale} disabled={!allowed||busy} style={s.nav}>
    <Feather name={'chevron-'+direction} size={23} color={allowed?blue:'#B4BED3'}/>
  </Pressable>;
  return <>
    <Selection label="Calendar view" period items={modes.map(m=>[m,titleCase(m)])} value={scale}
      busy={busy} onChange={mode=>change(mode,mode==='week'&&mode===scale?anchor:selected)}/>
    <View style={s.row}>
      {skip(previous,canGoBack,'left')}
      <Text style={[s.heading,s.grow,s.center]} accessibilityLiveRegion="polite">{caption(anchor,scale)}</Text>
      {skip(next,canGoForward,'right')}
    </View>
    {scale==='week'?<WeekStrip end={end} selected={selected} index={index} pick={pick} status={status}/>:
      scale==='month'?<Month cursor={selected} index={index} status={status} pick={pick}/>:
        <Year cursor={selected} index={index} status={status} openMonth={(first,last)=>{
          const entry=entries.find(e=>e.day>=first&&e.day<=last);
          change('month',selected>=first&&selected<=last?selected:entry?.day||first);
        }}/>}
    {scale==='year'&&<Pressable accessibilityRole="button" style={s.softButton} disabled={busy} onPress={()=>change('month',selected)}>
      <Text style={s.link}>Open {monthName(selected)}</Text>
    </Pressable>}
    {selected!==today&&<Pressable accessibilityRole="button" style={s.flat} disabled={busy} onPress={()=>change(scale,today)}>
      <Text style={s.link}>Today</Text>
    </Pressable>}
    {scale!=='year'&&<View style={s.focus}>
      {item?<Pressable accessibilityRole="button" accessibilityHint="Open this saved Promise"
        style={s.openDay} disabled={busy} onPress={()=>open(item.moodId,item)}>
        <MoodPair ids={moodIds(item)} size={scale==='week'?90:45}/>
        <Text style={[s.heading,s.center]}>{item.context?.ownFeeling?feelingNames(item,moodName):moodPhrase(moodIds(item))}</Text>
        <Text style={[s.note,s.center]}>{selected===today?'Today':dayLabel(selected)}   ·   {item.ref}</Text>
      </Pressable>:<>
        <Text style={s.note}>{selected===today?'Today':dayLabel(selected)}</Text>
        <Text style={[s.label,s.center]}>{entries.length?'No check-in on this day.':'Save a Promise to see it here.'}</Text>
      </>}
    </View>}
  </>;
}

// Keep up to four of the most frequent shapes in the arrangement from the
// weekly recap. Every selected feeling and its count also appears in text.
function RecapMarks({feelings}) {
  const {width}=useWindowDimensions();
  const scale=Math.min(1,(width-48)/260);
  const points=[
    [[64,16,132]],
    [[18,30,135],[99,74,135]],
    [[0,12,131],[121,0,133],[50,84,136]],
    [[0,12,131],[121,0,133],[50,84,136],[152,93,83]],
  ];
  const positions=points[Math.min(4,feelings.length)-1];
  return <View style={{width:260*scale,height:(feelings.length===1?155:220)*scale,alignSelf:'center'}}
    importantForAccessibility="no-hide-descendants" accessible={false}>
    {positions.map(([x,y,size],i)=><View key={feelings[i].moodId} style={{position:'absolute',left:x*scale,top:y*scale}}>
      <MoodMark id={feelings[i].moodId} size={size*scale}/>
    </View>)}
  </View>;
}

function Recap({entries,day,period,busy,change,open}) {
  const summary=useMemo(()=>recap(entries,period,day),[entries,period,day]);
  const [list,setList]=useState(false);
  return <>
    <Text style={[s.note,s.center]}>{period==='week'?caption(day,'week'):shortDate(summary.from)+' – '+shortDate(summary.to)}</Text>
    <Text style={[s.heading,s.center]} accessibilityRole="header" accessibilityLiveRegion="polite">
      You checked in on {summary.count} {summary.count===1?'day':'days'}
    </Text>
    {!!summary.feelings.length&&<RecapMarks feelings={summary.feelings}/>}
    <View style={s.counts}>
      {summary.feelings.map(item=><View style={s.count} key={item.moodId}>
        <MoodMark id={item.moodId}/><Text style={[s.label,s.grow]}>{moodName(item.moodId)}</Text>
        <Text style={s.note}>{item.count} {item.count===1?'day':'days'}</Text>
      </View>)}
    </View>
    {summary.feelings.reduce((n,item)=>n+item.count,0)>summary.count&&
      <Text style={[s.note,s.center]}>Some days have more than one feeling.</Text>}
    {!!summary.count&&<Pressable accessibilityRole="button" accessibilityState={{expanded:list}} style={s.softButton} onPress={()=>setList(!list)}>
      <Text style={s.link}>{list?'Hide saved days':'See the days I saved'}</Text>
    </Pressable>}
    {list&&entries.filter(e=>e.day>=summary.from&&e.day<=summary.to).map(e=>
      <Entry key={e.day} item={e} open={open} busy={busy}/>)}
    {!!summary.reference&&<Text style={s.note}>Most recent reading · {summary.reference}</Text>}
    <Text style={s.label}>{recapPrompt(summary,moodName)}</Text>
    <Selection label="Recap period" items={Object.entries(periods)} value={period} busy={busy} onChange={change}/>
  </>;
}

function Entry({item,open,busy}) {
  return <Pressable style={s.entry} onPress={()=>open(item.moodId,item)} disabled={busy} accessibilityRole="button">
    <MoodPair ids={moodIds(item)} size={35}/>
    <View style={s.grow}>
      <Text style={s.label}>{feelingNames(item,moodName)}</Text>
      <Text style={s.note}>{item.ref}{item.reflection?' · Reflection':''}</Text>
      <Text style={s.small}>{shortDate(item.day)}</Text>
    </View>
    <Feather name="chevron-right" color={blue} size={20}/>
  </Pressable>;
}

function Scripture({item,day,open,busy}) {
  const source=chooseReading(item.moodId,[],undefined,item.ref);
  return <View style={s.result}>
    <Text style={s.note}>{item.day===day?'Today':dayLabel(item.day)+', '+item.day.slice(0,4)}</Text>
    <Text style={s.heading}>{item.ref}</Text>
    {!!source?.verse&&<Text selectable style={s.excerpt}>{source.verse}</Text>}
    <Pressable accessibilityRole="button" accessibilityLabel={'Read again · '+item.ref} disabled={busy}
      style={s.read} onPress={()=>open(item.moodId,item)}>
      <Text style={s.link}>Read again</Text><Feather name="chevron-right" size={20} color={blue}/>
    </Pressable>
  </View>;
}

function Reflection({item,open,busy}) {
  return <View style={s.result}>
    <Text style={s.label}>{dayLabel(item.day)}, {item.day.slice(0,4)}</Text>
    <View style={s.marks}>
      <MoodPair ids={moodIds(item)} size={30}/>
      <Text style={[s.note,s.grow]}>{feelingNames(item,moodName)}   ·   {item.ref}</Text>
    </View>
    {!!item.reflection&&<Text selectable style={s.excerpt}>{item.reflection}</Text>}
    <Pressable accessibilityRole="button" style={s.read} disabled={busy} onPress={()=>open(item.moodId,item)}>
      <Text style={s.link}>Read entry</Text><Feather name="chevron-right" color={blue} size={20}/>
    </Pressable>
  </View>;
}

function Song({item,onListen,busy,day}) {
  return <View style={s.song}>
    <Text style={s.label}>{item.day===day?'Today':dayLabel(item.day)+', '+item.day.slice(0,4)}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={'Listen to '+item.title+' by '+item.artist}
      style={s.cover} onPress={()=>onListen(item.key)} disabled={busy}>
      <View style={s.sky} pointerEvents="none" accessible={false}>
        <Svg width="100%" height="100%" viewBox="0 0 354 194" preserveAspectRatio="xMidYMid slice">
          <Defs><LinearGradient id="lake" x1="0%" y1="0%" x2="0%" y2="100%">
            <Stop offset="0%" stopColor="#213369"/><Stop offset="100%" stopColor="#6575C9"/>
          </LinearGradient></Defs>
          <Path fill="url(#lake)" d="M0 0H354V194H0Z"/>
          <Path fill="#92A4E0" d="M217 66a33 33 0 1 0 66 0a33 33 0 1 0-66 0"/>
          <Path fill="#F6F6FF" d="M223 66a27 27 0 1 0 54 0a27 27 0 1 0-54 0"/>
          <Path fill="#43599B" d="M0 90L43 112L79 97L161 124L217 108L247 117L354 89V168H0Z"/>
          <Path fill="#BFCBED" d="M0 106L101 122L143 141L220 126L354 135V163H0Z"/>
          <Path fill="#202E62" d="M0 117Q65 153 138 138L219 145L317 125L354 113V194H0Z"/>
          <Path fill="#121C40" d="M0 133L44 139L115 166L172 172L227 152L275 153L354 128V194H0Z"/>
        </Svg>
      </View>
      <View style={s.track}>
        <Text style={[s.heading,s.light]}>{item.title}</Text>
        <Text style={[s.note,s.light]}>{item.artist}</Text>
      </View>
      <View style={s.play}><Feather name="play" size={24} color={ink}/></View>
    </Pressable>
  </View>;
}

function Music({items,onListen,busy,day}) {
  return <>
    {items.map((item,index)=><Song key={item.key+'-'+index} item={item} onListen={onListen} busy={busy} day={day}/>)}
    <Text style={s.label}>Listening history</Text>
    <Text style={s.note}>Songs you play during this session appear here.</Text>
    {!items.length&&<Pressable accessibilityRole="button" style={s.primary} disabled={busy} onPress={()=>onListen()}>
      <Text style={[s.actionText,s.light]}>Open player</Text>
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
    const result = await downloadJourney(api,current,{includingTodayVotes:process.env.EXPO_PUBLIC_PROMISES_TODAY_V2==='true'});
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

// The app owns the account, visible history and cursor. This view stores only
// selection/filter metadata with the mounted account, never copies of entries.
export function Journey({backRef,onBack,confirmation,filters,entries,day,pro,lockedCount,before,busy,load,open,check,onListen,musicHistory=[],refined=false,secondary=null}) {
  const {width,fontScale}=useWindowDimensions();
  const compact=width/fontScale<335;
  const recent=useMemo(()=>entries.filter(e=>!!e.reflection).slice().sort((a,b)=>b.day.localeCompare(a.day)).slice(0,2),[entries]);
  const [view,setView]=useState(filters.current);
  const [limit,setLimit]=useState(30);
  useEffect(()=>setView(filters.current),[filters,pro]);
  const {period='week',search='',year=''}=view;
  const pane=(!pro&&['search','recap'].includes(view.pane))?'days':view.pane||'days';
  const filtering=!!(pro&&(search||year));
  const detail=pane!=='days';
  const update=patch=>{
    const next={...filters.current,...patch};
    filters.current=next;
    setView(next);
    setLimit(30);
  };
  const years=useMemo(()=>[...new Set(entries.map(e=>e.day.slice(0,4)))],[entries]);
  const results=useMemo(()=>{
    const subset=pro?filterJourney(entries,search,year,moodName):entries;
    return pane==='journal'?subset.filter(e=>e.reflection):subset;
  },[entries,pro,search,year,pane]);
  async function change(next) {
    const from=recap([],next,day).from;
    if(before && before>from && !await load(from))return;
    update({period:next});
  }
  const category=(title,icon,action)=><Pressable accessibilityRole="button" style={[s.tool,compact&&s.compactTool]}
    onPress={action} disabled={busy}>
    <View style={s.toolIcon}><Feather name={icon} size={22} color={blue}/></View>
    <Text style={[s.small,s.center]}>{title}</Text>
  </Pressable>;
  const calendar=<Calendar today={day} entries={entries} view={view} update={update} pro={pro} before={before} busy={busy} load={load} open={open}/>;
  const back=()=>update({pane:'days',search:'',year:''});
  useEffect(()=>{
    if(!backRef)return;
    backRef.current=detail?back:null;
    return ()=>{backRef.current=null;};
  });
  return <>
    <View style={s.row}>
      {!detail&&onBack&&<Pressable style={s.nav} accessibilityRole="button" accessibilityLabel="Back" onPress={onBack}>
        <Feather name="arrow-left" color={blue} size={22}/>
      </Pressable>}
      {detail&&<Pressable style={s.nav} accessibilityRole="button" accessibilityLabel="Back to Journey" onPress={back}>
        <Feather name="arrow-left" color={blue} size={22}/>
      </Pressable>}
      <Text accessibilityRole="header" style={[s.grow,s.center,s.label]}>
        {detail?(pane==='journal'?'My journal':['music','scripture'].includes(pane)?'History':pane==='recap'?(period==='week'?'My week':'Your reflection recap'):'Search Journey'):refined?'My check-ins':'Journey'}
      </Text>
      {pro&&entries.length>0&&pane!=='search'&&<Pressable style={s.nav} accessibilityRole="button" accessibilityLabel="Search Journey"
        onPress={()=>update({pane:'search'})}><Feather name="search" color={blue} size={22}/></Pressable>}
    </View>
    {!!confirmation&&<Text style={s.note} accessibilityLiveRegion="polite">{confirmation}</Text>}
    {['journal','scripture','music'].includes(pane)&&<View style={s.categories} accessibilityRole="tablist">
      {['journal','scripture',...(onListen?['music']:[])].map(key=><Pressable accessibilityRole="tab" key={key}
        accessibilityState={{selected:pane===key}} disabled={busy} style={[s.category,pane===key&&s.indicator]}
        onPress={()=>update({pane:key})}><Text style={[s.actionText,pane===key&&s.blue]}>{titleCase(key)}</Text></Pressable>)}
    </View>}
    {!detail&&<>
      {refined?<View style={s.calendarCard}>{calendar}</View>:calendar}
      {pro&&view.scale==='month'&&<Pressable accessibilityRole="button" style={s.softButton} disabled={busy}
        onPress={()=>update({pane:'recap',period:'week'})}>
        <Text style={s.link}>Review the last 7 days</Text>
      </Pressable>}
      {refined&&<View style={s.recent}>
        <View style={[s.row,compact&&{flexWrap:'wrap',gap:6}]}><Text accessibilityRole="header" style={[s.heading,s.grow]}>Recent reflections</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Open full journal" style={s.recentAction} onPress={()=>update({pane:'journal'})} disabled={busy}><Text style={s.link}>View journal</Text></Pressable></View>
        {recent.length?recent.map(item=><Pressable key={item.day} accessibilityRole="button" accessibilityLabel={'Open reflection, '+dayLabel(item.day)} onPress={()=>open(item.moodId,item)} disabled={busy} style={s.recentEntry}>
          <MoodPair ids={moodIds(item)} size={35}/><View style={s.grow}><Text style={s.label}>{dayLabel(item.day)}</Text><Text style={s.note} numberOfLines={2}>{item.reflection}</Text></View><Feather name="chevron-right" size={18} color={blue}/>
        </Pressable>):<View style={s.recentEmpty}>{artworkEnabled&&!before&&!lockedCount&&<Artwork id="journey-notebook" style={{height:68,width:68,borderRadius:14,alignSelf:"flex-start"}}/>}<Text style={s.label}>No reflections yet</Text><Text style={s.note}>Write a few words during your next check-in.</Text></View>}
      </View>}
      <View style={s.tools}>
        {!refined&&category('Journal','edit-3',()=>update({pane:'journal'}))}
        {category('Scripture','book-open',()=>update({pane:'scripture'}))}
        {onListen&&category('Music','headphones',()=>update({pane:'music'}))}
        {pro&&category('Recap','bar-chart-2',()=>update({pane:'recap'}))}
      </View>
      <Pressable accessibilityRole="button" style={s.primary} onPress={check} disabled={busy}>
        <Text style={[s.actionText,s.light]}>Check in</Text>
      </Pressable>
      {refined&&secondary}
    </>}
    {pane==='music'&&<Music items={musicHistory} day={day} busy={busy} onListen={onListen}/>}
    {!pro&&pane!=='music'&&<Text style={s.note}>Last 30 days · {shortDate(shiftDay(day,-29))} – {shortDate(day)}{lockedCount>0?
      ' · '+lockedCount+' older '+(lockedCount===1?'entry is':'entries are')+' still saved. To export your history, open Account settings and choose Storage and offline use.':''}</Text>}
    {pro&&pane==='recap'&&<>
      <Recap entries={entries} day={day} period={period} busy={busy} change={change} open={open}/>
      <Pressable accessibilityRole="button" style={s.primary} onPress={back}>
        <Text style={[s.actionText,s.light]}>Done</Text>
      </Pressable>
    </>}
    {['scripture','journal','search'].includes(pane)&&<>
      {pro&&pane==='search'&&<>
        <TextInput value={search} onChangeText={text=>update({search:text})} maxLength={120} autoFocus={pane==='search'}
          style={s.search} placeholder="Search your journey" placeholderTextColor={soft}
          accessibilityLabel="Search reflections, feelings, prayers and passages" autoCorrect={false} spellCheck={false}
          autoCapitalize="none" returnKeyType="search"/>
        <Selection label="Filter by year" items={['',...years].map(y=>[y,y||'All years'])}
          value={year} busy={busy} onChange={y=>update({year:y})}/>
        <Text style={s.note} accessibilityLiveRegion="polite">{results.length||'No matching'} {results.length===1?'entry':'entries'}{before?' in recent history':''}</Text>
        {!!before&&<Pressable accessibilityRole="button" disabled={busy} style={s.flat} onPress={()=>load('0001-01-01')}>
          <Text style={s.link}>{busy?'Loading…':'Search all years'}</Text>
        </Pressable>}
        {filtering&&<Pressable accessibilityRole="button" style={s.flat} onPress={()=>update({search:'',year:''})}>
          <Text style={s.link}>Clear filters</Text>
        </Pressable>}
      </>}
      {pane==='journal'&&!results.length&&!filtering&&<>{artworkEnabled&&!before&&!lockedCount&&<Artwork id="journey-notebook" style={{width:94,height:94,borderRadius:18,alignSelf:'center'}}/>}<Text style={s.note}>No reflections saved yet.</Text></>}
      {pane==='scripture'&&!results.length&&<>{artworkEnabled&&!before&&!lockedCount&&<Artwork id="saved-scripture" style={{width:94,height:94,borderRadius:18,alignSelf:'center'}}/>}<Text style={s.note}>No passages saved yet.</Text></>}
      {results.slice(0,limit).map(e=>pane==='scripture'?<Scripture key={e.day} item={e} day={day} open={open} busy={busy}/>:
        <Reflection key={e.day} item={e} open={open} busy={busy}/>)}
      {pane==='search'&&<Text style={s.note}>Search covers saved reflections, feelings, prayers and passages.</Text>}
      {pro&&(results.length>limit||!!before)&&<Pressable accessibilityRole="button" style={s.primary} disabled={busy}
        onPress={async()=>{if(results.length>limit||await load(''))setLimit(n=>n+30);}}>
        <Text style={[s.actionText,s.light]}>{busy?'Loading…':'Earlier days'}</Text>
      </Pressable>}
    </>}
  </>;
}

const regular={fontFamily:sansFamily,fontSize:16,lineHeight:23,color:ink};
const touch={minHeight:44,alignItems:'center',justifyContent:'center',paddingVertical:7};
const s=StyleSheet.create({
  calendarCard:{backgroundColor:'#FFFFFF',borderWidth:1,borderColor:'#E2E6F1',borderRadius:20,padding:12,gap:13},
  recent:{gap:10,marginTop:8},recentAction:{...touch,paddingHorizontal:6},recentEntry:{flexDirection:'row',alignItems:'center',gap:12,backgroundColor:'#F4F6FA',borderRadius:15,padding:13,minHeight:66},
  recentEmpty:{gap:5,padding:15,borderRadius:15,backgroundColor:'#F4F6FA'},
  total:{textAlign:'right',marginBottom:14},result:{gap:12,borderBottomWidth:1,borderColor:'#E2E4EE',paddingVertical:15},
  marks:{flexDirection:'row',alignItems:'center',gap:10},
  excerpt:{...regular,fontSize:17,lineHeight:28},
  read:{minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  categories:{flexDirection:'row'},category:{...touch,flex:1,borderBottomWidth:2,borderColor:'#E2E4EE'},
  indicator:{borderColor:blue},song:{gap:18,marginVertical:12},sky:StyleSheet.absoluteFill,
  cover:{backgroundColor:'#213369',borderRadius:23,padding:20,minHeight:194,overflow:'hidden',justifyContent:'space-between'},
  track:{width:'58%',gap:8},play:{width:50,height:50,borderRadius:25,alignSelf:'flex-end',alignItems:'center',justifyContent:'center',backgroundColor:'white'},
  label:regular,heading:{...regular,fontSize:20,lineHeight:28},center:{textAlign:'center'},grow:{flex:1},
  note:{...regular,fontSize:14,lineHeight:21,color:soft,fontVariant:['tabular-nums']},
  small:{...regular,fontSize:13,lineHeight:19,color:soft},blue:{color:blue},light:{color:'white'},muted:{color:soft},
  link:{...regular,fontSize:15,textAlign:'center',color:blue},actionText:{...regular,fontSize:15,textAlign:'center'},
  row:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},nav:{...touch,width:46,borderRadius:23,backgroundColor:pale},
  mode:{flexDirection:'row',alignItems:'stretch',backgroundColor:pale,padding:2,borderRadius:26},
  modeItem:{flex:1,minWidth:0,paddingHorizontal:4},segment:{flexDirection:'row',flexWrap:'wrap',gap:6},
  chip:{...touch,minWidth:44,borderRadius:22,paddingHorizontal:14,borderWidth:1,borderColor:'transparent'},
  selected:{backgroundColor:'white',borderColor:'#DAE1F6'},
  dayName:{width:'14.28%',textAlign:'center',paddingBottom:8},cell:{width:'14.28%',minHeight:52,alignItems:'center',justifyContent:'center'},
  date:{width:'96%',maxWidth:46,minHeight:46,borderRadius:23,paddingTop:9,paddingBottom:4,alignItems:'center'},
  dateText:{...regular,textAlign:'center',fontVariant:['tabular-nums']},current:{backgroundColor:blue},
  dayDot:{borderRadius:3,width:6,height:6,marginTop:2},
  month:{flexDirection:'row',alignItems:'center',minHeight:44},monthLabel:{width:48},yearCount:{minWidth:22,textAlign:'right'},
  legend:{flex:1,flexDirection:'row',justifyContent:'space-between',marginRight:22},
  focus:{alignItems:'center',justifyContent:'center',paddingVertical:18,gap:12,minHeight:140},openDay:{alignItems:'center',gap:6},
  tools:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-evenly',rowGap:16,marginVertical:11},
  tool:{alignItems:'center',gap:8,width:'24%'},compactTool:{width:'48%'},
  toolIcon:{width:50,height:50,borderRadius:25,backgroundColor:pale,alignItems:'center',justifyContent:'center'},
  primary:{...touch,minHeight:54,borderRadius:27,paddingHorizontal:16,backgroundColor:blue,marginVertical:7},
  softButton:{...touch,minHeight:54,borderRadius:27,paddingHorizontal:16,backgroundColor:pale},flat:touch,
  counts:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',gap:14},
  count:{minWidth:145,flexGrow:1,flexBasis:'46%',flexDirection:'row',alignItems:'center',gap:8},
  search:{...regular,paddingHorizontal:16,minHeight:52,borderRadius:26,backgroundColor:pale,borderWidth:1,borderColor:'#C4CDE0'},
  entry:{flexDirection:'row',alignItems:'center',gap:10,borderTopWidth:1,borderColor:'#E2E4EE',paddingVertical:13},
});
