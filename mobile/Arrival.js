import {sansFamily} from './typography';
import React, {useEffect, useRef, useState} from 'react';
import {
  Alert, BackHandler, KeyboardAvoidingView, Linking, Platform, Pressable,
  ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {StatusBar} from 'expo-status-bar';
import {Glyph} from './Glyph';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import {SvgXml} from 'react-native-svg';
import {publicPage} from './release.mjs';
import {authIssue, canAuthenticate, registrationAge, startEntryAuth} from './arrivalRoute.mjs';
import {googleMark} from './googleMark.mjs';

const blue='#4148E8', ink='#11162B', soft='#60677D', pale='#F1F3F9', rule='#DCE0EB', link='#343DD2';
const action = ({pressed}) => pressed && {opacity:0.72};

function Button({label, press, kind='primary', disabled=false, icon}) {
  const off = disabled || !press;
  return <Pressable accessibilityRole="button" accessibilityState={{disabled:off}}
    disabled={off} onPress={press} style={state=>[s.button,s[kind],off&&s.off,action(state)]}>
    {icon}
    <Text style={[s.text,s.center,{flexShrink:1,color:kind==='primary'?'#FFFFFF':kind==='google'?ink:link}]}>{label}</Text>
  </Pressable>;
}

function Header({title='Promises', back, disabled=false}) {
  return <View style={s.header}>
    <Pressable accessibilityRole="button" accessibilityLabel="Back" disabled={disabled}
      onPress={back} style={state=>[s.circle,action(state)]}>
      <Glyph name="ChevronLeft" size={22} color={ink}/>
    </Pressable>
    <Text style={[title==='Promises'?s.wordmark:s.text,s.center,s.flex]} accessibilityRole="header">{title}</Text>
    <View style={s.spacer}/>
  </View>;
}

const backgrounds = [blue, '#FFFFFF', ink];

function Introduction({step, change, signIn}) {
  const {width, fontScale} = useWindowDimensions();
  const scale = Math.min(1, Math.max(0.76,(width - 56)/322));
  const light=step===1;
  const foreground=light?ink:'#FFFFFF';
  const touchStart=useRef(null);
  const next=()=>step===2?signIn():change(step+1);
  const prev=()=>step?change(step-1):signIn();
  function swipe(event) {
    const start=touchStart.current;
    touchStart.current=null;
    if (!start) return;
    const x = event.nativeEvent.pageX-start.x;
    const y = event.nativeEvent.pageY-start.y;
    if (Math.abs(x)<64 || Math.abs(y)>Math.abs(x)/2) return;
    if (x<0) next();
    else if (step>0) prev();
  }
  const line = (text,size,height,letterSpacing,serif=false,color=foreground) =>
    <Text style={[s.center,{fontFamily:serif?'Newsreader':sansFamily,color,
      fontSize:size*scale,lineHeight:height*scale,letterSpacing:letterSpacing*scale}]}>{text}</Text>;
  return <>
    <View style={[s.row,s.introTop]}>
      <View style={s.row} accessible accessibilityLabel={`Introduction ${step+1} of 3`}>
        {[0,1,2].map(i=><View key={i} style={[s.track,{backgroundColor:
          i<=step?(light?blue:foreground):light?rule:'#868DF1'}]}/>)}
      </View>
      {step<2&&<Pressable accessibilityRole="button" style={s.skip} onPress={signIn}>
        <Text style={[s.text,{color:foreground}]}>Skip</Text>
      </Pressable>}
    </View>
    <View style={s.introText} onTouchStart={e=>{touchStart.current={x:e.nativeEvent.pageX,y:e.nativeEvent.pageY};}}
      onTouchEnd={swipe} onTouchCancel={()=>{touchStart.current=null;}}>
      <View accessible accessibilityRole="header" accessibilityLiveRegion="polite">
        {step===0?<>{line('Welcome to',23,32,-0.8)}{line('Promises.',55,68,-2.4,true)}</>:
          step===1?<>{line('Track your feelings.',30,42,-1.2)}{line('See what changes.',33,44,-1.8,true,blue)}</>:
          <>{line('Find comfort in',24,35,-0.9)}{line('God’s promises',32,43,-1.1,true,'#B6BEFF')}
            {line('through Scripture,',24,33,-0.9)}{line('prayer and music.',24,33,-0.9)}</>}
      </View>
    </View>
    <View style={[s.row,s.introBottom,fontScale>1.5&&s.wrap]}>
      <Pressable accessibilityRole="button" onPress={prev} style={state=>[s.row,s.back,action(state)]}>
        {step>0&&<Glyph name="ArrowLeft" size={22} color={foreground}/>}
        <Text style={[s.text,{color:foreground}]}>{step?'Back':'Sign in'}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={next}
        style={state=>[s.row,s.advance,{backgroundColor:foreground},action(state)]}>
        <Text style={[s.text,{color:backgrounds[step],fontSize:17}]}>{step===2?'Sign in':'Next'}</Text>
        <Glyph name="ArrowRight" size={21} color={backgrounds[step]}/>
      </Pressable>
    </View>
  </>;
}

const noticeSections = {
  terms: [
    ['Using Promises','Promises is a Christian reflection and worship app. This pilot is for invited testers. Use sample entries and keep your account secure. Features may change or be unavailable.'],
    ['Looking out for others','Respect other participants. Do not harass, pressure or impersonate anyone. Keep other people’s information private. Ask permission before recording anyone and only share media you have the right to use.'],
    ['', 'Use Report to flag a prayer. You can ask for another review. Abusive behaviour can lead to restricted access.'],
    ['Payments during the pilot','Use test payment details only. A test checkout does not create a paid subscription.'],
  ],
  privacy: [
    ['What you save','Guest entries last for this session. When you save to Journey, we keep the date, confirmed feelings, Scripture reference and translation, prayer, source and reflection. We leave out the original draft and voice transcript.'],
    ['Your choices','We record the version and time of your agreement and privacy acknowledgement. Training is optional and only applies to examples you separately submit for review.'],
    ['Who sees what','Partners see your chosen name and only the feelings you share. Clerk handles sign-in. Neon stores account and session records.'],
    ['', 'You can export or remove entries in Journey. Clearing entries leaves support requests and consent records in place.'],
  ],
};

function Notice({section, account, back}) {
  const url = publicPage(account.base,'/web/operations-notices.html#'+section);
  const openFull = ()=>Linking.openURL(url).catch(()=>Alert.alert('Couldn’t open the notice. Please try again.'));
  return <>
    <Header title={section==='terms'?'Terms and Conditions':'Privacy and data use'} back={back}/>
    <Text style={[s.small,s.soft,{marginTop:34}]}>Key points  ·  14 December 2026</Text>
    {noticeSections[section].map(([title,copy],i)=>
      <View key={i} style={{marginTop:title?24:15}}>
        {!!title&&<Text accessibilityRole="header" style={s.heading}>{title}</Text>}
        <Text selectable style={[s.body,s.soft,title&&{marginTop:12}]}>{copy}</Text>
      </View>
    )}
    <View style={{flexGrow:1,minHeight:16}}/>
    {!!url&&<Button label={section==='terms'?'Read the full Terms':'Read the full privacy notice'}
      press={openFull} kind="bare"/>}
    <Button label="Done" press={back} kind="quiet"/>
  </>;
}

export function ArrivalConsent({account,version,terms,privacy,setTerms,setPrivacy,saving,save}) {
  const [open,setOpen] = useState('');
  useEffect(()=>{
    if (!open) return;
    const handler=BackHandler.addEventListener('hardwareBackPress',()=>{setOpen('');return true;});
    return ()=>handler.remove();
  },[open]);
  if (open) return <Notice section={open} account={account} back={()=>setOpen('')}/>;
  function acknowledgement(section,title,label,checked,change) {
    return <View style={s.acknowledgement}>
      <Pressable accessibilityRole="link" disabled={saving} onPress={()=>setOpen(section)}
        style={state=>[s.noticeLink,action(state)]}>
        <Text style={[s.text,s.flex,s.blue]}>{title}</Text>
        <MaterialIcons name="chevron-right" size={22} color={blue}/>
      </Pressable>
      <Pressable accessibilityRole="checkbox" accessibilityLabel={label}
        accessibilityState={{checked,disabled:saving}} onPress={()=>change(!checked)}
        disabled={saving} style={state=>[s.agreement,action(state)]}>
        <MaterialIcons name={checked?'check-box':'check-box-outline-blank'}
          size={25} color={checked?blue:soft}/>
        <Text style={[s.body,s.flex]}>{label}</Text>
      </Pressable>
    </View>;
  }
  return <View>
    <Text accessibilityRole="header" style={[s.title,{fontSize:21}]}>Your profile and your privacy</Text>
    <Text style={[s.text,s.soft,{marginVertical:16}]}>
      Before you begin, read both documents. Your choices apply to your signed-in account.
    </Text>
    <Text style={[s.small,s.soft,{marginBottom:16}]}>Notice version · {version}</Text>
    {acknowledgement('terms','Terms and Conditions','I accept the terms and conditions',terms,setTerms)}
    {acknowledgement('privacy','Privacy and data use','I’ve read the privacy and data use notice',privacy,setPrivacy)}
    <View style={s.consentAside}>
      <MaterialIcons name="lock-outline" size={21} color={soft}/>
      <Text style={[s.body,s.soft,s.flex]}>
        Sharing examples for AI training is off. You can change this in Your data choices.
      </Text>
    </View>
    <Button label={saving?'Saving…':'Continue'} press={save} disabled={saving||!terms||!privacy}/>
  </View>;
}

const errors = {
  invalidAge:'Enter your age in whole years, up to 120.',
  invalidEmail:'Enter a valid email address.',
  incomplete:'Enter all six digits.',
  incorrect:'That code wasn’t recognised. Check it and try again.',
  expired:'That code expired. Request a new one.',
  limited:'Too many attempts. Wait a moment before trying again.',
  shortPassword:'Choose a longer password. Use at least 15 characters.',
  unsafePassword:'That password may be easy to guess or has appeared in a data breach. Choose another one.',
  password:'Please try a different password.',
  additional:'Your account needs an extra verification step.',
  address:'Check your address and whether you need to sign in or create an account.',
  pending:'A sign-in is already in progress.',
  cancelled:'You closed sign-in. You can try again.',
  failed:'We couldn’t connect to your account. Check your connection and try again.',
  unavailable:'Sign-in isn’t available right now.',
};

function Problem({issue}) {
  return issue ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite"
    style={[s.small,s.error]}>{errors[issue]||errors.failed}</Text> : null;
}

function CodeField({code,setCode,invalid,disabled}) {
  const [focus,setFocus]=useState(false);
  return <View style={[s.row,s.codes]}>
    {Array.from({length:6},(_,i)=>{
      const active=focus && i===code.length;
      return <View key={i} accessible={false} accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants" style={[s.digit,active&&s.active,invalid&&s.invalid]}>
        {active?<View style={s.caret}/>:<Text style={s.numeral}>{code[i]||''}</Text>}
      </View>;
    })}
    {/* One native field preserves paste, OS code suggestions and screen reader editing. */}
    <TextInput value={code} accessibilityLabel="Six-digit email code" keyboardType="number-pad"
      autoComplete={Platform.OS==='android'?'sms-otp':'one-time-code'} textContentType="oneTimeCode"
      onChangeText={value=>setCode(value.replace(/\D/g,'').slice(0,6))}
      onFocus={()=>setFocus(true)} onBlur={()=>setFocus(false)}
      caretHidden selectionColor="transparent" style={s.codeInput} editable={!disabled}
      selection={{start:code.length,end:code.length}}/>
  </View>;
}

function Verify({challenge,creating,email,busy,change,verify,resend,issue,clear,code,setCode,deadline}) {
  const [now,setNow]=useState(Date.now);
  const [help,setHelp]=useState(false);
  const expires=challenge.expiresAt;
  const expired=issue==='expired'||(expires>0&&Math.max(now,Date.now())>=expires);
  const seconds=Math.max(0,Math.ceil((deadline-Math.max(now,Date.now()))/1000));
  useEffect(()=>{
    if (expired||(!seconds&&!expires)) return;
    const timer=setInterval(()=>setNow(Date.now()),1000);
    return ()=>clearInterval(timer);
  },[deadline,expired,expires,seconds>0]);
  const countdown=`Resend code in ${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
  return <>
    <Text accessibilityRole="header" style={[s.title,{marginTop:76}]}>Check your email</Text>
    <Text style={[s.body,s.soft,{marginTop:18}]}>Enter the six-digit code we sent to</Text>
    <View style={[s.row,s.address]}>
      <Text style={[s.text,s.flex]} selectable>{email}</Text>
      <Pressable accessibilityRole="button" onPress={change} disabled={busy} style={s.textButton}>
        <Text style={[s.small,s.blue]}>Change email</Text>
      </Pressable>
    </View>
    <CodeField code={code} disabled={busy||expired} invalid={expired||issue==='incorrect'}
      setCode={v=>{clear();setCode(v);}}/>
    <View style={s.codeHint}><Problem issue={issue|| (expired?'expired':'')}/></View>
    <Button label={busy?'Please wait…':expired?'Send a new code':creating?'Verify email':'Sign in'}
      press={expired?resend:verify} disabled={busy}/>
    {!expired&&<Pressable accessibilityRole="button" onPress={resend} disabled={busy||seconds>0}
      accessibilityState={{disabled:busy||seconds>0}} style={s.resend}>
      <Text style={[s.small,seconds?s.soft:s.blue]}>{seconds?countdown:'Resend code'}</Text>
    </Pressable>}
    <View style={s.spring}/>
    {help&&<Text style={[s.body,s.center,s.soft]}>Make sure the address above is correct and use only the newest code. You can change the email or request another code here.</Text>}
    <Pressable accessibilityRole="button" accessibilityState={{expanded:help}} onPress={()=>setHelp(!help)} style={s.textButton}>
      <Text style={[s.small,s.center,s.soft]}>No email? Check your spam folder.</Text>
    </Pressable>
  </>;
}

function PasswordStep({busy,issue,clear,submit,change}) {
  const [password,setPassword]=useState('');
  const [shown,setShown]=useState(false);
  return <>
    <Text accessibilityRole="header" style={[s.title,{marginTop:56}]}>Create a password</Text>
    <Text style={[s.body,s.soft,{marginTop:12}]}>Your email is verified. Use at least 15 characters. A few unrelated words work well.</Text>
    <Text style={[s.small,{marginTop:32}]}>New password</Text>
    <View style={[s.field,s.row,issue&&s.invalid]}>
      <TextInput accessibilityLabel="New password" secureTextEntry={!shown}
        autoComplete="new-password" textContentType="newPassword" autoCapitalize="none"
        autoCorrect={false} editable={!busy} value={password} returnKeyType="done"
        onChangeText={value=>{clear();setPassword(value);}}
        style={[s.text,s.email,{marginLeft:0}]} onSubmitEditing={()=>submit(password)}/>
      <Pressable accessibilityRole="button" accessibilityLabel={shown?'Hide password':'Show password'}
        disabled={busy} style={s.textButton} onPress={()=>setShown(!shown)}>
        <Text style={[s.small,s.blue]}>{shown?'Hide':'Show'}</Text>
      </Pressable>
    </View>
    <Problem issue={issue}/>
    <View style={{marginTop:28}}>
      <Button label={busy?'Please wait…':'Finish creating account'} disabled={busy} press={()=>submit(password)}/>
    </View>
    <Button kind="bare" label="Change email" disabled={busy} press={change}/>
  </>;
}

function Access({account, returnPage, mode, destination, back, busy, setBusy, onOffline, onGuest}) {
  const [creating,setCreating]=useState(mode==='signup');
  const [email,setEmail]=useState('');
  const [age,setAge]=useState('');
  const [blocked,setBlocked]=useState(false);
  const [issue,setIssue]=useState('');
  const [google,setGoogle]=useState(null);
  const [challenge,setChallenge]=useState(null);
  const [code,setCode]=useState('');
  const [deadline,setDeadline]=useState(0);
  const active=useRef(false);
  const sending=useRef(false);
  const ageRef=useRef(null);
  const available=canAuthenticate(account);
  const clear=()=>setIssue('');
  const change=()=>{clear();setCode('');setChallenge(null);};
  const reset=(signup=false)=>{
    change();setGoogle(null);setBlocked(false);setAge('');setCreating(signup);
  };
  function goBack() {
    if (busy||sending.current) return;
    if (blocked) setBlocked(false);
    else if (challenge) change();
    else if (google || creating && mode!=='signup') reset();
    else back();
  }
  useEffect(()=>{active.current=true;return ()=>{active.current=false;};},[]);
  useEffect(()=>{
    const handler=BackHandler.addEventListener('hardwareBackPress',()=>{goBack();return true;});
    return ()=>handler.remove();
  });
  async function run(work) {
    if (busy||sending.current) return;
    if (!available) return setIssue('unavailable');
    if (returnPage.current) return setIssue('pending');
    sending.current=true;
    setBusy(true);
    clear();
    try {await work();}
    catch (error) {if(active.current)setIssue(authIssue(error));}
    finally {
      sending.current=false;
      if (active.current) setBusy(false);
    }
  }
  function checkAge() {
    if (registrationAge(age)) return true;
    if (/^\d{1,3}$/.test(age) && Number(age)<16) setBlocked(true);
    else setIssue('invalidAge');
    return false;
  }
  async function finish(result) {
    if (!active.current) return;
    if (result?.creating && !registrationAge(age)) {
      setCreating(true);setGoogle(result);return;
    }
    const outcome=await startEntryAuth(account,result.creating?'signup':'login',
      returnPage,destination,()=>result.activate(age));
    if (active.current && outcome!=='activated') setIssue(outcome);
  }
  function start(provider) {
    if (creating&&!checkAge()) return;
    if (!account.auth) return setIssue('additional');
    if (provider==='google') return run(async()=>finish(await account.auth.google()));
    const address=email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return setIssue('invalidEmail');
    return run(async()=>{
      const attempt=await account.auth.send(creating?'signup':'login',address,age);
      if (active.current) {
        setEmail(address);setChallenge(attempt);setCode('');setDeadline(Date.now()+30000);
      }
    });
  }
  function resend() {
    return run(async()=>{
      await challenge.resend();
      if (active.current) {setCode('');setDeadline(Date.now()+30000);}
    });
  }
  function verify() {
    if (code.length!==6) return setIssue('incomplete');
    return run(async()=>{
      const result=await challenge.verify(code);
      if (!active.current) return;
      setCode('');
      if (result?.setPassword) {
        setChallenge(result);
        return;
      }
      return finish(result);
    });
  }
  function submitPassword(value) {
    if (Array.from(value).length<15) return setIssue('shortPassword');
    return run(async()=>finish(await challenge.setPassword(value)));
  }
  function extraVerification() {
    return run(async()=>{
      const outcome=await startEntryAuth(account,creating?'signup':'login',returnPage,destination);
      if (active.current&&outcome!=='activated') setIssue(outcome);
    });
  }
  return <>
    <Header back={goBack} disabled={busy}/>
    {challenge?.setPassword ? <PasswordStep {...{busy,issue,clear,change}} submit={submitPassword}/> :
      challenge ? <Verify {...{challenge,creating,email,busy,change,verify,resend,issue,clear,code,setCode,deadline}}/> : <>
      <Text style={[s.title,{marginTop:google?48:creating?36:80}]} accessibilityRole="header">
        {google?'Finish joining':creating?'Create an account':'Welcome back'}
      </Text>
      {google?<View style={{marginTop:18}}>
        <Text style={[s.body,s.soft]}>Signed in with Google as</Text>
        <Text style={[s.text,{marginTop:4}]}>{google.email}</Text>
      </View>:!creating&&<Text style={[s.body,s.soft,{marginTop:10}]}>Sign in to continue your journey.</Text>}
      {creating&&<View style={{marginTop:google?56:26}}>
        <Text style={s.small}>Your age</Text>
        <TextInput ref={ageRef} accessibilityLabel="Your age" placeholder="Age in years"
          placeholderTextColor={soft} style={[s.field,s.text,s.age,(blocked||issue==='invalidAge')&&s.invalid]}
          keyboardType="number-pad" value={age} maxLength={3} editable={!busy}
          onChangeText={v=>{setAge(v);setBlocked(false);clear();}}/>
        <Text accessibilityLiveRegion="polite" style={[s.small,s.soft,{marginTop:10},(blocked||issue==='invalidAge')&&s.error]}>
          {blocked?'You need to be 16 or older to join Promises.':issue==='invalidAge'?errors.invalidAge:'You must be 16 or older to join.'}
        </Text>
      </View>}
      {blocked?<View style={{marginTop:53}}>
        <Button label="Back to sign in" press={()=>reset()}/>
        <View style={{marginTop:15}}><Button label="Edit age" kind="bare"
          press={()=>{setBlocked(false);ageRef.current?.focus();}}/></View>
      </View>:google?<>
        <View style={{marginTop:49}}>
          <Button label={busy?'Please wait…':'Continue'} disabled={busy}
            press={()=>checkAge()&&run(()=>finish(google))}/>
        </View>
        {issue!=='invalidAge'&&<Problem issue={issue}/>}
        <View style={s.spring}/>
        <Button kind="bare" label="Use another account" disabled={busy} press={()=>reset()}/>
      </>:<>
        <View style={{marginTop:creating?44:49}}>
          <Button kind="google" label="Continue with Google" icon={<SvgXml width={24} height={24} xml={googleMark}/>}
            disabled={busy||!available} press={()=>start('google')}/>
        </View>
        <View style={[s.row,s.or]}>
          <View style={s.rule}/><Text style={[s.small,s.soft]}>or</Text><View style={s.rule}/>
        </View>
        <Text style={s.small}>Email address</Text>
        <View style={[s.field,s.row,issue==='invalidEmail'&&s.invalid]}>
          <Glyph name="Mail" color={soft} size={21}/>
          <TextInput accessibilityLabel="Email address" keyboardType="email-address"
            autoComplete="email" textContentType="emailAddress" autoCorrect={false} autoCapitalize="none"
            returnKeyType="done" onSubmitEditing={()=>start('email')}
            style={[s.text,s.email]} placeholder="you@example.com" placeholderTextColor={soft}
            value={email} maxLength={254} editable={available&&!busy}
            onChangeText={v=>{setEmail(v);clear();}}/>
        </View>
        <View style={{marginTop:28}}>
          <Button label={busy?'Please wait…':'Continue with email'} disabled={busy||!available} press={()=>start('email')}/>
        </View>
        {issue!=='invalidAge'&&<Problem issue={!available?'unavailable':issue}/>}
        {!creating&&(onGuest||onOffline)&&<View style={[s.row,s.guests]}>
          {onGuest&&<Pressable accessibilityRole="button" disabled={busy} style={s.textButton} onPress={onGuest}>
            <Text style={[s.small,s.center,s.blue]}>Continue as guest</Text>
          </Pressable>}
          {onOffline&&<Pressable accessibilityRole="button" disabled={busy} style={s.textButton} onPress={onOffline}>
            <Text style={[s.small,s.center,s.blue]}>Continue offline as guest</Text>
          </Pressable>}
        </View>}
        <View style={s.spring}/>
        {available&&<View style={[s.row,s.switch]}>
          <Text style={[s.small,s.soft]}>{creating?'Already have an account?':'Don’t have an account?'}</Text>
          <Pressable accessibilityRole="button" style={s.textButton} onPress={()=>reset(!creating)} disabled={busy}>
            <Text style={[s.small,s.blue]}>{creating?'Sign in':'Create an account'}</Text>
          </Pressable>
        </View>}
      </>}
    </>}
    {issue==='additional'&&<Button label="Continue secure verification" kind="quiet"
      press={extraVerification} disabled={busy}/>}
  </>;
}

function EntryFrame({step=3,children}) {
  const intro=step<3;
  const backgroundColor=intro?backgrounds[step]:'#FFFFFF';
  return <SafeAreaView style={[s.flex,{backgroundColor}]}>
    <StatusBar style={step===0||step===2?'light':'dark'}/>
    <KeyboardAvoidingView style={s.flex} behavior={Platform.OS==='ios'?'padding':undefined}>
      <ScrollView key={step} keyboardShouldPersistTaps="handled" contentContainerStyle={s.scroll}>
        <View style={[s.content,intro&&s.intro]}>{children}</View>
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

// A guest returning from Live or Journey keeps the same native login. A
// secondary provider challenge can explicitly open Clerk's recovery UI.
export function Registration({mode='signup', ...props}) {
  const [busy,setBusy]=useState(false);
  return <EntryFrame><Access mode={mode} busy={busy} setBusy={setBusy} {...props}/></EntryFrame>;
}

export function Arrival({done,account,returnPage,initialPage,onOffline}) {
  const [step,setStep]=useState(initialPage==='login'?3:0);
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    if (!step || step>2) return;
    const handler=BackHandler.addEventListener('hardwareBackPress',()=>{setStep(step-1);return true;});
    return ()=>handler.remove();
  },[step]);
  return <EntryFrame step={step}>
    {step<3?<Introduction step={step} change={setStep} signIn={()=>setStep(3)}/>:
      <Access account={account} returnPage={returnPage} mode="login" back={()=>setStep(2)}
        busy={busy} setBusy={setBusy} onGuest={account.configured?()=>done('today'):undefined}
        onOffline={()=>{done('today');onOffline?.();}}/>}
  </EntryFrame>;
}

const base = {fontFamily:sansFamily,color:ink,letterSpacing:-0.3};
const s = StyleSheet.create({
  flex:{flex:1},
  scroll:{flexGrow:1,alignItems:'center'},
  content:{width:'100%',maxWidth:460,paddingHorizontal:26,paddingBottom:25,flexGrow:1},
  intro:{paddingHorizontal:28,paddingBottom:32},
  row:{flexDirection:'row',alignItems:'center'},
  wrap:{flexWrap:'wrap',rowGap:12},
  center:{textAlign:'center'},blue:{color:link},soft:{color:soft},
  wordmark:{fontFamily:'Newsreader',fontSize:25,lineHeight:34,letterSpacing:-0.9,color:ink},
  text:{...base,fontSize:16,lineHeight:22},
  body:{...base,fontSize:15,lineHeight:22},
  small:{...base,fontSize:14,lineHeight:20},
  heading:{...base,fontSize:18,lineHeight:25},
  title:{...base,fontSize:29,lineHeight:37,letterSpacing:-1.2},
  spacer:{width:44},
  button:{flexDirection:'row',gap:12,minHeight:55,borderRadius:28,alignItems:'center',justifyContent:'center',
    paddingHorizontal:15,paddingVertical:12},
  primary:{backgroundColor:blue},quiet:{backgroundColor:pale},bare:{backgroundColor:'transparent'},
  google:{backgroundColor:'#FFFFFF',borderWidth:1,borderColor:'#BFC4CE'},
  off:{opacity:0.56},
  header:{flexDirection:'row',alignItems:'center',marginTop:18,minHeight:44},
  circle:{height:44,width:44,borderRadius:22,alignItems:'center',justifyContent:'center',backgroundColor:pale},
  acknowledgement:{borderBottomColor:rule,borderBottomWidth:1,paddingVertical:12},
  noticeLink:{flexDirection:'row',alignItems:'center',minHeight:48,gap:10},
  agreement:{flexDirection:'row',alignItems:'center',minHeight:53,gap:12,paddingVertical:8},
  consentAside:{flexDirection:'row',alignItems:'flex-start',gap:16,marginVertical:28},
  introTop:{justifyContent:'space-between',marginTop:15,minHeight:46},
  track:{height:3,width:30,borderRadius:2,marginRight:6},
  skip:{minHeight:44,minWidth:60,alignItems:'flex-end',justifyContent:'center'},
  introText:{flexGrow:1,minHeight:210,justifyContent:'center',paddingTop:16,paddingBottom:99},
  introBottom:{justifyContent:'space-between'},
  back:{minHeight:48,gap:9},
  advance:{borderRadius:28,gap:18,minHeight:56,minWidth:142,justifyContent:'center',paddingHorizontal:15},
  or:{height:70,gap:20},
  rule:{flex:1,height:1,backgroundColor:rule},
  field:{marginTop:9,minHeight:54,borderRadius:15,borderWidth:1,borderColor:'#C9CFDB',paddingHorizontal:17},
  age:{paddingVertical:12},
  email:{flex:1,minWidth:0,marginLeft:12,paddingVertical:12,minHeight:50},
  error:{marginTop:9,color:'#B1223D'},
  invalid:{borderColor:'#C63752'},
  active:{borderWidth:1.5,borderColor:blue},
  textButton:{minHeight:44,justifyContent:'center',alignItems:'center'},
  spring:{flexGrow:1,minHeight:24},
  guests:{flexWrap:'wrap',justifyContent:'center',columnGap:22,marginTop:10},
  switch:{justifyContent:'center',flexWrap:'wrap',gap:5},
  address:{justifyContent:'space-between',gap:12},
  codes:{marginTop:36,gap:10},
  digit:{flex:1,borderWidth:1,borderColor:rule,minHeight:62,borderRadius:13,alignItems:'center',justifyContent:'center'},
  caret:{width:1.5,height:25,backgroundColor:blue},
  numeral:{...base,fontSize:23,lineHeight:30},
  codeInput:{position:'absolute',left:0,right:0,top:0,bottom:0,color:'transparent',backgroundColor:'transparent'},
  codeHint:{minHeight:62},
  resend:{minHeight:44,marginTop:16,justifyContent:'center',alignItems:'center'},
});
