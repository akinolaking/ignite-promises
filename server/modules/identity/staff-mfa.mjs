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
// Require a recent, single-session Clerk email-code sign-in; password
// reverification cannot extend it. This is not an independent second factor.
export function createStaffMfa(store,env){
 async function eligible(account,email){
  if(!validId(account.userId)||!email)return false;
  const pinned=pinnedAdmin(env,account.userId,email);
  if(pinned!==null)return pinned;
  if(env.PROMISES_ASSIGNED_STAFF_EMAIL_SIGNIN!=='true')return false;
  return listed(env,'PROMISES_REVIEWERS',account.userId)||minister(env,account.userId)||await store.eligible(account.userId,email);
 }
 async function factorAge(account){
   if(env.PROMISES_STAFF_EMAIL_SIGNIN!=='true'||!account.sessionId||!await account.sessionActive?.())return undefined;
   const email=primaryEmail(account);
   if(!await eligible(account,email))return undefined;
   if(account.user.twoFactorEnabled||account.user.emailAddresses.length!==1||!Number.isInteger(account.firstFactorAge)||account.firstFactorAge<0||account.firstFactorAge>=60)return;
   const age=await account.emailCodeSessionAge?.();
   if(Number.isInteger(age)&&age>=0&&age<60)return Math.max(age,account.firstFactorAge);
 }
 return {
  factorAge,
  // A fresh verified email-code session is sufficient only for submitting
  // an unprivileged ministry application. It never creates a staff factor.
  async applicantFactorAge(account){
   if(env.PROMISES_MINISTRY_APPLICATION_V3!=='true'||env.PROMISES_STAFF_EMAIL_SIGNIN!=='true'||!account.sessionId||!await account.sessionActive?.()||
     !primaryEmail(account)||account.user.twoFactorEnabled||account.user.emailAddresses.length!==1||
     !Number.isInteger(account.firstFactorAge)||account.firstFactorAge<0||account.firstFactorAge>=60)return;
   const age=await account.emailCodeSessionAge?.();
   if(Number.isInteger(age)&&age>=0&&age<60)return Math.max(age,account.firstFactorAge);
  },
  async status(account){
    if(!account.sessionId||!await account.sessionActive?.())throw new Problem(401,'Sign in again.');
    if(Number.isInteger(account.factorAge)&&account.factorAge>=0&&account.factorAge<=60)return {state:'verified',factorAge:account.factorAge,method:'clerk_mfa'};
    if(env.PROMISES_STAFF_EMAIL_SIGNIN!=='true')return {state:'unavailable'};
    if(!await eligible(account,primaryEmail(account)))return {state:'unassigned'};
    const age=await factorAge(account);
    return Number.isInteger(age)?{state:'verified',factorAge:age,method:'clerk_email_code'}:{state:'send',method:'clerk_email_code'};
  }
 };
}
