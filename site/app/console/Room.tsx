import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {ArrowLeft,BookOpen,Lock,LockOpen,Maximize2,QrCode,RefreshCw,Users,X} from 'lucide-react';
import {toQR} from '../../../modules/live/index.mjs';
import {moods} from '../../../modules/recommendations/catalogue.mjs';
import {Button,Copy,Studio} from './Controls';
import {OperationalArtwork,webArtworkEnabled} from '../../components/OperationalArtwork';
import {formatTime,message,newKey,newPass,type Command,type Room,type Role,type RequestLive} from './session';
import s from './console.module.css';

export function Passage({value,choose,shared}:{value:string;choose:(id:string)=>void;shared?:Room['passage']}){
  const [draft,setDraft]=useState<Room['passage']>();
  const [edition,setEdition]=useState('BSB'),[query,setQuery]=useState('');
  const [results,setResults]=useState<NonNullable<Room['passage']>[]>([]),[searching,setSearching]=useState(false),[searchNotice,setSearchNotice]=useState('');
  const custom=shared?.id===value?shared:draft?.id===value?draft:undefined;
  const reading=custom??moods.find(r=>r.id===value);
  const customOptions=[shared,draft].filter((row,index,arr)=>row&&arr.findIndex(x=>x?.id===row.id)===index) as NonNullable<Room['passage']>[];
  const enabled=process.env.NEXT_PUBLIC_PROMISES_GATHERINGS_V2==='true';
  async function searchPassages(){
    if(searching||query.trim().length<2)return;
    setSearching(true);setSearchNotice('');
    try{
      const {gatheringPassageSearch}=await import('../../../modules/scripture/gathering.mjs');
      const rows=gatheringPassageSearch(query,edition);
      setResults(rows as NonNullable<Room['passage']>[]);if(!rows.length)setSearchNotice('No passages found.');
    }catch{setSearchNotice('Scripture search unavailable. Try again.');}
    finally{setSearching(false);}
  }
  return <>
    <label>{webArtworkEnabled?<span className="flex items-center gap-3"><OperationalArtwork id="room-scripture" className="size-12 shrink-0 rounded-lg object-cover"/>Scripture</span>:'Scripture'}
      <select className={s.field} value={value} onChange={e=>choose(e.target.value)}>
        <option value="">No passage</option>
        {customOptions.map(row=><option key={row.id} value={row.id}>{row.ref} · {row.version}</option>)}
        {moods.map(row=><option key={row.id} value={row.id}>{row.ref}</option>)}
      </select>
    </label>
    {enabled&&<details className={s.detail}>
      <summary>Find any passage</summary>
      <div className="space-y-3">
        <label>Shareable translation<select className={s.field} value={edition} onChange={e=>{setEdition(e.target.value);setResults([]);}}>
          <option value="BSB">BSB · Balanced</option><option value="WEB">WEB · Formal</option>
          <option value="LSV">LSV · Literal</option><option value="FBV">FBV · Meaning-focused</option>
        </select></label>
        <label>Verse reference or word<input className={s.field} value={query} maxLength={120} placeholder="John 3:16–18" onChange={e=>setQuery(e.target.value)}/></label>
        <Button disabled={searching||query.trim().length<2} onClick={()=>void searchPassages()}>{searching?'Searching…':'Search Scripture'}</Button>
        <p role="status" className={s.caption}>{searchNotice}</p>
        {results.map(row=><Button key={row.id} onClick={()=>{setDraft(row);choose(row.id);}}>{row.ref}</Button>)}
        <p className={s.caption}>Only independently redistributable Scripture editions are listed for gathering presentation.</p>
      </div>
    </details>}
    {reading&&<blockquote className={s.verse}>{reading.verse}<footer>{reading.ref} · {custom?.version||'WEB'}
      {custom&&<small className="block">{custom.attribution}</small>}</footer></blockquote>}
  </>;
}

