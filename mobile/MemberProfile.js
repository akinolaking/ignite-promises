import {sansFamily} from './typography';
import React, {useLayoutEffect, useRef, useState} from 'react';
import {Alert, BackHandler, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet,
  Text, TextInput, useWindowDimensions, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {memberDetails, profileGenders, saveMemberProfile, validAge, validGender} from '../modules/journey/index.mjs';
import {countries,countryName} from '../modules/journey/index.mjs';
import {useScreenLock} from './DeviceGate';
import {Glyph} from './Glyph';
import {localDay} from './historyCalendar.mjs';
import {dashboardSummary} from './recap.mjs';

const ink='#11162B', blue='#4148E8', link='#343DD2', soft='#60677D', pale='#F1F3F9', white='#FFFFFF';
const profileCountry=process.env.EXPO_PUBLIC_PROMISES_PROFILE_COUNTRY_V2==='true';
const refined=process.env.EXPO_PUBLIC_PROMISES_REFINEMENT_V4==='true';
const pressed=({pressed})=>pressed && s.pressed;

function Action({children, onPress, disabled=false}) {
  return <Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{disabled}}
    onPress={onPress} style={state=>[s.action,disabled&&s.disabled,pressed(state)]}>
    <Text style={s.actionText}>{children}</Text>
  </Pressable>;
}

function Round({name,label,onPress,disabled=false}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
    accessibilityState={{disabled}} onPress={onPress}
    style={state=>[s.round,disabled&&s.disabled,pressed(state)]}>
    <Glyph color={ink} size={22} name={name}/>
  </Pressable>;
}

function Bar({back,busy,title,onSettings}) {
  return <View style={s.row}>
    <Round name="ChevronLeft" label={onSettings&&!refined?'Close profile':'Back'} onPress={back} disabled={busy}/>
    <Text accessibilityRole="header" style={[title?s.barTitle:s.wordmark,s.center,s.flex]}>{title||'Promises'}</Text>
    {onSettings?<Round name="Settings" label="Account settings" onPress={onSettings}/>:<View style={s.spacer}/>}
  </View>;
}

function Avatar({name='',small=false}) {
  const initial=Array.from(name.trim())[0]?.toLocaleUpperCase();
  const size=small?62:72;
  return <View accessible={false} importantForAccessibility="no-hide-descendants"
    style={[s.avatar,{width:size,height:size,borderRadius:size/2}]}>
    {initial?<Text allowFontScaling={false} style={[s.initial,{fontSize:small?28:32}]}>{initial}</Text>
      :<Glyph name="UserRound" color={link} size={32}/>}
  </View>;
}

function Row({icon,label,detail,onPress,toggle,disabled=false,exit=false}) {
  const switching=typeof toggle==='boolean';
  return <Pressable accessibilityRole={switching?'switch':'button'} accessibilityLabel={label}
    accessibilityState={switching?{disabled,checked:toggle}:{disabled}} disabled={disabled}
    onPress={onPress} style={state=>[s.row,s.destination,exit&&s.exit,pressed(state)]}>
    <View style={s.icon}><Glyph name={icon} color={exit?link:soft} size={21}/></View>
    <View style={[s.row,s.flex,s.rowBody,!exit&&s.divider]}>
      <Text style={[s.choice,s.flex,exit&&s.link]}>{label}</Text>
      {!!detail&&<Text style={s.detail}>{detail}</Text>}
      {switching?<View style={[s.track,toggle&&s.active]}><View style={s.knob}/></View>
        :!exit&&<Glyph name="ChevronRight" size={18} color={soft}/>}
    </View>
  </Pressable>;
}

function JourneySummary({entries,onPress}) {
  const {days,count}=dashboardSummary(entries,'week',localDay());
  const detail=count?count+(count===1?' check-in':' check-ins')+' in the last 7 days':'Check in to start your week.';
  return <Pressable accessibilityRole="button" accessibilityLabel="My journey" accessibilityHint={detail}
    onPress={onPress} style={state=>[s.journey,pressed(state)]}>
    <View style={s.row}>
      <Glyph name="NotebookPen" color={link} size={20}/>
      <Text style={[s.choice,s.flex,s.link]}>My journey</Text>
      <Glyph name="ChevronRight" size={18} color={link}/>
    </View>
    <Text style={s.detail}>{detail}</Text>
    <View style={s.week} accessible={false}>
      {days.map(({day,moodId})=><View key={day} style={[s.day,moodId&&s.filledDay]}/>)}
    </View>
  </Pressable>;
}

