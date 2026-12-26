import {useState} from 'react'
import {canClaim,matches,reviewCandidates,time,title,type AreaProps,type ReviewList} from './model'
import {Badge,Btn,Choice,Empty,Find,Panel,Row} from './ui'

const reasons:Record<string,string>={boundaries:'Requested private contact',pressure:'Pressure or coercion',conduct:'Inappropriate behaviour',other:'Another concern'}
const outcomes:Record<string,string>={resolved:'Resolved',not_resolved:'Not resolved',intervention:'Further intervention required'}
const status=(s:string)=>outcomes[s]||title(s)

export function FollowUps({data,ask,go}:AreaProps) {
  const [q,setQ]=useState('')
  const rows=(data.alerts??[]).filter(x=>matches(q,x.id,x.status,x.concern,x.mine?'mine':''))
  return <Panel title="Care follow-ups" description="Escalated requests and requests waiting more than 24 hours." action={<Find label="Reference or status" value={q} change={setQ}/>}>
    {rows.length?rows.map(x=>{
      const canSee=!x.concern||data.role==='safeguarding'
      const assigned=!!x.mine&&!canClaim(x)
      const takeaway=x.concern?'Complete concern review':'Ask member to choose again'
      return <Row key={x.id} title={<>{x.concern?reasons[x.concern]||'Concern':'Care request'}<Badge label={x.escalated?'Escalated':'Waiting'} variant={x.escalated?'warning':'neutral'}/></>}
        meta={<>{x.id} · {title(x.status)}<br/>Opened {time(x.opened)} · Due {time(x.due)}</>}
        actions={x.prompted?<Badge label="Member prompted"/>:!canSee?<Badge label="Safeguarding only"/>:canClaim(x)?
          <Btn onClick={()=>ask({title:'Take follow-up',message:'You will be responsible for case '+x.id+'.',action:'claimAlert',fields:{id:x.id}})}>Take follow-up</Btn>:
          !assigned?<Badge label="Assigned"/>:<Btn onClick={()=>ask({title:takeaway,
            message:x.concern?'Confirm you completed the safeguarding review for '+x.id+'.':'The member will be prompted to select another minister. No private message will be sent.',
            action:x.concern?'resolveConcern':'promptHandover',fields:{id:x.id}})}>{takeaway}</Btn>}>
        {canSee&&assigned&&x.concern&&x.evidence&&<details><summary>Shared reply</summary><blockquote>{x.evidence}</blockquote></details>}
        {x.escalated&&<div className="mt-3"><Btn onClick={()=>go('reviews')}>Independent review</Btn></div>}
      </Row>
    }):<Empty art={!Array.isArray(data.alerts)?undefined:q.trim()?'ops-search-empty':'ops-care-inbox'}>{!Array.isArray(data.alerts)?'Care queue unavailable.':q.trim()?'No matching cases.':'No requests need follow-up.'}</Empty>}
  </Panel>
}

