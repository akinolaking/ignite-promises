'use client'
import {StaffAccess} from '../../components/StaffAccess'
import {FaithEditorial} from '../../components/FaithEditorial'
import {TodayEditorial} from '../../components/TodayEditorial'
import {OperationalArtwork} from '../../components/OperationalArtwork'
export default function ContributorPage(){return <StaffAccess area="contributor">{ctx=><main className="ops mx-auto max-w-5xl p-5 space-y-5"><header className="flex flex-wrap gap-4 justify-between items-center"><div className="flex min-w-0 items-center gap-3"><OperationalArtwork id="ops-editorial" className="size-14 sm:size-16 rounded-xl object-cover shrink-0"/><h1 className="font-serif text-2xl">Contributor workspace</h1></div><button onClick={()=>void ctx.signOut()} className="text-[#343DD2] underline">Sign out</button></header><TodayEditorial request={ctx.request} signOut={ctx.signOut}/>{process.env.NEXT_PUBLIC_PROMISES_FAITH_V3==='true'&&<FaithEditorial request={ctx.request}/>}</main>}</StaffAccess>}