function QR({url}:{url:string}){
  const path=useMemo(()=>{
    const cells=toQR(url,0),size=Math.sqrt(cells.length);
    let d='';
    for(let i=0;i<cells.length;i++)if(cells[i])d+='M'+(4+i%size)+' '+(4+Math.floor(i/size))+'h1v1h-1z';
    return {d,size:size+8};
  },[url]);
  return <svg role="img" aria-label="Scan to join the gathering" viewBox={'0 0 '+path.size+' '+path.size} shapeRendering="crispEdges">
    <rect width="100%" height="100%" fill="white"/><path d={path.d} fill="#11162B"/>
  </svg>;
}

type Act=(action:string,data?:Record<string,unknown>,confirm?:string)=>Promise<boolean>;

function People({room,role,host,act}:{room:Room;role:Role;host:boolean;act:Act}){
  const [guest,setGuest]=useState('');
  const [mayCue,cue]=useState(false);
  const [mayEnd,end]=useState(false);
  const [invitation,setInvitation]=useState('');
  useEffect(()=>{
    if(role.accepted)setInvitation('');
    if(!invitation)return;
    const timer=setTimeout(()=>setInvitation(''),600000);
    return ()=>clearTimeout(timer);
  },[invitation,role.accepted]);
  const guests=role.guests||[],pending=role.pending||[],listeners=role.listeners||[];
  const q=role.quality;
  return <div className="space-y-4">
    <div className="flex items-center justify-between gap-3">
      <h2>Guests</h2>
      {host&&<Button onClick={()=>void act(role.locked?'unlock':'lock')}>
        {role.locked?<LockOpen/>:<Lock/>}{role.locked?'Resume admissions':'Pause admissions'}
      </Button>}
    </div>
    <p className={s.caption}>{q?.present??guests.length} present{room.guestLimit?' of '+room.guestLimit:''} · {role.waiting??0} waiting{role.locked?' · Admissions paused':''}</p>
    {host&&pending.length>0&&<div className={s.list}>
      <p>{pending.length} requests for admission</p>
      {pending.map(id=><div key={id} className={s.between}>
        <span>Guest {id.slice(0,6)}</span>
        <div className="flex gap-1">
          <Button disabled={role.locked} tone="primary" onClick={()=>void act('approveGuest',{listener:id})}>Admit</Button>
          <Button onClick={()=>void act('removeGuest',{listener:id},'Decline this request?')}>Decline</Button>
        </div>
      </div>)}
    </div>}
    {guests.length===0?<div className={webArtworkEnabled?s.emptyArt:s.empty}>{Array.isArray(role.guests)&&pending.length===0&&<OperationalArtwork id="room-lobby" className="size-16 rounded-xl shrink-0 object-cover"/>}<p className={s.caption}>{Array.isArray(role.guests)?pending.length?'No admitted guests yet.':'Guests appear here when they join your gathering.':'Guest list unavailable. Refresh to check.'}</p></div>:
      <details className={s.detail}>
        <summary>People in the room <span>{guests.length}</span></summary>
        {guests.map(id=><div className={s.between} key={id}>
          Guest {id.slice(0,6)}
          <Button tone="ghost" onClick={()=>void act('removeGuest',{listener:id},'Remove this guest and their response?')}>Remove</Button>
        </div>)}
      </details>}
    {host&&<details className={s.detail}>
      <summary>Co-host access <span>{role.accepted?'Active':invitation?'Invited':'Off'}</span></summary>
      <div className="space-y-3">
        <p className={s.caption}>Ask your co-host to join from this Console and share their guest number with you.</p>
        <label>Guest number
          <select className={s.field} value={guests.includes(guest)?guest:''} onChange={e=>setGuest(e.target.value)}>
            <option value="">Choose a guest</option>
            {guests.map(id=><option key={id} value={id}>{id.slice(0,6)}</option>)}
          </select>
        </label>
        <p className={s.caption}>Co-hosts can remove guests and stop the broadcast.</p>
        <label className={s.check}><input type="checkbox" checked={mayCue} onChange={e=>cue(e.target.checked)}/>Share Scripture and messages</label>
        <label className={s.check}><input type="checkbox" checked={mayEnd} onChange={e=>end(e.target.checked)}/>End the gathering</label>
        <div className="flex gap-2 flex-wrap">
          <Button disabled={!guests.includes(guest)} onClick={async()=>{
            const token=newKey();
            if(await act('delegate',{token,mayCue,mayEnd,listener:guest},'Replace any previous co-host invitation or access?'))setInvitation(token);
          }}>Invite co-host</Button>
          <Button onClick={async()=>{if(await act('revokeRole',{},'Cancel all co-host access and invitations?'))setInvitation('')}}>Revoke access</Button>
        </div>
        {!!invitation&&<><p className={s.caption}>Send this code privately to your co-host. It expires in 10 minutes.</p><Copy text={invitation}>Copy single-use code</Copy></>}
      </div>
    </details>}
    <details className={s.detail}>
      <summary>Audio quality <span>{listeners.length} direct</span></summary>
      <div className="space-y-3">
        {q&&<p className={s.caption}>{q.started} playback starts · {q.withinFive} within 5 seconds · {q.waitingAudio} waiting for audio · {q.stalls} stalls ({(q.stalled/1000).toFixed(1)}s) · {q.loss} lost packets · {q.reconnects} reconnections</p>}
        {listeners.map(id=><div className={s.between} key={id}>Listener {id.slice(0,6)}<Button onClick={()=>void act('removeListener',{listener:id},'Disconnect this listener?')}>Disconnect</Button></div>)}
        {role.onAir&&<Button tone="danger" onClick={()=>void act('haltAudio',{},'Stop all audio in this gathering?')}>Stop audio for everyone</Button>}
      </div>
    </details>
    <details className={s.detail}>
      <summary>Prayer themes <span>{room.total} responses</span></summary>
      {Object.entries(room.counts||{}).map(([theme,count])=><p key={theme} className={s.between}><span className="capitalize">{theme}</span>{count}</p>)}
      <p className={s.caption}>Each theme appears after at least three guests choose it.</p>
    </details>
  </div>;
}

