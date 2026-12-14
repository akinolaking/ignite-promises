import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { endpoint,readBody,router } from '../../server/shared/http.mjs';

const {PGlite}=createRequire(new URL('../native/package.json',import.meta.url))('@electric-sql/pglite');
const schema=await readFile(new URL('../../db/transport.sql',import.meta.url),'utf8');

test('parallel requests debit the transactional per-identity ceiling and keep private request data out of diagnostics',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec('CREATE ROLE promises_runtime NOLOGIN;');
  await db.exec(schema);
  const requests=[],logRows=[],connects=[];
  const minute=Date.UTC(2026,11,14,12);
  let time=minute+12000;
  t.mock.method(Date,'now',()=>time);
  t.mock.method(console,'info',line=>logRows.push(JSON.parse(line)));
  const connect=async({userId})=>async (strings,...values)=>{
    connects.push(userId);
    return db.transaction(async tx=>{
      await tx.exec('SET LOCAL ROLE promises_runtime');
      await tx.query('SELECT set_config(\'app.user_id\',$1,true)',[userId]);
      const query=strings.reduce((text,part,index)=>text+(index?'$'+index:'')+part,'');
      return (await tx.query(query,values)).rows;
    });
  };
  const run=router([{account:endpoint(['POST'],input=>{
    const body=readBody(input,['note']);
    return {saved:typeof body.note==='string'};
  })}],{
    env:{VERCEL:'1',VERCEL_ENV:'production',APP_ORIGIN:'https://app.mypromises.xyz',
      DATABASE_URL:'synthetic-database',PROMISES_RATE_SECRET:'synthetic-throttle-key'},
    connect,recordRequest:row=>requests.push(row)
  });
  const send=(ip,contentType='application/json',body={note:'synthetic-private-note'})=>{
    const headers=new Map();
    const request={url:'/v1/account?_vercel_share=synthetic-platform-metadata',method:'POST',headers:{
      'x-vercel-forwarded-for':ip,'content-type':contentType,authorization:'Bearer synthetic-session'
    },body};
    const res={setHeader(key,value){headers.set(key,value);},status(n){this.code=n;return this;},
      json(data){return {code:this.code,data,headers};},end(){return this.json(undefined);}};
    return run(request,res);
  };
  const together=await Promise.all([
    ...Array.from({length:28},()=>send('192.0.2.41')),
    ...Array.from({length:6},()=>send('192.0.2.42'))
  ]);
  assert.equal(together.slice(0,28).filter(row=>row.code===200).length,10);
  assert.equal(together.slice(0,28).filter(row=>row.code===429&&Number(row.headers.get('Retry-After'))===48).length,18);
  assert.equal(together.slice(28).filter(row=>row.code===200).length,6);
  assert.ok(together.every(row=>row.headers.get('Cache-Control')==='private, no-store'));
  assert.equal((await db.query('SELECT count(*)::integer AS n FROM promises_throttle')).rows[0].n,2);
  time+=60000;
  assert.equal((await send('192.0.2.41')).code,200);
  const unsupported=await send('192.0.2.43','audio/wav','local-fixture');
  assert.equal(unsupported.code,415);
  assert.deepEqual(unsupported.data,{error:'Expected application/json'});
  assert.equal(new Set(requests.map(row=>row.requestId)).size,36);
  assert.equal(new Set(connects).size,4);
  for(const row of requests)assert.deepEqual(Object.keys(row).sort(),['elapsedMs','method','requestId','route','status']);
  for(const row of logRows)assert.deepEqual(Object.keys(row).sort(),['elapsedMs','event','method','requestId','route','status']);
  assert.doesNotMatch(JSON.stringify([requests,logRows]),/synthetic-|192\.0\.2|local-fixture|_vercel_share/);
});
