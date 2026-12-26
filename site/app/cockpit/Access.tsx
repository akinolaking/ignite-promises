import {useState} from 'react'
import {Badge,Btn,Choice,Empty,Find,Filter,Pages,Panel,Row} from './ui'
import {matches,roles,time,type AreaProps,type Scope} from './model'
import {OperationalArtwork} from '../../components/OperationalArtwork'

const corrections={affiliation:'Affiliation',reference:'Reference',training:'Training'}
export function Applications({data,ask}:AreaProps) {
  const [checked,setChecked]=useState<Record<string,boolean>>({})
  return <Panel title="Ministry applications" description="Confirm identity, adult eligibility and affiliation directly with the ministry before inviting an applicant.">
    {data.applications?.length?data.applications.map(x=><Row key={x.id} title={x.name+' · '+x.ministry}
      meta={x.user+' · '+time(x.submitted)+' · '+(x.proof==='letter'?'Ministry letter':'Church directory')}>
      <label className="ops-check"><input type="checkbox" checked={!!checked[x.id]} onChange={e=>setChecked({...checked,[x.id]:e.target.checked})}/>
        I verified this applicant’s identity, age, affiliation, reference and safeguarding training.</label>
      <div className="ops-actions">
        <Btn variant="primary" disabled={!checked[x.id]} onClick={()=>ask({title:'Invite for 30 days',message:x.name+' will have 24 hours to accept a ministry assignment.',
          action:'invite',fields:{application:x.id,user:x.user,name:x.name,ministry:x.ministry,days:30,scope:'minister',verified:true,checked:true}})}>Invite for 30 days</Btn>
        <Choice label="Return application" options={corrections} run={reason=>ask({title:'Return application',
          message:'Ask '+x.name+' to correct their '+reason+'.',action:'returnApplication',fields:{id:x.id,reason}})}/>
      </div>
    </Row>):<Empty art={Array.isArray(data.applications)?'ministry-application':undefined}>{Array.isArray(data.applications)?'No applications awaiting review.':'Application queue unavailable.'}</Empty>}
  </Panel>
}

export function Access({data,ask}:AreaProps) {
  const [scope,setScope]=useState<Scope>('reviewer')
  const [verified,verify]=useState(false)
  const [checked,check]=useState(false)
  const [q,setQ]=useState('')
  const [role,setRole]=useState(''),[state,setState]=useState('')
  const vetted=scope==='minister'||scope==='safeguarding'
  const reset=()=>{verify(false);check(false)}
  const rows=(data.assignments??[]).filter(x=>(!role||x.scope===role)&&(!state||(state==='active'?!!x.accepted:!x.accepted))&&matches(q,x.user,x.name,x.ministry,roles[x.scope],x.approver,x.accepted?'active':'pending'))
  return <>
    <Panel title="Invite a staff member" description="Invitations expire in 24 hours. Staff must sign in with verified access and accept in Cockpit or the minister inbox.">
      <form className="ops-fields" autoComplete="off" onReset={()=>{reset();setScope('reviewer')}}
        onSubmit={e=>{
          e.preventDefault()
          if(!verified||(vetted&&!checked))return
          const form=e.currentTarget
          const values=new FormData(form)
          const read=(key:string)=>String(values.get(key)||'').trim()
          const days=Number(read('days')),name=read('name'),user=read('user')
          ask({title:'Create invitation',message:name+' ('+user+') · '+roles[scope]+' · '+days+(days===1?' day':' days')+' after acceptance.',
            action:'invite',fields:{user,scope,name,ministry:scope==='minister'?read('ministry'):null,days,verified,checked:vetted&&checked},onSuccess:()=>form.reset()})
        }}>
        <div className="grid gap-4 sm:grid-cols-2" onChange={reset}>
          <label>Clerk user ID<input required name="user" pattern="user_[a-zA-Z0-9]{2,100}" maxLength={105} placeholder="user_…"/></label>
          <label>Display name<input required name="name" maxLength={80} pattern=".*\S.*"/></label>
          <label>Role<select name="scope" value={scope} onChange={e=>setScope(e.target.value as Scope)}>
            {(['reviewer','safeguarding','minister','technical'] as const).map(k=><option key={k} value={k}>{roles[k]}</option>)}
          </select></label>
          <label>Access after acceptance<select name="days" defaultValue="30">
            <option value="1">1 day</option><option value="7">7 days</option><option value="30">30 days</option>
          </select></label>
          {scope==='minister'&&<label>Ministry<input required name="ministry" maxLength={100} pattern=".*\S.*"/></label>}
        </div>
        <label className="ops-check"><input type="checkbox" required checked={verified} onChange={e=>verify(e.target.checked)}/>I checked this member’s identity and eligibility for the role.</label>
        {vetted&&<label className="ops-check"><input type="checkbox" required checked={checked} onChange={e=>check(e.target.checked)}/>I verified their affiliation and completed safeguarding checks.</label>}
        <div className="ops-actions"><Btn type="submit" variant="primary" disabled={!verified||(vetted&&!checked)}>Create invitation</Btn><Btn type="reset">Clear form</Btn></div>
      </form>
    </Panel>
    <Panel title="Invitations and assignments" action={<Find label="Name, ID or role" change={setQ} value={q}/>}>
      <div className="ops-tools">
        <Filter name="All roles" value={role} change={setRole} choices={{minister:roles.minister,reviewer:roles.reviewer,safeguarding:roles.safeguarding,technical:roles.technical}}/>
        <Filter name="All states" value={state} change={setState} choices={{active:'Active',pending:'Pending'}}/>
        <Btn onClick={()=>{setQ('');setRole('');setState('')}}>Reset</Btn>
        <span role="status">{Array.isArray(data.assignments)?rows.length+' of '+data.assignments.length+' assignments':'Assignment list unavailable'}</span>
      </div>
      {rows.length?<Pages key={JSON.stringify([q,role,state])}>{rows.map(x=>{
        const verb=x.accepted?'Revoke access':'Cancel invitation'
        return <Row key={x.id} title={<>{x.name}<Badge label={x.accepted?'Active':'Pending'} variant={x.accepted?'success':'warning'}/></>}
          meta={<>{roles[x.scope]} · {x.user}{x.ministry&&' · '+x.ministry}<br/>Approved by {x.approver} · Expires {time(x.expires)}</>}
          actions={<Btn onClick={()=>ask({title:verb,message:x.name+' · '+roles[x.scope]+' · '+x.user,
            danger:true,action:'offboard',fields:{id:x.id}})}>{verb}</Btn>}/>
      })}</Pages>:<Empty art={!Array.isArray(data.assignments)?undefined:q.trim()||role||state?'ops-search-empty':'ops-members'}>{!Array.isArray(data.assignments)?'Assignment list unavailable.':q.trim()||role||state?'No matching assignments.':'No assignments or pending invitations.'}</Empty>}
    </Panel>
    {!!data.staff?.length&&<Panel title="Temporary reviewer grants">
      {data.staff.map(x=><Row key={x.reviewer} title={x.reviewer} meta={'Expires '+time(x.expiresAt)}
        actions={<Btn onClick={()=>ask({title:'Revoke grant',message:'Remove review access for '+x.reviewer+'.',
          danger:true,action:'revoke',fields:{reviewer:x.reviewer}})}>Revoke grant</Btn>}/>)}
    </Panel>}
  </>
}

