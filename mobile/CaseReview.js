import {Artwork,artworkEnabled} from './artworkAssets';
import {sansFamily} from './typography';
import React,{useLayoutEffect,useRef,useState} from 'react';
import {ActivityIndicator,AppState,BackHandler,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import MaterialIcons from './ScreenIcon';

const endpoint='/api/reviews';
const blue='#4148E8',ink='#11162B',soft='#60677D',pale='#F1F3F9',rule='#E2E4EE',amber='#815130',green='#14685F';
const stages={assigned:'Escalated',in_review:'In review',resolved:'Resolved',not_resolved:'Not resolved',intervention:'Further intervention'};
const reasons={boundaries:'Personal boundaries',pressure:'Pressure or coercion',conduct:'Conduct',other:'Other concern'};
const active=row=>row.status==='assigned'||row.status==='in_review';
const short=id=>'Case '+id.slice(0,8).toUpperCase();
const failure={
  denied:['Access unavailable','Only independent reviewers with an active assignment can open this list.'],
  mfa:['Two-step verification required','Sign out, then sign in with two-step verification.'],
  disabled:['Reviews unavailable','You can’t open your assignments right now. Please try again later.'],
  stale:['Assignment changed','Reload to see your current assignments.'],
  network:['Unable to load assignments','Check your connection and try again.'],
  uncertain:['Update not confirmed','Reload to check the status before trying again.']
};
const denied=()=>{throw Object.assign(Error(),{status:403});};
const stale=()=>{throw Object.assign(Error(),{status:409});};

// Accept only the independently assigned view. Drop any extra fields before
// storing in memory. No case content goes to local storage or diagnostics.
function assignments(data){
  if(data?.role!=='independent'||!Array.isArray(data.reviewers)||data.reviewers.length!==0)denied();
  if(!Array.isArray(data.cases))throw Error();
  const ids=new Set();
  return data.cases.map(({id,status,level,reason,timeline,liaison})=>{
    if(typeof id!=='string'||!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id)||ids.has(id)||
       ![2,3].includes(level)||typeof status!=='string'||!Object.hasOwn(stages,status)||
       typeof reason!=='string'||!Object.hasOwn(reasons,reason)||!Array.isArray(timeline)||
       typeof liaison?.name!=='string'||!liaison.name.trim()||typeof liaison.email!=='string'||
       !/^[^@\s]+@[^@\s]+$/.test(liaison.email))throw Error();
    ids.add(id);
    const events=timeline.map(({status,at})=>{
      if(typeof status!=='string'||!Object.hasOwn(stages,status)||typeof at!=='string'||!Number.isFinite(Date.parse(at)))throw Error();
      return {status,at};
    }).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
    return {id,status,level,reason,timeline:events,liaison:{name:liaison.name,email:liaison.email}};
  });
}
function stamp(at){
  if(!at)return '';
  const when=new Date(at);
  return when.toDateString()===new Date().toDateString()
    ?when.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'})
    :when.toLocaleDateString(undefined,{day:'numeric',month:'short',...(when.getFullYear()===new Date().getFullYear()?{}:{year:'numeric'})});
}
const pressed=state=>state.pressed&&s.pressed;
function Button({children,onPress,kind='primary'}){
  return <Pressable accessibilityRole="button" accessibilityLabel={children} onPress={onPress}
    style={state=>[s.button,kind==='quiet'&&s.quiet,kind==='dark'&&s.dark,pressed(state)]}>
    <Text style={[s.body,s.center,{color:kind==='quiet'?blue:'white'}]}>{children}</Text>
  </Pressable>;
}
function IconButton({label,icon,onPress}){
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    style={state=>[s.icon,pressed(state)]}><MaterialIcons name={icon} size={22} color={blue}/></Pressable>;
}
function Queue({rows,name,open}){
  const current=rows.filter(active),earlier=rows.filter(row=>!active(row));
  const initials=name.split(/\s+/).slice(0,2).map(part=>Array.from(part)[0]).join('').toUpperCase();
  const item=row=>{
    const done=row.status==='resolved';
    return <Pressable accessibilityRole="button" accessibilityLabel={'Open '+short(row.id)} accessibilityHint={stages[row.status]}
      onPress={()=>open(row.id)} key={row.id} style={state=>[s.row,s.assignment,pressed(state)]}>
      <View style={[s.marker,active(row)&&s.pending,done&&s.done]}>
        {active(row)?<Text style={[s.text,{color:amber}]}>L{row.level}</Text>:
          <MaterialIcons name={done?'check':'lock-outline'} size={20} color={done?green:soft}/>}
      </View>
      <View style={s.flex}>
        <View style={[s.row,s.wrap]}>
          <Text style={s.body}>{short(row.id)}</Text>
          <Text style={s.note}>{stamp(row.timeline.at(-1)?.at)}</Text>
        </View>
        <Text style={[s.text,s.gap,{color:done?green:row.status==='assigned'?amber:blue}]}>{stages[row.status]}</Text>
        <Text style={[s.note,s.gap]}>{row.status==='assigned'?'Review the referral':row.status==='in_review'?'Continue review':'Level '+row.level}</Text>
      </View>
      <MaterialIcons name="chevron-right" size={21} color={blue}/>
    </Pressable>;
  };
  return <>
    <View style={[s.row,s.identity]}>
      {!!name&&<View style={s.avatar}><Text style={[s.heading,s.blue]}>{initials}</Text></View>}
      <View style={s.flex}>
        {!!name&&<Text style={s.heading}>{name}</Text>}
        <Text style={[s.note,s.gap]}>Independent reviewer</Text>
      </View>
    </View>
    <View style={[s.row,s.wrap,s.section]}>
      <Text style={s.body}>Needs review</Text>
      <Text style={s.note}>{current.length} assigned</Text>
    </View>
    {current.length?current.map(item):<>{artworkEnabled&&<Artwork id="ops-prayer-board" style={{width:84,height:84,borderRadius:16,alignSelf:"center"}}/>}<Text style={[s.note,s.section]}>No cases need your review.</Text></>}
    {earlier.length>0&&<>
      <Text style={[s.body,s.section]}>Earlier assignments</Text>
      {earlier.map(item)}
    </>}
    <Text style={[s.note,s.center,s.section]}>Only your assignments appear here.</Text>
  </>;
}
function Liaison({row}){
  return <View style={s.block}>
    <Text style={s.note}>Safeguarding liaison</Text>
    <Text style={[s.medium,s.label]}>{row.liaison.name}</Text>
    <View style={[s.row,s.label]}>
      <MaterialIcons name="mail-outline" size={20} color={soft}/>
      <Text selectable style={[s.text,s.flex]}>{row.liaison.email}</Text>
    </View>
    <Text style={[s.note,s.section]}>Share the case reference only. Leave out member details.</Text>
    <Text selectable style={[s.note,s.gap]}>{row.id}</Text>
  </View>;
}
function Referral({row,name,begin}){
  return <>
    <View style={[s.block,s.rule]}>
      <Text style={s.note}>Referral reason</Text>
      <Text style={[s.medium,s.label]}>{reasons[row.reason]}</Text>
    </View>
    {!!name&&<View style={[s.block,s.rule]}>
      <Text style={s.note}>Assigned to</Text>
      <Text style={[s.medium,s.label]}>{name}</Text>
    </View>}
    <Liaison row={row}/>
    <View style={s.bottom}><Button onPress={begin}>Begin review</Button></View>
  </>;
}
function Timeline({row}){
  return <View style={[s.block,s.rule]}>
    <Text style={[s.body,s.eventsTitle]}>Review history</Text>
    {row.timeline.map((event,index)=>{
      const last=index===row.timeline.length-1;
      return <View key={index} style={s.event}>
        {!last&&<View style={s.connector}/>}
        <View style={[s.dot,{backgroundColor:last?blue:'#D6925D'}]}/>
        <Text style={[s.note,{flex:1}]}>{stamp(event.at)}</Text>
        <Text style={[s.body,{flex:2.5}]}>{event.status==='assigned'?'Assigned for review':
          event.status==='in_review'?'You began your review':stages[event.status]}</Text>
      </View>;
    })}
  </View>;
}
function Work({row,choose}){
  const [expanded,setExpanded]=useState(false);
  return <>
    <Timeline row={row}/>
    <Pressable accessibilityRole="button" accessibilityLabel="Referral and liaison" accessibilityState={{expanded}} onPress={()=>setExpanded(!expanded)}
      style={state=>[s.row,s.disclosure,pressed(state)]}>
      <Text style={[s.text,s.blue,s.flex]}>Referral and liaison</Text>
      <MaterialIcons name={expanded?'expand-less':'expand-more'} size={22} color={blue}/>
    </Pressable>
    {expanded&&<>
      <Text style={s.body}>{reasons[row.reason]}</Text>
      <Liaison row={row}/>
    </>}
    <View style={s.block}>
      <Text style={s.medium}>Record the outcome</Text>
      <Text style={[s.note,s.label]}>Only safeguarding staff or an admin can close this case.</Text>
    </View>
    <View style={s.bottom}>
      <View style={s.row}>
        <View style={s.flex}><Button kind="quiet" onPress={()=>choose('resolved')}>Resolved</Button></View>
        <View style={s.flex}><Button kind="quiet" onPress={()=>choose('not_resolved')}>Not resolved</Button></View>
      </View>
      <Button onPress={()=>choose('intervention')}>Request further intervention</Button>
    </View>
  </>;
}
function Recorded({row,exit}){
  return <>
    {row.status==='intervention'?<>
      <View style={s.levels}>
        {[1,2,3].map(level=><View key={level} style={s.step}>
          {level!==3&&<View style={[s.track,level===2&&s.path]}/>}
          <View style={[s.node,row.level===level&&s.current]}/>
          <Text style={[s.note,s.label,row.level===level&&s.blue]}>Level {level}</Text>
        </View>)}
      </View>
      <Text style={s.heading}>What happens next?</Text>
      <Text style={[s.body,s.section]}>{row.liaison.name} is the safeguarding liaison. The safeguarding team coordinates the next step.</Text>
    </>:<>
      <Text style={[s.body,s.section]}>Your review is recorded. Safeguarding will decide what happens next.</Text>
      <Timeline row={row}/>
    </>}
    <Liaison row={row}/>
    <View style={s.bottom}><Button kind="dark" onPress={exit}>Leave case</Button></View>
  </>;
}
function Case({row,name,choice,choose,send,exit}){
  return <>
    <View style={[s.block,row.status==='assigned'&&s.rule]}>
      <View style={[s.row,s.wrap]}>
        <Text style={s.title}>{stages[row.status]}</Text>
        <Text style={[s.body,{color:row.status==='assigned'?amber:blue}]}>Level {row.level}</Text>
      </View>
      <Text style={[s.note,s.label]}>{row.status==='assigned'||!name?'Independent review':name}</Text>
    </View>
    {choice?<View style={s.section}>
      <Text style={s.heading}>Confirm outcome</Text>
      <Text style={[s.body,s.section]}>{stages[choice]}</Text>
      <Text style={[s.note,s.label]}>Safeguarding will receive your decision. You can’t edit it afterwards.</Text>
      <View style={s.section}>
        <Button onPress={()=>send({action:'outcome',id:row.id,outcome:choice})}>Record outcome</Button>
        <Button kind="quiet" onPress={()=>choose(null)}>Cancel</Button>
      </View>
    </View>:row.status==='assigned'?<Referral row={row} name={name} begin={()=>send({action:'start',id:row.id})}/>:
      row.status==='in_review'?<Work row={row} choose={choose}/>:<Recorded row={row} exit={exit}/>}
  </>;
}