export function RoomView({initial,initialPass,request,seat,leave}:{initial:Room;initialPass?:string;request:RequestLive;seat?:string;leave:(notice?:string)=>void}){
  const [room,setRoom]=useState(initial),[role,setRole]=useState<Role>({});
  const [pass,setPass]=useState(initialPass);
  const [moodId,setMood]=useState(initial.moodId||''),[caption,setCaption]=useState(initial.caption||'');
  const [notice,say]=useState(''),[warning,warn]=useState('');
  const [busy,setBusy]=useState(false),[shutdown,stop]=useState(0);
  const [pending,setPending]=useState(true);
  const code=initial.code,host=!seat;
  const dialog=useRef<HTMLDialogElement>(null);
  const epoch=useRef(0),alive=useRef(true),writing=useRef(false),reading=useRef(false);
  const url=(typeof location!=='undefined'?location.origin:'')+'/j/'+code;
  const send:Command=useCallback(<T,>(action:string,data?:Record<string,unknown>,signal?:AbortSignal)=>
    request<T>('/api/live','POST',{...data,code,action,...(seat&&action!=='join'?{seat}:{})},signal),[request,code,seat]);
  const refresh=useCallback(async()=>{
    if(writing.current||reading.current)return;
    reading.current=true;
    const token=++epoch.current;
    const current=()=>alive.current&&epoch.current===token;
    try{
      const next=await send<Room>(host?'resume':'join',seat?{token:seat}:{});
      if(!current())return;
      if(next.ended)return leave('This gathering has ended.');
      if(next.code!==code||(!host&&!next.admitted))return leave('You no longer have access to this room.');
      const access=await send<Role>('roleInfo');
      if(!current())return;
      setRole(access);setRoom(next);warn('');setPending(false);
    }catch(error){
      if(!current())return;
      const status=(error as {status?:number}).status;
      if([401,403,404,410].includes(status??0))return leave(message(error));
      warn('Couldn’t refresh. Your guest list may be out of date.');
    }finally{if(current())reading.current=false}
  },[code,host,leave,seat,send]);
  useEffect(()=>{
    alive.current=true;void refresh();
    const timer=setInterval(()=>void refresh(),8000);
    return ()=>{alive.current=false;epoch.current++;reading.current=false;clearInterval(timer)};
  },[refresh]);
  useEffect(()=>{
    if(!pass||!room.passUntil)return;
    const ms=Date.parse(room.passUntil)-Date.now();
    if(ms>2147483647)return;
    const timer=setTimeout(()=>setPass(undefined),Math.max(ms,0));
    return ()=>clearTimeout(timer);
  },[pass,room.passUntil]);
  const act:Act=async(action,data={},prompt)=>{
    if(writing.current||(prompt&&!window.confirm(prompt)))return false;
    writing.current=true;reading.current=false;setBusy(true);say('');epoch.current++;
    try{
      const result=await send<{ended?:boolean;until?:string}>(action,data);
      if(!alive.current)return false;
      if(result.ended||action==='end'||action==='delegateEnd'){leave('Gathering ended.');return true}
      if(action==='rotatePass'){
        setPass(String(data.pass));setRoom(prev=>({...prev,passUntil:result.until}));say('New pass ready.');
      }
      if(action==='cue')say('Your update was shared with the gathering.');
      if(action==='haltAudio')stop(n=>n+1);
      writing.current=false;await refresh();return true;
    }catch(error){say(message(error));return false}
    finally{writing.current=false;setBusy(false)}
  };
  useEffect(()=>{
    setMood(room.moodId||'');
    setCaption(room.caption||'');
  },[room.moodId,room.caption]);
  const verse=room.passage??moods.find(r=>r.id===room.moodId);
  const exit=()=>{if(!host||window.confirm('Leave the Console? Audio from this browser will stop. The gathering stays open.'))leave()};
  return <>
    <div className={s.between}>
      <Button tone="ghost" onClick={exit}><ArrowLeft/>Gatherings</Button>
      <Button tone="ghost" disabled={busy} onClick={()=>void refresh()}><RefreshCw/>Refresh</Button>
    </div>
    <div className={s.head}>
      <div className={webArtworkEnabled?s.roomIdentity:'min-w-0 space-y-2'}>
        {webArtworkEnabled&&<OperationalArtwork id={room.scheduled?'room-lobby':'gathering-sunset'} className={s.roomCover} priority/>}
        <div className="min-w-0 space-y-2"><h1>{room.title}</h1>
        <p className={s.caption}>{host?'Host':'Co-host'} · {room.restricted?'Private':'Open'} · {room.scheduled&&room.startsAt?'Starts '+formatTime(room.startsAt):'Ends '+formatTime(room.expiresAt)}</p></div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={()=>dialog.current?.showModal()}><QrCode/>{code}</Button>
        <Copy text={url}>Copy link</Copy>
        {(host||role.mayEnd)&&<Button tone="danger" disabled={busy} onClick={()=>void act(host?'end':'delegateEnd',{},'End this gathering and stop audio for everyone?')}>End gathering</Button>}
      </div>
    </div>
    {warning&&<p role="alert" className={s.warning}>{warning}</p>}
    {notice&&<p role="status" className={s.info}>{notice}</p>}
    <div className={s.columns}>
      <div className="space-y-5 min-w-0">
        {host&&<Studio room={room} role={role} send={send} refresh={()=>void refresh()} shutdown={shutdown}/>}
        <section className={s.card}>
          <div className={s.between}>
            <h2><BookOpen/>Shared with guests</h2>
            <Button onClick={()=>dialog.current?.showModal()} aria-label="Show presentation" tone="ghost"><Maximize2/></Button>
          </div>
          {verse&&<blockquote className={s.verse}>{verse.verse}<footer>{verse.ref} · {room.passage?.version||'WEB'}{room.passage?.attribution&&<small className="block">{room.passage.attribution}</small>}</footer></blockquote>}
          {room.caption&&<p className="mt-3 break-words">{room.caption}</p>}
          {!verse&&!room.caption&&<p className={s.caption}>No passage or message is showing.</p>}
          {(host||role.mayCue)&&<details className={s.detail}>
            <summary>Change what guests see</summary>
            <fieldset className="space-y-3" disabled={busy}>
              <Passage value={moodId} choose={setMood} shared={room.passage}/>
              <label>Message<input className={s.field} value={caption} maxLength={240} onChange={e=>setCaption(e.target.value)}/></label>
              <div className="flex gap-2">
                <Button tone="primary" disabled={!moodId&&!caption.trim()} onClick={()=>void act('cue',{moodId:moodId||null,caption:caption.trim()||null})}>Share now</Button>
                <Button onClick={async()=>{if(await act('cue',{moodId:null,caption:null})){setMood('');setCaption('')}}}>Clear</Button>
              </div>
            </fieldset>
          </details>}
        </section>
      </div>
      <div className="space-y-5 min-w-0">
        <section className={s.card}>
          <div className={s.between}><h2><Users/>Invite people</h2><Button tone="ghost" onClick={()=>dialog.current?.showModal()}>Present QR</Button></div>
          <div className="flex items-center gap-4">
            <div className="max-w-[128px] flex-1"><QR url={url}/></div>
            <div className="flex-1 space-y-2"><p className={s.code}>{code}</p><p className={s.caption}>Scan or enter this code in Promises.</p></div>
          </div>
          {host&&room.restricted&&<details className={s.detail}>
            <summary>Private access pass</summary>
            <fieldset disabled={busy} className="space-y-3">
              <p className={s.caption}>Send the pass privately, separate from the invitation. Approve each guest below.</p>
              {pass&&room.passUntil&&Date.parse(room.passUntil)>Date.now()&&<><p className={s.caption}>Valid until {formatTime(room.passUntil)}</p><div className="flex gap-2 items-center"><input className={s.field} readOnly value={pass}/><Copy text={pass}/></div></>}
              <Button onClick={()=>void act('rotatePass',{pass:newPass()},'Cancel pending requests and issue a new pass?')}>Replace pass</Button>
            </fieldset>
          </details>}
        </section>
        <fieldset className={s.card} disabled={busy||pending}>
          {pending?<p>Loading guests…</p>:<People room={room} role={role} host={host} act={act}/>}
        </fieldset>
      </div>
    </div>
    <dialog ref={dialog} className={s.project}>
      <div className={s.between}><span>Promises</span><Button aria-label="Close presentation" tone="ghost" onClick={()=>dialog.current?.close()}><X/></Button></div>
      <div className="grid items-center gap-8 md:grid-cols-[1fr_38%] p-5">
        <div className="space-y-5">
          {webArtworkEnabled&&<OperationalArtwork id={room.scheduled?'room-lobby':'gathering-sunset'} className={s.presentationArt}/>}
          <h1>{room.title}</h1>
          {verse&&<blockquote className={s.verse}>{verse.verse}<footer>{verse.ref} · {room.passage?.version||'WEB'}{room.passage?.attribution&&<small className="block">{room.passage.attribution}</small>}</footer></blockquote>}
          {room.caption&&<p className="break-words">{room.caption}</p>}
          <p>Join in Promises</p>
          <div className={s.code}>{code}</div>
        </div>
        <div className="mx-auto max-w-[380px] w-full"><QR url={url}/></div>
      </div>
    </dialog>
  </>;
}
