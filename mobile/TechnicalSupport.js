import {sansFamily} from './typography';
import React,{useCallback,useLayoutEffect,useRef,useState} from 'react';
import {ActivityIndicator,AppState,BackHandler,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import Svg,{Circle,Path} from 'react-native-svg';
import {useDeviceVisible} from './DeviceGate';

const blue='#4148E8',green='#186860',soft='#60677D',ink='#11162B',rule='#E2E4EE';
const categories={audio:'Audio',accounts:'Accounts',billing:'Billing',ai:'AI',sync:'Sync',security:'Security'};
const outcomes={recovered:'Recovered',mitigated:'Mitigated',duplicate:'Duplicate','false-alarm':'False alarm'};
const services=Object.freeze({
  config:'App settings',account:'Account',me:'Profile',entries:'Journey',operations:'Care',
  cockpit:'Staff Console',ministry:'Ministry',partners:'Prayer partners',billing:'Billing',
  stripeWebhook:'Stripe payments',paystackWebhook:'Paystack payments',live:'Live',media:'Media',unknown:'Other'
});
const knownRoute=route=>typeof route==='string'&&Object.hasOwn(services,route);
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
const natural=value=>Number.isSafeInteger(value)&&value>=0;
const incidentLabel=item=>'Incident '+item.id.slice(0,8).toUpperCase();
const time=ms=>new Date(ms).toISOString().slice(11,16);
const assignment=item=>item.mine?'Assigned to you':item.claimed?'Assigned to a colleague':'Unassigned';
const refused='This account doesn’t have technical support access.';
const stale='This view has expired. Refresh to check your access.';
const uncertain='Couldn’t verify your changes. Refresh to check.';

// The cockpit also serves other workspaces. Never retain the raw response,
// arbitrary log text, staff names, case payloads or member information.
function readQueue(value){
  if(value?.role!=='technical')throw {status:403};
  if(![value.incidents,value.health,value.events].every(Array.isArray))throw Error();
  const incidents=value.incidents.map(row=>{
    if(!uuid(row?.id)||typeof row.category!=='string'||!Object.hasOwn(categories,row.category)||
       !['standard','urgent'].includes(row.priority)||typeof row.claimed!=='boolean'||
       (row.claimed?typeof row.mine!=='boolean':row.mine!=null&&row.mine!==false))throw Error();
    return {id:row.id,category:categories[row.category],urgent:row.priority==='urgent',
      claimed:row.claimed,mine:row.mine===true,trace:uuid(row.trace)?row.trace:null};
  });
  const health=value.health.filter(row=>knownRoute(row?.route)&&
    [row.total,row.failures,row.p95,row.ok,row.denied,row.throttled].every(natural))
    .map(({route,total,failures,p95,ok,denied,throttled})=>({route,total,failures,p95,ok,denied,throttled}));
  const events=value.events.filter(row=>knownRoute(row?.route)&&['GET','POST','PUT','DELETE','OTHER'].includes(row.method)&&
    natural(row.status)&&row.status>=100&&row.status<600&&natural(row.ms)&&uuid(row.id)&&
    typeof row.at==='string'&&Number.isFinite(Date.parse(row.at)))
    .map(({id,at,route,method,status,ms})=>({id,at:Date.parse(at),route,method,status,ms}))
    .sort((a,b)=>b.at-a.at);
  return {incidents,health,events,until:Date.now()+60000};
}

function failure(error,writing){
  if(error?.status===401)return 'Your session ended. Sign in again.';
  if(error?.code==='mfa_required')return 'Sign in again with two-step verification.';
  if(error?.status===403)return refused;
  if(error?.status===409)return 'This incident changed. Refresh to see who’s handling it.';
  if(error?.status===429)return 'Too many requests. Wait a moment before refreshing.';
  return writing?uncertain:'Couldn’t load support data. Check your connection and retry.';
}

function Action({children,onPress,quiet=false}){
  return <Pressable accessibilityRole="button" onPress={onPress}
    style={({pressed})=>[s.action,quiet&&s.quiet,pressed&&s.pressed]}>
    <Text style={[s.label,{color:quiet?blue:'white'}]}>{children}</Text>
  </Pressable>;
}

function Events({rows,limit}){
  return <>
    <Text style={s.logTitle}>Recent requests</Text>
    {!rows.length&&<Text style={s.note}>No recent requests.</Text>}
    {rows.slice(0,limit).map(row=><View key={row.id} style={s.logRow}>
      <Text style={[s.note,{width:78}]}>{time(row.at)}</Text>
      <Text style={[s.body,s.flex,row.status<300&&row.status>=200&&s.green]}>
        {row.method} {services[row.route]}  ·  {row.status}  ·  {row.ms} ms
      </Text>
    </View>)}
  </>;
}

function Overview({data,open,refresh}){
  return <>
    <Text style={s.title}>Open incidents</Text>
    {!data.incidents.length&&<Text style={s.subtitle}>No open incidents.</Text>}
    {data.incidents.map(item=><Pressable key={item.id} accessibilityRole="button" onPress={()=>open(item)}
      style={({pressed})=>[s.listRow,pressed&&s.pressed]}>
      <View style={s.flex}>
        <Text style={s.body}>{item.category}  ·  {item.urgent?'Urgent':'Standard'}</Text>
        <Text style={s.note}>{incidentLabel(item)}  ·  {assignment(item)}</Text>
      </View>
      <MaterialIcons name="chevron-right" color={blue} size={22}/>
    </Pressable>)}
    <Action quiet onPress={refresh}>Refresh queue</Action>
    <Text style={s.logTitle}>Service health  ·  Last 15 minutes</Text>
    {!data.health.length&&<Text style={s.note}>No recent traffic.</Text>}
    {data.health.map(row=><View key={row.route} style={s.health}>
      <Text style={s.body}>{services[row.route]}  ·  {row.total} {row.total===1?'request':'requests'}  ·  95% within {row.p95} ms</Text>
      <Text style={s.note}>{row.ok} OK  ·  {row.denied} denied  ·  {row.throttled} limited  ·  {row.failures} failed</Text>
    </View>)}
    <Events rows={data.events}/>
    <Text style={s.note}>All event times are in UTC.</Text>
  </>;
}

// Only a matching request ID connects an incident to a route. The API reports
// elapsed times, not reconnect attempts. Keep the plot and its units explicit.
function Trend({rows}){
  if(rows.length<2)return <Text style={s.noChart}>Response times appear after two requests.</Text>;
  const peak=Math.max(...rows.map(row=>row.ms));
  const points=rows.slice().reverse().map((row,i)=>[5+344*i/(rows.length-1),128-120*row.ms/(peak||1)]);
  const path='M'+points.map(point=>point.join(' ')).join('L');
  const last=points.at(-1);
  return <>
    <Svg width="100%" height={135} viewBox="0 0 354 135" accessible={false}>
      <Path d="M0 1H354M0 46H354M0 90H354M0 134H354" stroke="#E0E6F3" fill="none"/>
      <Path d={path+'V134H5Z'} fill="#E8EEFF"/>
      <Path d={path} fill="none" stroke={blue} strokeWidth={2} strokeLinejoin="round"/>
      <Circle cx={last[0]} cy={last[1]} r={5} fill={green}/>
    </Svg>
    <Text style={[s.note,{marginTop:18}]}>Response time per request  ·  Peak {peak} ms</Text>
  </>;
}

function Detail({data,item,act,choose}){
  const route=data.events.find(row=>row.id===item.trace)?.route;
  const rows=route?data.events.filter(row=>row.route===route):data.events;
  return <>
    <Text style={s.title}>{item.category} incident</Text>
    <Text style={s.subtitle}>{incidentLabel(item)}  ·  {item.urgent?'Urgent':'Standard'}</Text>
    <View style={s.range}>
      <Text style={[s.section,s.flex,s.green]}>{route?services[route]:'All services'}</Text>
      {!!rows.length&&<Text style={s.note}>{time(rows.at(-1).at)} – {time(rows[0].at)} UTC</Text>}
    </View>
    <Trend rows={rows}/>
    <Events rows={rows} limit={3}/>
    <Text style={[s.note,{marginTop:14}]}>{assignment(item)}</Text>
    {item.mine?<Action onPress={choose}>Mark incident resolved</Action>:
      !item.claimed&&<Action onPress={()=>act({action:'claimIncident',id:item.id})}>Claim incident</Action>}
  </>;
}

function Resolution({item,act}){
  const [outcome,set]=useState(null);
  return <>
    <Text style={s.title}>{incidentLabel(item)}</Text>
    <Text style={s.subtitle}>What was the outcome?</Text>
    {Object.entries(outcomes).map(([value,label])=><Pressable accessibilityRole="radio" key={value}
      accessibilityState={{checked:outcome===value}} onPress={()=>set(value)} style={s.listRow}>
      <Text style={[s.body,s.flex]}>{label}</Text>
      <MaterialIcons size={22} color={blue} name={value===outcome?'radio-button-checked':'radio-button-unchecked'}/>
    </Pressable>)}
    <Text style={s.explain}>This closes the incident.</Text>
    {!!outcome&&<Action onPress={()=>act({action:'resolveIncident',id:item.id,resolution:outcome})}>Confirm resolution</Action>}
  </>;
}

function Receipt({item,close}){
  return <>
    <Text style={s.title}>{incidentLabel(item)}</Text>
    <Text style={s.subtitle}>{item.category} incident</Text>
    <Svg width="100%" height={103} viewBox="0 0 354 103" style={{marginTop:59}} accessible={false}>
      <Path d="M1 55H38L50 43L60 85L74 11L87 53L116 53L129 38L140 65L150 51H350"
        stroke="#287963" strokeLinejoin="round" strokeLinecap="round" fill="none" strokeWidth={2}/>
      <Circle cx={347} cy={51} r={6} fill={green}/>
    </Svg>
    <Text accessibilityLiveRegion="polite" style={s.result}>Resolved  ·  {outcomes[item.resolution]}</Text>
    <Text style={s.explain}>Support staff can still review recent requests.</Text>
    <View style={s.lock}>
      <MaterialIcons name="lock" size={20} color={soft}/>
      <Text style={[s.note,s.flex]}>This record excludes account details and care messages.</Text>
    </View>
    <Action quiet onPress={close}>Return to incidents</Action>
  </>;
}

export function TechnicalSupport({account,onBack,backRef}){
  const visible=useDeviceVisible();
  const available=visible&&!!account?.userId&&!account.paused&&!account.expired&&!account.offline&&
    account.connected!==false&&account.ready!==false;
  return <Workspace key={JSON.stringify([account?.userId,available])} api={available?account.api:null} onBack={onBack} backRef={backRef}/>;
}

function Workspace({api,onBack,backRef}){
  const [view,setView]=useState({}),request=useRef(null),active=useRef(false),queue=useRef(null);
  const {data,item,step,error}=view;
  const reset=useCallback(message=>{
    const controller=request.current;
    request.current=null;
    controller?.abort();
    queue.current=null;
    setView({error:message});
  },[]);
  const load=useCallback(async (command,prior)=>{
    if(!active.current||!api||request.current)return;
    if(command){
      if(!queue.current||!queue.current.incidents.includes(prior))return;
      if(queue.current.until<=Date.now())return reset(stale);
    }
    const controller=request.current=new AbortController();
    const current=()=>active.current&&request.current===controller&&!controller.signal.aborted;
    const call=body=>api('/api/cockpit','POST',body,controller.signal);
    queue.current=null;
    setView({});
    try{
      if(command){
        const result=await call(command);
        if(!current())return;
        if(result?.id!==command.id)throw Error();
      }
      const response=await call({action:'staffQueue',scope:'technical'});
      if(!current())return;
      const data=readQueue(response);
      const found=command&&data.incidents.find(row=>row.id===command.id);
      const resolved=command?.action==='resolveIncident';
      if(command&&(resolved?!!found:!found?.mine))throw Error();
      queue.current=data;
      if(resolved)setView({data,item:{...prior,resolution:command.resolution},step:'receipt'});
      else setView({data,item:found});
    }catch(err){
      if(current())reset(failure(err,!!command));
    }finally{
      if(request.current===controller)request.current=null;
    }
  },[api,reset]);

  useLayoutEffect(()=>{
    const change=state=>{
      active.current=state==='active';
      if(!active.current)reset();
      else void load();
    };
    const sub=AppState.addEventListener('change',change);
    change(AppState.currentState);
    return ()=>{
      active.current=false;
      request.current?.abort();
      request.current=queue.current=null;
      sub.remove();
    };
  },[load,reset]);
  useLayoutEffect(()=>{
    if(!data)return;
    const timer=setTimeout(()=>{if(queue.current===data)reset(stale);},Math.max(0,data.until-Date.now()));
    return ()=>clearTimeout(timer);
  },[data,reset]);

  const show=useCallback((item,step)=>{
    if(!data||queue.current!==data||!active.current)return;
    if(data.until<=Date.now())return reset(stale);
    setView({data,item,step});
  },[data,reset]);
  const back=useCallback(()=>{
    if(step==='resolve')show(item);
    else if(item)show();
    else onBack();
    return true;
  },[show,item,step,onBack]);
  useLayoutEffect(()=>{
    if(backRef){
      backRef.current=back;
      return ()=>{backRef.current=null;};
    }
    const sub=BackHandler.addEventListener('hardwareBackPress',back);
    return ()=>sub.remove();
  },[back,backRef]);
  return <SafeAreaView style={s.page}>
    <View style={s.bar}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={back} style={s.back}>
        <MaterialIcons size={22} color={blue} name="arrow-back"/>
      </Pressable>
      <Text style={[s.label,s.flex]} accessibilityRole="header">Technical support</Text>
      <View style={{width:46}}/>
    </View>
    <ScrollView key={step||item?.id||(data?'list':'load')} contentContainerStyle={s.content}>
      {!api?<Text style={s.note}>Sign in and return online to check your access.</Text>:
        error?<><Text accessibilityRole="alert" style={s.body}>{error}</Text><Action quiet onPress={()=>load()}>Refresh access</Action></>:
        !data?<ActivityIndicator accessibilityLabel="Checking support access" color={blue}/>:
        step==='receipt'?<Receipt item={item} close={back}/>:
        step==='resolve'?<Resolution item={item} act={command=>load(command,item)}/>:
        item?<Detail data={data} item={item} choose={()=>show(item,'resolve')} act={command=>load(command,item)}/>:
        <Overview data={data} open={show} refresh={()=>load()}/>}
    </ScrollView>
  </SafeAreaView>;
}

const body={fontFamily:sansFamily,fontSize:15,lineHeight:21,color:ink};
const note={...body,fontSize:14,lineHeight:20,color:soft};
const section={...body,fontSize:17,lineHeight:24};
const s=StyleSheet.create({
  body,note,section,flex:{flex:1},page:{flex:1,backgroundColor:'white'},pressed:{opacity:.65},green:{color:green},
  content:{paddingHorizontal:24,paddingTop:35,paddingBottom:12},
  bar:{flexDirection:'row',alignItems:'center',marginHorizontal:21,marginTop:6},
  back:{height:46,width:46,borderRadius:23,backgroundColor:'#F1F3F9',alignItems:'center',justifyContent:'center'},
  label:{...body,fontSize:16,lineHeight:23,textAlign:'center'},title:{...body,fontSize:21,lineHeight:29},
  subtitle:{...body,color:soft,marginTop:10,marginBottom:12},range:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',marginTop:41,marginBottom:31},
  noChart:{...note,paddingVertical:30},logTitle:{...section,marginTop:52,paddingBottom:19,marginBottom:8,borderBottomWidth:1,borderBottomColor:rule},
  logRow:{flexDirection:'row',alignItems:'center',minHeight:48,paddingVertical:6},
  health:{gap:5,paddingVertical:10},listRow:{flexDirection:'row',alignItems:'center',gap:10,minHeight:60,paddingVertical:14,borderBottomWidth:1,borderBottomColor:rule},
  action:{minHeight:54,paddingVertical:12,paddingHorizontal:14,borderRadius:27,marginTop:19,marginHorizontal:-2,backgroundColor:blue,justifyContent:'center'},
  quiet:{backgroundColor:'#F1F3F9'},result:{...body,fontSize:19,lineHeight:27,color:green,marginTop:43},
  explain:{...body,fontSize:16,lineHeight:25,color:'#334362',marginTop:30},
  lock:{flexDirection:'row',gap:13,marginTop:73,paddingTop:30,borderTopColor:rule,borderTopWidth:1,marginBottom:70},
});