function Session({account,onBack}){
  const [view,setView]=useState({loading:true});
  const [choice,setChoice]=useState(null);
  const request=useRef(null),timer=useRef(null),visible=useRef(true),latest=useRef(null);
  const row=view.rows?.find(item=>item.id===view.id);
  const name=typeof account.name==='string'?account.name.trim():'';
  function stop(){
    clearTimeout(timer.current);
    request.current?.abort();
    request.current=null;
  }
  function exit(){
    if(!visible.current)return;
    visible.current=false;
    stop();
    setView({hidden:true});
    onBack();
  }
  async function load(id=null,write=null,quiet=false){
    if(!visible.current)return;
    if(request.current){
      if(!request.current.background||quiet)return;
      stop();
    }
    clearTimeout(timer.current);
    const controller=request.current=new AbortController();
    controller.background=quiet;
    const live=()=>visible.current&&request.current===controller&&!controller.signal.aborted;
    const api=(method,body)=>account.api(endpoint,method,body,controller.signal);
    if(!quiet){setChoice(null);setView({loading:true});}
    try{
      const expected=write?.action==='start'?'in_review':write?.outcome;
      if(write){
        const receipt=await api('POST',write);
        if(!live())return;
        if(receipt?.id!==id||receipt.status!==expected)throw Error();
      }
      const response=await api('GET');
      if(!live())return;
      const rows=assignments(response);
      const selected=rows.find(item=>item.id===id);
      if(id&&!selected)stale();
      if(write&&selected.status!==expected)throw Error();
      if(quiet&&selected&&selected.status!==rowsBefore.current)stale();
      rowsBefore.current=selected?.status;
      setView({rows,id});
      // A revocation or an expired second factor must also evict an idle view.
      timer.current=setTimeout(()=>load(id,null,true),60000);
    }catch(error){
      if(!live())return;
      const problem=error?.status===401||error?.code==='mfa_required'?'mfa':error?.status===403?'denied':
        error?.status===404?'disabled':error?.status===409?'stale':write?'uncertain':'network';
      setChoice(null);
      setView({problem});
    }finally{
      if(request.current===controller)request.current=null;
    }
  }
  const rowsBefore=useRef(null);
  function back(){
    if(choice)setChoice(null);
    else if(row){stop();load();}
    else exit();
    return true;
  }
  latest.current={back,exit};
  useLayoutEffect(()=>{
    visible.current=true;
    const handler=BackHandler.addEventListener('hardwareBackPress',()=>latest.current.back());
    const changes=AppState.addEventListener('change',state=>{
      if(state!=='active')latest.current.exit();
    });
    if(AppState.currentState!=='active')latest.current.exit();
    else load();
    return ()=>{
      visible.current=false;
      stop();
      handler.remove();
      changes.remove();
    };
  },[]);
  if(view.hidden)return null;
  const problem=view.problem;
  const reload=()=>{stop();load();};
  return <SafeAreaView style={s.page}>
    <View style={[s.row,s.bar]}>
      <IconButton label="Back" icon="arrow-back" onPress={back}/>
      <Text style={[s.body,s.center,s.flex]} accessibilityRole="header">{row?short(row.id):'Assigned cases'}</Text>
      {view.rows&&!row?<IconButton label="Refresh assignments" icon="refresh" onPress={reload}/>:<View style={{width:46}}/>}
    </View>
    <ScrollView key={choice||row?.id||'list'} contentContainerStyle={s.content}>
      {view.loading?<View style={s.empty}>
        <ActivityIndicator color={blue}/>
        <Text accessibilityLiveRegion="polite" style={[s.body,s.section]}>Checking assignments…</Text>
      </View>:problem?<View style={s.empty}>
        <Text accessibilityRole="alert" style={s.title}>{failure[problem][0]}</Text>
        <Text style={[s.body,s.block]}>{failure[problem][1]}</Text>
        {problem==='mfa'&&account.signOut&&<Button onPress={()=>account.signOut()}>Sign out</Button>}
        {!['mfa','denied','disabled'].includes(problem)&&<Button onPress={reload}>Reload assignments</Button>}
        <Button kind="quiet" onPress={exit}>Back to Mobile Console</Button>
      </View>:row?<Case row={row} name={name} choice={choice} choose={setChoice}
        send={write=>load(row.id,write)} exit={exit}/>:
        <Queue rows={view.rows} name={name} open={id=>{stop();load(id);}}/>}
    </ScrollView>
  </SafeAreaView>;
}

