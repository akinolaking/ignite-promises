import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {randomBytes} from 'node:crypto';
import {previewSQL} from '../../scripts/preview-db.mjs';
import {scopedNeon} from '../../db/scoped-neon.mjs';
import {neonConfig,neon} from '@neondatabase/serverless';
import {createApp} from '../../server/app.mjs';
import {privacyRepository} from '../../server/modules/identity/repository.mjs';
import {emailCodeSessionAge} from '../../server/modules/identity/providers/clerk.mjs';
const {PGlite}=createRequire(new URL('../native/package.json',import.meta.url))('@electric-sql/pglite');

test('exact staging schema and identity email factor: ministry steps, guarded invitation and erasure of partial and accepted fixtures',async t=>{
 const db=new PGlite(),old=neonConfig.fetchFunction;t.after(async()=>{neonConfig.fetchFunction=old;await db.close();});
 await db.exec(await previewSQL());
 const admin='user_AdminFixture',minister='user_MinisterFixture',reader='user_ReaderFixture',partial='user_PartialFixture';
 const email=id=>id.toLowerCase()+'@example.test',env={
  VERCEL_ENV:'production',VERCEL_PROJECT_ID:'prj_tmpdz7K6wMb7018FhHJ84eKOAO4b',VERCEL_PROJECT_PRODUCTION_URL:'ignite-promises-testing.vercel.app',NEON_PROJECT_ID:'rough-queen-87958143',
  DATABASE_URL:'postgresql://owner@local.invalid/test',PROMISES_MINISTRY_APPLICATION_V3:'true',PROMISES_PROFILE_COUNTRY_V2:'true',PROMISES_PROFILE_NAME_SYNC_V2:'true',PROMISES_STAFF_EMAIL_SIGNIN:'true',PROMISES_ASSIGNED_STAFF_EMAIL_SIGNIN:'true',
  PROMISES_SUPER_ADMINS:admin,PROMISES_STAFF_ADMIN_EMAILS:JSON.stringify({[admin]:email(admin)})
 };
 const parsers=Object.fromEntries([16,20,23,25,114,1184,3802].map(id=>[id,x=>x]));
 let databaseError;
 neonConfig.fetchFunction=async(_,{body})=>{
  const {queries}=JSON.parse(body);
  try{return Response.json(await db.transaction(async tx=>{
   const results=[];for(const {query,params} of queries)results.push(await tx.query(query,params,{rowMode:'array',parsers}));
   return {results};
  }));}catch(error){databaseError=error;throw error;}
 };
 const raw=neon(env.DATABASE_URL),connect=ctx=>scopedNeon(raw,ctx,env);
 const people=new Set([admin,minister,reader,partial]);let method='email_code';
 const verify=async({authorization:id})=>{
  assert.ok(people.has(id));
  const session={id:'sess_'+id,userId:id,clientId:'client_'+id,status:'active',createdAt:Date.now()-1000};
  const client={id:session.clientId,lastActiveSessionId:session.id,lastAuthenticationStrategy:method,sessionIds:[session.id],sessions:[session]};
  return {userId:id,user:{id,primaryEmailAddressId:'id_'+id,emailAddresses:[{id:'id_'+id,emailAddress:email(id),verification:{status:'verified'}}]},
   sessionId:session.id,setFirstName:async()=>true,setCountry:async()=>true,firstFactorAge:0,sessionActive:async()=>true,emailCodeSessionAge:async()=>emailCodeSessionAge(session,client,0)};
 };
 const app=createApp({env,connect,hasDatabase:()=>true,clerk:{billingEnabled:()=>false,verify},readProPolicy:async()=>false});
 async function call(id,path,body,expected=200,staff=false,method=body?'POST':'GET'){
  let data,status;databaseError=null;
  await app({url:'/v1/'+path,method,body,headers:{authorization:id,'content-type':'application/json',...(staff?{'x-promises-staff-mfa':'1'}:{})}},
   {setHeader(){},status(n){status=n;return this;},json(x){data=x;}});
  assert.equal(status,expected,path+' '+(body?.action||method)+' '+JSON.stringify(data)+(databaseError?' '+databaseError.message:''));
  return data;
 }
 for(const id of people){
  const term=await call(id,'operations');
  await call(id,'operations',{action:'consent',version:term.version,accepted:true,privacy:true,training:false});
  await call(id,'me',{profile:{name:'QA Fixture',age:30,country:'GB',gender:'undisclosed'}},200,false,'PUT');
 }
 const form={name:'QA Applicant',ministry:'Synthetic staging church',proof:'letter',conduct:true,training:true};
 assert.equal((await call(minister,'ministry',{action:'application'})).application,null);
 method='ticket';await call(minister,'ministry',{action:'apply',...form},403);
 method='email_code';
 let applicationId=(await call(minister,'ministry',{action:'apply',...form})).id;
 assert.ok(applicationId);
 await call(minister,'cockpit',null,403,true);
 await call(admin,'cockpit',{action:'returnApplication',id:applicationId,reason:'affiliation'},200,true);
 assert.equal((await call(minister,'ministry',{action:'application'})).application.correction,'affiliation');
 await call(minister,'ministry',{action:'cancelApplication',id:applicationId});
 applicationId=(await call(minister,'ministry',{action:'apply',...form,proof:'directory'})).id;
 const inviteId=(await call(admin,'cockpit',{action:'invite',user:minister,scope:'minister',name:form.name,ministry:form.ministry,verified:true,checked:true,days:1,application:applicationId},200,true)).id;
 assert.equal((await call(minister,'ministry',null,200,true)).invitation.id,inviteId);
 await call(minister,'ministry',{action:'acceptInvite',id:inviteId,induction:true},200,true);
 assert.ok(Array.isArray((await call(minister,'ministry',null,200,true)).cases));
 await call(reader,'ministry',null,403,true);
 await call(partial,'ministry',{action:'apply',...form});
 const privacy=privacyRepository(connect);
 for(const id of [partial,minister,reader,admin]){
  const proof=randomBytes(32).toString('hex');assert.equal(await privacy.request(id,proof),'issued');
  assert.equal(await privacy.confirm(id,proof),'erased');
 }
 assert.equal((await db.query('SELECT count(*)::int AS n FROM promises_edge.promises_ministry_applications')).rows[0].n,0);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM promises_edge.promises_assignments')).rows[0].n,0);
});
