import {useEffect,useRef,useState,type ReactNode,type ComponentProps} from 'react';
import {browserRelayTarget,relayMount} from '../../../modules/live/index.mjs';
import {Mic,MicOff,Play,Pause,SkipBack,SkipForward,Square,Copy as CopyIcon,Check,ArrowDown,ArrowUp,X,Upload,Radio,AudioLines} from 'lucide-react';
import {Broadcaster,type Selection,type Source,type State} from './broadcast';
import {OperationalArtwork,webArtworkEnabled} from '../../components/OperationalArtwork';
import {message,type Command,type Room,type Role} from './session';
import s from './console.module.css';

export function Button({tone='plain',className='',...props}:ComponentProps<'button'>&{tone?:'plain'|'primary'|'danger'|'ghost'|'light'}){
  return <button type="button" className={[s.btn,s[tone],className].join(' ')} {...props}/>;
}
export function Copy({text,children='Copy'}:{text:string;children?:ReactNode}){
  const [done,setDone]=useState('');
  return <Button onClick={async()=>{
    try{await navigator.clipboard.writeText(text);setDone('Copied')}
    catch{setDone('Select and copy manually')}
    window.setTimeout(()=>setDone(''),2400);
  }}>{done==='Copied'?<Check/>:<CopyIcon/>}{done||children}</Button>;
}

function FileSet({set,change,preview,stopPreview,warn}:{set:Selection[];change:(rows:Selection[])=>void;preview:(file:File)=>void;stopPreview:()=>void;warn:(text:string)=>void}){
  const update=(next:Selection[])=>{stopPreview();change(next);warn('')};
  const move=(index:number,step:number)=>{
    const next=[...set];
    if(step===0)next.splice(index,1);
    else [next[index],next[index+step]]=[next[index+step],next[index]];
    update(next);
  };
  const save=()=>{
    const data=set.map(({file:f})=>({name:f.name,size:f.size,time:f.lastModified}));
    const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
    const anchor=document.createElement('a');anchor.href=url;anchor.download='Promises-set.json';anchor.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),5000);
  };
  async function restore(file:File){
    try{
      if(file.size>32000)throw Error();
      const rows=JSON.parse(await file.text());
      if(!Array.isArray(rows)||!rows.length||rows.length>20)throw Error();
      const ordered=rows.map(row=>{
        const item=set.find(({file:f})=>f.name===row.name&&f.size===row.size&&f.lastModified===row.time);
        if(!item)throw Error();
        return {...item,allowed:false,until:''};
      });
      update(ordered);
    }catch{warn('Add all the original recordings before opening their saved list.')}
  }
  return <div className="space-y-3">
    {webArtworkEnabled&&!set.length&&<div className={s.emptyArt}><OperationalArtwork id="room-worship" className="size-16 rounded-xl shrink-0 object-cover"/><p className={s.caption}>Add your own permitted recordings to prepare a worship set.</p></div>}
    <label className={s.drop}><Upload size={19}/> Add audio files
      <input className="sr-only" type="file" accept="audio/*" multiple onChange={e=>{
        const files=Array.from(e.target.files||[]);e.target.value='';
        if(set.length+files.length>20||files.some(f=>!f.type.startsWith('audio/')||f.size===0||f.size>200*1024*1024))
          return warn('Choose up to 20 audio files, each under 200 MB.');
        update([...set,...files.map(file=>({file,allowed:false,until:''}))]);
      }}/>
      <span>Up to 20 files · 200 MB each</span>
    </label>
    {set.map((row,i)=><div key={i} className="space-y-2 border-b border-slate-200 pb-3">
      <div className="flex items-center gap-1">
        <span className="min-w-0 flex-1 truncate text-sm" title={row.file.name}>{i+1}. {row.file.name}</span>
        <Button tone="ghost" aria-label={'Preview '+row.file.name} onClick={()=>preview(row.file)}><Play/></Button>
        <Button tone="ghost" aria-label="Move up" disabled={!i} onClick={()=>move(i,-1)}><ArrowUp/></Button>
        <Button tone="ghost" aria-label="Move down" disabled={i===set.length-1} onClick={()=>move(i,1)}><ArrowDown/></Button>
        <Button tone="ghost" aria-label={'Remove '+row.file.name} onClick={()=>move(i,0)}><X/></Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className={s.check}><input type="checkbox" checked={row.allowed} onChange={e=>change(set.map((x,j)=>i===j?{...x,allowed:e.target.checked}:x))}/>Permission to broadcast</label>
        <label className={s.caption}>Valid until (optional)
          <input className={s.field} type="datetime-local" value={row.until} onChange={e=>change(set.map((x,j)=>i===j?{...x,until:e.target.value}:x))}/>
        </label>
      </div>
    </div>)}
    {set.length>0&&<>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={save}>Save list</Button>
        <label className={s.file}>Open list<input className="sr-only" type="file" accept=".json,application/json" onChange={e=>{
          const file=e.target.files?.[0];e.target.value='';if(file)void restore(file);
        }}/></label>
      </div>
      <p className={s.caption}>Saved lists contain file names and order only. Add the same recordings before reopening one.</p>
    </>}
  </div>;
}

