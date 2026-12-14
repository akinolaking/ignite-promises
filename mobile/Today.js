import React from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import Svg, { G, Path } from 'react-native-svg';
import { Landscape } from './Art';

const iris = '#414FE7';
const ink = '#121A34';
const muted = '#56637E';
const mist = '#F3F6FC';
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
  const { width, height, fontScale } = useWindowDimensions();
  const now = new Date();
  const greeting = now.getHours() < 12 ? 'morning' : now.getHours() < 18 ? 'afternoon' : 'evening';
  const saved = entries.find(e => e.day === dayKey(now));
  const firstName = name.trim().split(/\s+/)[0];
  const days = weekDays(now, entries);
  const count = days.filter(day => day.done).length;
  const circle = Math.min(39, Math.floor((width - 58) / 7));
  const stacked = width / fontScale < 350;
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

    <Text style={s.date}>{now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</Text>
    <Text accessibilityRole="header" style={s.greeting}>
      {'Good ' + greeting + (firstName ? ',\n' + firstName : '') + '.'}
    </Text>

    <View style={[s.hero, { minHeight: Math.min(300, Math.max(210, height * .265)) }]}>
      <Landscape scene={scene} />
      <View pointerEvents="none" style={s.shade}/>
      <Text style={s.question}>{'How is your heart\ntoday?'}</Text>
      <View style={[s.actions, stacked && s.stack]}>
        <Pressable accessibilityRole="button" onPress={() => go('check')}
          style={({ pressed }) => [s.button, !stacked && s.flex, pressed && s.pressed]}>
          <Text style={s.label}>Check in</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => go('voice')}
          style={({ pressed }) => [s.button, s.voice, !stacked && s.flex, pressed && s.pressed]}>
          <Feather name="mic" size={17} color="#FFF" />
          <Text style={[s.label, s.light]}>Use voice</Text>
        </Pressable>
      </View>
    </View>

    <Pressable accessibilityRole="button" accessibilityLabel={`This week, ${score}. Open Journey`}
      onPress={() => go('journey')} style={({ pressed }) => [s.row, s.week, pressed && s.pressed]}>
      <Text style={s.heading}>This week</Text>
      <View style={s.score}>
        <Text style={s.scoreText}>{score}</Text>
        <Feather name="chevron-right" size={18} color={iris} />
      </View>
    </Pressable>
    <View style={s.days}>
      {days.map(({ date, key, done, current }) => (
        <View key={key} style={s.day} accessible
          accessibilityLabel={[
            date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
            current && 'today', done && 'checked in'
          ].filter(Boolean).join(', ')}>
          <View style={[s.circle, { width: circle, height: circle }, current && s.current, done && s.done]}>
            {done && <Feather name="check" size={19} color="#FFF" />}
          </View>
          <Text style={[s.weekday, current && s.today]}>{date.toLocaleDateString('en-GB', { weekday: 'narrow' })}</Text>
        </View>
      ))}
    </View>

    {saved && open && <Pressable accessibilityRole="button" onPress={() => open(saved.moodId,saved)}
      style={({ pressed }) => [s.line, pressed && s.pressed]}>
      <Feather name="book-open" size={20} color={iris} />
      <Text style={[s.label, s.flex]}>Today’s Promise · {saved.ref}</Text>
      <Feather name="chevron-right" size={20} color={muted} />
    </Pressable>}
    <Pressable accessibilityRole="button" onPress={() => go('type')}
      style={({ pressed }) => [s.line, pressed && s.pressed]}>
      <Feather name="edit-3" size={20} color={iris} />
      <Text style={[s.label, s.flex]}>Describe how I feel</Text>
      <Feather name="chevron-right" size={20} color={muted} />
    </Pressable>
    <Pressable accessibilityRole="button" onPress={() => go('live')}
      style={({ pressed }) => [s.line, pressed && s.pressed]}>
      <Feather name="radio" size={20} color={iris} />
      <Text style={[s.label, s.flex]}>{live ? 'Return to Ignite Live' : 'Join a live session'}</Text>
      <Feather name="chevron-right" size={20} color={muted} />
    </Pressable>
  </>;
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: { backgroundColor: iris, borderRadius: 9, overflow: 'hidden' },
  wordmark: { fontFamily: 'DMBold', fontSize: 22, letterSpacing: -.4, color: ink },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: mist, alignItems: 'center', justifyContent: 'center' },
  date: { fontFamily: 'DMBold', color: iris, fontSize: 13, lineHeight: 19, textTransform: 'uppercase', letterSpacing: .9, marginTop: 8 },
  greeting: { fontFamily: 'Newsreader', fontSize: 34, lineHeight: 41, letterSpacing: -.35, color: ink, marginTop: 0, marginBottom: 4 },
  hero: { overflow: 'hidden', backgroundColor: '#0C1433', borderRadius: 28, marginHorizontal: -4,
    justifyContent: 'flex-end', padding: 20, gap: 16 },
  shade: { ...StyleSheet.absoluteFill, backgroundColor:'#0713339E' },
  question: { fontFamily: 'Newsreader', fontSize: 29, lineHeight: 36, letterSpacing: -.4, color: '#FFF',
    textShadowColor: '#040E3180', textShadowRadius: 8, textShadowOffset: { width: 0, height: 1 } },
  actions: { flexDirection: 'row', gap: 10 },
  stack: { flexDirection: 'column' },
  flex: { flex: 1 },
  button: { minHeight: 52, borderRadius: 99, backgroundColor: '#FFF', flexDirection: 'row',
    alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, paddingHorizontal: 6 },
  label: { fontFamily: 'DMBold', color: ink, fontSize: 16, lineHeight: 23, flexShrink:1 },
  voice: { backgroundColor: '#162246' },
  light: { color: '#FFF' },
  pressed: { opacity: .7 },
  week: { marginTop: 6, minHeight: 44 },
  heading: { fontFamily: 'DMBold', fontSize: 19, color: ink, letterSpacing: -.55 },
  score: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  scoreText: { fontFamily: 'DMBold', fontSize: 15, color: iris, fontVariant:['tabular-nums'] },
  days: { flexDirection: 'row', marginHorizontal: -5, marginBottom: 8 },
  day: { flex: 1, alignItems: 'center', gap: 5 },
  circle: { backgroundColor: mist, borderRadius: 99, alignItems: 'center', justifyContent: 'center' },
  current: { borderWidth: 1.5, borderColor: iris },
  done: { backgroundColor: iris },
  weekday: { fontFamily: 'DMSans', fontSize: 13, color: muted },
  today: { fontFamily: 'DMBold', color: iris },
  line: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: '#E2E7F2',
    minHeight: 58, gap: 14, paddingVertical: 13 }
});
