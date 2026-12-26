import {Switch} from '@astryxdesign/core/Switch'
import {useState} from 'react'
import {statusMatches} from './reports'
import {Badge,Btn,Choice,Empty,Find,Filter,Pages,Panel,Row,Table} from './ui'
import {HealthTable} from './Overview'
import {count,incidentCategory,matches,services,time,title,type AreaProps,type ServiceCall} from './model'

export type Trip = {at:number;ms:number;path:string;method:string}
export function Health({data,trips,link}:AreaProps&{trips:Trip[];link:(row:ServiceCall)=>void}) {
  const [q,setQ]=useState('')
  const [status,setStatus]=useState(''),[method,setMethod]=useState(''),[sort,setSort]=useState('recent')
  const events=data.events??[]
  const rows=events.filter(x=>statusMatches(x.status,status)&&(!method||x.method===method)&&matches(q,x.route,x.status,x.id,x.method))
    .sort((a,b)=>sort==='slow'?b.ms-a.ms:Date.parse(b.at)-Date.parse(a.at))
  const health=data.health??[]
  const total=health.reduce((n,h)=>n+Number(h.total),0)
  const failed=health.reduce((n,h)=>n+Number(h.failures),0)
  const limited=health.reduce((n,h)=>n+Number(h.throttled),0)
  const ok=health.reduce((n,h)=>n+Number(h.ok),0)
  return <>
    <Panel title="API performance" description="Last 15 minutes · P95 is the response time that 95% of requests meet.">
      {total>0&&<div className="ops-traffic">
       <strong>{count(total)} requests</strong><span>{(100*ok/total).toFixed(1)}% successful · {count(limited)} rate limited · {count(failed)} server errors</span>
       <div className="ops-track" aria-hidden="true"><i style={{width:(100*ok/total)+'%'}}/><i style={{width:(100*limited/total)+'%'}}/><i style={{width:(100*failed/total)+'%'}}/></div>
      </div>}
      <HealthTable rows={data.health}/></Panel>
    <Panel title="System log" description="Latest 60 requests" action={<Find value={q} change={setQ} label="Route, status or request ID"/>}>
      <div className="ops-tools">
       <Filter name="All statuses" value={status} change={setStatus} choices={{'2':'2xx · Success','3':'3xx · Redirect','4':'4xx · Client error','5':'5xx · Server error'}}/>
       <Filter name="All methods" value={method} change={setMethod} choices={Object.fromEntries([...new Set(events.map(x=>x.method))].sort().map(m=>[m,m]))}/>
       <select aria-label="Request order" value={sort} onChange={e=>setSort(e.target.value)}><option value="recent">Newest first</option><option value="slow">Slowest first</option></select>
       <Btn onClick={()=>{setQ('');setStatus('');setMethod('');setSort('recent')}}>Reset</Btn>
       <span role="status">{rows.length} of {events.length} requests</span>
      </div>
      {rows.length?<Table key={JSON.stringify([q,status,method,sort])} headers={['Time','Route' ,'Status','Duration','Request ID','Action']}>
        {rows.map(x=><tr key={x.id}><td>{time(x.at)}</td><td>{x.method} {x.route}</td>
          <td><Badge label={x.status} variant={x.status>=400?'warning':'success'}/></td><td>{count(x.ms)} ms</td><td><code>{x.id}</code></td>
          <td>{x.status>=400?<Btn onClick={()=>link(x)}>Link to incident</Btn>:'—'}</td></tr>)}
      </Table>:<Empty art={!Array.isArray(data.events)?undefined:q.trim()||status||method?'ops-search-empty':'ops-tech-status'}>{!Array.isArray(data.events)?'System log unavailable.':q.trim()||status||method?'No matching requests.':'No recent requests recorded.'}</Empty>}
    </Panel>
    <Panel title="Network log" description="Last 20 completed requests from this browser">
      {trips.length?<Table headers={['Time','Request','Round trip']}>{trips.map((x,i)=><tr key={i}>
        <td>{time(x.at)}</td><td>{x.method} {x.path}</td><td>{count(x.ms)} ms</td>
      </tr>)}</Table>:<Empty art="ops-tech-status">No completed requests from this browser.</Empty>}
    </Panel>
    <Capacity/>
  </>
}

