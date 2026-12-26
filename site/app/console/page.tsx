'use client';

import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {CalendarClock,ChevronRight,Lock,LogOut,Radio,RefreshCw,Users} from 'lucide-react';
import {StaffAccess,type StaffContext} from '../../components/StaffAccess';
import {OperationalArtwork,webArtworkEnabled} from '../../components/OperationalArtwork';
import {Button} from './Controls';
import {Passage,RoomView} from './Room';
import {formatTime,message,newKey,newPass,validCode,type Room,type Recent,type RequestLive} from './session';
import s from './console.module.css';

type Active={initial:Room;initialPass?:string;seat?:string};
type Admission={initial:Room;seat:string};
type LobbyProps={request:RequestLive;open:(room:Active)=>void};

function CoHost({request,open}:LobbyProps){
  const [code,setCode]=useState(''),[pass,setPass]=useState(''),[token,setToken]=useState('');
  const [session,setSession]=useState<Admission>(),[error,warn]=useState(''),[busy,setBusy]=useState(false);
  const accepted=useRef(false),seat=useRef('');
  const admitted=session?.initial.admitted;
  const join=useCallback(async(signal?:AbortSignal)=>{
    const result=await request<Room>('/api/live','POST',{action:'join',code,token:seat.current,...(pass?{pass}:{})},signal);
    if(result.ended||result.code!==code)throw Object.assign(Error(),{status:410});
    if(result.needsPass){warn('Enter the private access pass from your host.');return}
    setSession({initial:result,seat:seat.current});warn('');
  },[request,code,pass]);
  useEffect(()=>{
    if(!session)return;
    const controller=new AbortController();
    const timer=setInterval(()=>void join(controller.signal).catch(err=>{
      if(controller.signal.aborted)return;
      warn(message(err));
      if([403,404,410].includes(err.status))setSession(undefined);
    }),8000);
    return ()=>{clearInterval(timer);controller.abort()};
  },[!!session,join]);
  useEffect(()=>()=>{
    if(accepted.current||!seat.current)return;
    void request('/api/live','POST',{action:'depart',code,token:seat.current}).catch(()=>{});
    seat.current='';
  },[request,code]);
  async function submit(e:FormEvent){
    e.preventDefault();
    if(busy)return;
    setBusy(true);warn('');
    try{
      if(!session){
        seat.current||=newKey();
        await join();
      }else if(admitted){
        await request('/api/live','POST',{action:'acceptRole',code,token:token.trim(),seat:session.seat});
        accepted.current=true;
        open(session);
      }
    }catch{warn(session?'Check the invitation with your host. Stay in this tab while they send a new code.':'Check your gathering code and access pass.')}
    finally{setBusy(false)}
  }
  return <form onSubmit={submit} className="space-y-4">
    <h2>Join as co-host</h2>
    {!session&&<OperationalArtwork id="room-lobby" className="size-20 rounded-xl object-cover"/>}
    {session&&!admitted&&<OperationalArtwork id="room-lobby" className="size-20 rounded-xl object-cover"/>}
    {!session?<><p className={s.caption}>Join here first, then give your guest number to the host.</p>
      <label>Gathering code<input className={s.field} required value={code} pattern="[A-Z0-9]{6}" autoComplete="off" maxLength={6} onChange={e=>setCode(e.target.value.trim().toUpperCase())}/></label>
      <label>Private access pass (if required)<input className={s.field} type="password" autoComplete="off" maxLength={12} value={pass} onChange={e=>setPass(e.target.value.trim().toLowerCase())}/></label></>:
      <>
        <p className={s.caption}>{session.initial.visitor?'Your guest number is '+session.initial.visitor.slice(0,6)+'. ':''}
          {admitted?'Ask the host for a co-host invitation. Keep this tab open.':session.initial.locked?'Admissions are paused.':'Waiting for the host to admit you…'}</p>
        {admitted&&<label>Single-use invitation code<input className={s.field} type="password" required autoComplete="off" value={token} onChange={e=>setToken(e.target.value.trim())}/></label>}
      </>}
    {error&&<p className={s.warning} role="alert">{error}</p>}
    <Button type="submit" tone="primary" disabled={busy||!!session&&!admitted}>{busy?'Checking…':session?'Accept invitation':'Join gathering'}</Button>
  </form>;
}