function Overview({openTool,canCare,staff,profile,account,entries=[],edit,onSettings,onClose,onJourney,onPrivacy,onReminders,remindersEnabled,onSignOut}) {
  const name=profile.name?.trim()||account.name?.trim()||'';
  const lock=useScreenLock();
  const signOut=()=>Alert.alert('Sign out on this phone?','Any draft you haven’t saved will be lost.',[
    {text:'Stay signed in',style:'cancel'},
    {text:'Sign out',style:'destructive',onPress:account.signOut}
  ]);
  return <>
    <Bar back={onClose} title="Profile" onSettings={onSettings}/>
    <View style={s.identity}>
      <Avatar name={name}/>
      <Text style={[s.name,s.center]}>{name||'Your profile'}</Text>
      {profileCountry&&!!countryName(profile.country)&&<Text style={[s.small,s.center]}>{countryName(profile.country)}</Text>}
      {!!account.email&&<Text style={[s.small,s.center]}>{account.email}</Text>}
      <Pressable accessibilityRole="button" accessibilityLabel="Edit profile" onPress={edit}
        style={state=>[s.row,s.editButton,pressed(state)]}>
        <Glyph name="Pencil" size={17} color={link}/>
        <Text style={[s.small,s.link]}>Edit profile</Text>
      </Pressable>
    </View>
    {profile.showScore===false?<Row icon="NotebookPen" label="My journey" onPress={onJourney}/>:
      <JourneySummary entries={entries} onPress={onJourney}/>}
    {openTool&&<>
      {canCare&&<Row icon="HeartHandshake" label="Prayer partners" onPress={()=>openTool('partners')}/>}
      <Row icon="BookOpen" label="Bible" onPress={()=>openTool('psalm')}/>
      <Row icon="Bookmark" label="Saved verses" onPress={()=>openTool('savedVerses')}/>
      <Row icon="Headphones" label="Music" onPress={()=>openTool('listen')}/>
      <Row icon="Radio" label="Live gatherings" onPress={()=>openTool('live')}/>
      {staff&&<Row icon="LayoutGrid" label="Mobile Console" onPress={()=>openTool('staff')}/>}
      <Row icon="Smartphone" label="Downloads" onPress={()=>openTool('models')}/>
      <Row icon="Bell" label="Recent activity" onPress={()=>openTool('activity')}/>
      {account.proEnabled&&<Row icon="BookHeart" label="Plan and billing" onPress={()=>openTool('plan')}/>}
      <Row icon="CircleHelp" label={refined?'My care requests':'Help and support'} onPress={()=>openTool('requests')}/>
    </>}
    <Row icon="LockKeyhole"  label="Use screen lock" toggle={lock.enabled} onPress={lock.toggle} disabled={!lock.available}/>
    {!!lock.message&&<Text accessibilityLiveRegion="polite" style={s.detail}>{lock.message}</Text>}
    <Row icon="Bell" label={process.env.EXPO_PUBLIC_PROMISES_EXPERIENCE_V3==='true'?'Reminders & Focus':'Reminders'} onPress={onReminders||onSettings}
      detail={remindersEnabled===undefined?null:remindersEnabled?'On':'Off'}/>
    <Row icon="ShieldCheck" label="Privacy and data" onPress={onPrivacy||onSettings}/>
    <Row exit icon="LogOut" label="Sign out" onPress={onSignOut||signOut}/>
    {!!account.error&&<Text accessibilityRole="alert" style={s.problem}>We couldn’t refresh your account. Check your connection and try again.</Text>}
  </>;
}

function fields(profile,allowCountry=false) {
  return {
    name:profile.name||'',
    age:validAge(profile.age)?String(profile.age):'',
    gender:validGender(profile.gender)?profile.gender:'undisclosed',
    ...(allowCountry?{country:profile.country??null}:{})
  };
}

