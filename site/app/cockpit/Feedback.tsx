'use client'
import {useCallback,useEffect,useState} from 'react'
import type {StaffContext} from '../../components/StaffAccess'
import {accessError} from './model'
import {OperationalEmpty} from '../../components/OperationalArtwork'
type Item={id:string;category:string;message:string|null;replyAllowed:boolean;status:string;reply:string|null;createdAt:string;updatedAt:string;priority:string;assigned:boolean;build:string|null;platform:string|null;screen:string|null;screenshot:string|null;screenshotType:string|null;incidentId:string|null}
const statusList=['new','acknowledged','planned','resolved','closed']
const priorities=['low','normal','high']
const names:Record<string,string>={improvement:'Improvement',issue:'Issue',general:'General feedback'}
export function Feedback({request}:{request:StaffContext['request']}){
 const [rows,setRows]=useState<Item[]>([]),[filters,setFilters]=useState({category:'',build:'',screen:'',status:''}),[problem,setProblem]=useState(''),[busy,setBusy]=useState(false)
 const [next,setNext]=useState<number|null>(null),[loaded,setLoaded]=useState(false)
 const [edits,setEdits]=useState<Record<string,{status?:string;priority?:string;reply?:string;assign?:'me'|'none';incidentId?:string|null}>>({})
 const load=useCallback(async(signal?:AbortSignal,offset=0)=>{
  setBusy(true);setProblem('');setLoaded(false)
  try{const query=new URLSearchParams(Object.entries(filters).filter(([,v])=>v));if(offset)query.set('offset',String(offset));const r=await request<{items:Item[],next:number|null}>('/api/feedbackStaff'+(query.size?'?'+query:''),'GET',undefined,signal);if(!Array.isArray(r.items))throw Error();if(!signal?.aborted){setRows(old=>offset?[...old,...r.items]:r.items);setNext(r.next);setLoaded(true)}}
  catch(e){if(!signal?.aborted){setRows([]);setProblem(accessError(e))}}
  finally{if(!signal?.aborted)setBusy(false)}
 },[request,filters])
 useEffect(()=>{const c=new AbortController();void load(c.signal);return()=>c.abort()},[load])
 async function save(id:string){
  if(busy||!edits[id])return;setBusy(true);setProblem('')
  try{const r=await request<{item:Item}>('/api/feedbackStaff','POST',{action:'triage',id,...edits[id]});if(!r.item?.id)throw Error();setRows(old=>old.map(x=>x.id===id?r.item:x));setEdits(old=>{const next={...old};delete next[id];return next})}
  catch(e){setProblem(accessError(e,true))}
  finally{setBusy(false)}
 }
 const patch=(id:string,field:string,value:string|null)=>setEdits(old=>({...old,[id]:{...old[id],[field]:value}}))
 return <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
  <h2 className="font-serif text-2xl">Product feedback</h2>
  <p className="text-sm text-slate-600">Private feedback from members. Keep it separate from prayer and care requests.</p>
  <div className="grid gap-2 sm:grid-cols-4">{(['category','build','screen','status'] as const).map(key=><label key={key} className="text-sm">{key}{key==='category'||key==='status'?<select className="block w-full border rounded p-2" value={filters[key]} onChange={e=>setFilters(x=>({...x,[key]:e.target.value}))}><option value="">All</option>{(key==='category'?Object.keys(names):statusList).map(v=><option key={v}>{v}</option>)}</select>:<input className="block w-full border rounded p-2" value={filters[key]} maxLength={key==='build'?16:40} onChange={e=>setFilters(x=>({...x,[key]:e.target.value}))}/>}</label>)}</div>
  <button className="underline text-sm" disabled={busy} onClick={()=>void load()}>Refresh</button>
  <button className="underline text-sm" disabled={busy} onClick={async()=>{if(!confirm('Remove feedback closed or withdrawn for at least 90 days?'))return;try{await request('/api/feedbackStaff','POST',{action:'purgeExpired'});void load()}catch(e){setProblem(accessError(e,true))}}}>Purge expired feedback</button>
  {problem&&<p role="alert" className="text-red-700">{problem}</p>}
  {!rows.length&&!problem&&(busy||!loaded?<p role="status">Checking feedback…</p>:Object.values(filters).some(Boolean)?<OperationalEmpty id="ops-search-empty">No matching feedback.</OperationalEmpty>:<OperationalEmpty id="ops-feedback">No feedback in this inbox yet.</OperationalEmpty>)}
  {rows.map(row=><article key={row.id} className="border rounded-xl p-4 space-y-3">
   <div className="flex flex-wrap gap-2 text-sm"><strong>{names[row.category]}</strong><span>{row.status} · {row.priority}</span><span>{new Date(row.createdAt).toLocaleString()}</span></div>
   <p className="whitespace-pre-wrap break-words">{row.message}</p><p className="text-xs text-slate-500">{row.build||''} {row.platform||''} {row.screen||''} · Ref {row.id}</p>
   {row.screenshot&&['image/png','image/jpeg'].includes(row.screenshotType||'')&&<img className="max-h-64 max-w-full object-contain" alt="Member-selected reviewed screenshot" src={'data:'+row.screenshotType+';base64,'+row.screenshot}/>}
   <div className="flex flex-wrap gap-3"><label>Status <select value={edits[row.id]?.status??row.status} onChange={e=>patch(row.id,'status',e.target.value)}>{statusList.map(v=><option key={v}>{v}</option>)}</select></label><label>Priority <select value={edits[row.id]?.priority??row.priority} onChange={e=>patch(row.id,'priority',e.target.value)}>{priorities.map(v=><option key={v}>{v}</option>)}</select></label><button className="underline" onClick={()=>patch(row.id,'assign','me')}>Assign to me</button><button className="underline" onClick={()=>patch(row.id,'assign','none')}>Unassign</button><span>{edits[row.id]?.assign==='me'?'Assign on save':row.assigned?'Assigned':'Unassigned'}</span></div>
   <label className="block text-sm">Existing incident reference (optional)<input className="block border rounded p-2 w-full" value={edits[row.id]?.incidentId!==undefined?(edits[row.id]?.incidentId||''):(row.incidentId||'')} onChange={e=>patch(row.id,'incidentId',e.target.value||null)} placeholder="Incident UUID"/></label>
   {row.replyAllowed?<label className="block text-sm">Private reply<textarea className="block border rounded p-2 w-full" maxLength={1000} value={edits[row.id]?.reply??row.reply??''} onChange={e=>patch(row.id,'reply',e.target.value)} placeholder="Reply in Promises"/></label>:<p className="text-xs">Member did not opt in to a reply.</p>}
   <button className="bg-[#4148E8] text-white rounded-lg px-4 py-2 disabled:opacity-50" disabled={busy||!edits[row.id]||edits[row.id]?.reply===''} onClick={()=>void save(row.id)}>Save changes</button>
  </article>)}
  {next!==null&&<button disabled={busy} className="underline" onClick={()=>void load(undefined,next)}>Show earlier feedback</button>}
 </section>
}
