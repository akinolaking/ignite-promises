import test from 'node:test';
import assert from 'node:assert/strict';
import {spiritualVault,addPrayer,changePrayer,putRhythm} from './spiritualRhythms.mjs';
import {spiritualSync,sharedPayload,syncStatus} from './spiritual-sync.mjs';
const day='2026-12-26';
const store=()=>{
  const storage=new Map();
  return {getItemAsync:async key=>storage.get(key),setItemAsync:async(key,value)=>{storage.set(key,value);},deleteItemAsync:async key=>{storage.delete(key);}};
};
const fakeCloud=()=>{
  let revision='new',data=null,count=0,requests=[];
  const next=()=>revision='00000000-0000-0000-0000-'+String(++count).padStart(12,'0');
  const api=async(path,method,body)=>{
    assert.equal(path,'/api/spiritualState');
    requests.push({method,body});
    if(method==='DELETE'){data=null;next();}
    if(method==='POST'){
      if(body.expectedRevision!==revision)throw Object.assign(Error('conflict'),{status:409});
      data=structuredClone(body.data);next();
    }
    return {revision,data:structuredClone(data)};
  };
  return {api,requests,read:()=>({revision,data}),change:value=>{data=value;next();}};
};
function edit(vault,action){
  return vault.change(prev=>({...action(prev),sync:{...syncStatus(prev),dirty:syncStatus(prev).enabled}}));
}
test('backup is not contacted until consent; offline changes queue, reconcile and preserve local-only focus/reminder permission',async()=>{
  const vault=spiritualVault(store(),'user_a'),cloud=fakeCloud();let online=true;
  const sync=spiritualSync({vault,api:cloud.api,online:()=>online});
  await vault.change(s=>({...addPrayer(s,'a','Private','Note',day),focus:['quiet']}));
  await vault.change(s=>putRhythm(s,'Prayer',{remind:true,paused:true}));
  assert.equal(await sync.refresh(),'off');assert.equal(cloud.requests.length,0);
  assert.equal(await sync.enable(),'synced');
  assert.equal(cloud.read().data.prayers[0].body,'Note');
  assert.equal(cloud.read().data.plans[0].remind,false);
  assert.ok(!JSON.stringify(cloud.requests).includes('focus'));
  online=false;
  await edit(vault,s=>changePrayer(s,'a',{update:'Offline update'},day));
  assert.equal(await sync.refresh(),'queued');
  assert.equal(cloud.read().data.prayers[0].updates.length,0);
  online=true;
  assert.equal(await sync.refresh(),'synced');
  assert.equal(cloud.read().data.prayers[0].updates[0].text,'Offline update');
  const otherPhone=spiritualVault(store(),'user_a'),otherSync=spiritualSync({vault:otherPhone,api:cloud.api});
  assert.equal(await otherSync.enable(),'synced');
  const remote=await otherPhone.load();
  assert.equal(remote.prayers[0].updates[0].text,'Offline update');
  assert.deepEqual(remote.focus,[]);
  assert.equal(remote.plans[0].remind,false);
  assert.equal((await vault.load()).plans[0].remind,true);
});
test('stale edits conflict without overwriting either copy, explicit conflict choices, and lost response retry are safe',async()=>{
  const cloud=fakeCloud(),a=spiritualVault(store(),'user'),b=spiritualVault(store(),'user');
  const one=spiritualSync({vault:a,api:cloud.api}),two=spiritualSync({vault:b,api:cloud.api});
  await a.change(s=>addPrayer(s,'p','Private','Start',day));await one.enable();await two.enable();
  await edit(a,s=>changePrayer(s,'p',{update:'Device one'},day));await one.refresh();
  await edit(b,s=>changePrayer(s,'p',{update:'Device two'},day));
  assert.equal(await two.refresh(),'conflict');
  assert.equal((await b.load()).prayers[0].updates[0].text,'Device two');
  assert.equal(cloud.read().data.prayers[0].updates[0].text,'Device one');
  assert.equal(await two.resolve('cloud'),'synced');
  assert.equal((await b.load()).prayers[0].updates[0].text,'Device one');
  await edit(b,s=>changePrayer(s,'p',{update:'Latest'},day));
  let lost=true;
  const flaky=spiritualSync({vault:b,api:async(...args)=>{
    const result=await cloud.api(...args);if(args[1]==='POST'&&lost){lost=false;throw Error('lost response');}return result;
  }});
  assert.equal(await flaky.refresh(),'queued');
  assert.equal(await flaky.refresh(),'synced');
  assert.equal(cloud.read().data.prayers[0].updates[0].text,'Latest');
});
test('offline disable queues cloud removal, leaves local data, prevents stale recreation and stops uploads',async()=>{
  const cloud=fakeCloud(),a=spiritualVault(store(),'user'),b=spiritualVault(store(),'user');let online=true;
  const one=spiritualSync({vault:a,api:cloud.api,online:()=>online}),two=spiritualSync({vault:b,api:cloud.api});
  await a.change(s=>addPrayer(s,'p','Private','Start',day));await one.enable();await two.enable();
  online=false;
  assert.equal(await one.disable(),'revocation-pending');
  assert.equal(syncStatus(await a.load()).enabled,false);
  assert.equal((await a.load()).prayers.length,1);
  online=true;assert.equal(await one.refresh(),'off');assert.equal(cloud.read().data,null);
  await edit(b,s=>changePrayer(s,'p',{update:'Old device'},day));
  assert.equal(await two.refresh(),'conflict');assert.equal(cloud.read().data,null);
  assert.equal(await two.resolve('cloud'),'revoked');assert.equal((await b.load()).prayers.length,1);
  assert.equal(syncStatus(await b.load()).enabled,false);
});
test('an account change while a request is pending never writes the next account or acknowledges stale consent',async()=>{
  const cloud=fakeCloud(),a=spiritualVault(store(),'user_a');let active=true,release;
  await a.change(s=>addPrayer(s,'p','Private','Start',day));
  const sync=spiritualSync({vault:a,current:()=>active,api:(...args)=>new Promise(r=>release=()=>cloud.api(...args).then(r))});
  const task=sync.enable();
  for(let i=0;i<10&&!release;i++)await new Promise(r=>setImmediate(r));
  assert.equal(typeof release,'function');active=false;release();
  assert.equal(await task,'offline');
  assert.equal(syncStatus(await a.load()).enabled,false);
  assert.equal(cloud.read().data,null);
});