function Encoder({room,send,refresh}:{room:Room;send:Command;refresh:()=>void}){
  const [licensed,setLicensed]=useState(false);
  const [secret,setSecret]=useState<{url:string;password:string}>();
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    if(!secret)return;
    const timer=setTimeout(()=>{setSecret(undefined);setNotice('Password expired. Prepare a new one to reconnect.')},600000);
    return ()=>clearTimeout(timer);
  },[secret]);
  async function run(open:boolean){
    if(busy||(open&&!licensed))return;
    if((room.relayActive||secret)&&!window.confirm(open?'Replace this encoder password and disconnect the current device?':'Disconnect this encoder for everyone?'))return;
    setBusy(true);setNotice('');
    try{
      const result=await send<{url:string;password:string}>(open?'openRelay':'closeRelay',open?{licensed:true}:{});
      if(open){
        if(!relayMount(result.url,room.code,'publish',browserRelayTarget(location.hostname))||!result.password)throw Error();
        setSecret(result);
      }else{setSecret(undefined);setLicensed(false);setNotice('Encoder disconnected.')}
      refresh();
    }catch(error){setNotice(message(error))}
    finally{setBusy(false)}
  }
  return <div className="space-y-4">
    <p className={s.caption}>Connect an Icecast 2 encoder using HTTPS PUT and MP3. Keep the password private.</p>
    {room.relayAvailable&&<>
      <label className={s.check}><input type="checkbox" checked={licensed} onChange={e=>setLicensed(e.target.checked)}/>I have permission to broadcast this audio.</label>
      <Button tone="primary" disabled={busy||!licensed} onClick={()=>void run(true)}>{secret||room.relayActive?'Replace password':'Prepare encoder'}</Button>
    </>}
    {secret&&<div className="space-y-3">
      <p>Connect within 10 minutes using the username <strong>source</strong>.</p>
      <label>Stream URL<input className={s.field} readOnly value={secret.url}/></label>
      <div className="flex gap-2 flex-wrap"><Copy text={secret.url}>Copy URL</Copy><Copy text={secret.password}>Copy password</Copy></div>
      <label>Password<input className={s.field} readOnly type="password" autoComplete="off" value={secret.password} onFocus={e=>e.target.select()}/></label>
    </div>}
    {(room.relayActive||secret)&&<Button tone="danger" disabled={busy} onClick={()=>void run(false)}>Disconnect encoder</Button>}
    <p role="status">{notice}</p>
  </div>;
}