function CountryPicker({value,update,disabled,failure}) {
  const [open,setOpen]=useState(false),[query,setQuery]=useState('');
  const select=code=>{update('country',code);setOpen(false);setQuery('');};
  const rows=Object.entries(countries).filter(([code,label])=>(label+' '+code).toLowerCase().includes(query.trim().toLowerCase()));
  return <View>
    <Text style={s.label}>Country (optional)</Text>
    <Pressable accessibilityRole="button" accessibilityLabel="Country (optional)"
      style={[s.field,failure?.field==='country'&&s.invalid]} disabled={disabled} onPress={()=>setOpen(true)}>
      <Text style={[s.choice,s.flex]}>{countryName(value)||'Choose a country'}</Text>
      <Glyph name="ChevronRight" size={19} color={soft}/>
    </Pressable>
    {open&&<Modal visible animationType="slide" onRequestClose={()=>setOpen(false)}>
      <SafeAreaView style={[s.page,{paddingHorizontal:22}]}>
        <Bar back={()=>setOpen(false)} title="Country"/>
        <TextInput autoFocus accessibilityLabel="Search countries" placeholder="Search countries" value={query} onChangeText={setQuery} style={[s.input,{flex:0,minHeight:50,borderBottomWidth:1,borderColor:pale}]}/>
        <Pressable onPress={()=>select(null)} accessibilityRole="button" style={[s.row,s.destination]}><Text style={[s.choice,s.link]}>Prefer not to say / clear</Text></Pressable>
        <FlatList data={rows} keyExtractor={item=>item[0]} keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={s.small}>No matching countries.</Text>}
          renderItem={({item:[code,label]})=><Pressable onPress={()=>select(code)} accessibilityRole="radio" accessibilityState={{checked:value===code}} style={[s.row,s.destination,s.divider]}>
            <Text style={[s.choice,s.flex]}>{label}</Text>{value===code&&<Glyph name="Check" size={20} color={link}/>}
          </Pressable>}/>
      </SafeAreaView>
    </Modal>}
  </View>;
}
function ProfileFields({value,update,disabled,failure,showAge=true,allowCountry=false}) {
  function field(key,label){
    const isName=key==='name';
    return <View style={!isName&&s.age}>
      <Text style={s.label}>{label}</Text>
      <View style={[s.field,failure?.field===key&&s.invalid]}>
        {isName&&<Glyph name="UserRound" size={21} color={soft}/>}
        <TextInput accessibilityLabel={label} editable={!disabled} value={value[key]}
          onChangeText={v=>update(key,v)} autoCorrect={false}
          autoCapitalize={isName?'words':'none'} autoComplete={isName?'given-name':'off'}
          maxLength={isName?80:undefined} keyboardType={isName?'default':'number-pad'}
          style={s.input}/>
      </View>
    </View>;
  }
  return <>
    {field('name','First name')}
    {showAge&&field('age','Age')}
    {allowCountry&&<CountryPicker value={value.country} update={update} disabled={disabled} failure={failure}/>}
    <View accessibilityRole="radiogroup" accessibilityLabel="Gender" style={s.choices}>
      <Text style={s.label}>Gender</Text>
      {Object.entries(profileGenders).map(([key,text])=>{
        const label=key==='undisclosed'?'Prefer not to say':text;
        const checked=value.gender===key;
        return <Pressable key={key} accessibilityRole="radio" accessibilityLabel={label}
          accessibilityState={{checked,disabled}} disabled={disabled}
          style={state=>[s.row,s.radioRow,checked&&s.checkedRow,pressed(state)]} onPress={()=>update('gender',key)}>
          <Text style={[s.choice,s.flex,checked&&s.link]}>{label}</Text>
          <View style={[s.radio,checked&&s.selected]}>{checked&&<View style={s.fill}/>}</View>
        </Pressable>;
      })}
    </View>
  </>;
}

