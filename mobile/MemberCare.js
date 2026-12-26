import {Artwork,artworkEnabled} from './artworkAssets';
import {sansFamily} from './typography';
import {bibleLicenseRows} from '../modules/scripture/editions.mjs';
import React, {useCallback,useEffect,useRef,useState} from 'react';
import {ActivityIndicator, Alert, Modal, AppState, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import {SvgXml} from 'react-native-svg';
import {morning, sprig, receipt, shield} from './careArt.mjs';
import { SafeAreaView } from 'react-native-safe-area-context';
import {randomUUID} from 'expo-crypto';
import Feather from './ScreenIcon';
import {memberDetails,saveMemberProfile} from '../modules/journey/index.mjs';
import {SetupProfile} from './MemberProfile';
import {bookmarkKey,libraryKey,scriptureKey,withBookmark} from './bookmark.mjs';
import {eraseScriptureLibrary} from './scriptureStorage.mjs';
import {eraseDecision} from './FaithDecision';
import {eraseSpiritualData} from './spiritualRhythms.mjs';
import {eraseUnifiedReminderPreferences} from './unified-reminders.mjs';
import * as SecureStore from 'expo-secure-store';
import {DeviceSetup,useDeviceVisible} from './DeviceGate';
import {ArrivalConsent} from './Arrival';
import {gatheringPassage} from '../modules/scripture/gathering.mjs';

const path='/api/operations';
const labels={terms:'Terms and conditions',privacy:'Privacy and data use',ai:'AI notice',providers:'Third-party services',bible:'Bible translations'};
const reasons={alignment:'Doesn’t align with Scripture',harmful:'Could cause harm',repeated:'Repeated wording',other:'Something else'};
const iris='#4148E8';
function Action({label,onPress,disabled=false,plain=false,danger=false}) {
  return <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress}
    style={[s.button,plain&&s.plain,danger&&!plain&&c.danger,disabled&&s.disabled]}>
    <Text style={[s.label,plain?s.colour:s.white,danger&&plain&&c.dangerText]}>{label}</Text>
  </Pressable>;
}
function Check({label,checked,toggle,disabled=false}) {
  return <Pressable accessibilityRole="checkbox" accessibilityLabel={label}
    accessibilityState={{checked,disabled}} onPress={toggle} disabled={disabled} style={s.row}>
    <Feather name={checked?'check-square':'square'} size={22} color={iris}/>
    <Text style={[s.body,s.flex]}>{label}</Text>
  </Pressable>;
}

// Keep this bundled copy in sync with web/operations-notices.html. The native
// notice tests check every section against the same version, including headings.
const noticeEdition="Version 2026-12-14.2";
const matchesEdition=version=>noticeEdition==='Version '+version;
const bundledNotices={
  bible:bibleLicenseRows,
  terms:[
    "Promises is a Christian reflection and worship app for people aged 16 and over. Keep your account secure and never share a sign-in code.",
    "Respect other participants. Do not harass, pressure or impersonate anyone. Do not disclose another person’s information, record participants without permission or share music and other media you have no right to use.",
    "Use Report to flag a prayer. You can request another review. Abusive behaviour may result in restricted access. For help, review requests and questions about your data, contact the Promises team. Keep private entries, passwords and login codes out of email.",
    {address:"onenetservers@gmail.com"},
    "A checkout preview does not charge you or start a paid subscription. Do not enter real payment details in a preview.",
  ],
  privacy:[
    "Your check-ins can include personal details about your feelings and faith. When you save to Journey, we keep the date, up to four confirmed feelings, any custom feeling you add, the Scripture reference and translation, your prayer and its source, your edits and any reflection you enter. The original typed draft and voice transcript are separate from this record.",
    "We store the version and time of your agreement, notice acknowledgement and optional training preference. These records help us honour your choices. You can change this preference in Your data choices.",
    "Older entries can be kept after they leave the 30-day Free view. Use the Journey controls to remove saved entries. Export your history before deleting your account. For corrections or deletion support, email the Promises team. Clearing Journey does not erase separate support requests or records of agreement.",
    {address:"onenetservers@gmail.com"},
    {heading:"On this phone"},
    "When offline access is on, Promises can keep a copy of your profile, recent Journey entries and a draft on this phone. You can manage these copies under Storage and offline use.",
    "If you turn on reminders, your phone stores the times you choose. Notifications may appear on your lock screen. They do not include your name, feelings or journal entries. Widgets and playback controls may show reminder times or the title of a track.",
    {heading:"Deleting your account"},
    "Open Account settings, choose Delete account and confirm after a recent sign-in. This permanently removes your journal, profile, requests, consent records, partnerships and hosted sessions. You can also request deletion before accepting new terms. If your sign-in could not be removed, retry deletion. Resolve active subscriptions and hand over staff responsibilities first. Cancel any recurring payments with the provider separately.",
    "We keep a hash of the account identifier to prevent records from being recreated. Payment receipts and staff audit records can remain under replacement identifiers. Payment providers may keep their own records. Information shared with others, copies outside Promises and backups may remain after deletion.",
    {heading:"Trusted partners"},
    "You can invite someone you trust. Confirm their identity separately before sharing. Your partner sees your chosen name and only the feelings you choose to share. An update lasts up to a day. A seven-day permission still requires you to choose each update. Your journal, original words and voice recordings stay out of partner updates.",
    "Partners can use short replies and propose a time to call. Promises does not exchange phone numbers. Ghost Mode hides your presence and sends a notice to your confirmed partner. You can clear a feeling, stop sharing, block a partner or use the quiet exit to end connections without a notice.",
    {heading:"Care and reports"},
    "Choosing to pray sends no message. To contact a minister, confirm that you are at least 18, select the recipient and review what you will send. You may include your preferred language and reply time. The selected minister receives your message and can reply in the app. You can send up to three follow-ups.",
    "Reporting a minister stops the conversation. A separate duty reviewer can see the concern category, case reference and timing. Only include the latest reply if you want it reviewed. A prayer report sends the displayed prayer, source, Scripture reference and reason to designated reviewers. Withdrawing a request removes its message and reply. Someone may already have read it.",
    "If a request for care needs attention, safeguarding staff and administrators see its random case number, status and timing. The escalation view omits your identity and message. You can switch ministers by writing a new message and consenting again. Sending it withdraws your earlier request.",
    {heading:"Minister applications"},
    "Applicants provide a display name, ministry, a way to verify their affiliation and confirmation of training and conduct. Authorised administrators review applications before granting access. Do not submit identity documents or private contact details through the application form.",
    {heading:"Activity and Live sessions"},
    "Staff can see grouped counts of saved prayer sources and Scripture references shared by at least five members. Technical staff can view the route, status, timing and random identifier of an API request for up to seven days. These logs omit messages, recordings and journal text.",
    "The service retains request status and staff actions for accountability. Hosting or joining Live uses a room code, session details and connection data. A host can request a separate pass and approve listeners. Keep passes separate from invitation links. Listening statistics can include startup time, interruptions and reconnects. Any audio you broadcast may be heard by everyone admitted to the gathering.",
  ],
  ai:[
    "Before a check-in becomes a prayer, an English-language safety check runs on your device. It can miss risks or interrupt a harmless message. The support screen does not contact a minister or emergency service. If anyone may be in immediate danger, contact local emergency services directly.",
    "Promises suggests feelings, Scripture, prayers and music based on your check-in. It can misread your words or offer an unsuitable suggestion. Review what you share, correct the feeling or choose another option. Check Scripture against the named edition.",
    "On supported phones, Promises can download files to recognise speech and suggest feelings on your device. Voice check-ins need microphone access. You can type instead and review your words before continuing. The training preference is optional. It applies to examples you separately offer for review. A journal entry, prayer request or recording is never automatically submitted for training.",
    "Promises cannot provide medical advice, emergency assistance or continuous pastoral care. Contact someone you trust for personal support. In an emergency, contact your local emergency services.",
  ],
  providers:[
    "Clerk manages sign-in and email verification. If you choose a social sign-in, the selected provider shares the identity details you approve. Vercel hosts the app and APIs. Neon stores account and session records. Model and asset downloads may contact Hugging Face, jsDelivr or Google Fonts. These services may receive technical data such as network addresses.",
    "Scripture searches may send the reference and translation to a Bible provider. Availability depends on the provider and your location.",
    "Listen to music in Promises or select an audio file from your device. Only share or broadcast music you have permission to use.",
    "Stripe or Paystack may provide a checkout preview. Do not enter real payment details in a preview. A link to a service does not imply endorsement.",
  ],
};

