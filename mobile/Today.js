import React from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import Svg, { G, Path } from 'react-native-svg';
import { Landscape } from './Art';

const iris = '#414FE7';
const ink = '#121A34';
const muted = '#56637E';
const mist = '#EFF3FC';
const dayKey = date => [date.getFullYear(), date.getMonth() + 1, date.getDate()]
  .map(n => String(n).padStart(2, '0')).join('-');

function Sunburst() {
  return <View style={s.brandMark} accessible={false}>
    <Svg width={30} height={30} viewBox="-64 -64 128 128">
      <G stroke="#FFFFFF" strokeWidth={5} strokeLinecap="round">
        {Array.from({ length: 6 }, (_, i) => {
          const r = i % 2 ? 34 : 48;
          return <Path key={i} transform={`rotate(${i * 15})`}
            d={`M0-16V-${r} M0 16V${r} M-16 0H-${r} M16 0H${r}`} />;
        })}
      </G>
    </Svg>
  </View>;
}

function weekDays(now, entries) {
  const saved = new Set(entries.map(entry => entry.day));
  const monday = now.getDate() - (now.getDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => {
    // Use calendar days at noon to avoid rounding across daylight-saving changes.
    const date = new Date(now.getFullYear(), now.getMonth(), monday + i, 12);
    const key = dayKey(date);
    return { date, key, done: saved.has(key), current: key === dayKey(now) };
  });
}