function Lobby({request,open}:LobbyProps){
  const [rows,setRows]=useState<Recent[]>(),[error,warn]=useState(''),[listError,setListError]=useState('');
  const [busy,setBusy]=useState(false),[tab,chooseTab]=useState<'new'|'join'>('new');
  const [title,setTitle]=useState(''),[label,setLabel]=useState(''),[restricted,setRestricted]=useState(false);
  const [later,schedule]=useState(false),[start,setStart]=useState(''),[moodId,setMood]=useState('');
  const pending=useRef<{fingerprint:string;requestId:string;pass?:string}|null>(null);
  const load=useCallback(async(signal?:AbortSignal)=>{
    setListError('');
    try{
      const list=await request<{rooms:Recent[]}>('/api/live','POST',{action:'rooms'},signal);
      if(!signal?.aborted)setRows(list.rooms);
    }catch(err){if(!signal?.aborted)setListError(message(err))}
  },[request]);
  useEffect(()=>{
    const controller=new AbortController();void load(controller.signal);
    return ()=>controller.abort();
  },[load]);
  async function enter(data:Record<string,unknown>,initialPass?:string){
    if(busy)return;
    warn('');setBusy(true);
    try{
      const initial=await request<Room>('/api/live','POST',data);
      if(initial.ended||!validCode(initial.code)){warn('This gathering has ended.');void load();return}
      open({initial,initialPass});
    }catch(err){warn(message(err))}
    finally{setBusy(false)}
  }
  function create(e:FormEvent){
    e.preventDefault();
    if(!title.trim())return warn('Give this gathering a title.');
    const time=Date.parse(start);
    if(later&&(!Number.isFinite(time)||time<Date.now()-60000||time>Date.now()+90*86400000))return warn('Choose a start time within the next 90 days.');
    const fields={title:title.trim(),hostLabel:label.trim()||null,startsAt:later?new Date(time).toISOString():null,moodId:moodId||null};
    const fingerprint=JSON.stringify({...fields,restricted});
    if(pending.current?.fingerprint!==fingerprint)pending.current={fingerprint,requestId:newKey(),pass:restricted?newPass():undefined};
    const {requestId,pass}=pending.current;
    void enter({action:'create',...fields,requestId,...(pass?{pass}:{})},pass);
  }
  return <>
    <header className={s.head}>
      <div className="space-y-2"><h1>Your gatherings</h1><p className={s.caption}>Host a live session or prepare one for later.</p></div>
      <Button disabled={busy} onClick={()=>void load()}><RefreshCw/>Refresh</Button>
    </header>
    {error&&<p className={s.warning} role="alert">{error}</p>}
    <div className={s.columns}>
      <div className="space-y-5 min-w-0">
        <section className={s.mixer}>
          <div className="flex items-center gap-3"><Radio size={22}/>Live Console</div>
          <h2>Bring everyone together</h2>
          <p>Share your voice, a passage or a worship set. Your microphone stays off until you choose to use it.</p>
          <OperationalArtwork id="gathering-sunset" className={s.heroArt} priority/>
        </section>
        <section className={s.card}>
          <h2><CalendarClock/>Current and recent</h2>
          {listError?<p className={s.warning} role="alert">{listError}</p>:
            !rows?<p role="status" className={s.empty}>Loading gatherings…</p>:rows.length===0?
            (webArtworkEnabled?<div className={s.emptyArt}><OperationalArtwork id="room-lobby" className="size-20 rounded-xl shrink-0 object-cover"/><p className={s.caption}>Your gatherings will appear here once you create one.</p></div>:<p className={s.empty}>Your gatherings will appear here once you create one.</p>):
            <div className={s.list}>{rows.map(row=>
              <button key={row.code} type="button" disabled={busy||!!row.endedAt} onClick={()=>void enter({action:'resume',code:row.code})} className={s.recent}>
                {row.endedAt&&<OperationalArtwork id="room-ended" className="size-12 rounded-lg shrink-0 object-cover"/>}
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="block break-words">{row.title}</span>
                  <span className={s.caption}>{row.endedAt?'Ended · '+(row.released||0)+' visits · '+(row.played||0)+' playback starts':
                    (row.startsAt?'Start '+formatTime(row.startsAt):'Ends '+formatTime(row.expiresAt))+' · '+row.code}</span>
                </span>
                {row.restricted&&<Lock size={15}/>}
                {!row.endedAt&&<ChevronRight size={18}/>}
              </button>)}</div>}
        </section>
      </div>
      <section className={s.card}>
        <div className={s.switch}>
          <button type="button" aria-pressed={tab==='new'} disabled={busy} onClick={()=>chooseTab('new')}>Host</button>
          <button type="button" aria-pressed={tab==='join'} disabled={busy} onClick={()=>chooseTab('join')}>Co-host</button>
        </div>
        <div className="mt-6">
          {tab==='join'?<CoHost request={request} open={open}/>:<form onSubmit={create}>
            <fieldset disabled={busy} className="space-y-4">
              <h2>New gathering</h2>
              <label>Title<input required maxLength={80} className={s.field} placeholder="Name your gathering" value={title} onChange={e=>setTitle(e.target.value)}/></label>
              <label>Host name (optional)<input maxLength={48} className={s.field} placeholder="Shown to guests" value={label} onChange={e=>setLabel(e.target.value)}/></label>
              <Passage value={moodId} choose={setMood}/>
              <label className={s.check}><input type="checkbox" checked={later} onChange={e=>schedule(e.target.checked)}/>Schedule for later</label>
              {later&&<label>Start time · {Intl.DateTimeFormat().resolvedOptions().timeZone}
                <input type="datetime-local" className={s.field} required value={start} onChange={e=>setStart(e.target.value)}/></label>}
              <label className={s.check}><input type="checkbox" checked={restricted} onChange={e=>setRestricted(e.target.checked)}/>Require a private pass and my approval</label>
              <Button type="submit" tone="primary" className="w-full"><Users/>{busy?'Opening…':later?'Schedule gathering':'Create gathering'}</Button>
            </fieldset>
          </form>}
        </div>
      </section>
    </div>
  </>;
}