export function Invitation({data,ask}:AreaProps) {
  const [ready,setReady]=useState(false)
  const x=data.invitation
  if(!x)return <Empty>Invitation unavailable.</Empty>
  return <Panel title={x.name+' · '+roles[x.scope]} description={x.ministry}>
    <div className="ops-row">
      <OperationalArtwork id="ops-members" className="mb-4 size-20 rounded-xl object-cover"/>
      <p>Accept by {time(x.expires)}. Your access lasts {x.days||30} {(x.days===1?'day':'days')} after acceptance. Use only your assigned queue and report conflicts to your duty lead.</p>
      <label className="ops-check"><input type="checkbox" checked={ready} onChange={e=>setReady(e.target.checked)}/>I completed induction and agree to protect member confidentiality.</label>
      <div className="ops-actions">
        <Btn variant="primary" disabled={!ready} onClick={()=>ask({title:'Accept invitation',message:roles[x.scope]+' · '+x.name,
          action:'acceptInvite',openConsole:x.scope==='minister',fields:{id:x.id,induction:true}})}>Accept invitation</Btn>
        <Btn onClick={()=>ask({title:'Decline invitation',message:'You will need another invitation to take this role.',
          danger:true,action:'declineInvite',fields:{id:x.id}})}>Decline invitation</Btn>
      </div>
    </div>
  </Panel>
}

export function Resources({data,ask}:AreaProps) {
  const [checks,setChecks]=useState<Record<string,boolean>>({})
  return <Panel title="Ministry resources" description="Published resources appear in Prayer and follow-up.">
    {data.resources?.length?data.resources.map(x=>{
      const publish=x.status==='pending'
      const verb=publish?'Return for revision':'Unpublish'
      const consent=(key:string,label:string)=><label className="ops-check">
        <input type="checkbox" checked={!!checks[x.id+key]} onChange={e=>setChecks({...checks,[x.id+key]:e.target.checked})}/>{label}</label>
      return <Row key={x.id} title={<>{x.title}<Badge label={publish?'Pending':'Published'} variant={publish?'warning':'success'}/></>} meta={time(x.submitted)}>
        <blockquote>{x.content}</blockquote>
        {publish&&<>{consent('source','I verified the source and publication rights.')}{consent('text','I checked the teaching and readability.')}</>}
        <div className="ops-actions">
          {publish&&<Btn variant="primary" disabled={!checks[x.id+'source']||!checks[x.id+'text']}
            onClick={()=>ask({title:'Publish resource',message:x.title+' will be available to members.',
              action:'reviewResource',fields:{id:x.id,status:'published',rights:true,accessible:true}})}>Publish</Btn>}
          <Btn onClick={()=>ask({title:verb,message:x.title,danger:true,action:'reviewResource',
            fields:{id:x.id,status:publish?'rejected':'retired'}})}>{verb}</Btn>
        </div>
      </Row>
    }):<Empty art={Array.isArray(data.resources)?'ops-editorial':undefined}>{Array.isArray(data.resources)?'No resources to review.':'Resource queue unavailable.'}</Empty>}
  </Panel>
}
