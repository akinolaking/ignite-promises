import {Artwork,artworkEnabled} from './artworkAssets';
import {sansFamily} from './typography';
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {ActivityIndicator,AppState,BackHandler,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import MaterialIcons from './ScreenIcon';
import {useDeviceVisible} from './DeviceGate';

const blue='#4148E8',ink='#11162B',soft='#60677D',amber='#865031',sea='#186860';
const reasons={boundaries:'Requested private contact',pressure:'Pressure or coercion',conduct:'Inappropriate behaviour',other:'Another concern'};
const states={assigned:'Assigned',in_review:'In review',not_resolved:'Not resolved',resolved:'Resolved',intervention:'Further intervention'};
const uuid=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const reviewPath='/api/reviews';
const denied='A current safeguarding assignment is required to open this inbox.';
const label=id=>'Case '+id.slice(0,8).toUpperCase();
const validName=value=>typeof value==='string'&&value.trim()&&value.length<=120;
const known=(map,key)=>typeof key==='string'&&Object.hasOwn(map,key);
function requireRole(result){
  if(result?.role!=='safeguarding')throw Object.assign(Error(),{status:403});
}

// Never keep the cockpit response, free text, evidence or owner identifiers in
// component state. The care alerts view can include a previously shared reply.
function intakeData(reviews,cockpit){
  requireRole(cockpit);
  if(!Array.isArray(cockpit.alerts)||!Array.isArray(reviews.cases)||!Array.isArray(reviews.reviewers))throw Error();
  const seen=new Set();
  const cases=reviews.cases.map(row=>{
    const {id,status,level,reason,liaison,timeline}=row;
    if(!uuid.test(id)||seen.has(id)||!known(states,status)||![2,3].includes(level)||!known(reasons,reason)||!Array.isArray(timeline))throw Error();
    seen.add(id);
    return {id,status,level,reason,
      liaison:validName(liaison?.name)?{name:liaison.name,email:typeof liaison.email==='string'&&/^[^\s@]+@[^\s@]+$/.test(liaison.email)?liaison.email:''}:null,
      timeline:timeline.filter(e=>known(states,e?.status)&&Number.isFinite(Date.parse(e.at)))
        .map(({status,at})=>({status,at:new Date(at).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}))};
  });
  const alerts=[];
  for(const alert of cockpit.alerts){
    if(!alert?.escalated||!uuid.test(alert.id)||seen.has(alert.id)||
      (alert.kind&&alert.kind!=='care')||(alert.concern!=null&&!known(reasons,alert.concern)))continue;
    if(!['open','accepted'].includes(alert.status)&&!(alert.status==='closed'&&alert.concern))continue;
    seen.add(alert.id);
    alerts.push({id:alert.id,status:alert.status,reason:alert.concern||''});
  }
  const reviewers=reviews.reviewers.filter(r=>/^[a-f\d]{32}$/.test(r?.key)&&validName(r.name)).map(({key,name})=>({key,name}));
  return {alerts,cases,reviewers};
}

function failure(error,writing){
  if(error?.status===401||error?.code==='mfa_required')return 'Sign in with two-step verification, then assign the case within five minutes.';
  if(error?.code==='consent_required')return 'Review your terms and privacy choices under Privacy and AI.';
  if(error?.status===403||error?.status===404)return denied;
  if(error?.status===409||error?.status===400)return 'The referral or reviewer has changed. Refresh intake to continue.';
  if(error?.status===429)return 'Please wait before refreshing intake.';
  return writing?'The assignment couldn’t be confirmed. Refresh intake before retrying.':'Couldn’t load intake. Check your connection and try again.';
}

function Action({title,onPress,disabled=false}){
  return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{disabled}} disabled={disabled}
    onPress={onPress} style={[s.action,disabled&&s.disabled]}><Text style={s.actionTitle}>{title}</Text></Pressable>;
}
function Step({icon,number,title,note,last=false}){
  return <View style={s.step}>
    {!last&&<View style={s.line}/>}
    <View style={[s.bubble,last&&s.mint]}>{icon?<MaterialIcons name={icon} size={21} color={last?sea:blue}/>:<Text style={s.blue}>{number}</Text>}</View>
    <View style={s.flex}><Text style={s.body}>{title}</Text><Text style={s.note}>{note}</Text></View>
  </View>;
}
function Choice({title,selected,choose}){
  return <Pressable accessibilityLabel={title} accessibilityRole="radio" accessibilityState={{checked:selected}} style={s.choice} onPress={choose}>
    <MaterialIcons name={selected?'radio-button-checked':'radio-button-unchecked'} color={selected?blue:soft} size={20}/>
    <Text style={[s.body,s.flex]}>{title}</Text>
  </Pressable>;
}

