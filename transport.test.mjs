import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { destination,mountInvite } from './web/invite.mjs';
import { contract,links } from './scripts/contracts.mjs';
import { acceptedOrigins,versions } from './server/shared/transport.mjs';
import { router } from './server/shared/http.mjs';
const origin='https://app.mypromises.xyz';
const env={VERCEL:'1',VERCEL_ENV:'production',APP_ORIGIN:origin+',https://console.mypromises.xyz',DATABASE_URL:'fake-test'};
function exercise(options={}){
  const events=[],headers={};
  const run=router([Object.fromEntries(Object.values(versions).map(name=>[name,async(req,res)=>res.status(200).json({name})]))],
    {env,connect:async()=>async()=>[{allowed:true}],recordRequest:data=>events.push(data),...options});
  const request=async(url,method='GET',fields={},body=undefined)=>{
    const res={setHeader(k,v){headers[k]=v},status(n){this.statusCode=n;return this},json(data){return {status:this.statusCode,data}},end(){return this.json({})}};
    return run({url,method,headers:{origin,...fields},body},res);
  };
  return {request,events,headers};
}
test('public contract and all versioned routes use their original handlers',async()=>{
  const api=contract(),{request}=exercise({env:{}});
  assert.equal(Object.keys(api.paths).length,Object.keys(versions).length);
  const {rewrites}=JSON.parse(readFileSync('vercel.json'));
  for(const [path,name] of Object.entries(versions)){
    const route='/v1/'+path;
    assert.equal((await request(route)).data.name,name);
    assert.equal((await request('/api/'+name)).data.name,name);
    assert.ok(api.paths[route]);
    assert.equal(rewrites.find(r=>r.source===route).destination,'/api?__action='+name);
  }
  for(const url of ['/v1/../entries','/v1/constructor','/v1/live?__action=me','/v1/billing/checkout?__action=me','/v1/live?action=me','/v1/live?__action=live&__action=live'])
    assert.ok((await request(url)).status>=400);
});
test('requests are limited before handlers and telemetry cannot contain user content',async t=>{
  const logs=[];
  t.mock.method(console,'info',s=>logs.push(s));
  const calls=[];
  const {request,events,headers}=exercise({connect:async ctx=>async(sql,key,limit)=>{
    calls.push([ctx,key,limit]);return [{allowed:false}];
  }});
  assert.equal((await request('/v1/entries','POST',{'x-vercel-forwarded-for':'192.0.2.12',authorization:'Bearer privateToken'},{reflection:'example text'})).status,429);
  assert.equal(calls.length,1);assert.match(calls[0][1],/^[a-f0-9]{64}$/);
  assert.equal(calls[0][0].userId,'rate:'+calls[0][1]);assert.ok(+headers['Retry-After']>0);
  assert.equal(events[0].requestId,headers['X-Request-Id']);
  assert.deepEqual(Object.keys(events[0]).sort(),['elapsedMs','method','requestId','route','status']);
  assert.doesNotMatch(JSON.stringify([events,logs,calls]),/192\.0|example text|privateToken/);
  assert.equal((await request('/v1/entries','POST',{},'𐐀'.repeat(32769))).status,413);
  assert.equal((await request('/v1/account','POST',{'content-length':'200000'})).status,413);
  assert.equal((await request('/v1/config?'+'x'.repeat(4100))).status,414);
  const denied=exercise({connect:async()=>{throw Error('private')}});
  assert.equal((await denied.request('/v1/live')).status,503);
  assert.equal(calls.length,1);
});
test('an unavailable telemetry sink emits a correlated warning and leaves the API response intact',async t=>{
  const info=[],warnings=[],records=[];
  t.mock.method(console,'info',line=>info.push(JSON.parse(line)));
  t.mock.method(console,'warn',line=>warnings.push(JSON.parse(line)));
  const {request,headers}=exercise({recordRequest:async detail=>{
    records.push(detail);
    throw Error('synthetic storage details');
  }});
  assert.deepEqual(await request('/v1/entries','POST',{authorization:'Bearer synthetic-auth-token'},
    {reflection:'synthetic private reflection'}),{status:200,data:{name:'entries'}});
  assert.equal(headers['Cache-Control'],'private, no-store');
  assert.equal(records.length,1);
  assert.equal(records[0].requestId,headers['X-Request-Id']);
  assert.equal(records[0].status,200);
  assert.deepEqual(info,[{event:'api.request',...records[0]}]);
  assert.deepEqual(warnings,[{event:'telemetry.missing',requestId:headers['X-Request-Id']}]);
  assert.doesNotMatch(JSON.stringify([info,warnings]),/synthetic (storage details|private reflection)|synthetic-auth-token/);
});
test('preflights are origin-bound and provider callbacks do not accept browsers',async t=>{
  t.mock.method(console,'info',()=>{});
  const {request,headers}=exercise();
  assert.equal((await request('/v1/me','OPTIONS')).status,204);
  assert.equal(headers['Access-Control-Allow-Origin'],origin);
  assert.equal((await request('/v1/me','PUT',{origin:origin+'.example'})).status,403);
  assert.equal((await request('/v1/webhooks/stripe','POST')).status,403);
  assert.equal((await request('/v1/webhooks/stripe','POST',{origin:undefined})).status,200);
  assert.deepEqual(acceptedOrigins({...env,APP_ORIGIN:origin+',https://unknown.example'}),[]);
  assert.deepEqual(acceptedOrigins(env),[origin,'https://console.mypromises.xyz']);
});
test('a QR code never sends a credential or admits someone without a choice',()=>{
  const page=new JSDOM(readFileSync('Invite.html','utf8')).window.document;
  let url;
  const location={origin:'https://live.mypromises.xyz',pathname:'/j/mYCoDE',assign:v=>url=v};
  mountInvite(page,location);
  assert.equal(url,undefined);
  assert.equal(page.querySelector('input').value,'MYCODE');
  assert.equal(page.querySelector('#app').getAttribute('href'),'ignitepromises://live/MYCODE');
  assert.equal(page.querySelector('#install').hidden,true);
  page.querySelector('form').requestSubmit();
  assert.equal(url,origin+'/Promises.html#live=MYCODE');
  assert.equal(destination(location,'ABCDE1?owner=1'),null);
  assert.equal(destination({origin:'https://unknown.example'},'ABCDE1').browser,'/Promises.html#live=ABCDE1');
  assert.deepEqual(links(env),[]);
  const sandbox=links({...env,VERCEL_PROJECT_ID:'prj_tmpdz7K6wMb7018FhHJ84eKOAO4b',VERCEL_PROJECT_PRODUCTION_URL:'ignite-promises-testing.vercel.app'});
  assert.equal(sandbox.length,1);
  const direct={...env,VERCEL_PROJECT_ID:'prj_6qKsWAFTiH3G1nUNEvK6qfQudtTk',PROMISES_INTERNAL_APK_LINKS:'true'};
  const directLinks=links(direct);
  assert.equal(directLinks[0].target.package_name,sandbox[0].target.package_name);
  assert.deepEqual(directLinks[0].target.sha256_cert_fingerprints,[sandbox[0].target.sha256_cert_fingerprints[0],'1D:48:D1:50:F2:AD:43:FD:DF:22:07:B4:E0:14:0B:DF:72:5B:45:B8:A9:B2:92:AB:36:5D:BE:C5:2D:B7:53:F3']);
  assert.equal(sandbox[0].target.sha256_cert_fingerprints.length,1);
  assert.deepEqual(links({...direct,VERCEL_ENV:'preview'}),[]);
  assert.deepEqual(links({...direct,VERCEL_PROJECT_ID:'other'}),[]);
  assert.throws(()=>links({...env,ANDROID_APP_LINK_SHA256:sandbox[0].target.sha256_cert_fingerprints[0]}));
});

test('deployed web clients call the versioned API, keeping preview tokens on their host',async()=>{
  const {apiPath}=await import('./web/shared/request.mjs');
  assert.equal(apiPath('/api/live?code=ABC123','console.mypromises.xyz'),'https://api.mypromises.xyz/v1/live?code=ABC123');
  assert.equal(apiPath('/api/cockpit','cockpit.mypromises.xyz'),'https://api.mypromises.xyz/v1/cockpit');
  assert.equal(apiPath('/api/me','ignite-promises-testing.vercel.app'),'/v1/me');
  assert.equal(apiPath('/api/billing','ignite-promises-preview-akinolakings-projects.vercel.app'),'/v1/billing/checkout');
  assert.throws(()=>apiPath('/api/stripeWebhook','app.mypromises.xyz'));
  assert.throws(()=>apiPath('https://example.com/api/me','app.mypromises.xyz'));
});
