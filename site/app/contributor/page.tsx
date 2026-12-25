'use client'
import {StaffAccess} from '../../components/StaffAccess'
import {TodayEditorial} from '../../components/TodayEditorial'
export default function ContributorPage(){return <StaffAccess area="contributor">{ctx=><main className="ops mx-auto max-w-5xl p-5 space-y-5"><header className="flex justify-between items-center"><h1 className="font-serif text-2xl">Contributor workspace</h1><button onClick={()=>void ctx.signOut()} className="text-[#343DD2] underline">Sign out</button></header><TodayEditorial request={ctx.request} signOut={ctx.signOut}/></main>}</StaffAccess>}
