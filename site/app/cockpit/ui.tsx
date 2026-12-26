import {pageRange} from './reports'
import {Children,useEffect,useRef,useState,type ReactNode} from 'react'
import {Button, type ButtonProps} from '@astryxdesign/core/Button'
import {Badge} from '@astryxdesign/core/Badge'
import {CheckCircle2, CircleAlert, Search} from 'lucide-react'
import {OperationalArtwork,webArtworkEnabled,type OperationalArt} from '../../components/OperationalArtwork'
import type {Command} from './model'
export {Badge}
export function Btn({children,onClick,disabled,variant='secondary',type='button',icon}:{
  children:string;onClick?:()=>void;disabled?:boolean;variant?:ButtonProps['variant'];type?:ButtonProps['type'];icon?:ReactNode
}) {
  return <Button label={children} type={type} variant={variant} isDisabled={disabled} size="lg"
    className="ops-button" icon={icon} onClick={onClick}/>
}
export function Panel({title,description,action,children}:{title:string;description?:string;action?:ReactNode;children:ReactNode}) {
  return <section className="ops-panel">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 flex-1"><h2>{title}</h2>{description&&<p>{description}</p>}</div>
      {action}
    </header>
    {children}
  </section>
}
export function Empty({children,art}:{children:ReactNode;art?:OperationalArt}) {
  return <div className="ops-empty" role="status">{webArtworkEnabled?art&&<OperationalArtwork id={art} className="size-16 sm:size-20 shrink-0 rounded-xl object-cover"/>:<CheckCircle2 size={17} aria-hidden/>}<span className="min-w-0 break-words">{children}</span></div>
}
export function Row({title,meta,actions,children}:{title:ReactNode;meta?:ReactNode;actions?:ReactNode;children?:ReactNode}) {
  return <div className="ops-row">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 grow basis-48"><div className="ops-label">{title}</div>{meta&&<div className="ops-meta">{meta}</div>}</div>
      {actions&&<div className="ops-actions">{actions}</div>}
    </div>
    {children}
  </div>
}
export function Find({label,value,change}:{label:string;value:string;change:(s:string)=>void}) {
  return <label className="ops-find"><Search size={17} aria-hidden/><input type="search" aria-label={label} placeholder={label}
    autoComplete="off" maxLength={105} value={value} onChange={e=>change(e.target.value)}/></label>
}
export function Choice({label,options,run,danger=false}:{label:string;options:Record<string,string>;run:(value:string)=>void;danger?:boolean}) {
  const [value,setValue]=useState('')
  return <div className="ops-actions">
    <select aria-label={label+' reason or outcome'} value={value} onChange={e=>setValue(e.target.value)}>
      <option value="">Choose an option</option>
      {Object.entries(options).map(([k,v])=><option key={k} value={k}>{v}</option>)}
    </select>
    <Btn disabled={!value} variant={danger?'destructive':'secondary'} onClick={()=>run(value)}>{label}</Btn>
  </div>
}
export function Confirm({command,cancel,submit,busy}:{command:Command;cancel:()=>void;submit:()=>void;busy:boolean}) {
  const dialog=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const el=dialog.current!
    el.showModal()
    return ()=>el.close()
  },[])
  return <dialog ref={dialog} className="ops-dialog" aria-labelledby="ops-confirm-title" aria-describedby="ops-confirm-message"
    onCancel={event=>{event.preventDefault();if(!busy)cancel()}}>
    <CircleAlert size={24} aria-hidden color={command.danger?'#b33142':'#4249ce'}/>
    <h2 id="ops-confirm-title">{command.title}?</h2>
    <p id="ops-confirm-message">{command.message}</p>
    <div className="ops-actions justify-end">
      <Btn disabled={busy} onClick={cancel}>Cancel</Btn>
      <Btn disabled={busy} variant={command.danger?'destructive':'primary'} onClick={submit}>{busy?'Saving…':command.title}</Btn>
    </div>
  </dialog>
}
export function Pages({children,headers}:{children:ReactNode;headers?:string[]}) {
 const [page,setPage]=useState(0),[size,setSize]=useState(10)
 const all=Children.toArray(children)
 const {start,end,current,pages}=pageRange(all.length,page,size)
 const visible=all.slice(start,end)
 return <>
  {headers?<div tabIndex={0} role="region" aria-label={headers.join(', ')} className="ops-table">
   <table><thead><tr>{headers.map(h=><th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{visible}</tbody></table>
  </div>:visible}
  {all.length>10&&<div className="ops-tools ops-pager">
    <span aria-live="polite">{start+1}–{end} of {all.length}</span>
    <label>Rows <select value={size} onChange={e=>{setSize(Number(e.target.value));setPage(0)}}>{[10,25,50].map(n=><option key={n}>{n}</option>)}</select></label>
    <Btn disabled={current===0} onClick={()=>setPage(current-1)}>Previous</Btn>
    <Btn disabled={current>=pages-1} onClick={()=>setPage(current+1)}>Next</Btn>
  </div>}
 </>
}
export function Table({headers,children}:{headers:string[];children:ReactNode}) {
 return <Pages headers={headers}>{children}</Pages>
}
export function Filter({name,value,change,choices}:{name:string;value:string;change:(value:string)=>void;choices:Record<string,string>}) {
 return <select aria-label={name} value={value} onChange={e=>change(e.target.value)}>
  <option value="">{name}</option>{Object.entries(choices).map(([k,label])=><option value={k} key={k}>{label}</option>)}
 </select>
}
