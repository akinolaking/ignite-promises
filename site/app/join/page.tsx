'use client'
import {useEffect,useState} from 'react'
import {OperationalArtwork,webArtworkEnabled} from '../../components/OperationalArtwork'
export default function Join(){
 const [code,setCode]=useState('')
 useEffect(()=>{
   const match=location.pathname.match(/^\/j\/([a-z0-9]{6})$/i)||location.hash.match(/^#live=([a-z0-9]{6})$/i)
   if(match)setCode(match[1].toUpperCase())
 },[])
 return <main className="flex min-h-screen flex-col items-center justify-center bg-[#11162B] p-6 text-center text-white">
  <img src="/icon.png" alt="" className="mb-3 size-12 rounded-2xl"/><a href="https://mypromises.xyz" className="font-serif text-xl">Promises</a>
  {webArtworkEnabled&&<OperationalArtwork id="gathering-sunset" className="mt-7 w-full max-w-sm rounded-2xl object-contain" priority/>}
  <h1 className={(webArtworkEnabled?'mt-7':'mt-14')+' font-serif text-3xl'}>Join a gathering</h1>
  <p className="mb-8 mt-4 max-w-xs leading-6 text-indigo-100">Enter the six-character code from your invitation and open Promises to join.</p>
  <label htmlFor="code" className="text-sm text-indigo-100">Gathering code</label>
  <input value={code} maxLength={6} autoComplete="off" id="code" onChange={e=>setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,''))} className="mb-5 mt-3 w-64 rounded-2xl border border-indigo-300/30 bg-white/5 px-3 py-4 text-center text-2xl tracking-[.32em]"/>
  {code.length===6?<a className="w-64 rounded-full bg-white py-4 text-indigo-800" href={'ignitepromises://live/'+code}>Open Promises</a>:<button disabled className="w-64 rounded-full bg-white/10 py-4 text-white/50">Open Promises</button>}
  <a href="https://mypromises.xyz/#app" className="mt-6 text-sm text-indigo-200 underline">Get the app</a>
 </main>
}