function NoticeText({section}) {
  return <View style={s.noticeText}>
    <Text style={s.note}>{noticeEdition}</Text>
    {bundledNotices[section].map((item,i)=>typeof item==='string'
      ?<Text key={i} selectable style={s.body}>{item}</Text>
      :item.heading?<Text key={i} accessibilityRole="header" style={c.section}>{item.heading}</Text>
        :<Text key={i} selectable style={s.note}>{item.address}</Text>)}
  </View>;
}

function NoticeLinks({open,selected,additionalOnly=false,except}) {
  return Object.entries(labels).map(([section,label])=>{
    if(section===except||(additionalOnly&&(section==='terms'||section==='privacy')))return null;
    return <Pressable key={section} accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{expanded:selected===section}} onPress={()=>open(section)} style={s.row}>
      <Text style={[c.link,s.flex]}>{label}</Text>
      <Feather name="chevron-right" size={20} color={iris}/>
    </Pressable>;
  });
}

function NoticeSheet({section,close,children}) {
  const [related,setRelated]=useState('');
  const back=()=>related?setRelated(''):close();
  return <Modal visible animationType="slide" onRequestClose={back}>
    <SafeAreaView style={s.page}>
      <View style={s.noticeBar}>
        <Pressable accessibilityRole="button" accessibilityLabel={related?'Back to '+labels[section]:'Close notice'}
          onPress={back} style={s.noticeBack}>
          <Feather name={related?'chevron-left':'x'} size={20} color={iris}/>
          {process.env.EXPO_PUBLIC_PROMISES_REFINEMENT_V4!=='true'&&<Text style={c.link}>{related?'Back':'Close'}</Text>}
        </Pressable>
      </View>
      <ScrollView style={related?s.hidden:s.flex} contentContainerStyle={s.noticeInner}
        accessibilityElementsHidden={!!related} importantForAccessibility={related?'no-hide-descendants':'auto'}>
        <Text style={s.title} accessibilityRole="header">{labels[section]}</Text>
        <NoticeText section={section}/>
        <Text accessibilityRole="header" style={c.section}>Related notices</Text>
        <NoticeLinks open={setRelated} selected={related} except={section}/>
        {children}
      </ScrollView>
      {!!related&&<ScrollView key={related} style={s.flex} contentContainerStyle={s.noticeInner}>
        <Text style={s.title} accessibilityRole="header">{labels[related]}</Text>
        <NoticeText section={related}/>
      </ScrollView>}
    </SafeAreaView>
  </Modal>;
}

export function Notices({account={},additionalOnly=false}) {
  const [section,setSection]=useState('');
  return <View>
    {!!account.userId&&!account.sync&&<Text style={s.note}>You can still read the notices here.</Text>}
    {!!account.userId&&account.sync&&account.operations===false&&<Text style={s.note}>You can read the notices, but you can’t change your data choices right now.</Text>}
    <NoticeLinks open={setSection} selected={section} additionalOnly={additionalOnly}/>
    {!!section&&<NoticeSheet section={section} close={()=>setSection('')}/>}
  </View>;
}
const deletionErrors={
  recent_login_required:'Sign out, sign back in and retry within five minutes. Use two-step verification if enabled.',
  billing_unresolved:'Resolve pending payments or subscriptions and wait for the paid period to end before trying again.',
  handover_required:'Arrange a handover of outstanding ministry or staff duties before deletion.',
  confirmation_expired:'Confirmation expired. Start again to request a new one.',
  account_paused:'Contact support to review your account restrictions.'
};

export function DeleteAccount({account}) {
  const [ticket,setTicket]=useState(null);
  const [confirmation,setConfirmation]=useState('');
  const [busy,setBusy]=useState(false);
  const task=useRef(null);
  const active=useRef(true);
  useEffect(()=>{
    active.current=true;
    return ()=>{active.current=false;task.current?.abort();};
  },[account.userId]);
  function cancel() {setTicket(null);setConfirmation('');}
  async function submit(final=false) {
    if(task.current||!active.current||!account.userId)return;
    if(final&&(!ticket||confirmation!=='DELETE'))return;
    const ctrl=task.current=new AbortController();
    setBusy(true);
    try {
      const body=final?{action:'deleteConfirm',confirmation,challenge:ticket.challenge}:{action:'deleteRequest'};
      const data=await account.api('/api/account','POST',body,ctrl.signal);
      if(ctrl.signal.aborted)return;
      if(!final){
        if(!/^[a-f0-9]{64}$/.test(data?.challenge))throw Error();
        setTicket(data);
        return;
      }
      cancel();
      const key=bookmarkKey(account.userId);
      if(key&&(data?.identityPending||data?.deleted)){
        const id=account.userId;
        // Remove any elevated library, including partial encrypted writes,
        // regardless of whether the feature is currently enabled.
        const elevated=scriptureKey(id);
        const hasLibrary=await Promise.all([elevated,elevated+'.pending',elevated+'.previous'].map(k=>SecureStore.getItemAsync(k).catch(()=>null)));
        if(hasLibrary.some(Boolean))await eraseScriptureLibrary(id,{remove:k=>SecureStore.deleteItemAsync(k)});
        await Promise.all([key,libraryKey(id)].map(id=>withBookmark(id,k=>SecureStore.deleteItemAsync(k)).catch(()=>{})));
      }
      if(data?.identityPending||data?.deleted){await eraseSpiritualData(SecureStore,account.userId).catch(()=>{});await eraseDecision(SecureStore,account.userId).catch(()=>{});await eraseUnifiedReminderPreferences(SecureStore,account.userId).catch(()=>{});}
      if(data?.identityPending){
        await account.signOut();
        Alert.alert('Your Promises data has been erased','Your sign-in could not be removed yet. Sign back in and select Delete account again to finish.');
      }else if(data?.deleted) {
        const signedOut=await account.signOut();
        Alert.alert('Your account has been deleted',signedOut?'':'Close the app and reopen it to clear this session.');
      }else throw Error();
    } catch(error) {
      if(ctrl.signal.aborted)return;
      cancel();
      Alert.alert('Couldn’t confirm deletion',deletionErrors[error.code]||'Check your connection, sign in again and retry.');
    } finally {
      if(!ctrl.signal.aborted)setBusy(false);
      if(task.current===ctrl)task.current=null;
    }
  }
  if(!ticket)return <Action label={busy?'Checking account…':'Delete account'} plain disabled={busy} onPress={()=>submit()}/>;
  return <View style={s.panel}>
    <Text style={s.label} accessibilityRole="header">Permanently delete your account?</Text>
    <Text style={s.body}>{ticket.retry?'Your Promises data has already been removed. Finish deleting your sign-in.':
      'This erases your journal, requests, invitations and hosted sessions. Export anything you want to keep first. Cancel external subscriptions separately. Limited billing and audit records may remain.'}</Text>
    <Text style={s.note}>Type DELETE to confirm. This cannot be undone.</Text>
    <TextInput accessible accessibilityLabel="Type DELETE to confirm" value={confirmation} onChangeText={setConfirmation}
      style={[s.input,{minHeight:50}]} autoCorrect={false} autoCapitalize="characters" editable={!busy} maxLength={12}/>
    <Action plain label="Keep account" onPress={cancel} disabled={busy}/>
    <Action label="Delete permanently" disabled={busy||confirmation!=='DELETE'} onPress={()=>
      Alert.alert('Delete permanently?','This cannot be undone.',[
        {text:'Cancel',style:'cancel'}, {text:'Delete',style:'destructive',onPress:()=>submit(true)}
      ])}/>
  </View>;
}