function Capacity() {
  const fields=['Listeners','Audio rate (kbit/s)','Minutes','USD per GB (optional)']
  const [values,setValues]=useState(['300','128','60',''])
  const [listeners,rate,minutes,price]=values.map(Number)
  const gb=listeners*rate*60*minutes/8000000
  const valid=Number.isInteger(listeners)&&listeners>0&&listeners<=10000000&&rate>=8&&rate<=512&&minutes>=1&&minutes<=1440&&price>=0&&price<=100
  return <Panel title="Broadcast capacity" description="Estimated audio delivery only. Allow extra capacity for signalling and redundancy.">
    <div className="ops-fields grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {fields.map((name,i)=><label key={name}>{name}<input type="number" value={values[i]} min={[1,8,1,0][i]} max={[10000000,512,1440,100][i]}
        step={i===0?1:'any'} onChange={e=>setValues(values.map((x,n)=>i===n?e.target.value:x))}/></label>)}
    </div>
    <div className="ops-row" role="status">{valid?count(listeners*rate/1000)+' Mbit/s · '+count(gb)+' GB'+(values[3]?' · US$'+(gb*price).toFixed(2):''):'Check your inputs.'}</div>
  </Panel>
}

const outcomes={recovered:'Service restored',mitigated:'Impact reduced',duplicate:'Duplicate','false-alarm':'False alarm'}
export function Incidents({data,ask,trace,clear}:AreaProps&{trace?:ServiceCall;clear:()=>void}) {
  const [q,setQ]=useState(''),[priority,setPriority]=useState(''),[owner,setOwner]=useState('')
  const incidents=(data.incidents??[]).filter(x=>matches(q,x.category,services[x.category],x.id,x.trace)&&(!priority||priority===x.priority)&&(!owner||(owner==='mine'?x.mine:!x.claimed)))
  return <>
    <Panel title="Open an incident"  description="Use the request ID from the system log to connect an incident to a failed request.">
      <form className="ops-fields grid items-end gap-4 md:grid-cols-2 xl:grid-cols-[1fr_1fr_2fr_auto]" autoComplete="off" onSubmit={e=>{
        e.preventDefault()
        const form=e.currentTarget
        const fields=new FormData(form)
        const trace=String(fields.get('trace')||'').trim()
        const category=String(fields.get('category')),priority=String(fields.get('priority'))
        ask({title:'Open incident',message:services[category]+' · '+title(priority)+(trace?' · '+trace:''),
          fields:{category,priority,...(trace?{trace}:{})},action:'incident',onSuccess:()=>{form.reset();clear()}})
      }}>
        <label>Service<select required name="category" defaultValue={trace?incidentCategory(trace.route):''}><option value="">Choose service</option>
          {Object.entries(services).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        <label>Priority<select name="priority"><option value="standard">Standard</option><option value="urgent">Urgent</option></select></label>
        <label>Request ID (optional)<input name="trace" defaultValue={trace?.id} maxLength={36} pattern="[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}"/></label>
        <Btn type="submit" variant="primary">Open incident</Btn>
      </form>
    </Panel>
    <Panel title="Open incidents" action={<Find label="Service or request ID" value={q} change={setQ}/>}>
      <div className="ops-tools">
       <Filter name="All priorities" value={priority} change={setPriority} choices={{urgent:'Urgent',standard:'Standard'}}/>
       <Filter name="All assignments" value={owner} change={setOwner} choices={{mine:'Assigned to me',free:'Unassigned'}}/>
       <Btn onClick={()=>{setQ('');setPriority('');setOwner('')}}>Reset</Btn>
      </div>
      {incidents.length?<Pages key={JSON.stringify([q,priority,owner])}>{incidents.map(x=><Row key={x.id}
        title={<>{services[x.category]||x.category}<Badge label={title(x.priority)} variant={x.priority==='urgent'?'error':'neutral'}/></>}
        meta={<>{time(x.opened)} · {x.id}{x.trace&&<><br/>Request {x.trace}</>}</>}
        actions={!x.claimed?<Btn onClick={()=>ask({title:'Take incident',message:'You will be responsible for '+x.id+'.',action:'claimIncident',fields:{id:x.id}})}>Take incident</Btn>:
          x.mine||data.role==='admin'?<Choice label="Resolve incident" options={outcomes} run={resolution=>ask({title:'Resolve incident',message:x.id+' · '+outcomes[resolution as keyof typeof outcomes],action:'resolveIncident',fields:{id:x.id,resolution}})}/>:<Badge label="Assigned"/>}/>)}</Pages>:<Empty art={!Array.isArray(data.incidents)?undefined:q.trim()||priority||owner?'ops-search-empty':'ops-quiet-queue'}>{!Array.isArray(data.incidents)?'Incident list unavailable.':q.trim()||priority||owner?'No matching open incidents.':'No open incidents in this queue.'}</Empty>}
    </Panel>
  </>
}

const reasons={safety:'Safety',abuse:'Abuse',rights:'Music rights'}
export function Live({data,ask}:AreaProps) {
  const [q,setQ]=useState('')
  const rooms=(data.rooms??[]).filter(x=>matches(q,x.title,x.host,x.handle))
  return <>
    <Panel title="On air" action={<Find label="Title, host or room" value={q} change={setQ}/>} description="Latest 100 active sessions. Connection counts do not confirm audible playback.">
      {rooms.length?<Pages key={q}>{rooms.map(x=><Row key={x.handle} title={x.title}
        meta={'Host '+x.host+' · Room '+x.handle.slice(0,12)+' · '+time(x.started)}
        actions={<Choice label="End session" danger options={reasons} run={reason=>ask({title:'End session',danger:true,
          message:'End “'+x.title+'” for everyone due to '+reasons[reason as keyof typeof reasons].toLowerCase()+'? This cannot be undone.',
          action:'stop',fields:{handle:x.handle,reason}})}/>}>
        <p>{x.audio?x.audio.connected+' of '+x.audio.limit+' audio seats connected':x.relay?'External broadcast configured':'No active feed'}
          {x.audience&&' · '+x.audience.admitted+' admitted · '+x.audience.waiting+' waiting'}</p>
        {x.quality&&<p>{x.quality.seatLeases} seat leases · {x.quality.plays} playback starts · {x.quality.current} recent checks · {x.quality.stalls} stalls · {x.quality.reconnects} reconnects · {x.quality.lost} lost packets · {x.quality.samples?'P95 '+x.quality.p95+' ms across '+x.quality.samples+' starts':'No start samples'}</p>}
      </Row>)}</Pages>:<Empty art={!Array.isArray(data.rooms)?undefined:q.trim()?'ops-search-empty':'room-lobby'}>{!Array.isArray(data.rooms)?'Broadcast list unavailable.':q.trim()?'No matching broadcasts.':'No active broadcasts.'}</Empty>}
    </Panel>
    <Panel title="Listener reports">
      {data.liveReports?.length?data.liveReports.map(x=><Row key={x.id} title={x.title||'Ended session'}
        meta={title(x.reason)+' · '+time(x.at)+(x.handle?' · '+x.handle.slice(0,12):'')}
        actions={<Btn onClick={()=>ask({title:'Mark reviewed',message:'Complete review of '+x.id+'.',action:'reviewLive',fields:{id:x.id}})}>Mark reviewed</Btn>}/>):<Empty art={Array.isArray(data.liveReports)?'ops-quiet-queue':undefined}>{Array.isArray(data.liveReports)?'No reports waiting.':'Listener report queue unavailable.'}</Empty>}
    </Panel>
  </>
}

export function Finance({data,ask}:AreaProps) {
  const access=data.controls?.find(c=>c.provider==='pro')
  const f=data.finance
  return <>
    {data.role==='admin'&&<Panel title="Promises Pro" description="Control which member features require a subscription.">
      {access?<Row title={access.enabled?'Pro limits on':'Pro limits off'} meta={'Last changed '+time(access.changed)}
        actions={<Switch label="Require Pro" value={access.enabled} onChange={enabled=>{
          if(enabled===access.enabled)return
          ask({title:enabled?'Turn on Pro limits?':'Turn off Pro limits?',
            message:(enabled?'Voice check-ins, longer journals, advanced Journey tools, Ghost Mode and larger gatherings will require Pro.':'Members can use these features without a subscription.')+' Saved entries remain intact. This does not start or cancel payments.',
            action:'control',danger:enabled,fields:{provider:'pro',enabled}})
        }}/>}/>:<Empty>Access settings are unavailable.</Empty>}
    </Panel>}
    {!f?<Panel title="Payments"><p className="ops-row" role="status">Payment information is unavailable.</p></Panel>:<>
    <Panel title="Payment providers"  description="Current gateway settings. Credentials are managed separately.">
      {f.providers.length?f.providers.map(x=><Row title={title(x.provider)} key={x.provider}
        meta={x.configured?'Configured':'Setup incomplete'} actions={<Badge label={x.enabled?'Enabled':'Disabled'} variant={x.enabled?'success':'neutral'}/>}/>):<Empty>No providers listed.</Empty>}
    </Panel>
    <Panel title="Subscriptions" description="Accounts grouped by current subscription status" action={f.subscriptions!=null?<Badge label={count(f.subscriptions)+' active subscriptions'}/>:undefined}>
      {f.summary==null?<p className="ops-row" role="status">Subscription counts are unavailable.</p>:f.summary.length?
        <Table headers={['Provider','Current status','Accounts']}>{f.summary.map(x=>
          <tr key={x.provider+'-'+x.status}><th scope="row">{title(x.provider)}</th><td>{title(x.status)}</td><td>{count(x.count)}</td></tr>)}</Table>:<Empty>No subscription records.</Empty>}
    </Panel>
    </>}
  </>
}
