import {sansFamily} from './typography';
import React, {useEffect, useRef, useState} from 'react';
import {Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {SvgXml} from 'react-native-svg';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import {journalLimit} from '../modules/journey/index.mjs';
import {receipt, sprig, sunrise, waiting} from './billingArt.mjs';

// Only the signed account can confirm access. This release has no purchase
// client. Never take a checkout URL or a price for a member's plan from a quote.
const playSettings='https://play.google.com/store/account/subscriptions?sku=promises_pro&package=com.onenetservers.ignitepromises';
const providers={googleplay:'Google Play',stripe:'Stripe',paystack:'Paystack',clerk:'Clerk'};
const provider=id=>typeof id==='string'&&Object.hasOwn(providers,id)?providers[id]:'';
const blue='#4148E8', ink='#11162B', soft='#60677D', pale='#F1F3F9', line='#E2E4EE', green='#23665D';
const pressed=state=>state.pressed&&s.pressed;
const characters=journalLimit(true).toLocaleString('en-US');

function checkPlan(data,account) {
  const pro=data.plan==='pro';
  const until=typeof data.until==='string'?Date.parse(data.until):NaN;
  const expired=pro&&data.until!=null&&!(until>Date.now());
  if(data.conflict)return ['Review both plans','Two sources of access are linked. Review both before making any changes.'];
  if(data.state==='revoked')return ['Payment reversed','Review the original subscription with your provider.'];
  if(data.awaitingEvent)return ['Waiting for confirmation','We haven’t received confirmation yet. Please don’t pay again.'];
  if(data.retry)return ['Verification is delayed','Refresh access shortly.'];
  if(data.pending)return ['Payment pending','Review the existing payment with its provider before trying again.'];
  if(expired||pro!==account.adFree||account.access==='unavailable'){
    return ['Check your access','Your account and plan could not be confirmed together. Refresh access before continuing.'];
  }
  return null;
}

function Action({children,onPress,disabled=false,kind='primary'}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={children} disabled={disabled}
    accessibilityState={{disabled}} onPress={onPress}
    style={state=>[s.button,kind==='quiet'&&s.quiet,kind==='bare'&&s.bare,disabled&&s.disabled,pressed(state)]}>
    <Text style={[s.body,s.center,kind==='primary'?s.white:s.blue]}>{children}</Text>
  </Pressable>;
}
function Back({close,onPress}) {
  return <Pressable onPress={onPress} accessibilityRole="button"
    accessibilityLabel={close?'Close Pro details':'Back to account'}
    style={state=>[s.circle,close&&s.light,pressed(state)]}>
    <MaterialIcons name={close?'close':'arrow-back'} size={23} color={blue}/>
  </Pressable>;
}
function Comparison({title,free,pro,header=false}) {
  return <View accessible accessibilityLabel={header?'Included with Free and Pro':title+'. Free, '+free+'. Pro, '+pro}
    style={[s.row,s.rule,header&&s.headRow]}>
    <Text style={[s.text,s.feature,header&&s.muted]}>{title}</Text>
    <Text style={[s.text,s.center,s.free,header&&s.blue]}>{free}</Text>
    {pro==='Included'?<View style={[s.pro,s.centerIcon]}><MaterialIcons name="check" size={22} color={green}/></View>:
      <Text style={[s.text,s.center,s.pro,header&&s.muted]}>{pro}</Text>}
  </View>;
}
function Free() {
  return <>
    <Text style={s.muted}>Your plan</Text>
    <Text accessibilityRole="header" style={s.freeTitle}>Promises Free</Text>
    <Text style={s.intro}>Keep checking in, reading Scripture and praying for free.</Text>
    <Comparison header title="Included" free="Free" pro="Pro"/>
    <Comparison title="Your history" free="30 days" pro="All days"/>
    <Comparison title="Journal characters" free={String(journalLimit(false))} pro={characters}/>
    <Comparison title="Check-in" free="Text" pro="Text or voice"/>
    <Comparison title="Recaps" free="—" pro="Included"/>
    <Text style={[s.muted,s.center,s.space]}>Already subscribed? Refresh your access.</Text>
  </>;
}
function Benefit({icon,tint,color=blue,title,children,last=false}) {
  return <View style={s.benefit}>
    {!last&&<View style={s.stem}/>}
    <View style={[s.disc,{backgroundColor:tint}]}><MaterialIcons name={icon} size={22} color={color}/></View>
    <View style={s.flex}>
      <Text style={s.body}>{title}</Text>
      <Text style={[s.note,s.description]}>{children}</Text>
    </View>
  </View>;
}
function ProDetails({back,refresh,disabled}) {
  return <ScrollView contentContainerStyle={s.full}>
    <View style={s.hero}>
      <View style={s.sky} pointerEvents="none">
        <SvgXml xml={sunrise} width="100%" height={279}/>
      </View>
      <View style={s.row}>
        <Text style={[s.text,s.blue,s.flex]}>Promises Pro</Text>
        <Back close onPress={back}/>
      </View>
      <Text accessibilityRole="header" style={s.headline}>{'Revisit any day\nin your Journey'}</Text>
    </View>
    <View style={s.path}>
      <Benefit icon="history" tint="#E9ECFF" title="Go further back">
        Read past the last 30 days. Search your notes or browse a whole year.
      </Benefit>
      <Benefit icon="edit" tint="#E8EFFC" title="Write a longer reflection">
        Keep up to {characters} characters in each journal entry.
      </Benefit>
      <Benefit last icon="mic" tint="#DFF4EC" color={green} title="Check in by voice">
        Speak, review your words and see how your week unfolded.
      </Benefit>
    </View>
    <View style={s.summary}>
      <Text style={[s.body,s.center]}>Already subscribed?</Text>
      <Text style={[s.note,s.center,s.description]}>Refresh access with the Promises account you used to subscribe.</Text>
    </View>
    <View style={[s.footer,s.inset]}>
      <Action disabled={disabled} onPress={refresh}>Refresh access</Action>
      <Action kind="bare" onPress={back}>Compare with Free</Action>
    </View>
  </ScrollView>;
}

function Status({data,account,issue}) {
  const manager=provider(data.manager);
  const other=data.conflict&&provider(data.secondaryManager);
  const until=typeof data.until==='string'?Date.parse(data.until):NaN;
  const end=data.plan==='pro'&&until>Date.now()?new Date(until).toLocaleDateString(undefined,
    {year:'numeric',month:'short',day:'numeric'}):null;
  const delayed=issue&&(data.pending||data.awaitingEvent||data.retry)&&!data.conflict&&data.state!=='revoked';
  return <>
    <View style={s.art}>
      <SvgXml xml={!issue?sprig:delayed?waiting:receipt} width={!issue?98:122} height={!issue?98:118}/>
    </View>
    <View accessibilityLiveRegion="polite">
      <Text accessibilityRole="header" style={[s.title,s.center]}>{issue?issue[0]:'Promises Pro is active'}</Text>
      <Text style={[s.muted,s.center,s.description]}>{issue?issue[1]:'Your full Journey is ready to explore.'}</Text>
    </View>
    <View style={s.breakdown}>
      {!!manager&&<Text style={s.detail}>Managed with {manager}</Text>}
      {!!other&&other!==manager&&<Text style={s.detail}>Also managed with {other}</Text>}
      {!issue&&<View style={[s.row,s.rule]}>
        <Text style={[s.muted,s.flex]}>Plan</Text>
        <Text style={[s.text,s.plan]}>{account.access==='included'?'Included access':'Promises Pro'}</Text>
      </View>}
      {!!end&&<Text style={s.detail}>Access through {end}</Text>}
    </View>
    {end&&data.endsAtPeriod===true&&<Text style={[s.note,s.center]}>Your subscription ends after this period.</Text>}
  </>;
}

export function Billing({account,refresh,refreshing,busy,onJourney}) {
  const [info,setInfo]=useState(null);
  const [details,setDetails]=useState(false);
  const [loading,setLoading]=useState(false);
  const [playError,setPlayError]=useState(false);
  const pending=useRef(null);
  const owner=account.userId;
  useEffect(()=>{
    setInfo(null);
    setDetails(false);
    setPlayError(false);
    setLoading(false);
    return ()=>{pending.current?.abort();pending.current=null;};
  },[owner]);
  function close() {
    pending.current?.abort();
    pending.current=null;
    setLoading(false);
    setInfo(null);
    setDetails(false);
    setPlayError(false);
  }
  async function lookup() {
    if(pending.current||!owner)return;
    const controller=pending.current=new AbortController();
    setLoading(true);
    setPlayError(false);
    try {
      const data=await account.api('/api/billing','GET',undefined,controller.signal);
      if(controller.signal.aborted)return;
      if(data?.plan!=='pro'&&data?.plan!=='free')throw Error('Invalid plan');
      if((data.plan==='pro')!==Boolean(account.adFree))await refresh();
      if(!controller.signal.aborted)setInfo({owner,data});
    } catch {
      if(!controller.signal.aborted)setInfo({owner,data:{}});
    } finally {
      if(pending.current===controller){pending.current=null;setLoading(false);}
    }
  }
  const recheck=()=>{close();return refresh();};
  const disabled=Boolean(busy||refreshing||loading);
  const data=info?.owner===owner?info.data:null;
  if(!data)return <View style={s.actions}>
    <Action kind="quiet" disabled={disabled} onPress={recheck}>{refreshing?'Checking…':'Refresh access'}</Action>
    {!!owner&&<Action kind="quiet" disabled={disabled} onPress={lookup}>{loading?'Checking plan…':'Plan details'}</Action>}
  </View>;
  const issue=data.plan?checkPlan(data,account):['Couldn’t verify your plan. Please try again.','Check your connection and try again.'];
  const free=!issue&&data.plan==='free';
  const active=!issue&&data.plan==='pro';
  const play=data.manager==='googleplay'&&Platform.OS==='android';
  const showDetails=details&&free;
  const back=()=>showDetails?setDetails(false):close();
  return <Modal visible presentationStyle="fullScreen" onRequestClose={back}>
    <SafeAreaView style={[s.flex,showDetails?s.sun:s.light]}>
      {showDetails?<ProDetails back={back} refresh={recheck} disabled={disabled}/>:
        <ScrollView contentContainerStyle={s.page}>
          <View style={[s.row,s.header]}>
            <Back onPress={back}/>
            <Text accessibilityRole="header" style={[s.body,s.center,s.flex]}>Plan and billing</Text>
            <View style={{width:46}}/>
          </View>
          {free?<Free/>:<Status data={data} account={account} issue={issue}/>}
          <View style={s.footer}>
            {playError&&<Text accessibilityRole="alert" style={[s.note,s.center]}>Open Subscriptions in the Play Store to manage your plan.</Text>}
            {play&&<Action disabled={disabled} kind="quiet" onPress={async()=>{
              try{await Linking.openURL(playSettings);}
              catch{setPlayError(true);}
            }}>Manage with Google Play</Action>}
            <View style={s.row}>
              <View style={s.flex}>
                <Action kind="bare" disabled={disabled} onPress={lookup}>{loading?'Checking plan…':'Check plan again'}</Action>
              </View>
              <View style={s.flex}>
                <Action kind="bare" disabled={disabled} onPress={recheck}>{refreshing?'Checking…':'Refresh access'}</Action>
              </View>
            </View>
            {free&&<Action disabled={disabled} onPress={()=>setDetails(true)}>Explore Promises Pro</Action>}
            {active&&onJourney&&<Action disabled={disabled} onPress={()=>{close();onJourney();}}>Open my Journey</Action>}
          </View>
        </ScrollView>}
    </SafeAreaView>
  </Modal>;
}
const body={fontFamily:sansFamily,fontSize:16,lineHeight:23,color:ink};
const text={...body,fontSize:15,lineHeight:21};
const title={...body,fontSize:22,lineHeight:29};
const rule={borderBottomWidth:1,borderBottomColor:line};
const s=StyleSheet.create({
  flex:{flex:1},full:{flexGrow:1,paddingBottom:12,backgroundColor:'#F5F7FD'},
  light:{backgroundColor:'#FFFFFF'},sun:{backgroundColor:'#DAE3FF'},
  actions:{gap:10},row:{flexDirection:'row',alignItems:'center'},
  button:{minHeight:54,paddingHorizontal:10,paddingVertical:11,borderRadius:27,backgroundColor:blue,justifyContent:'center'},
  quiet:{backgroundColor:pale},bare:{backgroundColor:'transparent'},pressed:{opacity:0.7},disabled:{opacity:0.55},
  body,text,title,center:{textAlign:'center'},blue:{color:blue},white:{color:'#FFFFFF'},
  muted:{...text,color:soft},note:{...text,fontSize:14,lineHeight:20,color:soft},
  page:{paddingHorizontal:23,paddingTop:6,paddingBottom:12,flexGrow:1},
  header:{marginBottom:34},circle:{width:46,height:46,borderRadius:23,backgroundColor:pale,justifyContent:'center',alignItems:'center'},
  freeTitle:{...title,marginTop:8},intro:{...body,color:soft,marginTop:18,marginBottom:36},
  rule:{...rule,minHeight:64,paddingVertical:12},headRow:{minHeight:50},
  feature:{flex:1.4},free:{flex:1},pro:{flex:1.1},centerIcon:{alignItems:'center'},
  space:{marginTop:32},footer:{marginTop:'auto',paddingTop:12,gap:8},inset:{paddingHorizontal:22},
  hero:{backgroundColor:'#DAE3FF',paddingTop:8,paddingHorizontal:24,paddingBottom:111,minHeight:232},
  sky:{position:'absolute',bottom:0,left:0,right:0},headline:{...title,maxWidth:'69%',marginTop:7},
  path:{paddingHorizontal:22,paddingVertical:30,marginHorizontal:16,marginTop:-41,borderRadius:24,backgroundColor:'#FFFFFF'},
  benefit:{minHeight:99,flexDirection:'row',gap:18},disc:{height:42,width:42,borderRadius:21,alignItems:'center',justifyContent:'center'},
  stem:{position:'absolute',top:20,bottom:-20,left:19,width:3,backgroundColor:'#98A6E1'},
  description:{marginTop:7,marginBottom:15},summary:{paddingHorizontal:24,marginTop:28},
  art:{alignSelf:'center',marginBottom:24},breakdown:{marginTop:40,marginBottom:30,borderTopWidth:1,borderTopColor:line},
  plan:{flex:2,textAlign:'right'},detail:{...text,...rule,paddingVertical:21}
});
