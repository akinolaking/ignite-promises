import {sansFamily} from './typography';
import React from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {Glyph} from './Glyph';

const ink='#11162B', soft='#60677D', link='#343DD2';
const pressed=state=>state.pressed&&s.pressed;
const refined=process.env.EXPO_PUBLIC_PROMISES_REFINEMENT_V4==='true';

function MenuItem({icon,label,onPress,disabled=false,exit=false}){
  return <Pressable accessibilityRole="button" accessibilityLabel={label}
    accessibilityState={{disabled}} disabled={disabled} onPress={onPress}
    style={state=>[s.row,disabled&&s.disabled,pressed(state)]}>
    <View style={s.symbol}><Glyph name={icon} size={21} color={exit?link:soft}/></View>
    <View style={[s.row,s.item,s.grow,!exit&&s.rule]}>
      <Text style={[s.text,s.grow,exit&&s.link]}>{label}</Text>
      {!exit&&<Glyph name="ChevronRight" size={18} color={soft}/>}
    </View>
  </Pressable>;
}

// The parent scrolls the whole sheet, including on narrow screens and at larger text sizes.
export function SettingsMenu({go,account,busy=false,onSignOut,onPause,onMinistry,onApplyMinistry,onHost,onCare,canCare,workspaces,disconnected=false,rhythmFlags={},decisionV3=false,prayerBoardV3=false}){
  const done=()=>go('profile');
  const roles=account.operations&&Array.isArray(workspaces)?workspaces:[];
  const ministry=roles.includes('ministry');
  const consoleAccess=ministry||roles.some(role=>['technical','safeguarding','reviewer'].includes(role));
  const group=label=>refined?<Text accessibilityRole="header" style={s.group}>{label}</Text>:null;
  const route=(icon,label,page,disabled=false)=>
    <MenuItem icon={icon} label={label} onPress={()=>go(page)} disabled={busy||disabled}/>;
  return <View style={s.backdrop}>
    <View style={s.sheet}>
      <View style={s.handle}/>
      <View style={s.row}>
        <View style={s.close}/>
        <Text accessibilityRole="header" style={s.title}>Account settings</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Close account settings"
          disabled={busy} onPress={done} style={state=>[s.close,pressed(state)]}>
          <Glyph name="X" size={21} color={ink}/>
        </Pressable>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Reading and display"
        accessibilityHint="Text, translation and weekly goals" disabled={busy} onPress={()=>go('settings')}
        style={state=>[s.row,s.display,pressed(state)]}>
        <View style={s.grow}>
          <Text style={s.displayTitle}>Reading and display</Text>
          <Text style={s.caption}>Text, translation and weekly goals</Text>
        </View>
        <Glyph name="ChevronRight" size={21} color="#FFFFFF"/>
      </Pressable>
      {group('Preferences')}
      {process.env.EXPO_PUBLIC_PROMISES_SCRIPTURE_V2==='true'&&route('BookOpen','My default Bible','myDefaultBible')}
      {process.env.EXPO_PUBLIC_PROMISES_EXPERIENCE_V3==='true'?<>{account.sync&&process.env.EXPO_PUBLIC_PROMISES_NOTIFICATIONS_V2==='true'&&route('Bell','Notifications','notifications')}{route('Headphones','Listening activity','activity')}</>:route('Bell','Activity and notifications','activity')}
      {(rhythmFlags.quiet||process.env.EXPO_PUBLIC_PROMISES_EXPERIENCE_V3==='true')&&route('Moon','Reminders & Focus','reminders')}
      {rhythmFlags.rhythms&&route('CalendarDays','Spiritual rhythms','rhythms')}
      {group('Prayer and faith')}
      {rhythmFlags.prayer&&route('BookHeart','Prayer journey','prayerJourney')}
      {prayerBoardV3&&route('HeartHandshake','Prayer support','prayerBoard')}
      {decisionV3&&!canCare&&<MenuItem icon="Heart" label="Give my life to Christ" onPress={onCare} disabled={busy}/>}
      {rhythmFlags.insights&&route('NotebookPen','Journey insights','journeyInsights')}
      {refined&&<>
        {route('BookOpen','Explore faith','explore')}
        {route('Radio','Live gatherings','live')}
        {canCare&&<>
          {route('HeartHandshake',account.adFree?'Prayer partner and Ghost Mode':'Prayer partners','partners')}
          <MenuItem icon="Heart" label="Give my life to Christ" onPress={onCare} disabled={busy}/>
        </>}
        {route('HeartHandshake','My care requests','requests')}
      </>}
      {group('Account and privacy')}
      {route('UserRoundPen','Manage account','profileEdit')}
      {account.proEnabled&&route('BookHeart','Plan and billing','plan')}
      {route('ShieldCheck',process.env.EXPO_PUBLIC_PROMISES_EXPERIENCE_V3==='true'?'Privacy and data':'Privacy and AI','notices')}
      {process.env.EXPO_PUBLIC_PROMISES_SCRIPTURE_V2==='true'&&route('BookOpen','Legal · Bible translations','bibleLegal')}
      {route('LockKeyhole','App lock','protection')}
      {route('Smartphone','Storage and offline use','storage')}
      {!refined&&route('CircleHelp','Help and support','requests')}
      {refined&&!!onPause&&canCare&&<MenuItem icon="Pause" label="Pause my account" onPress={onPause} disabled={busy}/>}
      {process.env.EXPO_PUBLIC_PROMISES_FEEDBACK_V1==='true'&&<>
        {group('App support')}{route('PenLine','Send feedback','feedback')}
      </>}
      {!refined&&route('Radio','Live gatherings','live')}
      {!refined&&route('BookOpen','Explore faith','explore')}
      {group('Serve and host')}
      <MenuItem icon="Mic" label="Host studio" onPress={onHost} disabled={busy}/>
      {ministry&&<MenuItem icon="Mail" label="Minister inbox" onPress={onMinistry} disabled={busy||disconnected}/>}
      {consoleAccess&&route('LayoutGrid','Mobile Console','staff',disconnected)}
      {account.operations&&!consoleAccess&&!!onApplyMinistry&&
        <MenuItem icon="GraduationCap" label={process.env.EXPO_PUBLIC_PROMISES_MINISTRY_APPLICATION_V3==='true'?'Apply to serve as a minister':'Ministry application'} onPress={onApplyMinistry} disabled={busy||disconnected}/>}
      {!refined&&canCare&&<>
        {route('HeartHandshake',account.adFree?'Prayer partner and Ghost Mode':'Prayer partners','partners')}
        <MenuItem icon="Heart" label="Give my life to Christ" onPress={onCare} disabled={busy}/>
        {!!onPause&&<MenuItem icon="Pause" label="Pause my account" onPress={onPause} disabled={busy}/>}
      </>}
      {group('Session')}
      <MenuItem icon="LogOut" label="Sign out" exit onPress={onSignOut||account.signOut} disabled={busy}/>
      {!!account.error&&<Text accessibilityRole="alert" style={s.problem}>{account.error}</Text>}
      <Pressable accessibilityRole="button" disabled={busy} accessibilityState={{disabled:busy}} onPress={done}
        style={state=>[s.done,pressed(state)]}>
        <Text style={[s.text,s.link]}>Done</Text>
      </Pressable>
    </View>
  </View>;
}

