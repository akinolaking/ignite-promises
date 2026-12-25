'use client'
import {useEffect,useState,useMemo,useRef} from 'react'
import {ShieldCheck,Radio} from 'lucide-react'
type Session={id:string;getToken:(options?:{skipCache?:boolean})=>Promise<string|null>}
type Identity={session?:Session|null;user?:{id:string;primaryEmailAddress?:{id:string;emailAddress:string;verification?:{status:string}}|null}|null}
type Clerk=Identity&{
 load:(options:unknown)=>Promise<void>
 addListener:(cb:(identity:Identity)=>void)=>()=>void
 mountSignIn:(node:HTMLDivElement,options:unknown)=>void
 unmountSignIn:(node:HTMLDivElement)=>void
 signOut:(options:{sessionId:string})=>Promise<void>
}
type PublicWindow=Window&{Clerk?:Clerk;__internal_ClerkUICtor?:unknown}
export type StaffContext={
 email:string;signOut:()=>Promise<void>
 request:<T>(path:string,method?:'GET'|'POST'|'DELETE'|'PATCH',body?:unknown,signal?:AbortSignal)=>Promise<T>
}
function endpoint(path:string){
 if(!/^\/api\/(config|me|live|operations|reviews|cockpit|ministry|media|todayEditorial|staffMfa|staffMembers)(\?[^#\s]*)?$/.test(path))throw Error('Unavailable request')
 const base=location.hostname.endsWith('.mypromises.xyz')||location.hostname==='mypromises.xyz'?'https://api.mypromises.xyz':''
 return base+'/v1/'+path.slice(5)
}
function script(src:string,key?:string){
 return new Promise<void>((resolve,reject)=>{
  const el=document.createElement('script')
  const timeout=setTimeout(()=>{el.remove();reject(Error('Sign-in timed out'))},18000)
  el.async=true;el.crossOrigin='anonymous';el.referrerPolicy='no-referrer'
  if(key)el.dataset.clerkPublishableKey=key
  el.onload=()=>{clearTimeout(timeout);resolve()}
  el.onerror=()=>{clearTimeout(timeout);reject(Error('Sign-in unavailable'))}
  el.src=src;document.head.appendChild(el)
 })
}
let loading: Promise<Clerk>|undefined
async function connect(){
 const response=await fetch(endpoint('/api/config'),{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)})
 if(!response.ok)throw Error()
 const {clerkPublishableKey:key}=await response.json()
 if(!/^pk_(test|live)_[A-Za-z0-9+/]+=*$/.test(key))throw Error()
 const domain=atob(key.split('_')[2])
 if(!/^(?:[a-z0-9-]+\.)+[a-z]{2,}\$$/i.test(domain))throw Error()
 if(location.hostname.endsWith('.mypromises.xyz')&&domain!=='clerk.mypromises.xyz$')throw Error()
 const base='https://'+domain.slice(0,-1)+'/npm/@clerk/'
 const w=window as PublicWindow
 if(!w.__internal_ClerkUICtor)await script(base+'ui@1/dist/ui.browser.js')
 if(!w.Clerk)await script(base+'clerk-js@6/dist/clerk.browser.js',key)
 if(!w.Clerk)throw Error()
 await w.Clerk.load({ui:{ClerkUI:w.__internal_ClerkUICtor},telemetry:false})
 return w.Clerk
}
function workspace(client:Clerk,sessionId:string,email:string,userId:string,owner:AbortController):StaffContext{
 const current=()=>!owner.signal.aborted&&client.session?.id===sessionId&&client.user?.id===userId
 function valid(){if(!current())throw Object.assign(Error('Sign in again to continue.'),{status:401})}
 return {email,
   async signOut(){
    valid()
    await client.signOut({sessionId})
   },
   async request<T>(path:string,method='GET',body?:unknown,signal?:AbortSignal){
    const url=endpoint(path)
    valid()
    const token=await client.session?.getToken({skipCache:true})
    valid()
    if(!token)throw Object.assign(Error('Sign in again.'),{status:401})
    const controller=AbortSignal.any([owner.signal,AbortSignal.timeout(25000),...(signal?[signal]:[])])
    const reply=await fetch(url,{method,redirect:'error',credentials:location.hostname.endsWith('.vercel.app')?'same-origin':'omit',
      cache:'no-store',signal:controller,headers:{Accept:'application/json',Authorization:'Bearer '+token,'X-Promises-Staff-Mfa':'1',...(body===undefined?{}:{'Content-Type':'application/json'})},body:JSON.stringify(body)})
    const data=await reply.json().catch(()=>null)
    valid()
    if(!reply.ok||!data){
      const reason=data?.code||data?.error?.code
      const message=reason==='mfa_required'?'Sign out and sign in with your assigned email code or two-step verification.':reply.status===403?'This account doesn’t have access.':reply.status===401?'Sign in again.':reply.status===429?'Please wait a moment and try again.':'Couldn’t complete the request. Please try again.'
      throw Object.assign(Error(message),{status:reply.status,code:reason})
    }
    return data as T
   }}
}
function Login({client,allowSignUp=false}:{client:Clerk;allowSignUp?:boolean}){
 const ref=useRef<HTMLDivElement>(null)
 useEffect(()=>{
  const el=ref.current!
  client.mountSignIn(el,{routing:'hash',forceRedirectUrl:location.origin+location.pathname,withSignUp:allowSignUp})
  return ()=>client.unmountSignIn(el)
 },[client,allowSignUp])
 return <div ref={ref} className="mx-auto mt-6 flex min-h-24 justify-center" />
}
type StepUp={state:'verified'|'unavailable'|'unassigned'|'send';factorAge?:number;method?:'clerk_email_code'|'clerk_mfa'}
function StaffVerification({ctx,children}:{ctx:StaffContext;children:React.ReactNode}){
 const [status,setStatus]=useState<StepUp>(),[error,setError]=useState(false),[refresh,setRefresh]=useState(0)
 useEffect(()=>{
  const controller=new AbortController()
  setError(false)
  ctx.request<StepUp>('/api/staffMfa','GET',undefined,controller.signal)
   .then(data=>{if(!controller.signal.aborted)setStatus(data)})
   .catch(()=>{if(!controller.signal.aborted)setError(true)})
  return()=>controller.abort()
 },[ctx,refresh])
 if(status?.state==='verified')return <>{status.method==='clerk_email_code'&&<div className="flex justify-end bg-[#f0f2ff] px-5 py-2 text-sm text-[#343DD2]"><button onClick={()=>void ctx.signOut()}>Sign out to request a fresh email code</button></div>}{children}</>
 return <main className="mx-auto max-w-md px-5 py-12 space-y-4 text-[#11162B]">
  <h1 className="font-serif text-2xl">Verify staff access</h1>
  <p className="text-sm leading-6 text-slate-600">Signed in as {ctx.email}</p>
  {status?.state==='send'&&<p>Sign out, then sign in with the code sent to your assigned email. If you see a password prompt, choose another method and select the email code. Use a private window if you have multiple accounts. Privileged changes require a sign-in within five minutes.</p>}
  {status?.state==='unavailable'&&<p role="alert">This account requires recent two-step verification.</p>}
  {status?.state==='unassigned'&&<p role="alert">No matching staff assignment was found. Check your email address with an administrator.</p>}
  {error&&<p role="alert">Could not check staff access. Refresh or sign out.</p>}
  {!status&&!error?<p role="status">Checking access…</p>:<div className="flex gap-4 text-[#343DD2]"><button onClick={()=>setRefresh(x=>x+1)}>Refresh</button><button onClick={()=>void ctx.signOut()}>Sign out</button></div>}
 </main>
}
type State={client:Clerk;identity:Identity;owner:AbortController}
export function StaffAccess({area,children}:{area:'console'|'cockpit'|'contributor';children:(ctx:StaffContext)=>React.ReactNode}){
 const [state,setState]=useState<State|null>(null),[failure,setFailure]=useState(false),[retry,setRetry]=useState(0)
 useEffect(()=>{
  let active=true,unsubscribe:(()=>void)|undefined,owner:AbortController|undefined,last:string|undefined
  setFailure(false)
  loading??=connect().catch(e=>{loading=undefined;throw e})
  loading.then(client=>{
   if(!active)return
   const handle=({user,session}:Identity)=>{
    const signature=(user?.id||'')+'-'+(session?.id||'')
    if(!active||last===signature)return
    last=signature;owner?.abort();owner=new AbortController()
    setState({client,identity:{session,user},owner})
   }
   handle(client)
   unsubscribe=client.addListener(handle)
  }).catch(()=>{if(active)setFailure(true)})
  return ()=>{active=false;unsubscribe?.();owner?.abort()}
 },[retry])
 const session=state?.identity.session,user=state?.identity.user
 const ctx=useMemo(()=>state&&session&&user?workspace(state.client,session.id,user.primaryEmailAddress?.emailAddress||'',user.id,state.owner):null,[session,user,state])
 if(ctx)return <div key={session?.id}>{area==='console'?children(ctx):<StaffVerification ctx={ctx}>{children(ctx)}</StaffVerification>}</div>
 const control=area!=='console',Icon=control?ShieldCheck:Radio
 return <main className="flex min-h-screen flex-col items-center bg-[#f7f8fd] px-3 py-12 text-center text-[#11162B]">
  <a href="https://mypromises.xyz/" className="inline-flex items-center gap-3 font-serif text-2xl"><img alt="" src="/icon.png" className="size-9 rounded-xl"/>Promises</a>
  <div className="mx-auto mt-12 flex items-center gap-2 text-[#4148E8]"><Icon size={19}/><h1 className="text-xl">{area==='contributor'?'Contributor workspace':control?'Cockpit':'Live Console'}</h1></div>
  <p className="mt-3 max-w-sm text-sm leading-6 text-slate-600">{control?'Sign in with your assigned account. Staff access requires a verified email token or a recent Clerk second factor.':'Sign in to host and manage your live gatherings.'}</p>
  {failure?<div role="alert" className="my-8 text-sm"><p>Sign-in couldn’t load. Check your connection.</p><button onClick={()=>setRetry(x=>x+1)} className="mt-4 rounded-full bg-indigo-600 px-6 py-3 text-white">Try again</button></div>:state?<Login client={state.client} allowSignUp={area==='contributor'}/>:<p className="mt-10 text-sm" role="status">Connecting…</p>}
 </main>
}
