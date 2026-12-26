'use client'
import {useEffect,useRef,useState} from 'react'
import type {StaffContext} from '../../components/StaffAccess'
import {gatheringPassage} from '../../../modules/scripture/gathering.mjs'
import {OperationalEmpty} from '../../components/OperationalArtwork'
type Item={id:string;status?:string;intention?:string;category?:string;correction?:string;approvedText?:string;pinned?:boolean;expiresAt?:string;prayer?:string;refs?:string[];report?:string;reportResolved?:boolean;message?:string;window?:string;createdAt?:string}
type Minister={id:string;name:string;ministry:string}
type Queue={requests:Item[];replies:Item[];warriors:Item[];followups:Item[];ministers:Minister[]}
const button={padding:'10px 14px',borderRadius:8,border:'1px solid #D5D9E8',background:'#fff',cursor:'pointer'}
export function PrayerBoardModeration({request}:Pick<StaffContext,'request'>){
 const [data,setData]=useState<Queue>(),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false)
 const [reasons,setReasons]=useState<Record<string,string>>({}),[checked,setChecked]=useState<Record<string,boolean>>({}),[recipients,setRecipients]=useState<Record<string,string>>({})
 const [tab,setTab]=useState<'requests'|'replies'|'warriors'|'followups'>('requests')
 const active=useRef<AbortController|null>(null)
 async function load(cmd?:Record<string,unknown>){
  if(active.current)return
  const controller=new AbortController();active.current=controller;setBusy(true);setError('')
  try{
   if(cmd){const saved=await request<{saved:boolean}>('/api/prayerBoardStaff','POST',cmd,controller.signal);if(!saved.saved)throw Error();setNotice('Change saved.')}
   const next=await request<Queue>('/api/prayerBoardStaff','GET',undefined,controller.signal)
   if(!next||![next.requests,next.replies,next.warriors,next.followups,next.ministers].every(Array.isArray))throw Error()
   if(!controller.signal.aborted)setData(next)
  }catch{if(!controller.signal.aborted){setData(undefined);setError('Unable to check the prayer moderation queue. Verify your staff access and refresh.')}}finally{if(active.current===controller){active.current=null;setBusy(false)}}
 }
 useEffect(()=>{
  void load()
  const hide=()=>{active.current?.abort();active.current=null;setData(undefined);setChecked({});setReasons({});setRecipients({});setBusy(false);if(!document.hidden)void load()}
  document.addEventListener('visibilitychange',hide)
  return()=>{active.current?.abort();active.current=null;document.removeEventListener('visibilitychange',hide)}
 },[request])
 const action=(action:string,id:string,fields:Record<string,unknown>={})=>void load({action,id,...fields})
 const check=(id:string,label:string)=><label style={{display:'flex',gap:8,alignItems:'center'}}><input type="checkbox" checked={checked[id]||false} onChange={e=>setChecked(old=>({...old,[id]:e.target.checked}))}/>{label}</label>
 const reason=(id:string)=><label style={{display:'grid',gap:6}}>Correction required (shared privately with author)<textarea value={reasons[id]||''} maxLength={300} onChange={e=>setReasons(old=>({...old,[id]:e.target.value}))}/></label>
 return <section style={{display:'grid',gap:16}}>
  <h2>Prayer ministry moderation</h2><p>Only approved anonymous intentions reach the board. Review privacy, safeguarding, Scripture and conduct before approval. Return any changed wording to the author for consent.</p>
  <div style={{display:'flex',flexWrap:'wrap',gap:8}}>{(['requests','replies','warriors','followups'] as const).map(x=><button key={x} style={{...button,fontWeight:tab===x?700:400}} aria-pressed={tab===x} onClick={()=>setTab(x)}>{x==='followups'?'Minister follow-ups':x==='warriors'?'Prayer Warriors':x==='replies'?'Prayer replies':'Intentions'} ({data?.[x].length??'—'})</button>)}
   <button style={button} onClick={()=>load()} disabled={busy}>Refresh</button></div>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {!data&&!error&&<p role="status">Checking the moderation queue…</p>}
  {data&&!busy&&!error&&data[tab].length===0&&<OperationalEmpty id={tab==='followups'?'ops-care-inbox':tab==='warriors'?'ops-members':'ops-prayer-board'}>No items in this queue.</OperationalEmpty>}
  {data?.[tab].map(item=><article key={item.id} style={{background:'#f5f6fc',borderRadius:12,padding:16,display:'grid',gap:10}}>
   <strong>{item.category||item.status||'Pending assignment'} {item.expiresAt&&' · '+new Date(item.expiresAt).toLocaleDateString()}</strong>
   {item.intention&&<p style={{whiteSpace:'pre-wrap'}}>{item.intention}</p>}{item.prayer&&<p style={{whiteSpace:'pre-wrap'}}>{item.prayer}</p>}
   {item.refs?.map(id=>{const v=gatheringPassage(id);return <details key={id}><summary>{v?.ref||id} · {v?.edition||'Unavailable'}</summary><p style={{whiteSpace:'pre-wrap'}}>{v?.verse||'Unavailable edition/reference; return for correction.'}</p><small>{v?.attribution}</small></details>})}
   {item.report&&!item.reportResolved&&<><p role="alert">Reported prayer: {item.report}</p><button style={button} disabled={busy} onClick={()=>action('resolveReport',item.id)}>Resolve report</button><button style={button} disabled={busy} onClick={()=>action('declineReply',item.id)}>Remove reported prayer from private delivery</button></>}
   {tab==='requests'&&item.status==='pending'&&<>{check(item.id,'Checked privacy, safeguarding and exact author-confirmed intention')}<button style={button} disabled={busy||!checked[item.id]} onClick={()=>action('approveRequest',item.id,{checked:true})}>Approve intention</button>{reason(item.id)}<button style={button} disabled={busy||!reasons[item.id]?.trim()} onClick={()=>action('returnRequest',item.id,{reason:reasons[item.id]})}>Return for author correction</button></>}
   {tab==='requests'&&item.status==='approved'&&<><button style={button} disabled={busy} onClick={()=>action(item.pinned?'unpin':'pin',item.id)}>{item.pinned?'Unpin':'Pin'}</button><button style={button} disabled={busy} onClick={()=>action('expire',item.id)}>Expire / remove from board</button></>}
   {tab==='replies'&&item.status==='pending'&&<>{check(item.id,'Checked prayer text, safety and attached Scripture')}<button style={button} disabled={busy||!checked[item.id]} onClick={()=>action('approveReply',item.id,{checked:true})}>Approve private delivery</button>{reason(item.id)}<button style={button} disabled={busy||!reasons[item.id]?.trim()} onClick={()=>action('returnReply',item.id,{reason:reasons[item.id]})}>Return prayer for correction</button></>}
   {tab==='replies'&&['pending','correction'].includes(item.status||'')&&<button style={button} disabled={busy} onClick={()=>action('declineReply',item.id)}>Decline prayer</button>}
   {tab==='warriors'&&item.status==='pending'&&<>{check(item.id,'Adult eligibility, conduct and safeguarding declarations checked')}<button style={button} disabled={busy||!checked[item.id]} onClick={()=>action('approveWarrior',item.id,{checked:true})}>Approve scoped Prayer Warrior role for 30 days</button></>}
   {tab==='warriors'&&<button style={button} disabled={busy} onClick={()=>action('revokeWarrior',item.id)}>Revoke / decline volunteer access</button>}
   {tab==='followups'&&<><p style={{whiteSpace:'pre-wrap'}}>{item.message}</p><small>Preferred in-app reply window: {item.window}</small>
    <label>Verified minister<select value={recipients[item.id]||''} onChange={e=>setRecipients(old=>({...old,[item.id]:e.target.value}))}><option value="">Select minister</option>{data.ministers.map(m=><option key={m.id} value={m.id}>{m.name} · {m.ministry}</option>)}</select></label>
    {!data.ministers.length&&<p>No verified minister available. Request remains pending.</p>}
    {check(item.id,'Confirm verified minister and appropriate safeguarding assignment')}<button style={button} disabled={busy||!checked[item.id]||!recipients[item.id]} onClick={()=>action('assignFollowup',item.id,{recipient:recipients[item.id],checked:true})}>Assign to existing minister inbox</button></>}
  </article>)}
 </section>
}