const body={fontFamily:sansFamily,fontSize:15.5,lineHeight:23,color:ink,letterSpacing:-.3};
const s=StyleSheet.create({
  backdrop:{marginHorizontal:-20,marginTop:-14,paddingTop:19,backgroundColor:'#E8EBFF'},
  sheet:{backgroundColor:'#FFFFFF',borderTopLeftRadius:26,borderTopRightRadius:26,paddingHorizontal:22},
  handle:{height:4,width:40,borderRadius:2,backgroundColor:'#CDD3DF',alignSelf:'center',marginTop:12,marginBottom:8},
  row:{flexDirection:'row',alignItems:'center'},
  close:{width:44,height:44,alignItems:'center',justifyContent:'center'},
  title:{...body,textAlign:'center',flex:1,fontSize:18,lineHeight:26,letterSpacing:-.75},
  display:{paddingHorizontal:20,paddingVertical:16,minHeight:97,borderRadius:20,
    backgroundColor:'#4148E8',marginTop:17,marginBottom:12,gap:8},
  displayTitle:{...body,color:'#FFFFFF',fontSize:17,lineHeight:24,letterSpacing:-.45},
  caption:{...body,color:'#F1F3FF',fontSize:13,lineHeight:19,marginTop:5},
  symbol:{width:28,marginRight:13,alignItems:'center'},grow:{flex:1},
  item:{minHeight:53,paddingVertical:10,paddingRight:9,gap:7},rule:{borderBottomWidth:1,borderBottomColor:'#DCE0EB'},
  group:{...body,color:soft,fontSize:12,lineHeight:18,marginTop:24,marginBottom:5,letterSpacing:.15},
  text:body,link:{color:link},problem:{...body,fontSize:14,color:'#AD3151'},
  pressed:{opacity:.68},disabled:{opacity:.48},
  done:{alignItems:'center',justifyContent:'center',minHeight:54,borderRadius:27,paddingVertical:12,
    backgroundColor:'#F1F3F9',marginTop:24,marginBottom:10}
});
