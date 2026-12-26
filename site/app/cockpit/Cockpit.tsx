'use client'
import {useCallback,useEffect,useRef,useState} from 'react'
import {Switch} from '@astryxdesign/core/Switch'
import {Spinner} from '@astryxdesign/core/Spinner'
import {
  Activity,BookOpen,Check,ClipboardCheck,ContactRound,FileClock,Flag,HeartHandshake,
  LayoutDashboard,LogOut,Menu,Radio,RefreshCw,ShieldCheck,SlidersHorizontal,
  TriangleAlert,UsersRound,WalletCards,X,type LucideIcon
} from 'lucide-react'
import {Feedback} from './Feedback'
import {Members} from './Members'
import {FaithEditorial} from '../../components/FaithEditorial'
import {PrayerBoardModeration} from './PrayerBoard'
import {TodayEditorial} from '../../components/TodayEditorial'
import {StaffAccess,type StaffContext} from '../../components/StaffAccess'
import {accessError,permissions,roles,sections,time,type Command,type Dashboard,type ReviewList,type Section,type ServiceCall} from './model'
import {Btn,Confirm} from './ui'
import {Applications,Access,Resources,Invitation} from './Access'
import {FollowUps,Reviews,Reports} from './Care'
import {Audit,Overview,Providers} from './Overview'
import {Finance,Health,Incidents,Live,type Trip} from './Operations'

const icons:Record<Section,LucideIcon>={
  prayerBoard:HeartHandshake,today:BookOpen,members:UsersRound,feedback:Flag,overview:LayoutDashboard,live:Radio,health:Activity,incidents:TriangleAlert,alerts:HeartHandshake,
  reviews:ShieldCheck,reports:Flag,resources:BookOpen,access:UsersRound,applications:ClipboardCheck,
  providers:SlidersHorizontal,finance:WalletCards,audit:FileClock,invitation:ContactRound,
}
const panels={overview:Overview,live:Live,alerts:FollowUps,reports:Reports,resources:Resources,
  applications:Applications,access:Access,providers:Providers,finance:Finance,audit:Audit,invitation:Invitation}
const canPoll=(data?:Dashboard)=>!!data&&['admin','technical','safeguarding'].includes(data.role)

