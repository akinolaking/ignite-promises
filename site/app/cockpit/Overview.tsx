import {useState} from 'react'
import {ArrowUpRight,BookOpenText,Radio,Flag,UsersRound} from 'lucide-react'
import {count,matches,time,title,type AreaProps,type Dashboard,type Section} from './model'
import {dateMatches,downloadReport} from './reports'
import {Badge,Btn,Empty,Filter,Find,Panel,Row,Table} from './ui'

const series={first:'First consents',saves:'Saved entries',rooms:'Live sessions'}
export function Overview({data,go}:AreaProps) {
  const {metrics:m,trends:t}=data
  const [metric,setMetric]=useState<keyof typeof series>('saves')
  const [period,setPeriod]=useState(7),[tabular,setTabular]=useState(false)
  const days=[...(t?.activity??[])].sort((a,b)=>a.day.localeCompare(b.day)).slice(-period)
  const total=days.reduce((n,d)=>n+Number(d[metric]),0)
  const max=Math.max(1,...days.map(day=>day[metric]))
  const work:[Section,string,number|undefined][]=[
    ['incidents','Open incidents',data.incidents?.length],['alerts','Care follow-ups',data.alerts?.length],
    ['live','Listener reports',data.liveReports?.length],['resources','Resources to review',data.resources?.filter(r=>r.status==='pending').length],
    ['applications','Ministry applications',data.applications?.length],
  ]
  return <>
    <section className="ops-figures grid grid-cols-2 xl:grid-cols-4" aria-label="Current activity">
      {([
        [UsersRound,'Members',m?.members,'With consent'],[BookOpenText,'Entries',m?.entries,'Last 24 hours'],
        [Radio,'Live sessions',m?.rooms,'Broadcasting now'],[Flag,'Prayer reports',m?.reports,'Awaiting review'],
      ] as const).map(([Icon,label,value,detail])=><div key={label}>
        <span className="ops-label"><Icon size={17} aria-hidden/>{label}</span><strong>{count(value)}</strong><p>{detail}</p>
      </div>)}
    </section>
    <div className="grid gap-5 xl:grid-cols-[1.55fr_1fr]">
      <Panel title="Activity" description={days.length?count(total)+" "+series[metric].toLowerCase()+" · UTC dates":"By UTC date"} action={
        <select aria-label="Activity measure" value={metric} onChange={e=>setMetric(e.target.value as keyof typeof series)}>
          {Object.entries(series).map(([k,v])=><option key={k} value={k}>{v}</option>)}
        </select>}>
        <div className="ops-tools">
          <select aria-label="Activity period" value={period} onChange={e=>setPeriod(Number(e.target.value))}>
           <option value="7">Last 7 days</option><option value="3">Last 3 days</option><option value="1">Today</option>
          </select>
          <Btn onClick={()=>setTabular(!tabular)}>{tabular?'Chart view':'Table view'}</Btn>
          <Btn disabled={!days.length} onClick={()=>downloadReport('activity',[['Date (UTC)',...Object.values(series)],...days.map(d=>[d.day,d.first,d.saves,d.rooms])])}>Export CSV</Btn>
        </div>
        {tabular&&days.length?<Table headers={['Date (UTC)',series[metric]]}>{days.map(d=><tr key={d.day}><td>{d.day}</td><td>{count(d[metric])}</td></tr>)}</Table>:days.length?<div className="ops-bars" role="list" aria-label={series[metric]}>
          {days.map(day=><div role="listitem" key={day.day} title={day.day+" · "+count(day[metric])}>
            <span>{count(day[metric])}</span><i aria-hidden style={{height:Math.round(day[metric]/max*138)+'px'}}/>
            <time dateTime={day.day}>{new Date(day.day).toLocaleDateString('en-GB',{timeZone:'UTC',weekday:'short'})}</time>
          </div>)}
        </div>:<Empty art={Array.isArray(t?.activity)?'ops-calendar':undefined}>{Array.isArray(t?.activity)?'No activity recorded in this period.':'Activity records unavailable.'}</Empty>}
      </Panel>
      <Panel title="Needs attention" description="Open the queue to review each item.">
        {work.map(([key,label,n])=><button key={key} className="ops-queue" onClick={()=>go(key)}>
          <span className="grow text-left">{label}</span><Badge label={count(n)} variant={n?'info':'neutral'}/><ArrowUpRight size={16} aria-hidden/>
        </button>)}
        {work.every(([, , n])=>n===0)&&<Empty art="ops-quiet-queue">No items in these queues.</Empty>}
      </Panel>
    </div>
    <Panel title="Service health" description="API traffic in the last 15 minutes" action={<Btn onClick={()=>go('health')}>All requests</Btn>}>
      <HealthTable rows={data.health?.slice(0,5)}/>
    </Panel>
  </>
}