function FormPage({children,footer,overview=false}) {
  const {height,fontScale}=useWindowDimensions();
  const compact=height/fontScale<790;
  return <SafeAreaView style={s.page}>
    <KeyboardAvoidingView style={s.flex} behavior={Platform.OS==='ios'?'padding':undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        contentContainerStyle={[s.inner,compact&&s.compact,overview&&s.overview]}>
        {children}
      </ScrollView>
      {footer}
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

function Agreement({checked,toggle,open,disabled}) {
  const {height,fontScale}=useWindowDimensions();
  const notice=(kind,label)=>(
    <Pressable accessibilityRole="link" accessibilityLabel={label} disabled={disabled}
      onPress={()=>open(kind)} hitSlop={4}>
      <Text style={[s.legal,s.link]}>{label}</Text>
    </Pressable>
  );
  return <View style={[s.agreement,height/fontScale<790&&{marginTop:22}]}>
    <Pressable accessibilityRole="checkbox" accessibilityLabel="I agree to the Terms and have read the Privacy Notice"
      accessibilityState={{checked,disabled}} disabled={disabled}
      onPress={toggle} style={s.hitArea}>
      <View style={[s.box,checked&&s.ticked]}>{checked&&<Glyph name="Check" size={17} color={white}/>}</View>
    </Pressable>
    <View style={s.flex}>
      <View style={s.agreementLine}>
        <Text style={s.legal}>I agree to the</Text>
        {notice('terms','Terms')}
        <Text style={s.legal}>and have read</Text>
      </View>
      {notice('privacy','the Privacy Notice.')}
    </View>
  </View>;
}

function SetupSession({account,age,onSubmit,onOpenNotice,onBack,busy=false,error}) {
  // A Google sign-in or an interrupted signup can reach us without an age.
  // Ask again in that case. A date of birth never crosses this boundary.
  const years=age??account.setupAge??account.profile?.age;
  const hasAge=validAge(years);
  const allowCountry=profileCountry&&account.profileCountry===true;
  const [value,setValue]=useState(()=>fields({...account.profile,name:account.profile?.name||account.name,age:years},allowCountry));
  const [accepted,setAccepted]=useState(false);
  const [failure,setFailure]=useState(null);
  const submitting=useRef(false);
  const disabled=busy||!account.userId||account.paused===true||account.expired===true;
  const update=(key,v)=>{setValue(old=>({...old,[key]:v}));setFailure(null);};
  async function finish(){
    if(disabled||!accepted||submitting.current)return;
    const checked=memberDetails(value);
    if(checked.error){setFailure(checked);return;}
    submitting.current=true;
    setFailure(null);
    const {country,...details}=checked.profile;
    try{await onSubmit(allowCountry&&country!==(account.profile?.country??null)?{...details,country}:details);}
    catch{setFailure({error:'Couldn’t confirm your profile. Please try again.'});}
    finally{submitting.current=false;}
  }
  return <FormPage>
    <Bar back={onBack||account.signOut} busy={disabled}/>
    <Text style={s.heading} accessibilityRole="header">Your profile</Text>
    <Text style={[s.small,s.question]}>What should we call you?</Text>
    <ProfileFields value={value} update={update} disabled={disabled} failure={failure} showAge={!hasAge} allowCountry={allowCountry}/>
    <Agreement checked={accepted} toggle={()=>setAccepted(v=>!v)} open={onOpenNotice} disabled={disabled}/>
    {!!(failure?.error||error)&&<Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.problem}>
      {failure?.error||error}
    </Text>}
    <View style={s.bottom}>
      <Action onPress={finish} disabled={disabled||!accepted}>{busy?'Saving…':'Finish setting up'}</Action>
    </View>
  </FormPage>;
}

export function SetupProfile(props){
  return <SetupSession key={props.account.userId} {...props}/>;
}

function ProfileSession(props) {
  const {profile,account,initialEdit=false,onSave,onClose,bottomNav}=props;
  const allowCountry=profileCountry&&account.profileCountry===true;
  const [editing,setEditing]=useState(initialEdit);
  const [draft,setDraft]=useState(()=>fields(profile,allowCountry));
  const [failure,setFailure]=useState(null);
  const [busy,setBusy]=useState(false);
  const [verified,setVerified]=useState(null);
  const current=verified||profile;
  const pending=useRef(null);
  const alive=useRef(true);
  useLayoutEffect(()=>{alive.current=true;return ()=>{alive.current=false;};},[]);
  const editable=!!account.userId&&account.sync===true&&!account.paused&&!account.expired&&!!account.api;
  const leave=()=>{
    if(!alive.current)return;
    if(!editing||initialEdit)onClose();
    else {setDraft(fields(current,allowCountry));setEditing(false);setFailure(null);}
  };
  const dirty=editing&&JSON.stringify(draft)!==JSON.stringify(fields(current,allowCountry));
  const back=()=>{
    if(pending.current)return;
    if(refined&&dirty){
      Alert.alert('Discard profile changes?','Your saved profile will stay as it is.',[
        {text:'Keep editing',style:'cancel'},
        {text:'Discard',style:'destructive',onPress:leave}
      ]);return;
    }
    leave();
  };
  useLayoutEffect(()=>{
    const listener=BackHandler.addEventListener('hardwareBackPress',()=>{back();return true;});
    return ()=>listener.remove();
  },[editing,current,initialEdit,onClose,dirty]);
  useLayoutEffect(()=>()=>{
    pending.current?.abort();
    pending.current=null;
  },[editable,account.userId]);
  const edit=()=>{setDraft(fields(current,allowCountry));setFailure(null);setEditing(true);};
  function update(field,value){
    setDraft(old=>({...old,[field]:value}));
    setFailure(null);
  }
  async function save() {
    if(pending.current||!editable)return;
    const checked=memberDetails(draft);
    if(checked.error){setFailure(checked);return;}
    const task=pending.current=new AbortController();
    const active=()=>pending.current===task&&!task.signal.aborted;
    setBusy(true);
    setFailure(null);
    let confirmed;
    try {
      const api=(path,method,data)=>account.api(path,method,data,task.signal);
      const {country,...details}=checked.profile;
      // Country is optional; don't send an unchanged field to the provider,
      // especially when the server has just disabled this independent gate.
      confirmed=await saveMemberProfile(allowCountry&&country!==(current.country??null)?{...details,country}:details,api,active);
    } catch(err) {
      if(active())setFailure({error:err?.status===401?'Please sign in again to save your profile.':
        'We couldn’t verify your changes. Check your connection and try again.'});
    } finally {
      if(active()){pending.current=null;setBusy(false);}
    }
    if(!confirmed||task.signal.aborted)return;
    const next={...profile,...confirmed};
    setVerified(next);
    setEditing(false);
    onSave(next);
  }
  if(!editing)return <FormPage key="view" overview footer={bottomNav}>
    <Overview {...props} profile={current} edit={edit}/>
  </FormPage>;
  return <FormPage key="edit">
    <Bar busy={busy} back={back} title="Edit profile"/>
    <View style={s.editIdentity}><Avatar small name={draft.name}/></View>
    <ProfileFields value={draft} update={update} disabled={!editable||busy} failure={failure} allowCountry={allowCountry}/>
    {(!editable||failure)&&<Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.problem}>
      {!editable?'Sign in and connect to save your profile.':failure.error}</Text>}
    <View style={s.bottom}>
      <Action onPress={save} disabled={!editable||busy}>
        {busy?'Saving…':'Save changes'}
      </Action>
    </View>
  </FormPage>;
}