export function CaseReview({account,onBack}){
  if(!account?.userId||account.paused||account.expired||account.offline)return null;
  return <Session key={account.userId} account={account} onBack={onBack}/>;
}
const body={fontFamily:sansFamily,fontSize:16,lineHeight:23,color:ink};
const text={...body,fontSize:15,lineHeight:22};
const s=StyleSheet.create({
  page:{flex:1,backgroundColor:'white'},content:{flexGrow:1,paddingHorizontal:24,paddingBottom:20},
  body,text,medium:{...body,fontSize:17,lineHeight:24},heading:{...body,fontSize:19,lineHeight:26},
  title:{...body,fontSize:21,lineHeight:29},note:{...body,fontSize:14,lineHeight:21,color:soft},
  row:{flexDirection:'row',gap:13,alignItems:'center'},wrap:{flexWrap:'wrap',justifyContent:'space-between',rowGap:4},
  center:{textAlign:'center'},flex:{flex:1},pressed:{opacity:0.65},blue:{color:blue},gap:{marginTop:5},
  bar:{paddingHorizontal:21,paddingVertical:7},icon:{backgroundColor:pale,width:46,height:46,borderRadius:23,alignItems:'center',justifyContent:'center'},
  button:{minHeight:54,paddingVertical:13,paddingHorizontal:13,borderRadius:27,justifyContent:'center',backgroundColor:blue},
  quiet:{backgroundColor:pale},dark:{backgroundColor:'#0C1433'},bottom:{marginTop:'auto',paddingTop:24,gap:18},
  identity:{paddingTop:24,paddingBottom:34,borderBottomWidth:1,borderBottomColor:rule},
  avatar:{width:56,height:56,borderRadius:28,alignItems:'center',justifyContent:'center',backgroundColor:'#E8EBFF'},
  marker:{width:44,height:44,borderRadius:22,backgroundColor:pale,alignItems:'center',justifyContent:'center'},
  pending:{backgroundColor:'#FCEDE0'},done:{backgroundColor:'#DCF4EC'},
  section:{marginTop:28,gap:14},block:{paddingVertical:24},rule:{borderBottomColor:rule,borderBottomWidth:1},
  label:{marginTop:11},assignment:{paddingVertical:28,borderBottomColor:rule,borderBottomWidth:1},
  empty:{marginTop:80,gap:14},eventsTitle:{marginBottom:24},
  event:{flexDirection:'row',gap:13,paddingLeft:5,paddingBottom:22,minHeight:62},
  dot:{width:14,height:14,borderRadius:7,marginTop:5},
  connector:{position:'absolute',top:8,bottom:-8,left:11,width:2,backgroundColor:'#B4BFE6'},
  disclosure:{minHeight:50},levels:{marginHorizontal:-24,marginVertical:30,backgroundColor:'#F1F4FF',paddingVertical:42,flexDirection:'row'},
  step:{flex:1,alignItems:'center'},track:{position:'absolute',top:12,left:'50%',width:'100%',height:2,backgroundColor:'#BFC9E9'},
  path:{backgroundColor:blue},node:{height:26,width:26,borderRadius:13,borderWidth:2,borderColor:'#AEBBDD',backgroundColor:'white'},
  current:{backgroundColor:blue,borderColor:'#D6E0FF'}
});