export function Reviews({data,ask,list,problem}:AreaProps&{list?:ReviewList;problem?:string}) {
  if(!list)return <Panel title="Review directory"><p className="ops-row" role={problem?'alert':'status'}>{problem||'Loading review assignments…'}</p></Panel>
  const staff=list.role!=='independent'
  const candidates=reviewCandidates(data.alerts??[],list.cases)
  return <>
    {staff&&<Panel title="Assign a case" description="Only verified reviewers can be selected. Assignments require two-step verification within five minutes.">
      {!list.reviewers.length?<p className="ops-row">No verified reviewers available.</p>:candidates.length?candidates.map(x=>
        <form className="ops-fields" key={x.id} onSubmit={e=>{
          e.preventDefault()
          const values=new FormData(e.currentTarget)
          const who=list.reviewers.find(r=>r.key===values.get('reviewer'))
          const reason=x.concern||String(values.get('reason')||'')
          if(!who||!Object.hasOwn(reasons,reason))return
          ask({title:'Assign case',message:x.id+' · '+reasons[reason]+' · '+who.name,path:'/api/reviews',
            action:'assign',fields:{id:x.id,reviewer:who.key,reason}})
        }}>
          <div className="ops-label mb-2">Case {x.id}</div>
          <div className="grid items-end gap-4 md:grid-cols-[1fr_1fr_auto]">
            <label>Reason<select name="reason" required defaultValue={x.concern||''} disabled={!!x.concern}>
              <option value="">Choose a reason</option>{Object.entries(reasons).map(([k,v])=><option key={k} value={k}>{v}</option>)}
            </select></label>
            <label>Reviewer<select name="reviewer" required defaultValue="">
              <option value="">Select reviewer</option>{list.reviewers.map(r=><option key={r.key} value={r.key}>{r.name}</option>)}
            </select></label>
            <Btn type="submit" variant="primary">Assign case</Btn>
          </div>
        </form>):<Empty art={Array.isArray(data.alerts)?'ops-quiet-queue':undefined}>{Array.isArray(data.alerts)?'No escalated cases awaiting assignment.':'Escalated case list unavailable.'}</Empty>}
    </Panel>}
    <Panel title={staff?'Review progress':'Assigned cases'} description="Use the case reference when contacting the review liaison. Keep personal details out of email.">
      {list.cases.length?list.cases.map(x=><Row key={x.id}
        title={<>{reasons[x.reason]||'Independent review'}<Badge label={status(x.status)} variant={x.level===3?'warning':x.status==='resolved'?'success':'info'}/></>}
        meta={'Level '+x.level+' · '+x.id}
        actions={staff?null:x.status==='assigned'?<Btn onClick={()=>ask({title:'Start review',message:'Record the start of your review for '+x.id+'.',
          path:'/api/reviews',action:'start',fields:{id:x.id}})}>Start review</Btn>:x.status==='in_review'?
          <Choice options={outcomes} label="Record outcome" run={outcome=>ask({title:'Record outcome',message:x.id+' · '+outcomes[outcome]+'. This decision is final.',
            path:'/api/reviews',action:'outcome',fields:{id:x.id,outcome}})}/>:null}>
        <ol className="ops-timeline">{x.timeline.map(step=><li key={step.status}>{status(step.status)} <time>{time(step.at)}</time></li>)}</ol>
        {x.liaison&&<p>Review liaison · {x.liaison.name} · <a href={'mailto:'+x.liaison.email}>{x.liaison.email}</a></p>}
      </Row>):<Empty art="ops-care-inbox">No assigned cases.</Empty>}
    </Panel>
  </>
}

export function Reports({data,ask}:AreaProps) {
  const choices:Record<string,string>={reviewed:'Review completed',referred:'Concern confirmed'}
  return <Panel title="Submitted prayers" description="Only the reported prayer and its reference are shown.">
    {data.cases?.length?data.cases.map(x=><Row key={x.id} title={<>{x.payload.ref}<Badge label={x.appeal?'Independent second review':title(x.status)}/></>}
      meta={time(x.createdAt)+' · '+x.payload.reason+' · '+(x.payload.revision||x.payload.model)}>
      <blockquote>{x.payload.prayer}</blockquote>
      <div className="ops-actions">{x.status==='open'&&<Btn onClick={()=>ask({title:'Flag for review',message:x.id,action:'flag',fields:{id:x.id}})}>Flag for review</Btn>}
        <Choice label="Resolve report" options={choices} run={outcome=>ask({title:'Resolve report',message:x.id+' · '+choices[outcome],action:'resolve',fields:{id:x.id,outcome}})}/>
      </div>
    </Row>):<Empty art={Array.isArray(data.cases)?'ops-prayer-board':undefined}>{Array.isArray(data.cases)?'No reports awaiting review.':'Report queue unavailable.'}</Empty>}
  </Panel>
}