export function HealthTable({rows}:{rows?:Dashboard['health']}) {
  if(!Array.isArray(rows))return <Empty>Service health records unavailable.</Empty>
  if(!rows.length)return <Empty art="ops-tech-status">No requests recorded in this period.</Empty>
  return <Table headers={['Route','Calls','Successful','Denied','Limited','Server errors','P95']}>
    {rows.map(h=><tr key={h.route}><th scope="row">{h.route}</th><td>{count(h.total)}</td><td>{count(h.ok)}</td>
      <td>{count(h.denied)}</td><td>{count(h.throttled)}</td><td className={h.failures?'ops-risk':''}>{count(h.failures)}</td><td>{count(h.p95)} ms</td></tr>)}
  </Table>
}
export function Audit({data}:AreaProps) {
  const [q,setQ]=useState('')
  const [role,setRole]=useState(''),[event,setEvent]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState(''),[oldest,setOldest]=useState(false)
  const log=data.audit??[]
  const values=(key:'role'|'event')=>Object.fromEntries([...new Set(log.map(x=>x[key]))].sort().map(k=>[k,title(k)]))
  const rows=log.filter(x=>(!role||role===x.role)&&(!event||event===x.event)&&dateMatches(x.at,from,to)&&matches(q,x.actor,x.role,x.event,title(x.event),x.subject))
   .sort((a,b)=>(oldest?1:-1)*(Date.parse(a.at)-Date.parse(b.at)))
  return <Panel title="Staff activity" description="Latest 250 actions, in UTC" action={<Find label="Actor, event or reference" value={q} change={setQ}/>}>
    <div className="ops-tools">
     <Filter name="All roles" value={role} change={setRole} choices={values('role')}/>
     <Filter name="All events" value={event} change={setEvent} choices={values('event')}/>
     <label>From<input type="date" value={from} max={to||undefined} onChange={e=>setFrom(e.target.value)}/></label>
     <label>To<input type="date" value={to} min={from||undefined} onChange={e=>setTo(e.target.value)}/></label>
     <Btn onClick={()=>setOldest(!oldest)}>{oldest?'Oldest first':'Newest first'}</Btn>
     <Btn onClick={()=>{setQ('');setRole('');setEvent('');setFrom('');setTo('');setOldest(false)}}>Reset</Btn>
     <span role="status">{rows.length} of {log.length} events</span>
    </div>
    {rows.length?<Table key={JSON.stringify([q,role,event,from,to,oldest])} headers={['Time','Actor' ,'Role','Event','Reference']}>
      {rows.map((x,i)=><tr key={i}><td>{time(x.at)}</td><td>{x.actor}</td><td>{title(x.role)}</td><td>{title(x.event)}</td><td>{x.subject||'—'}</td></tr>)}
    </Table>:<Empty art={!Array.isArray(data.audit)?undefined:q.trim()||role||event||from||to?'ops-search-empty':'ops-tech-status'}>{!Array.isArray(data.audit)?'Audit log unavailable.':q.trim()||role||event||from||to?'No matching events.':'No staff actions recorded.'}</Empty>}
  </Panel>
}
export function Providers({data,ask}:AreaProps) {
  const names:Record<string,string>={generated:'AI prayer drafting',music:'Music service',scripture:'Scripture service'}
  const t=data.trends
  return <>
    <Panel title="Provider access" description="Changes affect new requests across Promises.">
      {data.controls?.length?data.controls.filter(x=>x.provider!=='pro').map(x=>{
        const label=names[x.provider]||x.provider
        const verb=x.enabled?'Pause':'Enable'
        return <Row key={x.provider} title={label} meta={'Last changed '+time(x.changed)} actions={<>
          <Badge label={x.enabled?'Enabled':'Paused'} variant={x.enabled?'success':'neutral'}/>
          <Btn onClick={()=>ask({title:verb+' '+label,message:'This changes access for all members.',action:'control',
            danger:x.enabled,fields:{provider:x.provider,enabled:!x.enabled}})}>{verb}</Btn>
        </>}/>
      }):<Empty>No provider controls available.</Empty>}
    </Panel>
    {t&&<Panel title="Member activity"><Row title={count(t.consents)+' first consents in 24 hours'}
      meta={count(t.waiting)+' care requests awaiting a reply · '+count(t.flagged)+' flagged prayer reports'}/></Panel>}
    <div className="grid gap-5 lg:grid-cols-3">
      {([['Prayer sources',t?.drafts],['Scripture readings',t?.readings],['Open reports by source',t?.models]] as const).map(([name,values],i)=>
        <Panel key={name} title={name} description={i<2?'Seven days · at least five members per group':undefined}>
          {values&&Object.keys(values).length?Object.entries(values).sort((a,b)=>b[1]-a[1]).map(([key,val])=>
            <Row key={key} title={key} actions={count(val)}/>):<Empty art={values&&Object.keys(values).length===0?'ops-tech-status':undefined}>{values?'No matching activity.':'Activity data is unavailable.'}</Empty>}
        </Panel>)}
    </div>
  </>
}
