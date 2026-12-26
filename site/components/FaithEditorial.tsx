'use client'
import {useCallback,useEffect,useRef,useState} from 'react'
import type {StaffContext} from './StaffAccess'
import {OperationalArtwork,OperationalEmpty} from './OperationalArtwork'
type Resource={kind:string;title:string;summary:string;body:string;topic:string;references:string[];sourceUrl:string;sourceTitle:string;sourceAuthor:string;cover:string;rightsConfirmed:boolean}
type Item={id:string;title:string;body:string;metadata:Omit<Resource,'title'|'body'>;status:string;editorial:boolean;mine:boolean;author?:string;featured?:string|null;featureUntil?:string|null}
type Contributor={id:string;name:string;approved:boolean}
type Data={role:'admin'|'contributor';items:Item[];contributors:Contributor[]}
const blank=():Resource=>({kind:'article',title:'',summary:'',body:'',topic:'',references:[],sourceUrl:'',sourceTitle:'',sourceAuthor:'',cover:'',rightsConfirmed:false})
const labels:Record<string,string>={article:'Teaching',study:'Faith study',series:'Series',book:'Book recommendation',message:'Message recommendation'}
const features:Record<string,string>={'book-month':'Book of the month','message-week':'Message of the week','message-month':'Message of the month'}
const field='w-full border border-slate-300 rounded-lg p-2.5 bg-white text-[#11162B]'
const btn='rounded-lg bg-[#4148E8] text-white text-sm px-4 py-2.5 disabled:opacity-40'
const light='rounded-lg bg-slate-100 text-[#343DD2] text-sm px-4 py-2.5 disabled:opacity-40'
export function FaithEditorial({request}:{request:StaffContext['request']}){
 const [data,setData]=useState<Data>(),[busy,setBusy]=useState(false),[error,setError]=useState(''),[denied,setDenied]=useState(false)
 const [resource,setResource]=useState<Resource>(blank),[refs,setRefs]=useState(''),[editing,setEditing]=useState<string>(),[review,setReview]=useState<Record<string,boolean>>({}),[rights,setRights]=useState<Record<string,boolean>>({})
 const [filter,setFilter]=useState(''),[search,setSearch]=useState('')
 const runner=useRef<AbortController|null>(null),requestId=useRef<string|undefined>(undefined)
 const load=useCallback(async(body?:Record<string,unknown>)=>{
  if(runner.current)return false
  const controller=new AbortController();runner.current=controller;setBusy(true);setError('')
  try{
   const next=await request<Data>('/api/faithEditorial',body?'POST':'GET',body,controller.signal)
   if(!['admin','contributor'].includes(next.role)||!Array.isArray(next.items)||!Array.isArray(next.contributors))throw Error('Invalid resource list.')
   if(!controller.signal.aborted){setData(next);setDenied(false)}return true
  }catch(e){if(!controller.signal.aborted){
    const err=e as {status?:number;code?:string}
    if(!body&&!data&&(err.status===403&&err.code!=='mfa_required'||err.status===404))setDenied(true)
    else setError(err.code==='mfa_required'?'Sign in again using your assigned email code or two-step verification.':'Couldn’t complete this request. Please try again.')
   }return false
  }finally{if(runner.current===controller){runner.current=null;setBusy(false)}}
 },[request]) // The response belongs to the current StaffAccess account.
 useEffect(()=>{void load();return()=>{runner.current?.abort();runner.current=null}},[load])
 function change<K extends keyof Resource>(key:K,value:Resource[K]){setResource(r=>({...r,[key]:value}))}
 function clear(){requestId.current=undefined;setResource(blank());setRefs('');setEditing(undefined)}
 function edit(item:Item){setResource({...blank(),...item.metadata,title:item.title,body:item.body});setRefs(item.metadata.references?.join('\n')||'');setEditing(item.id)}
 async function submit(action:'draft'|'submit'){
  const clean={...resource,references:refs.split('\n').map(r=>r.trim()).filter(Boolean)}
  if(!editing&&!requestId.current)requestId.current=crypto.randomUUID();
  if(await load({action,...(editing?{id:editing}:{requestId:requestId.current}),resource:clean}))clear()
 }
 if(denied)return null
 const admin=data?.role==='admin'
 const items=(data?.items||[]).filter(x=>(!filter||x.status===filter)&&[x.title,x.metadata.topic,x.author].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
 return <section aria-label="Explore Faith editorial" className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5 text-[#11162B]">
  <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-serif text-2xl">Explore Faith</h2><button className={light} disabled={busy} onClick={()=>void load()}>Refresh</button></div>
  {error&&<p role="alert" className="text-red-700">{error}</p>}
  {!data&&!error&&<p role="status">Checking resource access…</p>}
  {admin&&<details><summary className="cursor-pointer font-semibold">Resource contributors</summary>
   <div className="divide-y">{data?.contributors.map(c=><div key={c.id} className="flex flex-wrap justify-between gap-3 py-3"><span>{c.name}</span><button className={light} disabled={busy} onClick={()=>{if(confirm((c.approved?'Remove':'Grant')+' Explore Faith authoring access for '+c.name+'?'))void load({action:c.approved?'revoke':'grant',id:c.id})}}>{c.approved?'Remove author access':'Allow authoring'}</button></div>)}</div>
  </details>}
  {data&&<form className="space-y-3" onSubmit={e=>{e.preventDefault();void submit('submit')}}>
   <h3 className="text-lg font-semibold">{editing?'Revise resource':'Create resource'}</h3>
   <div className="grid md:grid-cols-2 gap-3">
   <label>Content type<select value={resource.kind} onChange={e=>change('kind',e.target.value)} className={field}>{Object.entries(labels).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></label>
   <label>Topic<input required className={field} maxLength={60} value={resource.topic} onChange={e=>change('topic',e.target.value)}/></label>
   </div>
   <label className="block">Title<input required className={field} maxLength={100} value={resource.title} onChange={e=>change('title',e.target.value)}/></label>
   <label className="block">Summary<textarea required className={field} rows={2} maxLength={240} value={resource.summary} onChange={e=>change('summary',e.target.value)}/></label>
   <label className="block">{resource.kind==='book'||resource.kind==='message'?'Original recommendation or review':'Teaching or study'}<textarea required className={field} rows={8} maxLength={3000} value={resource.body} onChange={e=>change('body',e.target.value)}/></label>
   <label className="block">Scripture references (one per line)<textarea className={field} rows={3} value={refs} onChange={e=>setRefs(e.target.value)}/></label>
   <details open={resource.kind==='book'||resource.kind==='message'?true:undefined}><summary className="cursor-pointer">Source and cover</summary><div className="grid md:grid-cols-2 gap-3 py-3">
   <label>Original title<input className={field} maxLength={150} value={resource.sourceTitle} onChange={e=>change('sourceTitle',e.target.value)}/></label>
   <label>Original author or speaker<input className={field} maxLength={100} value={resource.sourceAuthor} onChange={e=>change('sourceAuthor',e.target.value)}/></label>
   <label>Official source link<input className={field} type="url" value={resource.sourceUrl} onChange={e=>change('sourceUrl',e.target.value)}/></label>
   <label>Approved cover URL<input className={field} type="url" value={resource.cover} onChange={e=>change('cover',e.target.value)}/></label></div></details>
   <label className="flex items-start gap-2"><input type="checkbox" checked={resource.rightsConfirmed} onChange={e=>change('rightsConfirmed',e.target.checked)}/> I wrote this content or have permission to share it and the cover. Recommendations link to the original rather than reproduce it.</label>
   <div className="flex flex-wrap gap-2"><button className={btn} disabled={busy||!resource.rightsConfirmed}>Submit for review</button><button type="button" className={light} disabled={busy||!resource.rightsConfirmed} onClick={()=>void submit('draft')}>Save draft</button>{editing&&<button type="button" className={light} onClick={clear}>Cancel editing</button>}</div>
  </form>}
  {!!data&&<div className="space-y-3"><h3 className="text-lg font-semibold">Resources</h3>
   <div className="grid md:grid-cols-2 gap-3"><input aria-label="Search resources" placeholder="Search resources" className={field} value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="Filter by status" className={field} value={filter} onChange={e=>setFilter(e.target.value)}><option value="">All statuses</option>{['draft','pending','published','rejected','retired'].map(x=><option key={x}>{x}</option>)}</select></div>
   {!items.length&&!busy&&!error&&<OperationalEmpty id={filter||search.trim()?'ops-search-empty':'ops-editorial'}>{filter||search.trim()?'No matching resources.':'No resources yet.'}</OperationalEmpty>}
   {items.map(item=><article key={item.id} className="border-t border-slate-200 pt-3 space-y-3">
    <div className="flex flex-wrap justify-between gap-2"><div><b>{item.title}</b><p className="text-sm text-slate-600">{item.author||'Promises Editorial'} · {labels[item.metadata.kind]} · {item.metadata.topic}</p></div><span className="text-sm capitalize">{item.status}{item.featured?' · '+features[item.featured]:''}</span></div>
    <details><summary>Preview resource</summary><div className="space-y-2 py-3"><p>{item.metadata.summary}</p><p className="whitespace-pre-wrap">{item.body}</p><p>{item.metadata.references?.join(' · ')}</p>{item.metadata.sourceUrl&&<a target="_blank" rel="noreferrer" href={item.metadata.sourceUrl} className="underline">{item.metadata.sourceTitle} · {item.metadata.sourceAuthor}</a>}{item.metadata.cover?<img src={item.metadata.cover} alt="Resource cover" className="w-full max-w-xs rounded-lg"/>:<OperationalArtwork id="faith-cover-default" className="size-24 rounded-lg object-cover"/>}</div></details>
    {['draft','rejected'].includes(item.status)&&item.mine&&<button className={light} onClick={()=>edit(item)} disabled={busy}>Edit</button>}
    {admin&&item.status==='pending'&&<div className="space-y-2"><label className="block"><input type="checkbox" checked={!!review[item.id]} onChange={e=>setReview(v=>({...v,[item.id]:e.target.checked}))}/> Reviewed theology, Scripture and accessibility</label><label className="block"><input type="checkbox" checked={!!rights[item.id]} onChange={e=>setRights(v=>({...v,[item.id]:e.target.checked}))}/> Verified author and usage rights</label><div className="flex flex-wrap gap-2"><button className={btn} disabled={busy||!review[item.id]||!rights[item.id]} onClick={()=>void load({action:'publish',id:item.id,reviewed:true,rights:true})}>Publish</button><button className={light} disabled={busy} onClick={()=>void load({action:'reject',id:item.id})}>Return for revision</button></div></div>}
    {admin&&item.status==='published'&&<div className="flex flex-wrap gap-2">
     {(item.metadata.kind==='book'?['book-month']:item.metadata.kind==='message'?['message-week','message-month']:[]).map(slot=><button className={light} key={slot} disabled={busy} onClick={()=>void load({action:'feature',id:item.id,slot})}>{features[slot]}</button>)}
     {item.featured&&<button className={light} disabled={busy} onClick={()=>void load({action:'feature',id:item.id,slot:null})}>Remove feature</button>}
     <button className={light} disabled={busy} onClick={()=>{if(confirm('Retire this resource?'))void load({action:'retire',id:item.id})}}>Retire</button>
    </div>}
   </article>)}
  </div>}
 </section>
}