function Inbox({data,open}){
  return <>
    <View style={s.heading}><Text accessibilityRole="header" style={s.title}>Intake</Text>
      <Text style={s.note}>{data.alerts.length} awaiting referral</Text></View>
    {!data.alerts.length&&<>{artworkEnabled&&!data.cases.length&&<Artwork id="ops-quiet-queue" style={{width:82,height:82,borderRadius:16,alignSelf:"center"}}/>}<Text style={s.empty}>No escalated cases awaiting referral.</Text></>}
    {data.alerts.map(row=><Pressable key={row.id} style={s.item} accessibilityRole="button" accessibilityLabel={label(row.id)}
      onPress={()=>open(row)}>
      <View style={s.flex}>
        <Text style={s.subtitle}>{label(row.id)}</Text>
        <Text style={s.topic}>{row.reason?reasons[row.reason]:'Escalated care request'}</Text>
      </View>
      <Text style={s.level}>Level 1</Text><MaterialIcons name="chevron-right" size={21} color={blue}/>
    </Pressable>)}
    <Text accessibilityRole="header" style={s.group}>Independent reviews</Text>
    {!data.cases.length&&<Text style={s.empty}>No referrals to follow up.</Text>}
    {data.cases.map(row=><Pressable key={row.id} accessibilityRole="button" accessibilityLabel={label(row.id)} style={s.item} onPress={()=>open(row)}>
      <View style={[s.marker,row.status==='resolved'&&s.mint]}><Text style={[s.level,row.status==='resolved'&&s.green]}>L{row.level}</Text></View>
      <View style={s.flex}>
        <Text style={s.body}>{label(row.id)}</Text>
        <Text style={[s.level,row.status==='resolved'&&s.green]}>{states[row.status]}</Text>
        <Text style={s.note}>{reasons[row.reason]}</Text>
      </View>
      <MaterialIcons name="chevron-right" size={21} color={blue}/>
    </Pressable>)}
  </>;
}

function Review({row}){
  return <>
    <View style={s.heading}><Text accessibilityRole="header" style={[s.title,s.flex]}>{states[row.status]}</Text>
      <Text style={s.level}>Level {row.level}</Text></View>
    <Text style={s.note}>Referral reason</Text>
    <Text style={s.subtitle}>{reasons[row.reason]}</Text>
    <Text style={s.group}>Case history</Text>
    {row.timeline.map((event,i)=><Step key={i} icon={event.status==='resolved'?'check':'schedule'} title={states[event.status]}
      note={event.at} last={i===row.timeline.length-1}/>)}
    {!row.timeline.length&&<Text style={s.note}>No recorded events.</Text>}
    <Text style={s.group}>Safeguarding liaison</Text>
    <Text style={s.subtitle}>{row.liaison?.name||'Contact unavailable'}</Text>
    {!!row.liaison?.email&&<View style={s.choice}><MaterialIcons name="mail-outline" size={21} color={soft}/><Text selectable style={[s.body,s.flex]}>{row.liaison.email}</Text></View>}
    <Text style={s.empty}>Share the case reference only. Leave out member details.</Text>
  </>;
}

