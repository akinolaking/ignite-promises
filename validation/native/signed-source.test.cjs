const test=require('node:test');
const assert=require('node:assert/strict');
const { execFileSync }=require('node:child_process');
const { mkdtemp,readFile,rm,symlink }=require('node:fs/promises');
const { tmpdir }=require('node:os');
const { resolve,join }=require('node:path');
const { neon,neonConfig }=require('@neondatabase/serverless');
const { PGlite }=require('@electric-sql/pglite');
const { createApp }=require('../../server/app.mjs');
const { Problem }=require('../../server/shared/errors.mjs');
const { scopedNeon }=require('../../db/scoped-neon.mjs');

const root=resolve(__dirname,'../..');
const builds={
  4:'993b9ae5da3423ebde6062dc23f4e0fa2278745b',
  8:'171e2539f2f950d694dcc33ba4682553b838a0c6'
};
async function signedSource(t,build){
  const commit=builds[build];
  const dir=await mkdtemp(join(tmpdir(),'promises-signed-source-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  assert.equal(execFileSync('git',['rev-parse',commit+'^{commit}'],{cwd:root,encoding:'utf8'}).trim(),commit);
  // Materialize only the pinned commit's client, shared modules and original
  // RN harness. Node dependencies come from the current locked validation
  // install. Neither the APK nor any hosted service is involved.
  const source=execFileSync('git',['archive',commit,'mobile','modules','validation/native/harness.cjs'],
    {cwd:root,maxBuffer:16*1024*1024});
  execFileSync('tar',['-xf','-','-C',dir],{input:source});
  await symlink(resolve(__dirname,'node_modules'),join(dir,'validation/native/node_modules'),'dir');
  return require(join(dir,'validation/native/harness.cjs')).mount;
}

async function backend(t){
  const db=new PGlite(),previous=neonConfig.fetchFunction;
  t.after(async()=>{neonConfig.fetchFunction=previous;await db.close();});
  for(const name of ['schema','live','production','journal','live-audio','operations']){
    await db.exec(await readFile(join(root,'db',name+'.sql'),'utf8'));
  }
  // A returning member needs to see the version served now, even when a prior
  // accepted version is still in their profile.
  await db.exec(`INSERT INTO promises_consents(owner_id,version,training) VALUES
    ('user_build4','2026-12-14',false),('user_build8','2026-12-14',false);
    SET ROLE promises_runtime;`);
  const parsers=Object.fromEntries([16,20,23,25,114,1184,3802].map(id=>[id,x=>x]));
  neonConfig.fetchFunction=async(_,{body})=>{
    const {queries}=JSON.parse(body);
    return Response.json(await db.transaction(async tx=>{
      const results=[];
      for(const {query,params} of queries)results.push(await tx.query(query,params,{rowMode:'array',parsers}));
      return {results};
    }));
  };
  const env={VERCEL_ENV:'production',DATABASE_URL:'postgresql://promises_runtime@promises.invalid/legacy',
    PROMISES_REQUIRE_TERMS:'true',PROMISES_MINISTERS:JSON.stringify([{id:'user_fixtureMinister',name:'Taylor',ministry:'Example church'}])};
  const raw=neon(env.DATABASE_URL);
  const scriptedUsers=new Set(['user_build4','user_build8','user_fixtureMinister']);
  const clerk={publicKey:()=> 'pk_test_synthetic_fixture',billingEnabled:()=>false,async verify({authorization}){
    const userId=authorization?.slice(7);
    if(!scriptedUsers.has(userId))throw new Problem(401,'Sign in again.');
    return {userId,user:{},factorAge:2};
  }};
  const api=createApp({env,hasDatabase:()=>true,connect:ctx=>scopedNeon(raw,ctx,env),clerk});
  async function call(user,url,method='GET',body,headers={}){
    let status,result;
    await api({url,method,body,headers:{'content-type':'application/json',...headers,
      authorization:user?'Bearer '+user:undefined}},{
      setHeader(){},status(n){status=n;return this;},json(data){result=data;},end(){}
    });
    return {status,result};
  }
  function connect(user){
    const history=[];
    let dropCare=false;
    return {history,loseNextCareResponse:()=>{dropCare=true;},async respond(request){
      const authenticated=request.headers.authorization;
      if(authenticated)assert.equal(authenticated,'Bearer test-token');
      const {method,body,url,headers}=request;
      const response=await call(authenticated?user:null,url,method,body,headers);
      history.push({url,body,...response});
      if(dropCare&&body?.action==='care'&&response.status===200){
        dropCare=false;
        // The fixture transport returns a gateway failure after the API has
        // committed so the archived harness can observe the uncertain outcome.
        return Response.json({error:'The request response was lost.'},{status:503});
      }
      return Response.json(response.result,{status:response.status});
    }};
  }
  return {call,connect};
}

async function renew(client){
  client.has('2026-12-14.2');
  await client.tap('I accept the terms and conditions');
  await client.tap('I’ve read the privacy and data use notice');
  await client.tap('Continue');
  client.has('How is your heart');
}

// Build references match the EAS artifact commits. These fixtures exercise the
// real saved application source with in-process SDK substitutes, not an APK.
test('previously signed Android builds retain member access and respect the current care boundary',{timeout:45000},async t=>{
  const {call,connect}=await backend(t);
  await t.test('build 8 reconsents and recovers from a lost care response without duplicate disclosure',async child=>{
    const mount=await signedSource(child,8);
    const wire=connect('user_build8');
    const client=await mount(child,{signedIn:true,platform:'android',respond:wire.respond});
    await renew(client);
    await client.tap('You');
    await client.tap('Give my life to Christ');
    await client.tap('I’m 18 or older');
    await client.tap('Taylor · Example church');
    await client.input('Synthetic support request for this test.');
    await client.tap('Review message');
    await client.tap('Send this message and selected preferences to Taylor at Example church.');
    wire.loseNextCareResponse();
    await client.tap('Send request');
    assert.ok(client.alerts.some(alert=>alert.title==='Couldn’t complete your request.'));
    client.has('Synthetic support request for this test.');
    await client.tap('Send request');
    const submissions=wire.history.filter(row=>row.body?.action==='care');
    assert.equal(submissions.length,2);
    assert.deepEqual(submissions[0].body,submissions[1].body);
    assert.equal(submissions[0].body.adult,true);
    assert.equal(submissions[0].result.id,submissions[1].result.id);
    assert.equal((await call('user_build8','/v1/operations')).result.requests.length,1);
    assert.equal((await call('user_fixtureMinister','/v1/ministry')).result.cases[0].message,null);
    assert.equal((await call('user_build8','/v1/cockpit')).status,403);
  });
  await t.test('build 4 can renew notices and save a Journal entry, but cannot open a new care case without adult confirmation',async child=>{
    const mount=await signedSource(child,4);
    const wire=connect('user_build4');
    const client=await mount(child,{signedIn:true,platform:'android',respond:wire.respond});
    await renew(client);
    await client.tap('Check in');
    await client.tap('Worried');
    await client.tap('Continue');
    await client.tap('Write a reflection');
    await client.input('Journal compatibility fixture.');
    await client.tap('Save to Journey');
    const saved=wire.history.find(row=>row.url==='/v1/entries');
    assert.equal(Object.hasOwn(saved.body,'expectedRevision'),false);
    assert.equal(saved.status,200);
    const legacy=await call('user_build4','/api/me');
    assert.equal(legacy.result.history[0].reflection,'Journal compatibility fixture.');
    assert.deepEqual(legacy,await call('user_build4','/v1/me'));
    await client.tap('you');
    await client.tap('Give my life to Christ');
    await client.tap('Taylor · Example church');
    await client.input('Older synthetic care draft.');
    await client.tap('Send this message to Taylor at Example church.');
    await client.tap('Send request');
    const rejected=wire.history.find(row=>row.body?.action==='care');
    assert.equal(Object.hasOwn(rejected.body,'adult'),false);
    assert.equal(rejected.status,400);
    assert.match(rejected.result.error,/only available for adults/i);
    assert.ok(client.alerts.some(alert=>alert.title==='Couldn’t complete your request.'));
    client.has('Taylor · Example church');
    assert.deepEqual((await call('user_build4','/api/operations')).result.requests,[]);
  });
});
