'use client'
import {useEffect,useRef,useState,type MouseEvent} from 'react'
import {StaffAccess,type StaffContext} from '../../components/StaffAccess'
import {webArtworkEnabled} from '../../components/OperationalArtwork'
import {mountMinistry} from '../../../web/operations-ministry.mjs'

function Workspace({request,userId,email,signOut}:StaffContext){
 const target=useRef<HTMLDivElement>(null)
 const mounted=useRef<ReturnType<typeof mountMinistry>|null>(null)
 const [leaving,setLeaving]=useState(false),[error,setError]=useState('')
 useEffect(()=>{
  if(!target.current||leaving)return
  const owner=new AbortController()
  // The session was verified by StaffAccess; the API checks each role-scoped request.
  const inbox=mountMinistry({root:target.current,account:{userId},autoLoad:true,assignedOnly:true,artwork:webArtworkEnabled,
    api:(path,method,body)=>request(path,method,body,owner.signal)})
  mounted.current=inbox
  return()=>{owner.abort();inbox?.dispose();if(mounted.current===inbox)mounted.current=null}
 },[request,userId,leaving])
 async function leave(){
  if(mounted.current?.hasDraft()&&!window.confirm('Discard unsent replies and sign out?'))return
  mounted.current?.dispose()
  setLeaving(true);setError('')
  try{await signOut()}catch{setError('Could not complete sign-out. Please try again.')}
 }
 function leaveForConsole(e:MouseEvent<HTMLAnchorElement>){
  if(mounted.current?.hasDraft()&&!window.confirm('Discard unsent replies and open Live Console?'))e.preventDefault()
  else mounted.current?.dispose()
 }
 return <main className="ministry-shell">
  <header className="ministry-header">
   <div>
    <a href="/console" onClick={leaveForConsole}>Live Console</a>
    <h1>Minister inbox</h1>
    <p>Only your assigned requests appear here. Keep replies in Promises.</p>
   </div>
   <div className="ministry-account"><p>{email}</p><button type="button" disabled={leaving&&!error} onClick={()=>void leave()}>{leaving&&!error?'Signing out…':'Sign out'}</button></div>
  </header>
  {error&&<p role="alert">{error}</p>}
  {!leaving&&<div id="ministry" ref={target} aria-label="Assigned ministry requests"><p role="status">Checking access…</p></div>}
 </main>
}
export default function Ministry(){return <StaffAccess area="ministry">{ctx=><Workspace {...ctx}/>}</StaffAccess>}