function Referral({row,reviewers,assign,confirming,setConfirming}){
  const [chosen,pick]=useState('');
  const [reason,select]=useState(row.reason);
  const reviewer=reviewers.find(item=>item.key===chosen);
  const ready=!!reviewer&&known(reasons,reason);
  const summary=row.status==='closed'?'A member stopped contact and reported a concern.':'This care request was escalated for follow-up.';
  return <>
    <View style={s.heading}><Text accessibilityRole="header" style={s.title}>Intake</Text><Text style={s.note}>Safeguarding</Text></View>
    <View style={s.summary}><Text style={s.subtitle}>{label(row.id)}</Text><Text style={s.level}>Escalated  ·  Level 1</Text></View>
    <Text style={s.topic}>{summary}</Text>
    {confirming&&ready?<View style={s.referral}>
      <Text accessibilityRole="header" style={s.subtitle}>Refer for independent review</Text>
      <Text style={s.reason}>{reasons[reason]}</Text>
      <Step number="2" title="Escalate to level 2" note="Keep the original case reference."/>
      <Step icon="person" title={reviewer.name} note="Independent reviewer"/>
      <Step icon="contact-mail" title="Safeguarding liaison" note="Contact details appear after assignment." last/>
      <Text style={s.privacy}>Only the assigned reviewer can see the referral. They see the category and reference. Replies and journal entries stay private.</Text>
      <Action title="Escalate and assign case" onPress={()=>assign({action:'assign',id:row.id,reviewer:chosen,reason})}/>
    </View>:<>
      <Text style={s.group}>Referral reason</Text>
      {row.reason?<Text style={s.body}>{reasons[row.reason]}</Text>:Object.entries(reasons).map(([key,title])=>
        <Choice key={key} title={title} selected={reason===key} choose={()=>select(key)}/>)}
      <Text style={s.group}>Independent reviewer</Text>
      {reviewers.map(r=><Choice key={r.key} title={r.name} selected={chosen===r.key} choose={()=>pick(r.key)}/>)}
      {!reviewers.length&&<Text style={s.note}>No independent reviewers are available.</Text>}
      <Text style={s.privacy}>Check that the referral is authorised. Assign it within five minutes of two-step verification.</Text>
      <Action title="Review referral" disabled={!ready} onPress={()=>setConfirming(true)}/>
    </>}
  </>;
}

export function Safeguarding({account,onBack,backRef}){
  const visible=useDeviceVisible();
  const [foreground,setForeground]=useState(()=>!AppState.currentState||AppState.currentState==='active');
  useEffect(()=>{
    const listener=AppState.addEventListener('change',state=>setForeground(state==='active'));
    return ()=>listener.remove();
  },[]);
  if(!visible||!foreground)return null;
  const enabled=!!account.userId&&!account.paused&&!account.offline&&!account.expired&&account.sync!==false&&account.operations!==false;
  return <Workspace key={account.userId} api={enabled?account.api:null} onBack={onBack} backRef={backRef}/>;
}

function Workspace({api,onBack,backRef}){
  const [data,setData]=useState(null),[row,setRow]=useState(null);
  const [confirming,setConfirming]=useState(false),[message,setMessage]=useState('');
  const pending=useRef(null),active=useRef(false),snapshot=useRef(null),scroll=useRef(null);
  useLayoutEffect(()=>scroll.current?.scrollTo?.({y:0,animated:false}),[row,confirming,data]);
  function clear(){
    snapshot.current=null;
    setData(null);setRow(null);setConfirming(false);setMessage('');
  }
  async function refresh(command){
    if(!api||!active.current||pending.current||(command&&(!data||data!==snapshot.current)))return;
    const controller=pending.current=new AbortController();
    const {signal}=controller;
    clear();
    let assigned=false;
    try{
      if(command){
        const result=await api(reviewPath,'POST',command,signal);
        if(signal.aborted)return;
        if(result?.id!==command.id||result.status!=='assigned')throw Error();
        assigned=true;
      }
      const reviews=await api(reviewPath+'?scope=staff','GET',undefined,signal);
      if(signal.aborted)return;
      // Never request the cockpit for another role, including an administrator.
      requireRole(reviews);
      const cockpit=await api('/api/cockpit','POST',{action:'staffQueue',scope:'safeguarding'},signal);
      if(signal.aborted)return;
      const next=intakeData(reviews,cockpit);
      snapshot.current=next;
      setData(next);
      if(assigned)setMessage('Case assigned to an independent reviewer.');
    }catch(error){
      if(!signal.aborted)setMessage((assigned?'Assignment recorded. ':'')+failure(error,!!command&&!assigned));
    }finally{if(pending.current===controller)pending.current=null;}
  }
  useLayoutEffect(()=>{
    active.current=true;
    if(api)void refresh();else clear();
    return ()=>{
      active.current=false;pending.current?.abort();pending.current=null;snapshot.current=null;
    };
  },[api]);
  // Discard a stale staff view even when the phone never backgrounds.
  useEffect(()=>{
    if(!data)return;
    const timer=setTimeout(()=>{
      if(snapshot.current===data){clear();setMessage('Refresh intake to check your current access.');}
    },300000);
    return ()=>clearTimeout(timer);
  },[data]);
  function back(){
    if(confirming)setConfirming(false);
    else if(row)setRow(null);
    else onBack();
    return true;
  }
  useLayoutEffect(()=>{
    if(backRef)backRef.current=back;
    const listener=BackHandler.addEventListener('hardwareBackPress',back);
    return ()=>{listener.remove();if(backRef?.current===back)backRef.current=null;};
  });
  return <SafeAreaView style={s.page}>
    <View style={s.header}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" style={[s.icon,s.back]} onPress={back}>
        <MaterialIcons name="arrow-back" color={blue} size={22}/>
      </Pressable>
      <Text style={[s.body,s.center,s.flex]}>{row?.level?label(row.id):'Safeguarding'}</Text>
      {api&&data&&!row?<Pressable accessibilityRole="button" accessibilityLabel="Refresh intake" style={s.icon} onPress={()=>refresh()}>
        <MaterialIcons name="refresh" color={blue} size={20}/>
      </Pressable>:<View style={s.icon}/>}
    </View>
    <ScrollView ref={scroll} contentContainerStyle={s.wrap}>
      {!api?<Text accessibilityRole="alert" style={s.body}>{denied}</Text>:<>
        {!!message&&<Text accessibilityLiveRegion="polite" style={s.empty}>{message}</Text>}
        {!data?message?<Action title="Refresh intake" onPress={()=>refresh()}/>:<ActivityIndicator accessibilityLabel="Loading intake" color={blue}/>:
          !row?<Inbox data={data} open={setRow}/>:row.level?<Review row={row}/>:
          <Referral row={row} reviewers={data.reviewers} confirming={confirming} setConfirming={setConfirming} assign={refresh}/>}
      </>}
    </ScrollView>
  </SafeAreaView>;
}