function Terms({account,version,previous,onSuccess}) {
  const [section,setSection]=useState('');
  const [terms,setTerms]=useState(!!previous);
  const [privacy,setPrivacy]=useState(!!previous);
  const [training,setTraining]=useState(previous?.training===true);
  const [saving,setSaving]=useState(false);
  async function save() {
    if(!terms||!privacy||saving)return;
    setSaving(true);
    try {
      const saved=await account.api(path,'POST',{action:'consent',version,accepted:terms,privacy,training});
      if(saved?.version!==version||saved?.training!==training)throw Error();
      onSuccess(saved);
    } catch {
      Alert.alert('Unable to save your choices.','Check your connection and try again.');
    } finally {setSaving(false);}
  }
  if(!matchesEdition(version))return <Text accessibilityRole="alert" style={s.body}>
    Update Promises to read the latest notices and change your choices.
  </Text>;
  if(!previous)return <>
    <ArrivalConsent account={account} onOpenNotice={setSection} version={version} terms={terms} privacy={privacy}
      setTerms={setTerms} setPrivacy={setPrivacy} saving={saving} save={save}/>
    <NoticeLinks open={setSection} selected={section} additionalOnly/>
    {!!section&&<NoticeSheet section={section} close={()=>setSection('')}/>}
  </>;
  return <>
    <Text style={s.title} accessibilityRole="header">Your data choices</Text>
    <Text style={s.note}>Review your privacy choices and decide whether to share examples for AI training.</Text>
    <Notices account={account}/>
    <Check label="I accept the terms and conditions" checked={terms} toggle={()=>setTerms(!terms)} disabled={saving}/>
    <Check label="I’ve read the privacy and data use notice" checked={privacy} toggle={()=>setPrivacy(!privacy)} disabled={saving}/>
    <Check label="Allow my separately submitted examples to be considered for AI training (optional)" checked={training} toggle={()=>setTraining(!training)} disabled={saving}/>
    <Action label="Save choices" onPress={save} disabled={!terms||!privacy||saving}/>
  </>;
}

function QuietExit({account}){
  const [state,setState]=useState('ready');
  const stop=async()=>{
    setState('saving');
    try{
      const result=await account.api('/api/partners','POST',{action:'quiet'});
      if(!result?.quiet)throw Error();
      setState('stopped');
    }catch{
      setState('ready');
      Alert.alert('Could not confirm that sharing stopped.','Try again when connected.');
    }
  };
  return <Action plain disabled={state!=='ready'}
    label={state==='stopped'?'Partner sharing stopped':state==='saving'?'Stopping sharing…':'Stop partner sharing'}
    onPress={()=>Alert.alert('End prayer partner links and call requests silently?','Nothing is shared again until you allow new invitations.',
      [{text:'Cancel',style:'cancel'},{text:'Stop sharing',style:'destructive',onPress:stop}])}/>;
}

export function MemberGate({account,children}) {
  const visible=useDeviceVisible();
  const [storedHome,setHome]=useState(null);
  const applied=useRef(null);
  const resume=account.resumeHome?.version?account.resumeHome:null;
  const home=resume&&resume!==applied.current?resume:storedHome;
  const [confirmed,setConfirmed]=useState(null);
  const [protection,setProtection]=useState(false);
  const [notice,setNotice]=useState('');
  const [saving,setSaving]=useState(false);
  const [problem,setProblem]=useState('');
  const pending=useRef(null);
  useEffect(()=>()=>{pending.current=null;},[account.userId,account.api]);
  const [retry,setRetry]=useState(0);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    if(!account.userId||!account.operations||account.paused||account.fromCache) return;
    setFailed(false);
    if(resume&&resume!==applied.current){
      applied.current=resume;
      setHome(resume);
      return;
    }
    const controller=new AbortController();
    account.api(path,'GET',undefined,controller.signal).then(result=>{
      if(!result?.version)throw Error('Missing notices');
      if(!controller.signal.aborted)setHome(result);
    }).catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return ()=>controller.abort();
  },[account.userId,account.operations,account.api,account.paused,account.fromCache,resume,retry]);
  // Older releases stored the entered first name solely in Neon. Repair
  // that specific blank-Clerk case after current consent, using the normal
  // account-scoped PUT. Never overwrite a nonblank provider name on load.
  const legacyName = account.profile?.name?.trim();
  const needsNameRepair = process.env.EXPO_PUBLIC_PROMISES_PROFILE_SYNC_V2==='true' &&
    account.userId && account.sync && !account.fromCache && !account.paused &&
    !account.clerkFirstName && legacyName &&
    home?.version && home.consent?.version===home.version &&
    !memberDetails(account.profile).error;
  const attemptedNameRepair=useRef(null);
  useEffect(()=>{
    if(!needsNameRepair || attemptedNameRepair.current===account.userId || confirmed)return;
    attemptedNameRepair.current=account.userId;
    const controller=new AbortController();
    account.api('/api/me','PUT',{repairName:true},controller.signal)
      .catch(()=>{if(!controller.signal.aborted)attemptedNameRepair.current=null;});
    return ()=>controller.abort();
  },[needsNameRepair,account.userId,account.api,confirmed]);
  if(!account.userId)return <SafeAreaView style={s.page}><Text style={s.body}>Sign in to continue.</Text></SafeAreaView>;
  if(account.fromCache&&account.cache?.allowed(account.cacheState)&&matchesEdition(account.cacheState.version)){
    const {version}=account.cacheState;
    return children({version,consent:{version},workspaces:[]},setHome);
  }
  if(account.unverified||account.fromCache)return <SafeAreaView style={s.page}>
    <ScrollView contentContainerStyle={s.wrap}>
      <Text accessibilityRole="header" style={s.title}>We couldn’t verify this account</Text>
      <Text style={s.body}>{account.error||'Reconnect to check your account.'}</Text>
      <Action label="Try again" onPress={account.refreshAccess}/>
      <Action plain label="Sign out" onPress={account.signOut}/>
      <Notices account={account}/>
    </ScrollView>
  </SafeAreaView>;
  if(!account.operations||account.paused)return children(null,setHome);
  const profile=confirmed||account.profile||{};
  const currentVersion=home?.version&&home.consent?.version===home.version;
  async function submit(details){
    if(saving||pending.current)return;
    const token=pending.current={};
    const current=()=>pending.current===token;
    setSaving(true);setProblem('');
    try{
      // A retry after a failed profile read must not reset an earlier training choice.
      if(!currentVersion){
        const training=home.consent?.training===true;
        const consent=await account.api(path,'POST',{action:'consent',version:home.version,accepted:true,privacy:true,training});
        if(!current())return;
        if(consent?.version!==home.version||consent.training!==training)throw Error();
        setHome(previous=>({...previous,consent}));
      }
      const result=await saveMemberProfile(details,account.api,current);
      if(!current())return;
      setConfirmed(result);
      setProtection(true);
    }catch{
      if(current())setProblem('We couldn’t confirm your account details. Check your connection and try again.');
    }finally{
      if(current()){pending.current=null;setSaving(false);}
    }
  }
  if(home?.version&&!matchesEdition(home.version)&&(!currentVersion||memberDetails(profile).error)){
    return <SafeAreaView style={s.page}>
      <ScrollView contentContainerStyle={s.wrap}>
        <Text accessibilityRole="header" style={s.title}>Your notices have changed</Text>
        <Text style={s.body}>Update Promises to read the latest terms and privacy notice before you continue.</Text>
        <Action label="Sign out" plain onPress={account.signOut}/>
        <QuietExit account={account}/><DeleteAccount account={account}/>
      </ScrollView>
    </SafeAreaView>;
  }
  if(protection)return <DeviceSetup userId={account.userId} onDone={()=>setProtection(false)}/>;
  if(home?.version&&memberDetails(profile).error)return <>
    <SetupProfile account={account} age={account.setupAge} busy={saving} error={problem}
      onOpenNotice={setNotice} onSubmit={submit}/>
    {!!notice&&visible&&<NoticeSheet section={notice} close={()=>setNotice('')}>
      <QuietExit account={account}/><DeleteAccount account={account}/>
    </NoticeSheet>}
  </>;
  if(currentVersion)return children(home,setHome,confirmed);
  if(!failed&&!home)return <SafeAreaView style={s.page}>
    <View style={[s.wrap,{alignItems:'center'}]}>
      <Text accessibilityRole="header" style={s.title}>Promises</Text>
      <ActivityIndicator accessibilityLabel="Opening Promises" color={iris}/>
    </View>
  </SafeAreaView>;
  return <SafeAreaView style={s.page}>
    <KeyboardAvoidingView style={s.flex} behavior={Platform.OS==='ios'?'padding':undefined}>
    <ScrollView contentContainerStyle={s.wrap} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
    {failed?<><Text style={s.body}>Your notices couldn’t load.</Text>
      <Action label="Try again" onPress={()=>setRetry(i=>i+1)}/>
      <Notices account={account}/></>:
      <Terms account={account} version={home.version} onSuccess={consent=>setHome({...home,consent})}/>}
    <Action label="Sign out" plain onPress={account.signOut}/>
    {!!account.userId&&<QuietExit account={account} key={account.userId}/>}
    {!!account.userId&&<DeleteAccount account={account}/>}
  </ScrollView></KeyboardAvoidingView></SafeAreaView>;
}

