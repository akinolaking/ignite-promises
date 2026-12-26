'use client'
import {useCallback,useEffect,useState} from 'react'
import type {StaffContext} from '../../components/StaffAccess'
import {countryName} from '../../../modules/journey/index.mjs'
import {accessError} from './model'
import {OperationalEmpty} from '../../components/OperationalArtwork'
type Member={id:string;name:string;nameSource?:'profile';country?:string|null;email:string|null;verified:boolean;banned:boolean;locked:boolean;selfPaused:boolean;protected:boolean}
type Page={total:number;offset:number;users:Member[]}
export function Members({request}:{request:StaffContext['request']}){
 const [data,setData]=useState<Page>(),[q,setQ]=useState(''),[query,setQuery]=useState(''),[offset,setOffset]=useState(0),[error,setError]=useState(''),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0)
 const load=useCallback(async(signal:AbortSignal)=>{
  setBusy(true);setError('')
  try{const result=await request<Page>('/api/staffMembers?offset='+offset+'&search='+encodeURIComponent(query),'GET',undefined,signal);if(!signal.aborted)setData(result)}
  catch(e){if(!signal.aborted){setData(undefined);setError(accessError(e))}}
  finally{if(!signal.aborted)setBusy(false)}
 },[request,offset,query])
 useEffect(()=>{const controller=new AbortController();void load(controller.signal);return()=>controller.abort()},[load,refresh])
 async function change(row:Member){
  const action=row.banned?'restore':'suspend'
  if(!confirm(action==='suspend'?'Suspend this account and end its active sharing? Its personal journal will not be exposed or deleted.':'Restore this account’s sign-in access? Its prior sharing stays ended.'))return
  setBusy(true);setError('')
  try{await request('/api/staffMembers','POST',{action,id:row.id,confirmation:action.toUpperCase()});setRefresh(x=>x+1)}
  catch(e){setError(accessError(e,true)+' Refresh before attempting again.');setBusy(false)}
 }
 return <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
  <h2 className="font-serif text-2xl">Member management</h2><p className="text-sm text-slate-600">Clerk identity directory and account controls. Private journals are not exposed. Staff privileges are managed separately under Staff access.</p>
  <form className="flex gap-2" onSubmit={e=>{e.preventDefault();setOffset(0);setQuery(q.trim())}}><input className="rounded-md border border-slate-300 px-3 py-2 min-w-0 flex-1" aria-label="Search member name or email" value={q} onChange={e=>setQ(e.target.value)} maxLength={100}/><button className="rounded-lg bg-[#4148E8] text-white px-4" disabled={busy}>Search</button><button type="button" className="underline" disabled={busy||(!query&&!q)} onClick={()=>{setQ('');setQuery('');setOffset(0)}}>Reset</button></form>
  {error&&<p role="alert" className="text-red-700">{error}</p>}
  {busy&&<p role="status">Checking member directory…</p>}
  {data&&!busy&&!error&&!data.users.length&&(query?<OperationalEmpty id="ops-search-empty">No matching members.</OperationalEmpty>:data.total===0?<OperationalEmpty id="ops-members">No members in the directory yet.</OperationalEmpty>:<p role="status">No members on this page. Change page or refresh.</p>)}
  <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th className="p-2">Member</th>{data?.users.some(row=>row.country!==undefined)&&<th>Country</th>}<th>Status</th><th>Access</th></tr></thead><tbody>{data?.users.map(row=><tr key={row.id} className="border-t"><td className="p-2"><b>{row.name}</b>{row.nameSource==='profile'&&<p className="text-xs text-slate-600">Profile name · Clerk sync pending</p>}<p className="text-xs text-slate-600">{row.email||'No email'} · {row.verified?'Verified':'Unverified'}</p></td>{data?.users.some(row=>row.country!==undefined)&&<td>{countryName(row.country)||'Not specified'}</td>}<td>{row.banned?'Suspended':row.locked?'Locked':row.selfPaused?'Self-paused':'Active'}</td><td>{row.protected?<span>Protected admin</span>:<button className="text-[#343DD2] underline" disabled={busy} onClick={()=>void change(row)}>{row.banned?'Restore':'Suspend'}</button>}</td></tr>)}</tbody></table></div>
  {data&&<div className="flex justify-between items-center text-sm"><button disabled={busy||offset===0} onClick={()=>setOffset(Math.max(0,offset-25))} className="underline disabled:opacity-40">Previous</button><span>{data.total===1?'1 member':data.total+' members'}</span><button disabled={busy||offset+25>=data.total} onClick={()=>setOffset(offset+25)} className="underline disabled:opacity-40">Next</button></div>}
 </section>
}