const body={fontFamily:sansFamily,fontSize:16,lineHeight:23,color:ink};
const note={...body,fontSize:14,lineHeight:20,color:soft};
const divider={borderTopColor:'#E2E4EE',borderTopWidth:1};
const split={flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12,flexWrap:'wrap'};
const s=StyleSheet.create({
  page:{flex:1,backgroundColor:'#FFFFFF'},flex:{flex:1},center:{textAlign:'center'},
  header:{flexDirection:'row',alignItems:'center',paddingHorizontal:20,minHeight:50},
  back:{borderRadius:23,backgroundColor:'#F1F3F9'},icon:{width:46,height:46,alignItems:'center',justifyContent:'center'},wrap:{paddingHorizontal:24,paddingTop:28,paddingBottom:38},
  body,note,blue:{...body,color:blue},level:{...note,color:amber},green:{color:sea},mint:{backgroundColor:'#E1F4ED'},
  title:{...body,fontSize:22,lineHeight:31},subtitle:{...body,fontSize:18,lineHeight:25},
  heading:{...split,marginBottom:35},summary:{...split,...divider,paddingTop:28},
  item:{...divider,flexDirection:'row',alignItems:'center',gap:14,paddingVertical:24},
  marker:{width:44,height:44,borderRadius:22,alignItems:'center',justifyContent:'center',backgroundColor:'#FCEDE0'},
  topic:{...note,fontSize:15,lineHeight:23,marginTop:17},empty:{...note,marginBottom:24},
  group:{...body,...divider,fontSize:17,lineHeight:24,marginTop:26,paddingTop:22,marginBottom:13},
  choice:{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:10,minHeight:48},
  referral:{...divider,marginTop:36,paddingTop:27},reason:{...note,marginTop:5,marginBottom:18},
  step:{flexDirection:'row',gap:18,minHeight:79,paddingBottom:20,paddingLeft:3},
  bubble:{width:40,height:40,borderRadius:20,alignItems:'center',justifyContent:'center',backgroundColor:'#E8EBFF'},
  line:{position:'absolute',width:2,left:22,top:25,bottom:-18,backgroundColor:'#C4CFF4'},
  privacy:{...note,marginTop:16,marginBottom:24},
  action:{backgroundColor:blue,minHeight:54,borderRadius:27,alignItems:'center',justifyContent:'center',padding:12,marginHorizontal:-2},
  actionTitle:{...body,textAlign:'center',color:'#FFFFFF'},disabled:{backgroundColor:soft}
});