function Preferences({choices,value,setValue}) {
  return <View style={c.wrap}>{choices.map(option=>
    <Pressable key={option} accessibilityRole="button" accessibilityState={{selected:value===option}}
      onPress={()=>setValue(value===option?'':option)} style={[c.option,value===option&&c.chosen]}>
      <Text style={value===option?c.link:c.muted}>{option}</Text>
    </Pressable>)}</View>;
}

function Choice({label,selected,disabled,onPress}) {
  return <Pressable accessibilityRole="radio" accessibilityState={{checked:selected,disabled}}
    onPress={onPress} disabled={disabled} style={[c.choice,selected&&c.chosen]}>
    <Text style={[c.body,s.flex]}>{label}</Text>
    <Feather name={selected?'check-circle':'circle'} size={21} color={selected?'#4148E8':'#7383A6'}/>
  </Pressable>;
}

function MessageHistory({row}) {
  const [visible,setVisible]=useState(false);
  if(!row.message&&!row.reply&&!row.turns?.length)return null;
  return <>
    <Pressable accessibilityRole="button" accessibilityState={{expanded:visible}}
      style={c.row} onPress={()=>setVisible(value=>!value)}>
      <Feather name="lock" color="#60677D" size={18}/>
      <Text style={[c.link,s.flex]}>{visible?'Hide messages':'Show messages'}</Text>
      <Feather name={visible?'chevron-up':'chevron-down'} color="#4148E8" size={20}/>
    </Pressable>
    {visible&&<>
      {row.turns?.map((turn,i)=><View key={i} style={c.thread}>
        <View style={c.sent}><Text style={c.link}>You</Text><Text style={c.body}>{turn.message}</Text></View>
        <View style={c.received}><Text style={c.muted}>Minister</Text><Text style={c.body}>{turn.reply}</Text></View>
      </View>)}
      {!!row.message&&<View style={c.sent}><Text style={c.link}>You</Text><Text style={c.body}>{row.message}</Text></View>}
      {!!row.reply&&<View style={c.received}><Text style={c.muted}>Reply</Text><Text style={c.body}>{row.reply}</Text></View>}
    </>}
  </>;
}

function requestStage(row) {
  const states={open:'Awaiting review',accepted:'Waiting for a reply',responded:'Reply received',
    closed:'Closed',flagged:'Under review',resolved:'Review complete',withdrawn:'Withdrawn'};
  return row.stopped?(row.reviewed?'Review complete':'Awaiting independent review'):
    row.appealed&&row.status!=='resolved'?'Awaiting independent review':
    row.status==='open'&&row.kind==='care'?'Waiting for a reply':Object.hasOwn(states,row.status)?states[row.status]:'Status unavailable';
}
function RequestProgress({row}) {
  const stage=requestStage(row);
  const title=row.kind==='care'?'Pastoral care':'Prayer report';
  const when=Date.parse(row.createdAt);
  return <>
    <Text style={c.title} accessibilityRole="header">{title}</Text>
    <Text selectable style={c.muted}>Reference {row.id}</Text>
    <View style={c.timeline}>
      <View style={c.dot}/>
      <Text style={c.body}>{row.minister?'Sent to '+row.minister:'Request received'}</Text>
      {Number.isFinite(when)&&<Text style={c.muted}>{new Date(when).toLocaleString()}</Text>}
    </View>
    <View style={c.last}>
      <View style={c.ring}/>
      <Text style={c.stage}>{stage}</Text>
      {row.stopped&&<Text style={c.muted}>Contact stopped.</Text>}
    </View>
  </>;
}

