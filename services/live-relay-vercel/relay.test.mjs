import assert from 'node:assert/strict';
import test from 'node:test';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {WebSocket} from 'ws';
import {signer,deployedConfig} from './protocol.mjs';
import {connectCoordinator} from './coordinator.mjs';
import {createAdapter} from './adapter.mjs';
import {grant as apiGrant,verify as apiVerify} from '../../server/modules/live/relay.mjs';
test('protocol matches API and rejects cross-project and cross-environment tickets',()=>{
  const key=randomBytes(32).toString('hex'),code='ABC123',stream=randomUUID(),visitor=randomUUID(),now=Date.now();
  for(const env of ['production','test']){const sign=signer(key,env);assert.equal(sign.issue('listen',code,stream,visitor,now),apiGrant(key,'listen',code,stream,visitor,now,env));assert.equal(apiVerify(key,'listen',code,stream,sign.issue('listen',code,stream,visitor,now),now,env),visitor);}
  assert.equal(signer(key,'production').verify('phone',code,stream,signer(key,'test').issue('phone',code,stream)),null);
  assert.equal(deployedConfig({LIVE_RELAY_ENV:'test',LIVE_RELAY_ENABLED:'true'}),null);
});
test('independent relay instances share Redis pubsub, actual FFmpeg, admission, bounded capacity, renewal and revocation',{timeout:30000},async t=>{
  const port=17500+Math.floor(Math.random()*1000),binary=process.env.REDIS_TEST_BINARY||'redis-server';
  const redis=spawn(binary,['--port',String(port),'--bind','127.0.0.1','--save','','--appendonly','no'],{stdio:['ignore','pipe','pipe']});t.after(()=>redis.kill());
  await new Promise((resolve,reject)=>{redis.on('error',reject);redis.on('exit',()=>reject(Error('Redis exited')));redis.stdout.on('data',d=>{if(String(d).includes('Ready to accept connections'))resolve();});});
  const config={url:'redis://127.0.0.1:'+port,environment:'test',maxPublishers:1,maxListeners:2};
  const busA=await connectCoordinator(config),busB=await connectCoordinator(config);t.after(()=>{busA.close();busB.close();});
  const key=randomBytes(32).toString('hex'),sign=signer(key,'test'),code='ABC123',stream=randomUUID(),visitor=randomUUID();
  let active=true,revoked=[];
  const probe=async(_,opts)=>{const body=JSON.parse(opts.body);assert.equal(sign.verify('probe',body.code,body.stream,body.token),'-');return Response.json({active,revoked});};
  const a=createAdapter({environment:'test',key,bus:busA,fetcher:probe,probeMs:350,batchMs:100,windowMs:2500});
  const b=createAdapter({environment:'test',key,bus:busB,fetcher:probe,probeMs:350,batchMs:100,windowMs:2500});
  a.listen(0,'127.0.0.1');b.listen(0,'127.0.0.1');await Promise.all([once(a,'listening'),once(b,'listening')]);t.after(async()=>{await Promise.all([a.shutdown(),b.shutdown()]);});
  const host=(server)=>'127.0.0.1:'+server.address().port;
  const socket=(server,token=sign.issue('phone',code,stream))=>new WebSocket('ws://'+host(server)+'/v1/'+code+'/'+stream+'.pcm',{headers:{Authorization:'Basic '+Buffer.from('source:'+token).toString('base64')}});
  const link=(id)=>'http://'+host(b)+'/v1/'+code+'/'+stream+'.mp3?ticket='+sign.issue('listen',code,stream,id);
  const pcm=Buffer.alloc(9600);for(let i=0;i<pcm.length/2;i++)pcm.writeInt16LE(Math.round(5000*Math.sin(i*2*Math.PI*440/48000)),2*i);
  async function start(server){const ws=socket(server);ws.on('error',()=>{});t.after(()=>ws.terminate());await new Promise((resolve,reject)=>{ws.on('message',d=>{if(JSON.parse(d).type==='ready')resolve();});ws.on('close',()=>reject(Error('socket closed')));});let live=false;ws.on('message',d=>{if(JSON.parse(d).type==='onAir')live=true;});const timer=setInterval(()=>{if(ws.readyState===WebSocket.OPEN)ws.send(pcm);},100);ws.on('close',()=>clearInterval(timer));for(let n=0;n<20&&!live;n++)await wait(100);assert.ok(live);return ws;}
  const pub=await start(a);const wrong=socket(a,signer(key,'production').issue('phone',code,stream));wrong.on('error',()=>{});const [,response]=await once(wrong,'unexpected-response');assert.equal(response.statusCode,403);response.resume();
  const contested=socket(b);contested.on('error',()=>{});const [closeCode]=await once(contested,'close');assert.equal(closeCode,4009);
  const first=await fetch(link(visitor));assert.equal(first.status,200);const reader=first.body.getReader();const data=Buffer.from((await reader.read()).value);assert.ok(data[0]===255&&(data[1]&224)===224);
  assert.equal((await fetch(link(visitor))).status,409);
  const second=await fetch(link(randomUUID()));assert.equal(second.status,200);
  assert.equal((await fetch(link(randomUUID()))).status,503);
  const planned=once(pub,'close');const [renewCode]=await planned;assert.equal(renewCode,4001);
  await reader.cancel().catch(()=>{});await second.body.cancel().catch(()=>{});
  await wait(150);
  const renewed=await start(b);const fresh=await fetch(link(visitor));assert.equal(fresh.status,200);const f=fresh.body.getReader();assert.ok((await f.read()).value.length>0);
  revoked=[visitor];await wait(500);await f.cancel().catch(()=>{});
  assert.equal((await fetch(link(visitor))).status,404);
  active=false;await once(renewed,'close');assert.equal((await fetch(link(randomUUID()))).status,404);
});