export function Workspace({request,signOut,email}:StaffContext) {
  const [data,setData]=useState<Dashboard>()
  const [reviews,setReviews]=useState<ReviewList>()
  const [reviewIssue,setReviewIssue]=useState('')
  const [error,setError]=useState('')
  const [success,setSuccess]=useState('')
  const [finished,setFinished]=useState<'declined'|'accepted'>()
  const [busy,setBusy]=useState(false)
  const [confirm,setConfirm]=useState<Command>()
  const [trace,setTrace]=useState<ServiceCall>()
  const [trips,setTrips]=useState<Trip[]>([])
  const [section,setSection]=useState<Section>('overview')
  const [independent,setIndependent]=useState(false)
  const [auto,setAuto]=useState(true)
  const [inspecting,setInspecting]=useState(false)
  useEffect(()=>setInspecting(false),[section])
  const [updated,setUpdated]=useState<number>()
  const [menu,setMenu]=useState(false)
  const current=useRef<AbortController|null>(null)
  const tab=useRef<Section>('overview')
  const heading=useRef<HTMLHeadingElement>(null)
  const clear=useCallback(()=>{
    current.current?.abort()
    current.current=null
    setBusy(false);setData(undefined);setReviews(undefined);setTrips([]);setTrace(undefined)
    setConfirm(undefined);setError('');setSuccess('');setReviewIssue('');setMenu(false)
  },[])
  const load=useCallback(async(command?:Command)=>{
    if(current.current||document.hidden)return
    const controller=new AbortController()
    const {signal}=controller
    current.current=controller
    setBusy(true);setError('')
    if(command)setSuccess('')
    let committed=false
    const call=async<T,>(path:string,body?:unknown)=>{
      const start=performance.now()
      const method=body?'POST':'GET'
      const result=await request<T>(path,method,body,signal)
      if(signal.aborted)throw Error()
      const trip={at:Date.now(),ms:Math.round(performance.now()-start),method,path}
      setTrips(prev=>[trip,...prev].slice(0,20))
      return result
    }
    try{
      if(command){
        await call(command.path||'/api/cockpit',{action:command.action,...command.fields})
        committed=true
        command.onSuccess?.()
        setConfirm(undefined)
        if(command.action==='declineInvite'||command.openConsole){
          setFinished(command.openConsole?'accepted':'declined')
          setData(undefined);return
        }
        setSuccess(command.action==='invite'?'Invitation created.':command.action==='stop'?'Session ended.':'Change saved.')
      }
      let dashboard:Dashboard
      let detail:ReviewList|undefined
      let problem=''
      if(independent){
        detail=await call<ReviewList>('/api/reviews')
        if(detail.role!=='independent'||!Array.isArray(detail.cases))throw Error()
        dashboard={role:'independent'}
      }else{
        dashboard=await call<Dashboard>('/api/cockpit')
        if(!Object.hasOwn(permissions,dashboard.role)||dashboard.role==='independent')throw Error()
        if(tab.current==='reviews'&&(dashboard.role==='admin'||dashboard.role==='safeguarding')){
          try{
            detail=await call<ReviewList>('/api/reviews?scope=staff')
            if(detail.role!==dashboard.role||!Array.isArray(detail.cases)||!Array.isArray(detail.reviewers))throw Error()
          }catch(err){
            detail=undefined
            problem=(err as {status?:number})?.status===404?'Independent review is unavailable. Contact your safeguarding lead.':accessError(err)
          }
        }
      }
      if(signal.aborted)return
      const allowed=permissions[dashboard.role]
      if(!allowed.includes(tab.current)){tab.current=allowed[0];setSection(allowed[0])}
      setReviews(detail);setReviewIssue(problem);setData(dashboard);setUpdated(Date.now())
    }catch(err){
      if(signal.aborted)return
      const status=(err as {status?:number})?.status
      const keep=command&&!committed&&[400,409,429].includes(status||0)
      if(!keep){setData(undefined);setReviews(undefined);setTrips([]);setTrace(undefined)}
      setConfirm(undefined)
      setError(committed?'Change saved. Refresh to reload the workspace.':accessError(err,!!command))
    }finally{
      if(!signal.aborted){current.current=null;setBusy(false)}
    }
  },[independent,request])
  useEffect(()=>{
    if(finished)return
    const refresh=()=>{if(document.hidden)clear();else void load()}
    const onShow=(e:PageTransitionEvent)=>{if(e.persisted)refresh()}
    refresh()
    document.addEventListener('visibilitychange',refresh)
    window.addEventListener('pagehide',clear)
    window.addEventListener('pageshow',onShow)
    return ()=>{
      document.removeEventListener('visibilitychange',refresh)
      window.removeEventListener('pagehide',clear)
      window.removeEventListener('pageshow',onShow)
      current.current?.abort();current.current=null
    }
  },[load,clear,finished])
  useEffect(()=>{
    if(section==='reviews'&&!reviews&&!reviewIssue&&!busy&&data&&permissions[data.role].includes(section)&&!independent)void load()
  },[data,section,reviews,reviewIssue,busy,load,independent])
  useEffect(()=>{
    if(inspecting||!auto||!canPoll(data)||busy||confirm||error||finished)return
    const id=window.setTimeout(()=>void load(),15000)
    return ()=>clearTimeout(id)
  },[busy,data,load,auto,error,finished,confirm,inspecting])
  useEffect(()=>{
    if(!success)return
    const id=window.setTimeout(()=>setSuccess(''),5000)
    return ()=>clearTimeout(id)
  },[success])
  const leave=async()=>{
    clear()
    try{await signOut()}catch{setError('Couldn’t sign out. Please try again.')}
  }
  function go(next:Section,requestTrace?:ServiceCall){
    if(!data||!permissions[data.role].includes(next))return
    tab.current=next;setSection(next);setTrace(requestTrace);setMenu(false)
    if(next!=='reviews'){setReviews(undefined);setReviewIssue('')}
    window.scrollTo(0,0)
    requestAnimationFrame(()=>heading.current?.focus())
  }
  if(finished||!data)return <main className="ops ops-gate">
    <img src="/brand.svg" alt="" width={42} height={42}/>
    <h1>{independent?'Independent review':'Promises Cockpit'}</h1>
    {finished?<p role="status">{finished==='accepted'?'Invitation accepted. Open Console to view your assignments.':'Invitation declined.'}</p>:error?<p role="alert">{error}</p>:<Spinner label="Checking access…"/>}
    {(error||finished)&&<div className="ops-actions justify-center">
      {!finished&&<><Btn disabled={busy} onClick={()=>void load()}>Refresh</Btn>
        <Btn disabled={busy} onClick={()=>{clear();setIndependent(!independent)}}>{independent?'Staff access':'Independent reviewer access'}</Btn></>}
      {finished==='accepted'&&<a href="https://console.mypromises.xyz/">Open Console</a>}
      <Btn onClick={()=>void leave()}>Sign out</Btn>
    </div>}
  </main>
  const available=permissions[data.role]
  const selected=available.includes(section)?section:available[0]
  const props={data,ask:(c:Command)=>{if(!busy)setConfirm(c)},go}
  const Panel=selected==='prayerBoard'||selected==='today'||selected==='members'||selected==='feedback'||selected==='reviews'||selected==='health'||selected==='incidents'?null:panels[selected]
  return <div className="ops ops-shell">
    <a href="#ops-content" className="ops-skip">Skip to workspace</a>
    <aside>
      <div className="ops-brand">
        <img src="/brand.svg" alt="" width={32} height={32}/><span>Promises</span><span>Cockpit</span>
        <button className="ops-menu" aria-controls="ops-navigation" aria-expanded={menu} aria-label={menu?'Close menu':'Open menu'} onClick={()=>setMenu(!menu)}>
          {menu?<X size={21}/>:<Menu size={21}/>}
        </button>
      </div>
      <div id="ops-navigation" data-open={menu}>
        <nav aria-label="Cockpit">
          {available.map(key=>{
            const Icon=icons[key]
            return <button key={key} aria-current={selected===key?'page':undefined} onClick={()=>go(key)}>
              <Icon size={17} aria-hidden strokeWidth={1.75}/>{sections[key]}
            </button>
          })}
        </nav>
        <div className="ops-identity"><span>{roles[data.role]}</span><p>{email}</p>
          <button onClick={()=>void leave()}><LogOut size={16} aria-hidden/>Sign out</button></div>
      </div>
    </aside>
    <main id="ops-content">
      <header className="ops-intro">
        <div><h1 ref={heading} tabIndex={-1}>{sections[selected]}</h1>
          <p>{busy?'Refreshing…':inspecting&&auto?'Auto-refresh paused · '+time(updated):'Updated '+time(updated)}</p>
        </div>
        <div className="ops-actions">
          {canPoll(data)&&<Switch label="Auto-refresh" value={auto&&!inspecting} onChange={value=>{setInspecting(false);setAuto(value)}}/>}
          <Btn icon={<RefreshCw size={15} aria-hidden/>} disabled={busy} onClick={()=>void load()}>Refresh</Btn>
        </div>
      </header>
      {error&&<p className="ops-error" role="alert">{error}</p>}
      {success&&<p className="ops-success" role="status"><Check size={16} aria-hidden/>{success}</p>}
      <fieldset onFocusCapture={e=>{if(auto&&canPoll(data)&&e.target.closest('.ops-tools,.ops-find,.ops-table,input,textarea,select'))setInspecting(true)}}
        onClickCapture={e=>{if(auto&&canPoll(data)&&e.target instanceof Element&&e.target.closest('.ops-pager'))setInspecting(true)}}
        disabled={busy} className="grid min-w-0 gap-5" key={data.role+selected} aria-label={sections[selected]}>
        {selected==='prayerBoard'?<PrayerBoardModeration request={request}/>:selected==='feedback'?<Feedback request={request}/>:selected==='members'?<Members request={request}/>:selected==='today'?<TodayEditorial request={request} signOut={signOut}/>:selected==='resources'&&process.env.NEXT_PUBLIC_PROMISES_FAITH_V3==='true'?<><Resources {...props}/><FaithEditorial request={request}/></>:Panel?<Panel {...props}/>:selected==='health'?<Health {...props} trips={trips} link={x=>go('incidents',x)}/>:
          selected==='incidents'?<Incidents {...props} trace={trace} clear={()=>setTrace(undefined)}/>:
          <Reviews {...props} list={reviews} problem={reviewIssue}/>}
      </fieldset>
    </main>
    {confirm&&<Confirm command={confirm} busy={busy} cancel={()=>setConfirm(undefined)} submit={()=>void load(confirm)}/>}
  </div>
}
export default function Cockpit(){
  return <StaffAccess area="cockpit">{ctx=><Workspace {...ctx}/>}</StaffAccess>
}