function Console({request,email,signOut}:StaffContext){
  const [active,open]=useState<Active>();
  const [notice,say]=useState('');
  const leave=useCallback((note?:string)=>{
    if(active?.seat)void request('/api/live','POST',{action:'depart',token:active.seat,code:active.initial.code}).catch(()=>{});
    open(undefined);
    say(note||'');
  },[active,request]);
  return <main className={s.root}>
    <nav className={s.nav}><div className={s.between}>
      <div className="flex gap-3 items-center shrink-0">
        <img src="/brand.svg" alt="" width={34} height={34} className="rounded-xl"/>
        <span className="font-serif text-[21px]">Promises</span>
        <span className={s.tag}>Console</span>
      </div>
      <div className="flex items-center gap-3 min-w-0">
        {!active&&<a href="/ministry" className="rounded-lg px-3 py-2 text-sm font-medium text-[#343DD2] underline">Minister inbox</a>}
        <span className="hidden truncate sm:block text-sm text-slate-500">{email}</span>
        <Button tone="ghost" onClick={async()=>{
          if(active&&!confirm('Sign out and stop broadcasting from this browser?'))return;
          leave();try{await signOut()}catch{say('Sign-out didn’t finish. Please try again.')}
        }}><LogOut/>Sign out</Button>
      </div>
    </div></nav>
    <div className={s.wrap}>
      {notice&&<p role="status" className={s.info}>{notice}</p>}
      {active?<RoomView {...active} request={request} leave={leave}/>:<Lobby request={request} open={room=>{say('');open(room)}}/>}
    </div>
  </main>;
}

export default function Page(){
  return <StaffAccess area="console">{ctx=><Console {...ctx}/>}</StaffAccess>;
}
