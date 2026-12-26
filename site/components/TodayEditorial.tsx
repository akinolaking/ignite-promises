'use client'
import {useCallback,useEffect,useRef,useState} from 'react'
import type {StaffContext} from './StaffAccess'
import {Pages,Find,Filter} from '../app/cockpit/ui'
import {OperationalArtwork,OperationalEmpty} from './OperationalArtwork'
import {accessError} from '../app/cockpit/model'
type Day={id?:string;reflection?:string;topic:string;title:string;reference:string;scripture:string;excerpt:string;prayer:string;sourceUrl?:string;sourceTitle?:string;sourceSpeaker?:string;sourceNote?:string}
type Profile={id:string;name:string;ministry:string;avatar?:string;active:boolean;claimed:boolean;editorial?:boolean}
type Series={id:string;contributorId:string;title:string;status:string;start?:string;isDefault:boolean;days:Day[]}
type Insight={cardId:string;seriesId:string;position:number;up:number|null;down:number|null}
type Editorial={insights?:Insight[];role:'admin'|'contributor'|'invitee';invited?:boolean;contributors:Profile[];series:Series[];audit?:{actor:string;event:string;subject:string;at:string}[]}
const empty=():Day=>({topic:'',title:'',reference:'',scripture:'',excerpt:'',reflection:'',prayer:''})
const words=(value:string)=>value.trim()?value.trim().split(/\s+/u).length:0
const button='rounded-lg bg-[#4148E8] px-4 py-2.5 text-sm font-medium text-white disabled:opacity-40'
const field='w-full rounded-md border border-slate-300 bg-white p-2 text-sm text-[#11162B]'
const card='rounded-2xl border border-slate-200 bg-white p-5 space-y-4'
export function TodayEditorial({request,signOut}:{request:StaffContext['request'];signOut:StaffContext['signOut']}){
 const [filter,setFilter]=useState(''),[search,setSearch]=useState('')
 const [data,setData]=useState<Editorial>(),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 const [name,setName]=useState(''),[email,setEmail]=useState(''),[ministry,setMinistry]=useState(''),[avatar,setAvatar]=useState('')
 const [title,setTitle]=useState(''),[contributor,setContributor]=useState(''),[days,setDays]=useState<Day[]>(()=>Array.from({length:7},empty))
 const [importText,setImportText]=useState(''),[schedule,setSchedule]=useState<Record<string,string>>({}),[reviewed,setReviewed]=useState<Record<string,boolean>>({}),[rights,setRights]=useState<Record<string,boolean>>({}),[defaultWeek,setDefaultWeek]=useState<Record<string,boolean>>({})
 const [revisions,setRevisions]=useState<Record<string,string>>({}),[revisionConfirm,setRevisionConfirm]=useState<Record<string,boolean>>({})
 const running=useRef<AbortController|null>(null)
 const load=useCallback(async (payload?:Record<string,unknown>)=>{
  if(running.current)return false
  const controller=new AbortController();running.current=controller;setBusy(true);setError('')
  try{
   const next=await request<Editorial>('/api/todayEditorial',payload?'POST':'GET',payload,controller.signal)
   if(!['admin','contributor','invitee'].includes(next.role)||!Array.isArray(next.contributors)||!Array.isArray(next.series))throw Error()
   if(!controller.signal.aborted)setData(next);return true
  }catch(e){if(!controller.signal.aborted)setError(accessError(e,!!payload));return false}
  finally{if(running.current===controller){running.current=null;setBusy(false)}}
 },[request])
 useEffect(()=>{void load();return()=>{running.current?.abort();running.current=null}},[load])
 function change(i:number,key:keyof Day,value:string){setDays(old=>old.map((d,j)=>i===j?{...d,[key]:value}:d))}
 function importDraft(){try{const raw=JSON.parse(importText);if(!Array.isArray(raw.days)||raw.days.length!==7||typeof raw.title!=='string')throw Error();setTitle(raw.title);setDays(raw.days.map(({id:_,...day}:Day)=>day));setError('')}catch{setError('Import one series with a title and exactly seven days.')}}
 const seriesList=(data?.series||[]).filter(s=>(!filter||s.status===filter)&&[s.title,s.start,data?.contributors.find(p=>p.id===s.contributorId)?.name].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
 const startFor=(s:Series)=>schedule[s.id]??s.start??''
 const admin=data?.role==='admin'
 const activeId=contributor||data?.contributors[0]?.id||''
 return <div className="space-y-5 text-[#11162B]">
   <div className={card}><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-serif text-2xl">Today</h2><button className={button} disabled={busy} onClick={()=>void load()}>Refresh</button></div><p className="text-sm text-slate-600">Create seven-day devotional series. Each day releases at midnight London time. Each week starts Friday. Only editorially approved content can be scheduled.</p>{error&&<div role="alert" className="text-sm text-red-700">{error} <button className="underline" onClick={()=>void signOut()}>Sign out for secure reauthentication</button></div>}</div>
   {!data&&!error&&<p role="status">Checking editorial access…</p>}
   {data?.role==='invitee'&&<div className={card}>{data.invited?<><OperationalArtwork id="ops-editorial" className="size-20 rounded-xl object-cover"/><p>Your verified email matches an invitation. Accept to access your contributor profile.</p><button disabled={busy} className={button} onClick={()=>void load({action:'claim'})}>Accept contributor invitation</button></>:<p>No contributor invitation is assigned to this verified account.</p>}</div>}
   {admin&&<form className={card} onSubmit={async e=>{e.preventDefault();if(await load({action:'invite',name,email,ministry,avatar:avatar||undefined})){setName('');setEmail('');setMinistry('');setAvatar('')}}}>
    <h2 className="font-serif text-xl">Invite a contributor</h2><p className="text-sm text-slate-600">The contributor must sign in with the invited email and accept the invitation before activation. No password is created or sent.</p>
    <div className="grid gap-3 md:grid-cols-2"><label>Full name<input required maxLength={100} className={field} value={name} onChange={e=>setName(e.target.value)}/></label><label>Verified email address<input required type="email" className={field} value={email} onChange={e=>setEmail(e.target.value)}/></label><label>Ministry<input required className={field} value={ministry} onChange={e=>setMinistry(e.target.value)}/></label><label>Approved portrait URL (optional)<input type="url" className={field} value={avatar} onChange={e=>setAvatar(e.target.value)}/></label></div>
    <button disabled={busy} className={button}>Create invitation</button>
    <div className="divide-y">{data?.contributors.map(p=><div key={p.id} className="flex flex-wrap items-center gap-3 py-3"><div className="flex-1"><b>{p.name}</b><p className="text-sm text-slate-600">{p.ministry} · {p.editorial?(p.active?'Editorial profile':'Inactive'):p.active?(p.claimed?'Active':'Published · Login unclaimed'):p.claimed?'Revoked':'Awaiting claim'}</p></div>{p.active&&<button type="button" className="text-sm text-red-700 underline" disabled={busy} onClick={()=>{if(confirm('Revoke this contributor and hide their published series?'))void load({action:'revoke',id:p.id})}}>Revoke</button>}</div>)}</div>
   </form>}
   {data&&data.role!=='invitee'&&<form className={card} onSubmit={async e=>{e.preventDefault();if(days.some(d=>!d.reflection?.trim()||words(d.reflection)>250)){setError('Write each reflection using up to 250 words.');return}if(await load({action:'submit',contributorId:activeId,title,days})){setTitle('');setDays(Array.from({length:7},empty));setImportText('')}}}>
     <h2 className="font-serif text-xl">Submit a seven-day series</h2>
     <label>Contributor<select className={field} required value={activeId} onChange={e=>setContributor(e.target.value)}>{data.contributors.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
     <label>Series title<input required className={field} maxLength={100} value={title} onChange={e=>setTitle(e.target.value)}/></label>
     <details><summary className="cursor-pointer text-sm text-[#343DD2]">Import an editorial draft (JSON)</summary><textarea className={field} rows={5} value={importText} onChange={e=>setImportText(e.target.value)} aria-label="Series JSON"/><button type="button" className={button} onClick={importDraft}>Load into editor</button></details>
     {days.map((day,i)=><fieldset key={i} className="rounded-xl border border-slate-200 p-4 space-y-2"><legend className="font-semibold">{['Friday','Saturday','Sunday','Monday','Tuesday','Wednesday','Thursday'][i]}</legend>
       {([['topic','Topic',44],['title','Title',72],['reference','Scripture reference and translation',90],['scripture','Full scripture',1800],['excerpt','Short preview',250],['reflection','Full reflection',4500],['prayer','Closing prayer',500],['sourceUrl','YouTube source (optional)',250],['sourceTitle','Source title (optional)',180],['sourceSpeaker','Verified source speaker / church (optional)',120],['sourceNote','Source / timestamp note (optional)',200]] as const).map(([key,label,max])=><label key={key} className="block text-sm">{label}{key==='excerpt'&&<span className="float-right">{Array.from(day.excerpt||'').length}/250</span>}{key==='reflection'&&<span className={'float-right '+(words(day.reflection||'')>250?'text-red-700':'')}>{words(day.reflection||'')}/250 words</span>}{['scripture','excerpt','reflection','prayer'].includes(key)?<textarea required rows={key==='reflection'?7:3} maxLength={max} className={field} value={day[key]||''} onChange={e=>change(i,key,e.target.value)}/>:<input required={!key.startsWith('source')} maxLength={max} className={field} value={day[key]||''} onChange={e=>change(i,key,e.target.value)}/>}</label>)}
     </fieldset>)}
     <button className={button} disabled={busy||!activeId}>Submit for editorial review</button>
   </form>}
   {data&&data.role!=='invitee'&&<section className={card}><h2 className="font-serif text-xl">Series and publication calendar</h2><div className="ops-tools"><Find label="Search series, contributor or date" value={search} change={setSearch}/><Filter name="All publication states" choices={{draft:'Draft',published:'Published or scheduled',retired:'Retired'}} value={filter} change={setFilter}/></div><p role="status">{seriesList.length} of {data.series.length} series</p>{!busy&&!error&&!seriesList.length&&<OperationalEmpty id={filter||search.trim()?'ops-search-empty':'ops-calendar'}>{filter||search.trim()?'No matching series.':'No devotional series scheduled or drafted yet.'}</OperationalEmpty>}<Pages key={JSON.stringify([search,filter])}>{seriesList.map(series=><article key={series.id} className="space-y-3 border-t border-slate-200 pt-3"><div className="flex justify-between"><div><b>{series.title}</b><p className="text-sm text-slate-600">{data.contributors.find(p=>p.id===series.contributorId)?.name}</p></div><span className="text-sm">{series.status} {series.start}</span></div><details><summary>Review all seven days</summary>{series.days.map((d,i)=>{
    const insight=data.insights?.find(v=>v.seriesId===series.id&&v.position===i),draft=d.id?(revisions[d.id]??d.reflection??d.excerpt):''
    return <div key={d.id||i} className="border-b p-3 text-sm space-y-2"><b>{i+1}. {d.title}</b><p>{d.reference}: {d.scripture}</p><p className="whitespace-pre-line">{d.reflection||d.excerpt}</p><p>{d.prayer}</p>{d.sourceUrl&&<a className="underline" href={d.sourceUrl} target="_blank" rel="noreferrer">Source: {d.sourceTitle||'YouTube'} · {d.sourceSpeaker} · {d.sourceNote}</a>}
    {insight&&<div className="rounded-lg bg-slate-50 p-3"><b>Reader feedback</b><p>{insight.up!==null&&insight.down!==null?`${insight.up} helpful · ${insight.down} not helpful · ${Math.round(100*insight.up/(insight.up+insight.down))}% helpful`:'Fewer than 5 responses'}</p></div>}
    {admin&&data.insights&&d.id&&series.status!=='retired'&&<details><summary className="cursor-pointer text-[#343DD2]">Revise reflection</summary>
      <label className="block">Full reflection <span className="float-right">{words(draft)}/250 words</span><textarea className={field} rows={7} maxLength={4500} value={draft} onChange={e=>{const id=d.id!;setRevisions(v=>({...v,[id]:e.target.value}));setRevisionConfirm(v=>({...v,[id]:false}))}}/></label>
      <label className="block"><input type="checkbox" checked={!!revisionConfirm[d.id]} onChange={e=>setRevisionConfirm(v=>({...v,[d.id!]:e.target.checked}))}/> Content, Scripture and publishing rights reviewed</label>
      <button type="button" className={button} disabled={busy||!revisionConfirm[d.id]||!draft.trim()||words(draft)>250} onClick={async()=>{const id=d.id!;if(await load({action:'revise',id,expectedReflection:d.reflection??'',reflection:draft,reviewed:true,rights:true})){setRevisions(v=>{const next={...v};delete next[id];return next});setRevisionConfirm(v=>({...v,[id]:false}))}}}>Save revision</button>
    </details>}
    </div>
   })}</details>
   {admin&&series.status==='draft'&&<div className="space-y-2"><label>{!data.contributors.some(p=>p.id===series.contributorId&&p.active)&&<p>Scheduling opens when the contributor activates their profile.</p>}Friday release date<input className={field} type="date" value={startFor(series)} onChange={e=>setSchedule(v=>({...v,[series.id]:e.target.value}))}/></label>
   <label className="block"><input type="checkbox" checked={!!defaultWeek[series.id]} onChange={e=>setDefaultWeek(v=>({...v,[series.id]:e.target.checked}))}/> Shared default for this week</label>
   <label className="block"><input type="checkbox" checked={!!reviewed[series.id]} onChange={e=>setReviewed(v=>({...v,[series.id]:e.target.checked}))}/> Scripture, content and attribution reviewed</label>
   <label className="block"><input type="checkbox" checked={!!rights[series.id]} onChange={e=>setRights(v=>({...v,[series.id]:e.target.checked}))}/> Author, portrait and source-use rights confirmed</label>
   <button className={button} disabled={busy||!startFor(series)||!data.contributors.some(p=>p.id===series.contributorId&&p.active)||!reviewed[series.id]||!rights[series.id]} onClick={()=>void load({action:'publish',id:series.id,start:startFor(series),isDefault:!!defaultWeek[series.id],reviewed:true,rights:true})}>Schedule series</button></div>}
   {admin&&series.status==='published'&&<button className="text-red-700 underline" disabled={busy} onClick={()=>{if(confirm('Retire this series? Existing journal snapshots stay saved.'))void load({action:'retire',id:series.id})}}>Retire series</button>}</article>)}</Pages></section>}
   {admin&&<section className={card}><h2 className="font-serif text-xl">Today audit log</h2>{!busy&&!error&&Array.isArray(data?.audit)&&!data.audit.length&&<OperationalEmpty id="ops-editorial">No editorial audit entries.</OperationalEmpty>}<Pages>{data?.audit?.map((item,i)=><div key={i} className="text-sm border-t py-2">{item.event} · {item.actor} · {item.subject} · {new Date(item.at).toLocaleString('en-GB')}</div>)}</Pages></section>}
 </div>
}