export function MemberCentre({guard,account,home,setHome,onBack,mode,media,onMode,cohesive=false,onPrayerSupport,onPrivatePrayers,initialRequestId,navigationRef,preferredEdition='BSB'}) {
  const [minister,setMinister]=useState('');
  const [reason,setReason]=useState('');
  const [message,setMessage]=useState('');
  const [consent,setConsent]=useState(false);
  const [busy,setBusy]=useState(false);
  const pending=useRef(null);
  const [reroute,setReroute]=useState(null);
  const [follow,setFollow]=useState(null);
  const [adult,setAdult]=useState(null);
  const [preview,setPreview]=useState(false);
  const [concern,setConcern]=useState(null);
  const [evidence,setEvidence]=useState(false);
  const [language,setLanguage]=useState('');
  const [period,setPeriod]=useState('');
  const [preferences,setPreferences]=useState(false);
  const [hidden,setHidden]=useState(AppState.currentState==='background');
  const [notice,setNotice]=useState('');
  const restored=cohesive&&mode==='requests'&&navigationRef?.current&&navigationRef.current.owner===account.userId?navigationRef.current:null;
  const [requestId,setRequestId]=useState(restored?restored.requestId:initialRequestId||null),[requestFilter,setRequestFilter]=useState(restored?.filter||'all'),[requestLimit,setRequestLimit]=useState(restored?.limit||12),[ack,setAck]=useState(null);
  useEffect(()=>{if(cohesive&&mode==='requests'&&navigationRef)navigationRef.current={owner:account.userId,requestId,filter:requestFilter,limit:requestLimit};},[cohesive,mode,navigationRef,account.userId,requestId,requestFilter,requestLimit]);
  const inFlight=useRef(null);
  const ministers=(home.ministers||[]).filter(m=>follow?m.key===follow.recipientKey:m.key!==reroute?.recipientKey);
  const selected=ministers.find(m=>m.key===minister);
  const reviewing=preview&&!!selected;
  const editMessage=useCallback(()=>{setConsent(false);setPreview(false);},[]);
  function leaveLocal(){
    if(busy||inFlight.current)return;
    if(reviewing)return editMessage();
    if(concern){changeRecipient();return;}
    if(reroute||follow||mode==='care'&&adult!==null){
      const leave=()=>changeRecipient();
      if(message.trim())Alert.alert('Discard this unsent message?','Your earlier request stays unchanged.',[{text:'Keep editing',style:'cancel'},{text:'Discard',style:'destructive',onPress:leave}]);
      else leave();
      return;
    }
    if(ack){setAck(null);return;}
    if(requestId){setRequestId(null);return;}
  }
  useEffect(()=>{
    if(!guard)return;
    const local=reviewing?editMessage:cohesive&&(concern||reroute||follow||mode==='care'&&adult!==null||ack||mode==='requests'&&requestId)?leaveLocal:null;
    const value={busy,dirty:!!message.trim()||mode==='report'&&!!reason,backToEditor:local};
    guard.current=value;
    return ()=>{if(guard.current===value)guard.current=null;};
  });
  function changeRecipient(row=null){
    setReroute(row);setMinister('');setMessage('');setConsent(false);pending.current=null;
    setAdult(null);setPreview(false);setConcern(null);setEvidence(false);setReason('');setFollow(null);
    setLanguage('');setPeriod('');setPreferences(false);
  }
  const report=mode==='report';
  const ready=consent&&(report?!!reason:adult===true&&preview&&!!selected&&!!message.trim());
  const active=useRef(true);
  useEffect(()=>{
    active.current=true;
    const subscription=AppState.addEventListener('change',state=>{
      setHidden(state!=='active');
      if(state!=='active'){setConsent(false);setEvidence(false);}
    });
    return ()=>{active.current=false;inFlight.current?.abort();subscription.remove();};
  },[account.userId]);
  async function request(action) {
    if(!active.current||inFlight.current||busy||AppState.currentState==='background')return;
    const controller=inFlight.current=new AbortController();
    let saved=false;
    setBusy(true);
    setNotice('');
    try {
      if(action) {
        const result=await account.api(path,'POST',action,controller.signal);
        if(!active.current||controller.signal.aborted)return;
        if(!result?.id||(action.action==='withdraw'&&(result.id!==action.id||result.status!=='withdrawn')))throw Error();
        saved=true;
        // An acknowledged withdrawal must leave the local inbox even if the
        // connection drops before the subsequent list refresh completes.
        if(action.action==='withdraw'||action.action==='reroute'){
          setHome(old=>({...old,requests:(old.requests||[]).filter(row=>row.id!==action.id)}));
        }
        if(action.action==='concern'||action.action==='appeal'){
          setHome(old=>({...old,requests:old.requests.map(row=>row.id!==action.id?row:
            action.action==='concern'?{...row,status:'closed',stopped:true,needsHandover:false}:
              {...row,mayAppeal:false,appealed:true,status:'flagged',outcome:null})}));
        }
        if(action.action==='withdraw'){
          setNotice('Request withdrawn.');if(cohesive)setRequestId(null);
        }else{
          changeRecipient();
          const title=report?'Report received':action.action==='concern'?'Contact stopped':action.action==='appeal'?'Second review requested':'Request received';
          if(cohesive&&!report&&['care','followup','reroute'].includes(action.action)){
            if(mode==='requests')setRequestId(result.id);else setAck({id:result.id,title});
          }else Alert.alert(title,'Reference '+result.id+'. Check Your requests for updates.');
        }
      }
      const updated=await account.api(path,'GET',undefined,controller.signal);
      if(controller.signal.aborted)return;
      if(!updated?.version)throw Error();
      setHome(updated);
    } catch {
      if(controller.signal.aborted||!active.current)return;
      if(saved)setNotice('Saved. Refresh Your requests when you’re back online.');
      else Alert.alert('Couldn’t complete your request.', 'Try again when you’re connected.');
    } finally {
      if(inFlight.current===controller)inFlight.current=null;
      if(active.current&&!controller.signal.aborted){
        setBusy(false);
        if(saved&&mode!=='requests'&&(!cohesive||report)){if(guard)guard.current=null;onBack();}
      }
    }
  }
  function submit() {
    if(!ready||busy)return;
    const model=({'On-device AI draft':'generated','Guided prayer':'local','Your own words':'edited'})[media?.prayerSource]||'authored';
    const draft=report?{action:'report',ref:media.ref,prayer:media.prayer,model,reason,consent}:
      {action:follow?'followup':reroute?'reroute':'care',adult:true,message:message.trim(),minister,consent,
        ...((reroute||follow)?{id:(reroute||follow).id}:{}),...(language&&!follow?{language}:{}),...(period&&!follow?{window:period}:{})};
    const key=JSON.stringify(draft);
    if(pending.current?.key!==key)pending.current={key,id:randomUUID()};
    return request({...draft,requestId:pending.current.id});
  }
  if(hidden)return <Text style={c.muted}>Private</Text>;
  if(cohesive&&ack)return <>
    <View style={c.ackIcon}><Artwork id="care-acknowledgement" style={{width:76,height:76,borderRadius:14}} fallback={<SvgXml xml={receipt} width={90} height={64}/>}/></View>
    <Text accessibilityRole="header" style={c.title}>{ack.title}</Text>
    <Text style={c.body}>Your message was sent. You can check for replies in Your requests.</Text>
    <Text selectable style={c.muted}>Reference {ack.id}</Text>
    {!!notice&&<Text accessibilityRole="alert" style={c.stage}>{notice}</Text>}
    <Action label="View my requests" onPress={()=>onMode('requests',ack.id)}/>
  </>;
  if(mode==='notices')return <Terms account={account} version={home.version} previous={home.consent}
    onSuccess={consent=>{setHome({...home,consent});onBack();}}/>;
  if(concern)return <>
    <Text accessibilityRole="header" style={c.title}>Stop contact on this request?</Text>
    <Text style={c.body}>The minister won’t receive this report. A safeguarding reviewer will see your reason, reference and timing.</Text>
    <Text style={c.muted}>Your reason</Text>
    {Object.entries({boundaries:'Requested private contact',pressure:'Pressure or coercion',conduct:'Inappropriate behaviour',other:'Another concern'}).map(([key,label])=>
      <Choice key={key} selected={key===reason} label={label} disabled={busy} onPress={()=>{setConsent(false);setReason(key);}}/>)}
    {!!concern.reply&&<><Text style={s.body}>{concern.reply}</Text>
      <Check label="Include only the latest reply above" checked={evidence} disabled={busy} toggle={()=>{setEvidence(!evidence);setConsent(false);}}/></>}
    <Check label="Stop this conversation and send my concern for review" disabled={busy} checked={consent} toggle={()=>setConsent(!consent)}/>
    <Action danger label="Stop contact and report" disabled={busy||!consent||!reason} onPress={()=>request({action:'concern',id:concern.id,reason,evidence,consent})}/>
    <Action plain label="Cancel" disabled={busy} onPress={()=>changeRecipient()}/>
  </>;
  const selectedRequest=home.requests?.find(row=>row.id===requestId);
  const filteredRequests=(home.requests||[]).filter(row=>requestFilter==='all'||(requestFilter==='active'?!['closed','resolved','withdrawn'].includes(row.status)&&!row.stopped:['closed','resolved','withdrawn'].includes(row.status)||row.stopped));
  if(cohesive&&mode==='requests'&&!reroute&&!follow&&!requestId)return <>
    <View style={c.row}><Text accessibilityRole="header" style={[c.title,s.flex]}>Your requests</Text><Pressable accessibilityLabel="Refresh requests" accessibilityRole="button" disabled={busy} onPress={()=>request()} style={c.refresh}>{busy?<ActivityIndicator color={iris}/>:<Feather name="refresh-cw" size={21} color={iris}/>}</Pressable></View>
    {!!notice&&<Text accessibilityRole="alert" style={c.stage}>{notice}</Text>}
    <View style={c.wrap}>{[['all','All'],['active','Active'],['closed','Closed']].map(([key,label])=><Pressable key={key} accessibilityRole="button" accessibilityState={{selected:requestFilter===key}} style={[c.option,requestFilter===key&&c.chosen]} onPress={()=>{setRequestFilter(key);setRequestLimit(12);}}><Text style={c.muted}>{label}</Text></Pressable>)}</View>
    {!filteredRequests.length&&<>{artworkEnabled&&Array.isArray(home.requests)&&home.requests.length===0&&<Artwork id="empty-private-requests" style={{width:86,height:86,borderRadius:17,alignSelf:'center'}}/>}<Text style={c.muted}>No {requestFilter==='all'?'':requestFilter+' '}requests.</Text></>}
    {filteredRequests.slice(0,requestLimit).map(row=><Pressable key={row.id} accessibilityRole="button" accessibilityLabel={'Open '+(row.kind==='care'?'pastoral care':'prayer report')+' request, '+requestStage(row)+', '+row.id} onPress={()=>setRequestId(row.id)} style={[c.row,c.listRow]}><View style={[s.flex,{gap:3}]}><Text style={c.body}>{row.kind==='care'?'Pastoral care':'Prayer report'}</Text><Text style={c.stage}>{requestStage(row)}</Text><Text style={c.muted}>{row.minister||'Review team'}{Number.isFinite(Date.parse(row.createdAt))?' · '+new Date(row.createdAt).toLocaleDateString():''}</Text></View><Feather name="chevron-right" size={22} color={iris}/></Pressable>)}
    {filteredRequests.length>requestLimit&&<Action label="Show more requests" plain onPress={()=>setRequestLimit(n=>n+12)}/>}
    <Action label="Ask for prayer" onPress={()=>onMode('care')}/>
  </>;
  if(cohesive&&mode==='requests'&&!reroute&&!follow&&!selectedRequest)return <>
    <Text accessibilityRole="header" style={c.title}>Your request</Text>
    <Text style={c.body}>This request is not available on this phone. Refresh to check for updates.</Text>
    {!!notice&&<Text accessibilityRole="alert" style={c.stage}>{notice}</Text>}
    <Action label="Refresh requests" plain disabled={busy} onPress={()=>request()}/>
  </>;
  if(mode==='requests'&&!reroute&&!follow)return <>
    <View style={c.row}>
      <Text accessibilityRole="header" style={[c.title,s.flex]}>Your requests</Text>
      <Pressable accessibilityLabel="Refresh requests" accessibilityRole="button" disabled={busy}
        accessibilityState={{disabled:busy}} onPress={()=>request()} style={c.refresh}>
        {busy?<ActivityIndicator color={iris}/>:<Feather name="refresh-cw" size={21} color={iris}/>}
      </Pressable>
    </View>
    {!!notice&&<Text accessibilityRole="alert" style={c.stage}>{notice}</Text>}
    {!home.requests?.length&&<Text style={s.note}>Your care requests and prayer reports will appear here.</Text>}
    {(cohesive?[selectedRequest]:home.requests||[]).map(row=><View key={row.id} style={c.request}>
      {row.stopped&&<SvgXml xml={shield} width={48} height={54}/>}
      {row.kind==='report'&&row.status==='open'&&<SvgXml xml={receipt} width={97} height={68}/>}
      <RequestProgress row={row}/>
      <MessageHistory row={row}/>
      {row.kind==='care'&&!row.stopped&&row.status==='responded'&&!!row.recipientKey&&!row.needsHandover&&(row.turns?.length||0)<3&&
        <Action label="Reply to minister" plain disabled={busy} onPress={()=>{changeRecipient();setFollow(row);setMinister(row.recipientKey);}}/>}
      {row.kind==='care'&&!row.stopped&&<Action label="Raise a concern" plain disabled={busy} onPress={()=>{changeRecipient();setConcern(row);}}/>}
      {row.kind==='report'&&!!row.outcome&&<Text style={s.note}>{row.outcome==='referred'?'The reviewer identified a concern.':'Review completed.'}</Text>}
      {row.mayAppeal&&<Action label="Ask for independent review" plain disabled={busy} onPress={()=>
        Alert.alert('Send the original report to a different reviewer?','',[{text:'Cancel',style:'cancel'},
          {text:'Send',onPress:()=>request({action:'appeal',id:row.id,consent:true})}])}/>}
      {row.needsHandover===true&&<Text style={s.body} accessibilityRole="alert">Please choose another minister or withdraw this request.</Text>}
      {row.kind==='care'&&!row.stopped&&['open','accepted'].includes(row.status)&&home.ministers?.some(m=>m.key!==row.recipientKey)&&
        <Action label="Choose another minister" plain disabled={busy} onPress={()=>changeRecipient(row)}/>}
      <Action label="Withdraw" plain danger disabled={busy} onPress={()=>Alert.alert('Withdraw this request?',
        row.kind==='report'?'This removes your prayer report.':'This removes messages, replies and any linked concern.',[{text:'Keep'}, {text:'Withdraw',style:'destructive',onPress:()=>request({action:'withdraw',id:row.id})}])}/>
    </View>)}
    {!cohesive&&<Action label="Ask for prayer" onPress={()=>onMode('care')}/>}
    {!cohesive&&process.env.EXPO_PUBLIC_PROMISES_FAITH_V3==='true'&&<Action label="Explore faith" plain onPress={()=>onMode('explore')}/>}
    {!cohesive&&process.env.EXPO_PUBLIC_PROMISES_FAITH_V3!=='true'&&!!home.resources?.length&&<Text accessibilityRole="header" style={c.section}>Reviewed resources</Text>}
    {!cohesive&&process.env.EXPO_PUBLIC_PROMISES_FAITH_V3!=='true'&&home.resources?.map(item=><View style={s.panel} key={item.id}>
      <Text style={c.section}>{item.title}</Text><Text style={s.body} selectable>{item.content}</Text>
    </View>)}
  </>;
  if(report&&!media?.ref)return <Text style={c.body}>Open the prayer you want to report first.</Text>;
  if(report)return <>
    <Text accessibilityRole="header" style={c.title}>What concerned you?</Text>
    <View accessibilityRole="radiogroup">{Object.entries(reasons).map(([id,label])=><Choice key={id} label={label} selected={reason===id}
      disabled={busy} onPress={()=>{setConsent(false);setReason(id);}}/>)}</View>
    <Text style={c.section}>What the review team will see</Text>
    <Text style={c.link}>{media.ref} · {media.prayerSource||'Authored prayer'}</Text>
    <View style={c.quote}><Text style={c.body}>{media.prayer}</Text></View>
    <Text style={c.muted}>Your journal stays private.</Text>
    <Check checked={consent} toggle={()=>setConsent(!consent)} disabled={busy}
      label="Send this prayer, reference, source and reason to the review team."/>
    <Action label="Send report" disabled={!ready||busy} onPress={submit}/>
  </>;
  const cancel=()=>{
    const leave=()=>{if(reroute||follow)changeRecipient();else onBack();};
    if((reroute||follow)&&message.trim())Alert.alert('Discard this unsent message?','',[
      {text:'Keep editing',style:'cancel'},{text:'Discard',style:'destructive',onPress:leave}
    ]);
    else leave();
  };
  if(reviewing)return <>
    <Text accessibilityRole="header" style={c.title}>{selected.name} will receive</Text>
    <Text style={c.muted}>{selected.ministry}</Text>
    <View style={c.paper}>
      <View style={c.sprig} accessible={false}><SvgXml xml={sprig} width={44} height={44}/></View>
      <Text style={c.body}>{message.trim()}</Text>
      {(!!language||!!period)&&<View style={c.preferences}>
        <Text style={c.muted}>{[language,period&&period+' UTC'].filter(Boolean).join(' · ')}</Text>
      </View>}
    </View>
    <Pressable accessibilityRole="button" onPress={editMessage} disabled={busy} style={c.row}>
      <Text style={c.link}>Edit message</Text>
    </Pressable>
    <View style={c.row}><Feather name="mail" size={21} color={iris}/>
      <Text style={[c.body,s.flex]}>Look for replies in Your requests. Response times vary.</Text></View>
    {reroute&&<Text style={s.note}>Your earlier request will be withdrawn.</Text>}
    <Check checked={consent} disabled={busy} toggle={()=>setConsent(!consent)}
      label={'Send this message and selected preferences to '+selected.name+' at '+selected.ministry+'.'}/>
    <Action label={follow?'Send reply':reroute?'Withdraw and send new request':'Send request'} disabled={!ready||busy} onPress={submit}/>
  </>;
  const verse=gatheringPassage('scripture:'+preferredEdition+':PSA:46:1:1')||gatheringPassage('scripture:BSB:PSA:46:1:1');
  if(cohesive&&!reroute&&!follow&&adult===null)return <>
    {artworkEnabled&&<Artwork id="prayer-care" style={{width:112,height:112,borderRadius:20,alignSelf:'center'}}/>}
    {verse&&<View style={c.verseCard}><Text selectable style={c.verse}>{verse.verse}</Text><Text style={c.link}>{verse.ref} · {verse.edition}</Text></View>}
    <Text accessibilityRole="header" style={c.title}>You can pray here.</Text>
    <Text style={c.body}>Jesus, I put my trust in you. Guide my steps and teach me to follow you. Amen.</Text>
    <View style={c.links}>
      {[['users','Pray with a partner','partners'],['mail','Your requests','requests'],...(onPrayerSupport?[['heart','Anonymous prayer support','prayerBoard']]:[]),...(onPrivatePrayers?[['book-open','My private prayers','prayerJourney']]:[]),...(media?.prayer?[['flag','Report a prayer','report']]:[])].map(([icon,label,next])=><Pressable key={next} accessibilityRole="button" style={c.row} onPress={()=>next==='prayerBoard'?onPrayerSupport():next==='prayerJourney'?onPrivatePrayers():onMode(next)}><Feather name={icon} color={iris} size={21}/><Text style={[c.body,s.flex]}>{label}</Text><Feather name="chevron-right" color={iris} size={22}/></Pressable>)}
    </View>
    {ministers.length?<><Text style={c.section}>Ask a minister for prayer</Text><Text style={c.muted}>Private messages are for people aged 18 and over.</Text><Action label="I’m 18 or older" onPress={()=>setAdult(true)}/><Action label="I’m younger or unsure" plain onPress={()=>setAdult(false)}/></>:<Text style={c.body}>No minister is available right now. You can return here later.</Text>}
  </>;
  if(cohesive&&!reroute&&!follow&&adult===false)return <>
    <Text accessibilityRole="header" style={c.title}>You can still pray here.</Text>
    <Text style={c.body}>Keep praying and reading here. Ask a parent, carer or trusted adult to help you reach a safeguarding lead.</Text>
    <Action label="Explore faith" onPress={()=>onMode('explore')}/>
  </>;
  return <>
    {!reroute&&!follow&&adult!==true&&<View style={c.landscape} accessible={false}>
      <Artwork id="prayer-care" style={{width:"100%",height:"100%"}} resizeMode="cover" fallback={<SvgXml xml={morning} width="100%" height="100%"/>}/>
    </View>}
    <Text accessibilityRole="header" style={c.title}>{follow?'Reply to your minister':reroute?'Choose another minister':adult===true?'Ask for prayer':'You can pray here.'}</Text>
    {reroute?<Text style={c.body}>Write a new message. Sending it withdraws your previous request. Your previous minister may already have read it.</Text>:!follow&&adult!==true&&<>
      <Text style={c.body}>Jesus, I put my trust in you. Guide my steps and teach me to follow you. Amen.</Text>
      <Text style={c.muted}>Read John 1:35–42 today, then Luke 11:1–4 when you are ready.</Text>
      <View style={c.links}>
        <Pressable accessibilityRole="button" style={c.row} onPress={()=>onMode('partners')}>
          <Feather name="users" color={iris} size={21}/><Text style={[c.body,s.flex]}>Pray with a partner</Text>
          <Feather name="chevron-right" color={iris} size={22}/>
        </Pressable>
        <Pressable accessibilityRole="button" style={c.row} onPress={()=>onMode('requests')}>
          <Feather name="mail" color={iris} size={21}/><Text style={[c.body,s.flex]}>Your requests</Text>
          <Feather name="chevron-right" color={iris} size={22}/>
        </Pressable>
        {!!media?.prayer&&<Pressable accessibilityRole="button" style={c.row} onPress={()=>onMode('report')}>
          <Feather name="flag" color={iris} size={21}/><Text style={[c.body,s.flex]}>Report a prayer</Text>
          <Feather name="chevron-right" color={iris} size={22}/>
        </Pressable>}
      </View>
    </>}
    {!ministers.length?<Text style={s.body}>No minister is available right now. You can return here later.</Text>:
      adult!==true?<><Text style={s.body}>Direct messages are for adults aged 18 or older.</Text>
      {adult===false?<Text style={s.note}>Keep praying and reading here. Ask a parent, carer or trusted adult to help you reach a safeguarding lead.</Text>:
        <><Action label="I’m 18 or older" onPress={()=>setAdult(true)}/>
        <Action label="I’m younger or unsure" plain onPress={()=>setAdult(false)}/></>}</>:
      <>
      <Text style={c.muted}>To</Text>
      <View accessibilityRole="radiogroup">{ministers.map(m=><Choice key={m.key} selected={m.key===minister} label={m.name+' · '+m.ministry}
        disabled={busy} onPress={()=>{setMinister(m.key);setConsent(false);}}/>)}</View>
      {selected&&<>
        <View style={c.row}><Text style={c.muted}>Reply</Text><Text style={c.body}>Inside Promises</Text></View>
        <TextInput accessibilityLabel="Message for your minister" value={message} onChangeText={v=>{setMessage(v);setConsent(false);}}
          maxLength={800} multiline style={c.editor} editable={!busy} textAlignVertical="top" placeholder="What would you like to share?"/>
        <Text style={c.muted}>Keep personal contact details out of your message.</Text>
        {!follow&&<Action label={preferences?'Hide reply preferences':'Reply preferences (optional)'} plain onPress={()=>setPreferences(!preferences)}/>}
        {!follow&&preferences&&<>
          <Text style={s.note}>Choose a language and time (UTC). Tap again to clear. Reply times vary.</Text>
          <Preferences choices={['English','French','Yoruba','Igbo','Hausa','Portuguese','Spanish']} value={language} setValue={setLanguage}/>
          <Preferences choices={['Morning','Afternoon','Evening']} value={period} setValue={setPeriod}/>
        </>}
        <Action label="Review message" disabled={!message.trim()||busy} onPress={()=>{setConsent(false);setPreview(true);}}/>
      </>}
      </>}
    <Action label={reroute?'Keep original request':follow?'Cancel':'Done'} plain disabled={busy} onPress={cancel}/>
  </>;
}
const s=StyleSheet.create({
  noticeBar:{paddingHorizontal:12,borderBottomWidth:1,borderBottomColor:'#EEF0F7',alignItems:'flex-start'},
  noticeBack:{minHeight:48,flexDirection:'row',gap:6,alignItems:'center',paddingHorizontal:8},
  noticeInner:{alignSelf:'center',width:'100%',maxWidth:580,paddingHorizontal:24,paddingTop:10,paddingBottom:40},
  hidden:{display:'none'},
  noticeText:{gap:14,paddingTop:4,paddingBottom:22},
  flex:{flex:1},page:{flex:1,backgroundColor:'#FFF'},wrap:{alignSelf:'center',width:'100%',maxWidth:580,padding:24,gap:16,flexGrow:1,justifyContent:'center'},
  title:{fontFamily:'Newsreader',fontSize:23,lineHeight:30,color:'#121A34',marginVertical:12},
  row:{flexDirection:'row',gap:12,alignItems:'center',paddingVertical:10,minHeight:48},
  body:{fontFamily:sansFamily,fontSize:16,lineHeight:24,color:'#121A34'},
  input:{fontFamily:sansFamily,fontSize:16,lineHeight:24,color:'#121A34',padding:14,minHeight:120,borderRadius:16,borderColor:'#94A5D8',borderWidth:1},
  note:{fontFamily:sansFamily,fontSize:15,lineHeight:22,color:'#51607C'},panel:{padding:14,gap:12,borderRadius:18,backgroundColor:'#F3F6FC'},
  label:{fontFamily:sansFamily,fontSize:15,lineHeight:22,color:'#11162B',textAlign:'center'},white:{color:'#FFF'},colour:{color:iris},
  button:{alignItems:'center',justifyContent:'center',backgroundColor:iris,padding:14,minHeight:54,borderRadius:27},
  plain:{backgroundColor:'#F1F3F9'},disabled:{opacity:.55}
});