// Neither unverified changes nor a pending request may follow a Clerk session change.
export function MemberProfile(props) {
  return <ProfileSession key={props.account.userId+'-'+String(props.account.sync)} {...props}/>;
}

const body={fontFamily:sansFamily,fontSize:16,lineHeight:23,color:ink,letterSpacing:-.3};
const title={fontFamily:'Newsreader',fontSize:25,lineHeight:32,color:ink,letterSpacing:-.9};
const s=StyleSheet.create({
  page:{flex:1,backgroundColor:white},
  flex:{flex:1},center:{textAlign:'center'},row:{flexDirection:'row',alignItems:'center',gap:10},
  inner:{flexGrow:1,paddingHorizontal:26,paddingTop:18,paddingBottom:37,width:'100%',maxWidth:560,alignSelf:'center'},
  compact:{paddingTop:10,paddingBottom:16},overview:{paddingBottom:12},
  pressed:{opacity:.7},disabled:{opacity:.47},
  round:{width:44,height:44,borderRadius:22,alignItems:'center',justifyContent:'center',backgroundColor:pale},
  spacer:{width:44},wordmark:title,barTitle:{...body,fontSize:18,lineHeight:26,letterSpacing:-.9},
  heading:{...body,fontSize:26,lineHeight:35,letterSpacing:-1,marginTop:30},
  small:{...body,fontSize:15,lineHeight:22,color:soft},question:{marginTop:8,marginBottom:24},
  label:{...body,fontSize:14,lineHeight:20,marginBottom:9},
  field:{flexDirection:'row',alignItems:'center',gap:10,paddingHorizontal:16,borderWidth:1.15,borderColor:'#C9CFDB',borderRadius:15},
  age:{marginTop:19},input:{...body,flex:1,minWidth:0,minHeight:52,paddingHorizontal:0,paddingVertical:12},
  choices:{marginTop:22},choice:{...body,fontSize:15.5},
  radioRow:{minHeight:50,paddingHorizontal:18,paddingVertical:9,borderRadius:14,backgroundColor:pale,marginTop:6},
  checkedRow:{backgroundColor:'#F0F2FF'},link:{color:link},
  radio:{width:18,height:18,borderRadius:9,borderWidth:1.6,borderColor:'#AFB8C9',backgroundColor:white,alignItems:'center',justifyContent:'center'},
  selected:{borderColor:blue},fill:{height:10,width:10,borderRadius:5,backgroundColor:blue},
  agreement:{flexDirection:'row',marginTop:27,marginLeft:-9},
  agreementLine:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',columnGap:4},
  hitArea:{width:45,minHeight:45,paddingTop:7,alignItems:'center'},
  box:{width:21,height:21,borderRadius:5,borderWidth:1.4,borderColor:soft,alignItems:'center',justifyContent:'center'},
  ticked:{backgroundColor:blue,borderColor:blue},legal:{...body,fontSize:14},
  problem:{...body,fontSize:14,lineHeight:20,color:'#AD3151',marginTop:16},invalid:{borderColor:'#AD3151'},
  bottom:{marginTop:'auto',paddingTop:30,gap:14},
  action:{justifyContent:'center',alignItems:'center',minHeight:55,paddingHorizontal:14,paddingVertical:12,backgroundColor:blue,borderRadius:28},
  actionText:{...body,color:white,textAlign:'center'},
  identity:{alignItems:'center',marginTop:20,marginBottom:20},
  journey:{paddingHorizontal:16,paddingVertical:14,borderRadius:18,gap:8,backgroundColor:'#F0F2FF',marginBottom:6},
  week:{flexDirection:'row',gap:5,marginTop:3},day:{flex:1,height:5,borderRadius:3,backgroundColor:'#D8DCFA'},
  filledDay:{backgroundColor:blue},
  avatar:{alignSelf:'center',alignItems:'center',justifyContent:'center',backgroundColor:'#E8EBFF'},
  initial:{fontFamily:'Newsreader',color:link,letterSpacing:-.5},
  name:{...title,marginTop:13,marginBottom:2},
  editButton:{marginTop:13,paddingVertical:10,paddingHorizontal:19,minHeight:45,minWidth:150,borderRadius:23,
    justifyContent:'center',backgroundColor:'#F0F2FF'},
  editIdentity:{marginTop:21,marginBottom:25},
  destination:{minHeight:56,gap:13},icon:{width:28,alignItems:'center'},
  rowBody:{minHeight:56,paddingVertical:10,gap:7},divider:{borderBottomWidth:1,borderBottomColor:'#DCE0EB'},
  detail:{...body,fontSize:14,lineHeight:20,color:soft},
  track:{width:45,height:26,borderRadius:14,paddingHorizontal:2.5,justifyContent:'center',backgroundColor:'#CDD3DF'},
  active:{backgroundColor:blue,alignItems:'flex-end'},knob:{width:21,height:21,borderRadius:11,backgroundColor:white},
  exit:{marginTop:9}
});
