import {useState} from 'react'
import {ArrowUpRight,BookOpenText,Radio,Flag,UsersRound} from 'lucide-react'
import {count,matches,time,title,type AreaProps,type Dashboard,type Section} from './model'
import {Badge,Btn,Empty,Find,Panel,Row,Table} from './ui'

const series={first:'First consents',saves:'Saved entries',rooms:'Live sessions'}
export function Overview({data,go}:AreaProps) {
  const {metrics:m,trends:t}=data
  const [metric,setMetric]=useState<keyof typeof series>('saves')
  const days=[...(t?.activity??[])].reverse()
  const max=Math.max(1,...days.map(day=>day[metric]))
  const work:[Section,string,number][]=[
    ['incidents','Open incidents',data.incidents?.length??0],['alerts','Care follow-ups',data.alerts?.length??0],
    ['live','Listener reports',data.liveReports?.length??0],['resources','Resources to review',data.resources?.filter(r=>r.status==='pending').length??0],
    ['applications','Ministry applications',data.applications?.length??0],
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
      <Panel title="Activity" description="Last seven days, by UTC date" action={
        <select aria-label="Activity measure" value={metric} onChange={e=>setMetric(e.target.value as keyof typeof series)}>
          {Object.entries(series).map(([k,v])=><option key={k} value={k}>{v}</option>)}
        </select>}>
        {days.length?<div className="ops-bars" role="list" aria-label={series[metric]}>
          {days.map(day=><div role="listitem" key={day.day}>
            <span>{count(day[metric])}</span><i aria-hidden style={{height:Math.round(day[metric]/max*138)+'px'}}/>
            <time dateTime={day.day}>{new Date(day.day).toLocaleDateString('en-GB',{timeZone:'UTC',weekday:'short'})}</time>
          </div>)}
        </div>:<Empty>No activity recorded this week.</Empty>}
      </Panel>
      <Panel title="Needs attention" description="Open the queue to review each item.">
        {work.map(([key,label,n])=><button key={key} className="ops-queue" onClick={()=>go(key)}>
          <span className="grow text-left">{label}</span><Badge label={count(n)} variant={n?'info':'neutral'}/><ArrowUpRight size={16} aria-hidden/>
        </button>)}
      </Panel>
    </div>
    <Panel title="Service health" description="API traffic in the last 15 minutes" action={<Btn onClick={()=>go('health')}>All requests</Btn>}>
      <HealthTable rows={data.health?.slice(0,5)}/>
    </Panel>
  </>
}

export function HealthTable({rows=[]}:{rows?:Dashboard['health']}) {
  if(!rows.length)return <Empty>No requests in this period.</Empty>
  return <Table headers={['Route','Calls','Successful','Denied','Limited','Server errors','P95']}>
    {rows.map(h=><tr key={h.route}><th scope="row">{h.route}</th><td>{count(h.total)}</td><td>{count(h.ok)}</td>
      <td>{count(h.denied)}</td><td>{count(h.throttled)}</td><td className={h.failures?'ops-risk':''}>{count(h.failures)}</td><td>{count(h.p95)} ms</td></tr>)}
  </Table>
}
export function Audit({data}:AreaProps) {
  const [q,setQ]=useState('')
  const rows=(data.audit??[]).filter(x=>matches(q,x.actor,x.role,x.event,title(x.event),x.subject))
  return <Panel title="Staff activity" description="Latest 250 actions, in UTC" action={<Find label="Actor, event or reference" value={q} change={setQ}/>}>
    {rows.length?<Table headers={['Time','Actor','Role','Event','Reference']}>
      {rows.map((x,i)=><tr key={i}><td>{time(x.at)}</td><td>{x.actor}</td><td>{title(x.role)}</td><td>{title(x.event)}</td><td>{x.subject||'—'}</td></tr>)}
    </Table>:<Empty>{q?'No matching events.':'No staff actions recorded.'}</Empty>}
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
            <Row key={key} title={key} actions={count(val)}/>):<Empty>No matching activity.</Empty>}
        </Panel>)}
    </div>
  </>
}