export function Today({ name = '', scene = 'blue', entries = [], goal = 5, showScore = true, go, open, live = false }) {
  const { width, fontScale } = useWindowDimensions();
  const now = new Date();
  const greeting = now.getHours() < 12 ? 'morning' : now.getHours() < 18 ? 'afternoon' : 'evening';
  const saved = entries.find(e => e.day === dayKey(now));
  const firstName = name.trim().split(/\s+/)[0];
  const days = weekDays(now, entries);
  const count = days.filter(day => day.done).length;
  const circle = Math.min(31, Math.floor((width - 96) / 7));
  const stacked = width / fontScale < 390;
  const score = showScore ? `${count} of ${goal} ${goal === 1 ? 'day' : 'days'}` : 'Journey';
  return <>
    <View style={s.row}>
      <View style={s.brand}>
        <Sunburst />
        <Text style={s.wordmark}>Promises</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Your account"
        onPress={() => go('you')} style={({ pressed }) => [s.avatar, pressed && s.pressed]}>
        {firstName ? <Text numberOfLines={1} adjustsFontSizeToFit style={s.label}>{Array.from(firstName)[0].toUpperCase()}</Text>
          : <Feather name="user" size={21} color={ink} />}
      </Pressable>
    </View>

    <View style={s.intro}>
      <Text style={s.date}>{now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</Text>
      <Text accessibilityRole="header" style={s.greeting}>
        {'Good ' + greeting + (firstName ? ', ' + firstName : '') + '.'}
      </Text>
    </View>

    <View style={s.checkIn}>
      <View style={s.checkInHeading}>
        <Text accessibilityRole="header" style={[s.question, s.flex]}>How is your heart today?</Text>
        {width / fontScale >= 270 && <View style={s.scene} accessible={false} importantForAccessibility="no-hide-descendants">
          <Landscape scene={scene} />
          <View pointerEvents="none" style={s.shade}/>
        </View>}
      </View>
      <Pressable accessibilityRole="button" onPress={() => go('check')}
        android_ripple={{color:'#DEE4FF'}} style={({ pressed }) => [s.button, pressed && s.pressed]}>
        <Text style={[s.label,s.flex]}>Check in</Text>
        <Feather name="arrow-right" size={20} color={ink}/>
      </Pressable>
      <View style={[s.shortcuts,stacked&&s.stack]}>
        <Shortcut label="Describe how I feel" icon="edit-3" full={stacked} onPress={() => go('type')}/>
        <Shortcut label="Use voice" icon="mic" full={stacked} onPress={() => go('voice')}/>
      </View>
    </View>

    <View style={s.week}>
      <Pressable accessibilityRole="button" accessibilityLabel={`This week, ${score}. Open Journey`}
        onPress={() => go('journey')} style={({ pressed }) => [s.row, s.weekHeader, pressed && s.pressed]}>
        <Text style={s.heading}>This week</Text>
        <View style={s.score}>
          <Text style={s.scoreText}>{score}</Text>
          <Feather name="chevron-right" size={18} color={iris} />
        </View>
      </Pressable>
      <View style={[s.days,width/fontScale<280&&s.wrappedDays]}>
        {days.map(({ date, key, done, current }) => (
          <View key={key} style={[s.day,width/fontScale<280&&s.wrappedDay]} accessible
            accessibilityLabel={[
              date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
              current && 'today', done && 'checked in'
            ].filter(Boolean).join(', ')}>
            <View style={[s.circle, { width: circle, height: circle }, current && s.current, done && s.done]}>
              {done && <Feather name="check" size={16} color="#FFF" />}
            </View>
            <Text style={[s.weekday, current && s.today]}>{date.toLocaleDateString('en-GB', { weekday: 'narrow' })}</Text>
          </View>
        ))}
      </View>
    </View>

    {saved && open && <Pressable accessibilityRole="button" onPress={() => open(saved.moodId,saved)}
      style={({ pressed }) => [s.line, pressed && s.pressed]}>
      <View style={s.shortcutIcon}><Feather name="book-open" size={19} color={iris} /></View>
      <Text style={[s.label, s.flex]}>Today’s Promise · {saved.ref}</Text>
      <Feather name="chevron-right" size={20} color={muted} />
    </Pressable>}
    <Pressable accessibilityRole="button" onPress={() => go('live')}
      style={({ pressed }) => [s.line, pressed && s.pressed]}>
      <View style={s.shortcutIcon}><Feather name="radio" size={19} color={iris} /></View>
      <Text style={[s.label, s.flex]}>{live ? 'Return to Ignite Live' : 'Join a live session'}</Text>
      <Feather name="chevron-right" size={20} color={muted} />
    </Pressable>
  </>;
}

function Shortcut({label,icon,full,onPress}) {
  return <Pressable accessibilityRole="button" onPress={onPress}
    android_ripple={{color:'#385098'}} style={({pressed})=>[s.shortcut,full&&s.fullShortcut,pressed&&s.pressed]}>
    <Feather name={icon} size={17} color="#D9E3FF" />
    <Text style={s.shortcutLabel}>{label}</Text>
  </Pressable>;
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: { backgroundColor: iris, borderRadius: 9, overflow: 'hidden' },
  wordmark: { fontFamily: 'DMBold', fontSize: 19, letterSpacing: -.3, color: ink },
  avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: mist, alignItems: 'center', justifyContent: 'center' },
  intro: { gap:4, marginTop:10, marginBottom:6 },
  date: { fontFamily:'DMSans', color: muted, fontSize:14, lineHeight:20 },
  greeting: { fontFamily:'Newsreader', fontSize:32, lineHeight:39, letterSpacing:-.45, color:ink },
  checkIn: { backgroundColor:'#17234C', borderRadius:26, padding:16, gap:10 },
  checkInHeading: { flexDirection:'row', gap:14, alignItems:'center', marginBottom:4 },
  scene: { width:65, height:65, borderRadius:15, overflow:'hidden', backgroundColor:ink },
  shade: { ...StyleSheet.absoluteFill, backgroundColor:'#0713339E' },
  question: { fontFamily:'Newsreader', fontSize:26, lineHeight:32, letterSpacing:-.3, color:'#FFF' },
  shortcuts: { flexDirection:'row', gap:8 },
  stack: { flexDirection:'column' },
  shortcut: { flex:1, minHeight:48, flexDirection:'row', alignItems:'center', gap:8, paddingVertical:10,
    paddingHorizontal:12, overflow:'hidden', borderRadius:13, backgroundColor:'#253765' },
  fullShortcut: { flex:0, width:'100%' },
  shortcutLabel: { flex:1, color:'#EDF2FF', fontFamily:'DMBold', fontSize:14, lineHeight:20 },
  flex: { flex: 1 },
  button: { minHeight:54, borderRadius:15, overflow:'hidden', backgroundColor:'#E8EDFF', flexDirection:'row',
    alignItems:'center', gap:12, paddingVertical:10, paddingHorizontal:15 },
  label: { fontFamily: 'DMBold', color: ink, fontSize: 16, lineHeight: 23, flexShrink:1 },
  pressed: { opacity: .78 },
  week: { borderWidth:1, borderColor:'#DDE5F7', borderRadius:21, paddingHorizontal:12, paddingBottom:12, backgroundColor:'#F7F9FF' },
  weekHeader: { minHeight:48, paddingVertical:6 },
  heading: { fontFamily:'DMBold', fontSize:17, lineHeight:23, color:ink },
  score: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  scoreText: { fontFamily: 'DMBold', fontSize: 15, color: iris, fontVariant:['tabular-nums'] },
  days: { flexDirection:'row', rowGap:8 },
  wrappedDays: { flexWrap:'wrap' },
  day: { flex:1, alignItems:'center', gap:3 },
  wrappedDay: { minWidth:'24%', flexGrow:0 },
  circle: { backgroundColor:'#E7EDFA', borderRadius:99, alignItems:'center', justifyContent:'center' },
  current: { borderWidth: 1.5, borderColor: iris },
  done: { backgroundColor: iris },
  weekday: { fontFamily: 'DMSans', fontSize: 13, color: muted },
  today: { fontFamily: 'DMBold', color: iris },
  line: { flexDirection:'row', alignItems:'center', borderWidth:1, borderColor:'#DDE5F7', borderRadius:19,
    minHeight:60, gap:12, paddingVertical:10, paddingHorizontal:12, backgroundColor:'#FFFFFF' },
  shortcutIcon: { width:37, height:37, borderRadius:12, alignItems:'center', justifyContent:'center', backgroundColor:mist }
});