test('Marketplace Redis alias is opt-in and isolated to the exact test project',()=>{
  const env={LIVE_RELAY_ENV:'test',LIVE_RELAY_ENABLED:'true',LIVE_RELAY_KEY:'a'.repeat(64),VERCEL_ENV:'production',VERCEL_PROJECT_ID:'prj_CDcoTuy288l08trCeuelWMoBxEcw',REDIS_URL:'rediss://default:fixture@redis.invalid:6379'};
  assert.equal(deployedConfig(env),null);
  assert.equal(deployedConfig({...env,LIVE_RELAY_MARKETPLACE_REDIS:'true'}).redisURL,env.REDIS_URL);
  assert.equal(deployedConfig({...env,LIVE_RELAY_MARKETPLACE_REDIS:'true',VERCEL_PROJECT_ID:'other'}),null);
  assert.equal(deployedConfig({...env,LIVE_RELAY_MARKETPLACE_REDIS:'true',LIVE_RELAY_ENV:'production',VERCEL_PROJECT_ID:'prj_rdvLqOeH3i91SRlRtFPBGLEyzKDv'}),null);
  assert.equal(deployedConfig({...env,LIVE_RELAY_MARKETPLACE_REDIS:'true',REDIS_URL:'redis://default:fixture@redis.invalid:6379'}),null);
});

test('production Marketplace Redis alias requires exact production relay project and independent opt-in',()=>{
  const env={LIVE_RELAY_ENV:'production',LIVE_RELAY_ENABLED:'true',LIVE_RELAY_KEY:'b'.repeat(64),VERCEL_ENV:'production',VERCEL_PROJECT_ID:'prj_rdvLqOeH3i91SRlRtFPBGLEyzKDv',REDIS_URL:'rediss://default:fixture@redis.invalid:6379',LIVE_RELAY_MARKETPLACE_REDIS:'true'};
  assert.equal(deployedConfig(env),null);
  const approved={...env,PROMISES_VERCEL_RELAY_PRODUCTION:'true'};
  assert.equal(deployedConfig(approved).redisURL,env.REDIS_URL);
  assert.equal(deployedConfig({...approved,VERCEL_PROJECT_ID:'other'}),null);
  assert.equal(deployedConfig({...approved,LIVE_RELAY_MARKETPLACE_REDIS:'false'}),null);
  assert.equal(deployedConfig({...approved,REDIS_URL:'redis://default:fixture@redis.invalid:6379'}),null);
  assert.equal(deployedConfig({...approved,LIVE_RELAY_REDIS_URL:'rediss://default:fixture@override.invalid:6379'}).redisURL,'rediss://default:fixture@override.invalid:6379');
});