export function Studio({room,role,send,refresh,shutdown}:{room:Room;role:Role;send:Command;refresh:()=>void;shutdown:number}){
  const [tab,setTab]=useState<'voice'|'set'|'encoder'>(room.relayActive?'encoder':'voice');
  const [state,setState]=useState<State>({});
  const [set,change]=useState<Selection[]>([]);
  const [local,setLocal]=useState(false);
  const [monitor,setMonitor]=useState(false);
  const [warning,warn]=useState('');
  const [previewing,setPreviewing]=useState('');
  const voice=useRef<HTMLMeterElement>(null),music=useRef<HTMLMeterElement>(null);
  const sender=useRef<Broadcaster|null>(null);
  const audition=useRef<HTMLAudioElement|null>(null);
  function stopPreview(){
    const player=audition.current;audition.current=null;
    if(player){player.pause();URL.revokeObjectURL(player.src);player.removeAttribute('src')}
    setPreviewing('');
  }
  function preview(file:File){
    stopPreview();
    const player=audition.current=new Audio(URL.createObjectURL(file));
    setPreviewing(file.name);
    player.onended=()=>{if(player===audition.current)stopPreview()};
    player.play().catch(()=>{if(player===audition.current){stopPreview();warn('This file couldn’t play. Try another recording.')}});
  }
  useEffect(()=>{
    const stop=()=>{sender.current?.stop();stopPreview()};
    window.addEventListener('pagehide',stop);
    return ()=>{window.removeEventListener('pagehide',stop);stop()};
  },[shutdown]);
  const busy=!!state.source;
  const noAir=room.scheduled||room.relayActive||role.onAir;
  const start=(source:Source)=>{
    if(busy)return;
    stopPreview();warn('');
    const device=new Broadcaster(send,setState,(v,m)=>{
      if(voice.current)voice.current.value=v;
      if(music.current)music.current.value=m;
    });
    sender.current=device;
    void device.start(source,set,source==='set'&&local,monitor);
  };
  const onAir=state.ready&&!state.local&&state.source!=='test';
  return <section className={s.card}>
    <div className={s.mixer}>
      <div className="flex justify-between gap-4 items-center">
        <span className="flex items-center gap-2"><Radio size={18}/> Audio</span>
        <span className={s.status}>
          <i className={onAir&&(!state.muted&&state.hasMic||state.playing)?s.green:''}/>
          {busy?(!state.ready?'Preparing…':state.source==='test'?'Private check':state.local?'Local output':state.playing||(!state.muted&&state.hasMic)?'On air':'Ready · muted'):room.relayActive?'Encoder connected':role.onAir?'Broadcast active':'Off air'}
        </span>
      </div>
      <div className="my-5 grid grid-cols-[auto_1fr] items-center gap-x-5 gap-y-2 text-sm">
        <label htmlFor="speech">Voice</label><meter id="speech" min="0" max="1" ref={voice}/>
        <label htmlFor="music">Music</label><meter id="music" min="0" max="1" ref={music}/>
      </div>
      {onAir&&<p>{state.connected||0} of {state.limit} audio connections{state.wifi?' · Use the same Wi-Fi':''}</p>}
      {busy&&<div className="mt-4 space-y-3">
        {state.source==='set'&&<p className="break-all">{set[state.index??0]?.file.name}</p>}
        <div className="flex gap-2 flex-wrap">
          {state.source==='set'&&state.ready&&<>
            <Button tone="light" disabled={!state.index} onClick={()=>sender.current?.select((state.index??0)-1)} aria-label="Previous recording"><SkipBack/></Button>
            <Button tone="light" onClick={()=>void sender.current?.toggle()}>{state.playing?<Pause/>:<Play/>}{state.playing?'Pause':'Play'}</Button>
            <Button tone="light" disabled={(state.index??0)>=set.length-1} onClick={()=>sender.current?.select((state.index??0)+1)} aria-label="Next recording"><SkipForward/></Button>
          </>}
          {onAir&&<Button tone="light" onClick={()=>void sender.current?.toggleMic()}>{state.muted?<MicOff/>:<Mic/>}{!state.hasMic?'Add muted mic':state.muted?'Unmute':'Mute'}</Button>}
          <Button tone="light" onClick={()=>sender.current?.stop()}><Square/>Stop</Button>
        </div>
      </div>}
    </div>
    <div className="mt-5 space-y-4">
      {!busy&&<>
        <div className={s.switch}>
          {(['voice','set','encoder'] as const).filter(k=>k!=='encoder'||room.relayAvailable||room.relayActive).map(k=>
            <button type="button" aria-pressed={tab===k} key={k} onClick={()=>{stopPreview();setTab(k);warn('')}}>{k==='voice'?'Microphone':k==='set'?'Worship set':'Encoder'}</button>)}
        </div>
        {tab==='voice'&&<>
          <p className={s.caption}>Check your microphone privately for 10 seconds. Start muted, then unmute when you’re ready to speak.</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={()=>start('test')}><AudioLines/>Check microphone</Button>
            <Button tone="primary" disabled={noAir} onClick={()=>start('voice')}><MicOff/>Start muted</Button>
          </div>
        </>}
        {tab==='set'&&<>
          <FileSet set={set} change={change} preview={preview} stopPreview={stopPreview} warn={warn}/>
          {previewing&&<Button onClick={stopPreview}><Square/>Stop private preview</Button>}
          <label className={s.check}><input type="checkbox" checked={local} onChange={e=>setLocal(e.target.checked)}/>Play on this device only</label>
          {!local&&<>
            <label className={s.check}><input type="checkbox" checked={monitor} onChange={e=>setMonitor(e.target.checked)}/>Monitor on this device or paired headphones</label>
            <label className={s.check}><input type="checkbox" checked={!!set.length&&set.every(r=>r.allowed)} onChange={e=>change(set.map(r=>({...r,allowed:e.target.checked})))}/>I have permission to broadcast every recording in this set.</label>
          </>}
          <Button tone="primary" disabled={!set.length||(!local&&(noAir||set.some(r=>!r.allowed)))} onClick={()=>start('set')}>Prepare set</Button>
        </>}
        {tab==='encoder'&&<Encoder room={room} send={send} refresh={refresh}/>}
        {noAir&&tab!=='encoder'&&<p className={s.caption}>{room.scheduled?'Broadcasting opens at the scheduled start time.':'Stop the current broadcast to switch sources.'}</p>}
      </>}
      <p role="status">{warning||state.status}</p>
    </div>
  </section>;
}
