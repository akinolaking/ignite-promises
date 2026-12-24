const test=require('node:test');
const assert=require('node:assert/strict');
const {mount}=require('./harness.cjs');
const {journeyPages}=require('../../mobile/journeyPages.mjs');
const {recap}=require('../../modules/journey/index.mjs');

test('all 366 prior-year days remain reachable beyond the first fourteen mobile pages',async()=>{
  const entries=Array.from({length:731},(_,i)=>({
    day:new Date(Date.UTC(2025,11,31-i)).toISOString().slice(0,10),
    ref:'Psalm 46:1',moodId:'worried'
  }));
  let count=0;
  const load=async path=>{
    count++;
    const at=entries.findIndex(e=>path==='/api/me?before='+e.day);
    assert.ok(at>=0);
    const history=entries.slice(at+1,at+31);
    return {adFree:true,sync:true,history,nextBefore:history.length===30?history.at(-1).day:null};
  };
  const loaded=await journeyPages(entries.slice(0,30),entries[29].day,load,'2024-01-01');
  assert.equal(count,24);
  assert.equal(recap(loaded.rows,'previousYear','2025-12-31').count,366);
});

function member({personalise=false,entries=[]}={}){
  return ({url,headers})=>{
    if(url==='/v1/me' || url==='/v1/me?access=1'){
      assert.equal(headers.authorization,'Bearer test-token');
      return Response.json({sync:true,adFree:true,access:'subscription',history:entries,profile:{personalise}});
    }
    assert.fail('Unexpected network call');
  };
}
test('member can select a prior-year recap and the prior 30 days without sharing any words',async t=>{
  const year=new Date().getFullYear()-1;
  const app=await mount(t,{signedIn:true,respond:member({entries:[
    {day:year+'-06-18',ref:'Psalm 46:1',moodId:'worried',reflection:'Do not send this'}
  ]})});
  await app.tap('journey');
  await app.tap('Recap');app.has('My week');
  await app.tap('Last year');
  app.has('1 Jan '+year);
  app.has('31 Dec '+year);
  app.has('You checked in on 1 day');
  await app.tap('Prior 30 days');
  app.has('No check-ins in this period');
  assert.ok(!JSON.stringify(app.calls).includes('Do not send this'));
});
test('signed mobile check-in uses an existing custom label only after opt-in',async t=>{
  const today=new Date();
  const yesterday=new Date(Date.UTC(today.getFullYear(),today.getMonth(),today.getDate()-1)).toISOString().slice(0,10);
  const app=await mount(t,{signedIn:true,respond:member({personalise:true,entries:[
    {day:yesterday,ref:'Psalm 147:3',moodId:'sad',context:{moodIds:['sad'],ownFeeling:'my lavender garden'}}
  ]})});
  await app.tap('Check in');await app.tap('Type it out');
  await app.input('my lavender garden');
  await app.tap('Find my feeling');
  app.has('Does this feel right?'); app.has('Sad');
  assert.ok(!JSON.stringify(app.calls).includes('my lavender garden'));
});

test('signed mobile check-in leaves the ranking unchanged with personalisation off',async t=>{
  const today=new Date();
  const yesterday=new Date(Date.UTC(today.getFullYear(),today.getMonth(),today.getDate()-1)).toISOString().slice(0,10);
  const app=await mount(t,{signedIn:true,respond:member({personalise:false,entries:[
    {day:yesterday,ref:'Psalm 147:3',moodId:'sad',context:{moodIds:['sad'],ownFeeling:'my lavender garden'}}
  ]})});
  await app.tap('Check in');await app.tap('Type it out');
  await app.input('my lavender garden');
  await app.tap('Find my feeling');
  app.has('Name it in your words');assert.ok(!app.screen().includes('Does this feel right?'));
});
