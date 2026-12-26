// Explicit, one-shot, isolated-deployment verification. Never imports a live
// account or prints credentials, session tokens, test identifiers or payloads.
import {randomUUID,randomBytes} from 'node:crypto';
import {createClerkClient} from '@clerk/backend';
import {entitlementStatus,approvedOnlineEdition} from '../server/modules/media/providers/youversion.mjs';
import {directoryMember,setClerkFirstName,setClerkCountry} from '../server/modules/identity/providers/clerk.mjs';
import {privacyRepository} from '../server/modules/identity/repository.mjs';
import {database} from '../server/shared/database.mjs';

const host='https://ignite-promises-testing.vercel.app';
export const providerCheckEligible=env=>
 env.VERCEL_ENV==='production'&&env.VERCEL_PROJECT_ID==='prj_tmpdz7K6wMb7018FhHJ84eKOAO4b'&&
 env.VERCEL_PROJECT_PRODUCTION_URL==='ignite-promises-testing.vercel.app'&&env.NEON_PROJECT_ID==='rough-queen-87958143'&&
 env.VERCEL_GIT_COMMIT_REF==='feature/promises-elevation-20261226'&&env.PROMISES_ELEVATION_STAGE==='true'&&
 env.PROMISES_ELEVATION_PROVIDER_CHECK==='true'&&
 env.CLERK_PUBLISHABLE_KEY?.startsWith('pk_test_')&&env.CLERK_SECRET_KEY?.startsWith('sk_test_');

function requireCheck(value,label){if(!value)throw Object.assign(Error('QA check failed'),{label});}
export async function checkProviders(env=process.env){
 if(!providerCheckEligible(env))return;
 let capability='unknown';
 try{
  const result=await entitlementStatus('NKJV',env);
  if(result?.edition==='NKJV'&&typeof result.available==='boolean')capability=result.available?'entitled_metadata':'not_entitled';
 }catch{}
 console.log('Elevation QA: NKJV catalogue metadata = '+capability+'; no protected text requested');
 const display=await approvedOnlineEdition('NKJV',env).catch(()=>null);
 console.log('Elevation QA: NKJV display permission = '+(display?.available===true?'configured':'not enabled'));
 const clerk=createClerkClient({secretKey:env.CLERK_SECRET_KEY,publishableKey:env.CLERK_PUBLISHABLE_KEY});
 const unique='elevation-'+randomUUID()+'+clerk_test@example.com';
 let user,attemptedApp=false,cleanup=true;
 let stage='create synthetic identity';
 try{
  const created=await clerk.users.createUser({emailAddress:[unique],firstName:'QA',lastName:'Fixture',skipPasswordRequirement:true});
  requireCheck(created?.id&&created.emailAddresses?.some(e=>e.emailAddress===unique),stage);
  user=created;
  stage='create development session';
  const session=await clerk.sessions.createSession({userId:user.id});
  requireCheck(session?.id&&session.userId===user.id,stage);
  const {jwt}=await clerk.sessions.getToken(session.id,undefined,300);
  requireCheck(typeof jwt==='string'&&jwt.length>30,'development session token');
  const call=async(path,method='GET',body)=>{
   const response=await fetch(host+path,{method,headers:{authorization:'Bearer '+jwt,'x-time-zone':'UTC','content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000),redirect:'error'});
   let data;try{data=await response.json();}catch{}
   return {status:response.status,data};
  };
  stage='staged terms and profile';
  const terms=await call('/v1/operations');
  console.log('Elevation QA: native-style authenticated terms HTTP '+terms.status);
  requireCheck(terms.status===200&&terms.data?.version,'authenticated terms read');
  attemptedApp=true;
  const consent=await call('/v1/operations','POST',{action:'consent',version:terms.data.version,accepted:true,privacy:true,training:false});
  console.log('Elevation QA: synthetic consent HTTP '+consent.status);
  requireCheck(consent.status===200,'synthetic consent write');
  const saved=await call('/v1/me','PUT',{profile:{name:'QA Revised',country:'GB',age:30,gender:'undisclosed'}});
  console.log('Elevation QA: authenticated profile PUT HTTP '+saved.status);
  requireCheck(saved.status===200&&saved.data?.profile?.name==='QA Revised'&&saved.data?.profile?.country==='GB','authenticated profile PUT');
  const stored=await clerk.users.getUser(user.id),directory=directoryMember(stored,true);
  requireCheck(stored.firstName==='QA Revised'&&stored.lastName==='Fixture'&&stored.privateMetadata?.promisesCountry==='GB'&&directory.country==='GB'&&directory.name==='QA Revised Fixture','Clerk and Cockpit directory mapping');
  const read=await call('/v1/me');
  requireCheck(read.status===200&&read.data?.profile?.country==='GB'&&read.data?.profile?.name==='QA Revised',stage);
  console.log('Elevation QA: deployed profile PUT, database readback, real Clerk first name/country and staff directory mapping = passed');
  stage='clear optional country';
  const clear=await call('/v1/me','PUT',{profile:{country:null}});
  requireCheck(clear.status===200&&(await clerk.users.getUser(user.id)).privateMetadata?.promisesCountry==null,stage);
  console.log('Elevation QA: real Clerk country clear = passed');
  stage='free authenticated edition capability';
  const online=await call('/v1/media?edition=NKJV&access=1');
  requireCheck(online.status===200&&online.data?.edition==='NKJV'&&online.data?.available===false,'protected NKJV access is disabled');
  const entitled=await call('/v1/media?edition=NKJV&entitlement=1');
  const metadata=entitled.status===200?(entitled.data?.available===true?'entitled_metadata':'not_entitled'):'unknown';
  console.log('Elevation QA: authenticated staging entitlement route = '+metadata+'; online display disabled');
  const denied=await call('/v1/staffMembers');
  requireCheck([401,403].includes(denied.status),'ordinary user cannot enter staff directory');
  console.log('Elevation QA: ordinary test member staff directory denial = passed');
 }catch(error){
  // Fixed labels only; provider messages can include sensitive details.
  const label=error?.label??stage;
  console.log('Elevation QA: authenticated provider check blocked at '+label);
  if(user&&!attemptedApp){
   try{
    requireCheck(await setClerkFirstName(clerk,user,'QA Revised'),'direct synthetic provider first name');
    requireCheck(await setClerkCountry(clerk,user,'GB'),'direct synthetic provider country');
    const real=await clerk.users.getUser(user.id),row=directoryMember(real,true);
    requireCheck(row.name==='QA Revised Fixture'&&row.country==='GB','direct synthetic provider mapping');
    requireCheck(await setClerkCountry(clerk,real,null),'direct synthetic provider clear');
    console.log('Elevation QA: real Clerk provider adapter and directory mapping = passed (not signed-in API)');
   }catch{console.log('Elevation QA: real Clerk provider adapter fallback = blocked');}
  }
 }finally{
  if(user){
   if(attemptedApp){
    try{
     const privacy=privacyRepository(database),proof=randomBytes(32).toString('hex');
     const requested=await privacy.request(user.id,proof);
     requireCheck(['issued','retry'].includes(requested),'fixture erasure request');
     requireCheck(await privacy.confirm(user.id,proof)==='erased','fixture erasure confirm');
    }catch{cleanup=false;}
   }
   try{await clerk.users.deleteUser(user.id);}catch{cleanup=false;}
  }
  console.log('Elevation QA: synthetic identity cleanup = '+(cleanup?'passed':'needs attention'));
  if(!cleanup)throw Error('Synthetic fixture cleanup must be reviewed before release');
 }
}
