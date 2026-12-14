import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { previewSQL } from '../../scripts/preview-db.mjs';
import { scopedNeon } from '../../db/scoped-neon.mjs';
import { neonConfig, neon } from '@neondatabase/serverless';
import { createApp } from '../../server/app.mjs';
const {PGlite}=createRequire(new URL('../native/package.json',import.meta.url))('@electric-sql/pglite');
test('isolated preview migrates twice and uses restricted scoping across contexts',async t=>{
 const db=new PGlite();
 const previous=neonConfig.fetchFunction;
 t.after(async()=>{neonConfig.fetchFunction=previous;await db.close()});
 const script=await previewSQL();
 assert.doesNotMatch(script,/public\.promises_/);
 await db.exec(script);
 await db.exec(script);
 const env={VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'feature/promises-edge-checkin',NEON_PROJECT_ID:'rough-queen-87958143',DATABASE_URL:'postgresql://owner@local.invalid/test'};
 const parsers=Object.fromEntries([16,20,23,25,114,1184,3802].map(id=>[id,x=>x]));
 neonConfig.fetchFunction=async(_,{body})=>{
  const {queries}=JSON.parse(body);
  return Response.json(await db.transaction(async tx=>{
    const results=[];
    for (const {query,params} of queries) results.push(await tx.query(query,params,{rowMode:'array',parsers}));
    return {results};
  }));
 };
 const raw=neon(env.DATABASE_URL);
 const connect=ctx=>scopedNeon(raw,ctx,env);
 const app=createApp({env,connect,hasDatabase:()=>true,clerk:{billingEnabled:()=>false,verify:async({authorization:id})=>({userId:id,user:{publicMetadata:{adFree:id==='user_owner'}}})}});
 const run=async(user,path,body)=>{
   const res={setHeader(){},status(n){this.code=n;return this},json(data){return {code:this.code,data}}};
   return app({method:body?'POST':'GET',headers:{authorization:user,'content-type':'application/json'},url:'/api/'+path,body},res);
 };
 const post=(uid,body)=>run(uid,'partners',body),owner='user_owner',friend='user_friend';
 assert.equal((await post(owner,{action:'invite',name:'Sample'})).code,403);
 for(const uid of [owner,friend]){
   const {data:{version}}=await run(uid,'operations');
   assert.ok(version);
   assert.equal((await run(uid,'operations',{action:'consent',version,accepted:true,training:false,privacy:true})).code,200);
 }
 assert.equal((await post(friend,{action:'invite',name:'Test'})).code,403);
 const {data:{token}}=await post(owner,{action:'invite',name:'Test'});
 assert.equal(token?.length,64);
 assert.equal((await post(friend,{action:'accept',name:'Test',token})).code,200);
 assert.equal((await post(friend,{action:'accept',name:'Test',token})).code,409);
 assert.equal((await post(owner,{action:'share',moodId:'worried'})).code,200);
 assert.equal((await post(friend)).data.links[0].feeling,'Worried');
 assert.equal((await post('user_other')).data.links.length,0);
 assert.equal((await post(owner,{action:'ghost'})).code,200);
 assert.equal((await post(friend)).data.links[0].feeling,null);
 assert.equal((await post(friend)).data.links[0].ghost,true);
 assert.equal((await post(friend,{action:'stop',ownerId:owner})).code,200);
 assert.equal((await post(owner)).data.links.length,0);
 assert.equal((await db.query("SELECT to_regclass('public.promises_entries') AS id")).rows[0].id,null);
});
