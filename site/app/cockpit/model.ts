export type Scope = 'technical' | 'safeguarding' | 'reviewer' | 'minister'
export type Role = Exclude<Scope, 'minister'> | 'admin' | 'invited' | 'independent'
export const roles: Record<Role | Scope, string> = {
  admin:'Super admin',technical:'Technical support',safeguarding:'Safeguarding',
  reviewer:'Prayer reviewer',minister:'Minister',invited:'Invitation',independent:'Independent reviewer',
}
export const sections = {
  prayerBoard:'Prayer ministry',today:'Today', members:'Members', feedback:'Feedback', overview:'Overview', finance:'Payments and Pro', live:'Live sessions', health:'Service health', incidents:'Incidents',
  alerts:'Follow-ups', reviews:'Independent review', reports:'Prayer reports',
  resources:'Ministry resources', access:'Staff access', applications:'Applications',
  providers:'Content & services', audit:'Audit log', invitation:'Staff invitation',
}
export type Section = keyof typeof sections
export const permissions:Record<Role, Section[]> = {
  admin:['overview',...(process.env.NEXT_PUBLIC_PROMISES_PRAYER_BOARD_V3==='true'?['prayerBoard' as const]:[]),'today','members',...(process.env.NEXT_PUBLIC_PROMISES_FEEDBACK_V1==='true'?['feedback' as const]:[]),'live','health','incidents','alerts','reviews','resources','applications','access','providers','finance','audit'],
  technical:['health','incidents'], safeguarding:['alerts','reviews'], reviewer:['reports'],
  independent:['reviews'], invited:['invitation'],
}
export type Command = {
  title:string; message:string; action:string; fields:Record<string,unknown>;
  path?:'/api/reviews'; danger?:boolean; onSuccess?:()=>void; openConsole?:boolean
}
export type Ask = (command:Command)=>void
export type Incident = {id:string;category:string;priority:'urgent'|'standard';opened:string;trace?:string;claimed:boolean;mine:boolean}
export type ServiceCall = {id:string;route:string;at:string;method:string;status:number;ms:number}
export type Health = {route:string;total:number;ok:number;denied:number;throttled:number;failures:number;p95:number}
export type Review = {
  id:string;status:'assigned'|'in_review'|'resolved'|'not_resolved'|'intervention';level:number;
  reason:string;liaison?:{name:string;email:string};timeline:{at:string;status:string}[]
}
export type ReviewList = {role:'independent'|'admin'|'safeguarding';cases:Review[];reviewers:{key:string;name:string}[]}
export type FollowUp = {
  id:string;status:string;opened:string;due:string;claimed?:string;escalated?:string;
  prompted?:string;mine:boolean;concern?:string;evidence?:string
}
export type Invite = {id:string;user:string;scope:Scope;name:string;ministry?:string;expires:string;days:number;approver:string;accepted?:string}
export type Report = {id:string;createdAt:string;status:string;appeal:boolean;payload:{prayer:string;model:string;revision?:string;ref:string;reason:string}}
export type Session = {
  handle:string;host:string;title:string;started:string;relay:boolean;
  audio?:{limit:number;connected:number};audience?:{admitted:number;waiting:number};
  quality?:{seatLeases:number;plays:number;current:number;samples:number;p95?:number;reconnects:number;lost:number;stalls:number}
}
export type Dashboard = {
  finance?:{providers:{provider:string;enabled:boolean;configured:boolean}[];summary:{provider:string;status:string;count:number}[]|null;subscriptions:number|null}
  role:Role; metrics?:{members:number;entries:number;rooms:number;reports:number;observed:string};
  trends?:{consents:number;waiting:number;flagged:number;activity:{day:string;first:number;saves:number;rooms:number}[];
    drafts:Record<string,number>|null;readings:Record<string,number>|null;models:Record<string,number>|null};
  incidents?:Incident[];events?:ServiceCall[];health?:Health[];alerts?:FollowUp[];
  rooms?:Session[];liveReports?:{id:string;title?:string;reason:string;at:string;handle?:string}[];
  applications?:{id:string;name:string;ministry:string;user:string;proof:string;submitted:string}[];
  resources?:{id:string;title:string;content:string;status:'pending'|'published';submitted:string}[];
  assignments?:Invite[];invitation?:Invite;staff?:{reviewer:string;expiresAt:string}[];
  controls?:{provider:string;changed:string;enabled:boolean}[];
  audit?:{at:string;actor:string;role:string;event:string;subject?:string}[];
  cases?:Report[]
}
export type AreaProps = {data:Dashboard;ask:Ask;go:(section:Section)=>void}
export const count=(n:number|undefined)=>n==null?'—':n.toLocaleString('en-GB')
export function time(value:string|number|undefined) {
  const date = value==null?null:new Date(value)
  return date && Number.isFinite(date.valueOf())
    ? date.toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'UTC'})+' UTC'
    : 'Time unavailable'
}
export function title(value:string) {
  return value.replace(/[._-]/g,' ').replace(/^[a-z]/, c=>c.toUpperCase())
}
export function matches(needle:string,...values:unknown[]) {
  return values.join(' ').toLocaleLowerCase('en-GB').includes(needle.trim().toLocaleLowerCase('en-GB'))
}
export const canClaim=(row:FollowUp,now=Date.now())=>!row.claimed||now-Date.parse(row.claimed)>=86_400_000
export function reviewCandidates(alerts:FollowUp[],existing:Review[]) {
  const assigned=new Set(existing.map(x=>x.id))
  return alerts.filter(x=>x.escalated&&!assigned.has(x.id)&&
    (x.status==='open'||x.status==='accepted'||(x.status==='closed'&&!!x.concern)))
}
export const services:Record<string,string>={audio:'Live audio',accounts:'Accounts',sync:'Sync',ai:'AI',billing:'Billing',security:'Security'}
export function incidentCategory(route:string) {
  if(['live','media'].includes(route))return 'audio'
  if(['account','me'].includes(route))return 'accounts'
  if(['billing','stripeWebhook','paystackWebhook'].includes(route))return 'billing'
  return route==='entries'?'sync':'security'
}
export function accessError(error:unknown,writing=false) {
  const {status,code}=(error??{}) as {status?:number;code?:string}
  if(code==='mfa_required'||status===401)return 'Sign out and sign in again using your assigned email code or two-step verification. Make privileged changes within five minutes.'
  if(status===403)return 'This account does not have access to this workspace. Check your assignment with an administrator.'
  if(status===429)return 'Too many requests. Wait a moment, then refresh.'
  if(status===409)return 'This item has changed. Refresh before trying again.'
  if(status===400)return 'Check the details and try again.'
  if(status===404)return 'The requested service or record is unavailable.'
  return writing?'The change could not be confirmed. Refresh before trying again.':'We couldn’t verify your access. Check your connection and try again.'
}
