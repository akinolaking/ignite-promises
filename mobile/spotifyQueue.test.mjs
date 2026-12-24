import test from 'node:test';
import assert from 'node:assert/strict';
import {readings,localMedia} from '../modules/recommendations/index.mjs';
import {buildListeningList,musicPlan,findSong,featuredSongs,formatDuration} from './spotifyQueue.mjs';

const direct=i=>'https://open.spotify.com/track/'+String(i).padStart(22,'0');
function reply(url,i,durationMs){
  const key=url.split('=')[1];
  const item=readings.find(r=>r.key===key);
  return {...localMedia(item),sources:{music:'spotify'},spotifyUrl:direct(i),durationMs};
}

test('confirmed passage, saved journal entry and restored player keep the same choices',()=>{
  for(const row of readings){
    const moment={...row,moodIds:[row.id],prayer:'A personal prayer'};
    const plan=musicPlan(moment);
    const restored=musicPlan({moodId:row.id,ref:row.ref,context:{prayer:moment.prayer,moodIds:[row.id]}});
    assert.deepEqual(plan,restored);
    assert.equal(plan.keys[0],row.key);
    assert.equal(findSong('spotify:'+row.song).title,row.song);
    assert.equal(new Set(plan.keys).size,plan.keys.length);
    assert.ok(plan.keys.length<=5);
    assert.doesNotMatch(JSON.stringify(plan),/personal prayer/);
  }
  assert.ok(featuredSongs.every(item=>/^https:\/\/open\.spotify\.com\/track\/[a-zA-Z0-9]{22}$/.test(item.link)));
  assert.equal(findSong('spotify:Still - Live').title,'Still');
  assert.equal(musicPlan({moodId:'lost',ref:'unrelated'}).first,null);
});

test('queue sums milliseconds without rounding, preserves priority, and skips overlong tracks',async()=>{
  const plan=musicPlan(readings[0]);
  const calls=[];
  const result=await buildListeningList(plan,(url,method,data)=>{
    calls.push([url,method,data]);
    return reply(url,calls.length,[900000-250000,250001,249999,1,150000][calls.length-1]);
  });
  assert.deepEqual(calls,plan.keys.map(key=>['/api/media?id='+key,'GET',undefined]));
  assert.equal(result.durationMs,900000);
  assert.equal(formatDuration(result.durationMs),'15:00');
  assert.deepEqual(result.items.map(i=>i.link),[direct(1),direct(3),direct(4)]);
});

test('missing duration, search links, bad providers, duplicate tracks and cancelled requests cannot extend a list',async()=>{
  const plan=musicPlan(readings[0]);
  let i=0;
  const result=await buildListeningList(plan,url=>{
    const row=reply(url,1,152000);
    return {...row,...[{}, {}, {spotifyUrl:'https://evil.invalid/'},{durationMs:-10},{sources:{music:'catalogue'}}][i++]};
  });
  assert.equal(result.items.length,1);
  assert.equal(result.durationMs,152000);
  for(const extra of [{durationMs:undefined},{durationMs:NaN},{durationMs:0},{durationMs:900001},
    {durationMs:24.5},{durationMs:'150000'},{spotifyUrl:'https://open.spotify.com/search/foo'}]){
    const next=await buildListeningList(plan,url=>({...reply(url,1,200000),...extra}));
    assert.equal(next.items.length,0);
  }
  const signal=new AbortController();
  signal.abort();
  assert.equal(await buildListeningList(plan,()=>{throw Error('offline');},signal.signal),undefined);
});