const c=StyleSheet.create({
  ackIcon:{alignSelf:'center',marginVertical:20},listRow:{borderBottomWidth:1,borderColor:'#E2E4EE',paddingVertical:13},verseCard:{backgroundColor:'#E9EBFE',padding:18,borderRadius:20,gap:13},verse:{fontFamily:'Newsreader',fontSize:24,lineHeight:31,color:'#11162B'},
  landscape:{aspectRatio:402/208,marginHorizontal:-20,marginTop:-14},
  title:{fontFamily:sansFamily,fontSize:21,lineHeight:29,color:'#11162B'},
  section:{fontFamily:sansFamily,fontSize:17,lineHeight:24,color:'#11162B',marginTop:12},
  body:{fontFamily:sansFamily,fontSize:16,lineHeight:25,color:'#11162B'},
  muted:{fontFamily:sansFamily,fontSize:14,lineHeight:21,color:'#60677D'},
  link:{fontFamily:sansFamily,fontSize:15,lineHeight:22,color:iris},
  stage:{fontFamily:sansFamily,fontSize:16,lineHeight:23,color:'#186860'},
  row:{alignItems:'center',flexDirection:'row',gap:14,minHeight:48},
  links:{borderTopWidth:1,borderTopColor:'#E2E4EE',paddingVertical:8,gap:4},
  choice:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12,minHeight:54,
    paddingHorizontal:14,paddingVertical:10,borderRadius:16},
  chosen:{backgroundColor:'#E8EBFF'},
  option:{minHeight:44,justifyContent:'center',paddingHorizontal:13,borderWidth:1,borderRadius:22,borderColor:'#E2E4EE'},
  wrap:{gap:8,flexDirection:'row',flexWrap:'wrap'},
  editor:{fontFamily:sansFamily,color:'#11162B',fontSize:18,lineHeight:27,minHeight:183,paddingVertical:21,
    borderTopWidth:1,borderBottomWidth:1,borderColor:'#E2E4EE'},
  paper:{backgroundColor:'#F3F6FF',borderRadius:17,padding:21,gap:15,minHeight:214},
  sprig:{alignSelf:'flex-end'},
  preferences:{borderTopColor:'#D6DFF6',borderTopWidth:1,paddingTop:16},
  request:{gap:12,paddingVertical:18,borderTopWidth:1,borderTopColor:'#E2E4EE'},
  timeline:{marginLeft:13,borderLeftWidth:2,borderColor:'#C8DED8',paddingLeft:25,paddingBottom:24,gap:5,marginTop:14},
  dot:{position:'absolute',top:3,left:-10,width:18,height:18,borderRadius:9,borderWidth:5,borderColor:'#E1F4ED',backgroundColor:'#186860'},
  last:{marginLeft:13,marginTop:-12,paddingLeft:27,gap:5,paddingBottom:9},
  ring:{position:'absolute',top:2,left:-8,width:18,height:18,borderRadius:9,borderWidth:2,borderColor:'#186860'},
  thread:{gap:12},
  sent:{alignSelf:'flex-end',width:'94%',backgroundColor:'#E8EBFF',borderRadius:20,padding:17,gap:8},
  received:{alignSelf:'flex-start',width:'94%',backgroundColor:'#E1F4ED',borderRadius:20,padding:17,gap:8},
  quote:{borderLeftWidth:3,borderColor:'#ABBAF4',paddingLeft:17,paddingVertical:5},
  refresh:{alignItems:'center',justifyContent:'center',width:46,height:46,borderRadius:23,backgroundColor:'#F1F3F9'},
  danger:{backgroundColor:'#A4384E'},dangerText:{color:'#A4384E'}
});
