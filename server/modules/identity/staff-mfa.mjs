import {Problem} from '../../shared/errors.mjs';
const validId=id=>typeof id==='string'&&/^user_[A-Za-z0-9]+$/.test(id);
const listed=(env,key,id)=>validId(id)&&(env[key]||'').split(',').map(x=>x.trim()).includes(id);
export function primaryEmail(account){
 const value=account.user?.emailAddresses?.find(x=>x.id===account.user.primaryEmailAddressId&&x.verification?.status==='verified')?.emailAddress;
 return typeof value==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)?value.toLowerCase():null;
}
function pinnedAdmin(env,id,email){
 if(!listed(env,'PROMISES_SUPER_ADMINS',id))return null;
 try{return JSON.parse(env.PROMISES_STAFF_ADMIN_EMAILS||'{}')[id]?.toLowerCase()===email}catch{return false}
}
function minister(env,id){
 try{return JSON.parse(env.PROMISES_MINISTERS||'[]').some(x=>x.id===id)}catch{return false}
}
// Explicit operator opt-in to recent first-factor verification for staff on
// Clerk Hobby. The client chooses email-code reverification, but Clerk's signed
// fva[0] claims first-factor freshness, not the factor's precise strategy.
// This must never be represented as satisfying true two-factor authentication.
export function createStaffMfa(store,env){
 async function eligible(account,email){
  if(!validId(account.userId)||!email)return false;
  const pinned=pinnedAdmin(env,account.userId,email);
  if(pinned!==null)return pinned;
  return listed(env,'PROMISES_REVIEWERS',account.userId)||minister(env,account.userId)||await store.eligible(account.userId,email);
 }
 async function factorAge(account){
   if(env.PROMISES_STAFF_EMAIL_STEPUP!=='true'||!account.sessionId||!await account.sessionActive?.())return undefined;
   const email=primaryEmail(account);
   if(!await eligible(account,email))return undefined;
   return Number.isInteger(account.firstFactorAge)&&account.firstFactorAge>=0&&account.firstFactorAge<=60?account.firstFactorAge:undefined;
 }
 return {
  factorAge,
  async status(account){
    if(!account.sessionId||!await account.sessionActive?.())throw new Problem(401,'Sign in again.');
    if(Number.isInteger(account.factorAge)&&account.factorAge>=0&&account.factorAge<=60)return {state:'verified',factorAge:account.factorAge,method:'clerk_mfa'};
    if(env.PROMISES_STAFF_EMAIL_STEPUP!=='true')return {state:'unavailable'};
    if(!await eligible(account,primaryEmail(account)))return {state:'unassigned'};
    const age=await factorAge(account);
    return Number.isInteger(age)?{state:'verified',factorAge:age,method:'clerk_first_factor'}:{state:'send',method:'clerk_first_factor'};
  }
 };
}
