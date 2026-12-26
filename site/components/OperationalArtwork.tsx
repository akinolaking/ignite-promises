import type {ReactNode} from 'react'

export const webArtworkEnabled=process.env.NEXT_PUBLIC_PROMISES_ARTWORK_V5==='true'

export type OperationalArt='ops-editorial'|'ops-calendar'|'ops-care-inbox'|'ops-prayer-board'|'ops-members'|'ops-feedback'|'ops-tech-status'|'ops-search-empty'|'ops-quiet-queue'|'empty-private-requests'|'ministry-application'|'faith-cover-default'|'room-worship'|'room-prayer'|'room-scripture'|'room-conversation'|'room-lobby'|'room-ended'|'gathering-sunset'|'prayer-care'

/** Decorative original artwork; never carries a status, user identity or action. */
export function OperationalArtwork({id,className='size-20 shrink-0 rounded-xl object-cover',priority=false}:{id:OperationalArt;className?:string;priority?:boolean}){
 if(!webArtworkEnabled)return null
 const wide=id==='gathering-sunset'
 return <img data-artwork={id} src={'/artwork/'+id+'.webp'} alt="" aria-hidden="true" width={wide?1536:512} height={wide?1024:512} loading={priority?'eager':'lazy'} decoding="async" className={className}/>
}
export function OperationalEmpty({id,children}:{id:OperationalArt;children:ReactNode}){
 if(!webArtworkEnabled)return <p role="status" className="text-sm text-slate-600">{children}</p>
 return <div className="flex min-w-0 items-center gap-4 py-3 text-sm leading-6 text-slate-600" role="status">
  <OperationalArtwork id={id} className="size-16 sm:size-20 shrink-0 rounded-xl object-cover"/><span className="min-w-0 break-words">{children}</span>
 </div>
}
