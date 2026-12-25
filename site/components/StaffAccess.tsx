'use client'
import {useEffect,useState,useMemo,useRef} from 'react'
import {ShieldCheck,Radio} from 'lucide-react'
type Verification={status:string;supportedFirstFactors?:{strategy:string;emailAddressId?:string}[]}
type Session={id:string;getToken:(options?:{skipCache?:boolean})=>Promise<string|null>;
 startVerification:(params:{level:'first_factor'})=>Promise<Verification>;
 prepareFirstFactorVerification:(params:{strategy:'email_code';emailAddressId:string})=>Promise<Verification>;
 attemptFirstFactorVerification:(params:{strategy:'email_code';code:string})=>Promise<Verification>}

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
 email:string;signOut:()=>Promise<void>;sendStaffCode:()=>Promise<void>;verifyStaffCode:(code:string)=>Promise<void>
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
   async sendStaffCode(){
    valid();const address=client.user?.primaryEmailAddress;
    if(!address?.id||address.verification?.status!=='verified')throw Error('Verified primary email required.');
    const result=await client.session!.startVerification({level:'first_factor'});valid();
    if(!result.supportedFirstFactors?.some(f=>f.strategy==='email_code'&&f.emailAddressId===address.id))throw Error('Email verification unavailable.');
    await client.session!.prepareFirstFactorVerification({strategy:'email_code',emailAddressId:address.id});valid();
   },
   async verifyStaffCode(code){
    valid();const result=await client.session!.attemptFirstFactorVerification({strategy:'email_code',code});valid();
    if(result.status!=='complete')throw Error('Verification not complete.');
   },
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
      const message=reason==='mfa_required'?'Sign out and use two-step verification to continue.':reply.status===403?'This account doesn’t have access.':reply.status===401?'Sign in again.':reply.status===429?'Please wait a moment and try again.':'Couldn’t complete the request. Please try again.'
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
type StepUp={state:'verified'|'unavailable'|'unassigned'|'send'|'sent';factorAge?:number;method?:'clerk_first_factor'|'clerk_mfa'}
function StaffVerification({ctx,children}:{ctx:StaffContext;children:React.ReactNode}){
 const [status,setStatus]=useState<StepUp>(),[error,setError]=useState(''),[code,setCode]=useState(''),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0),[step,setStep]=useState(false)
 useEffect(()=>{const controller=new AbortController();ctx.request<StepUp>('/api/staffMfa','GET',undefined,controller.signal).then(data=>{if(!controller.signal.aborted)setStatus(data)}).catch(()=>{if(!controller.signal.aborted)setError('Could not verify staff security. Refresh or sign out.');});return()=>controller.abort()},[ctx,refresh])
 async function command(action:'send'|'verify'){
  if(busy)return;setBusy(true);setError('')
  try{
   if(action==='send'){await ctx.sendStaffCode();setStatus({state:'sent',method:'clerk_first_factor'});setCode('')}
   else {await ctx.verifyStaffCode(code);const data=await ctx.request<StepUp>('/api/staffMfa','GET');if(data.state!=='verified'||(data.factorAge??999)>5)throw Error();setStatus(data);setCode('');setStep(false)}
  }
  catch(e){const reason=(e as {status?:number}).status;setError(reason===429?'Wait before requesting another code.':reason===403?'Code incorrect, expired, or staff verification is not assigned.':'Could not complete verification. Please try again.')}
  finally{setBusy(false)}
 }
 if(status?.state==='verified'&&!step)return <>{status.method==='clerk_first_factor'&&<div className="flex justify-end bg-[#f0f2ff] px-5 py-2 text-sm text-[#343DD2]"><button onClick={()=>{setStep(true);setStatus({state:'send',method:'clerk_first_factor'})}}>Verify privileged actions again</button></div>}{children}</>
 return <main className="mx-auto max-w-md px-5 py-12 space-y-4 text-[#11162B]">
  <h1 className="font-serif text-2xl">Verify staff access</h1>
  <p className="text-sm leading-6 text-slate-600">Signed in as {ctx.email}. Verify access using the code sent to your assigned email. Clerk sends and verifies your email code. Privileged changes require authentication within five minutes. Email-only verification is not independent MFA.</p>
  {status?.state==='unavailable'&&<p role="alert">The administrator has not enabled the staff email verification policy. Clerk MFA remains supported.</p>}
  {status?.state==='unassigned'&&<p role="alert">No staff verification assignment is linked to this account. Contact your administrator.</p>}
  {error&&<p role="alert" className="text-red-700">{error}</p>}
  {status?.state==='sent'&&<form className="space-y-3" onSubmit={e=>{e.preventDefault();void command('verify')}}><label className="block">Email verification code<input autoComplete="one-time-code" inputMode="numeric" value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,'').slice(0,6))} className="w-full rounded-lg border border-slate-300 p-3 mt-2" maxLength={6}/></label><button disabled={busy||code.length!==6} className="rounded-lg bg-[#4148E8] text-white p-3 disabled:opacity-50">Verify access</button></form>}
  {(status?.state==='send'||status?.state==='sent')&&<button disabled={busy} onClick={()=>void command('send')} className="rounded-lg bg-[#4148E8] text-white p-3 disabled:opacity-50">{status.state==='sent'?'Send another code':'Send verification code'}</button>}
  <div className="flex gap-4 text-[#343DD2]"><button onClick={()=>setRefresh(x=>x+1)}>Refresh</button><button onClick={()=>void ctx.signOut()}>Sign out</button></div>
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
