import React, {useEffect, useRef, useState} from 'react';
import {Linking, Platform, Pressable, StyleSheet, Text, View} from 'react-native';

// Signed-in settings only. This release never offers or redirects to a sale.
// The Play link manages an existing provider-verified subscription.
const playSettings = 'https://play.google.com/store/account/subscriptions?sku=promises_pro&package=com.onenetservers.ignitepromises';
const managedBy = {googleplay:'Google Play', stripe:'Stripe', paystack:'Paystack', clerk:'Clerk'};
function describe(data) {
  if (data?.plan !== 'pro' && data?.plan !== 'free') throw Error('Invalid plan');
  const provider = Object.hasOwn(managedBy,data.manager) ? managedBy[data.manager] : '';
  const until = Date.parse(data.until);
  const detail = [data.plan === 'pro' ? 'Promises Pro' : 'Free'];
  if (provider) detail.push('Managed with ' + provider);
  if (data.plan === 'pro' && until > Date.now()) {
    detail.push('Access through ' + new Date(until).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'}));
  }
  if (data.conflict) detail.push('Two sources of access are linked. Review both before making any changes');
  if (data.awaitingEvent) detail.push('Waiting for confirmation. Please don’t pay again');
  else if (data.retry) detail.push('Verification is delayed. Refresh access shortly');
  else if (data.state === 'revoked') detail.push('The payment was reversed. Review the original subscription');
  else if (data.pending) detail.push('Review the existing payment with its provider before trying again');
  return {message:detail.join('. ')+'.', play:data.manager==='googleplay' && Platform.OS==='android'};
}

export function Billing({account,refresh,refreshing,busy}) {
  const [info,setInfo]=useState(null);
  const [loading,setLoading]=useState(false);
  const pending=useRef(null);
  const owner=account.userId;
  useEffect(()=>{
    setInfo(null);
    setLoading(false);
    return ()=>{pending.current?.abort(); pending.current=null;};
  },[owner]);
  async function lookup() {
    if (pending.current || !owner) return;
    const controller=pending.current=new AbortController();
    setLoading(true);
    try {
      const data=await account.api('/api/billing','GET',undefined,controller.signal);
      if (controller.signal.aborted) return;
      const next=describe(data);
      setInfo({...next,owner});
      if ((data.plan==='pro')!==Boolean(account.adFree)) await refresh();
    } catch {
      if (!controller.signal.aborted) setInfo({message:'Couldn’t verify your plan. Please try again.',owner});
    } finally {
      if (pending.current===controller) {pending.current=null;setLoading(false);}
    }
  }
  const disabled=Boolean(busy||refreshing||loading);
  function action(text,onPress) {
    return <Pressable disabled={disabled} accessibilityState={{disabled}} accessibilityRole="button"
      accessibilityLabel={text} style={({pressed})=>[s.button,pressed&&s.pressed]} onPress={onPress}>
      <Text style={s.action}>{text}</Text>
    </Pressable>;
  }
  const visible=info?.owner===owner?info:null;
  return <View style={s.block}>
    {action(refreshing?'Checking…':'Refresh access',()=>{setInfo(null);return refresh();})}
    {!!owner&&action(loading?'Checking plan…':visible?'Check plan again':'Plan details',lookup)}
    {visible&&<Text accessibilityLiveRegion="polite" style={s.body}>{info.message}</Text>}
    {visible?.play&&action('Manage with Google Play',async()=>{
      try { await Linking.openURL(playSettings); }
      catch {setInfo({owner,message:'Open Subscriptions in the Play Store to manage your plan.'});}
    })}
  </View>;
}
const s=StyleSheet.create({
  block:{gap:10},
  button:{minHeight:48,paddingHorizontal:14,paddingVertical:12,borderRadius:24,backgroundColor:'#F1F4FC',justifyContent:'center'},
  pressed:{opacity:0.75},
  action:{color:'#243698',textAlign:'center',fontSize:16,fontFamily:'DMBold'},
  body:{fontFamily:'DMSans',fontSize:15,lineHeight:22,color:'#24314B'}
});
