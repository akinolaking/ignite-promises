const test=require('node:test');
const assert=require('node:assert/strict');
const {mount}=require('./harness.cjs');
const {books,bible,step,valid,search}=require('../../mobile/webu/index.mjs');
test('all WEB Updated chapters can be visited in both directions and references resolve',()=>{
  assert.equal(books.length,66);
  assert.equal(Object.values(bible).flat().length,1189);
  assert.equal(Object.values(bible).flat(2).length,31098);
  let last=null;
  for(const [b,name] of books.entries())for(const [c,rows] of bible[name].entries()){
    assert.deepEqual(step([b,c],-1),last);
    if(last)assert.deepEqual(step(last,1),[b,c]);
    last=[b,c];assert.ok(rows.length);
    const seen=new Set();
    for(const [v,text] of rows){
      assert.ok(valid([b,c,v])&&text.trim().length);
      assert.equal(seen.has(v),false);seen.add(v);
    }
  }
  assert.equal(step(last,1),null);
  assert.deepEqual(search('John 3:16'),[[42,2,16]]);
  assert.deepEqual(search('Psalm 56:3'),[[18,55,3]]);
  assert.equal(search('God').length,60);
  assert.equal(search('John 500:1').length,0);
});
const respond=()=>Response.json({proEnabled:false,access:'included',adFree:true,history:[],profile:{name:'Ella'},sync:true});
test('included member reaches saved Scripture from Today and You, reads offline and sees no billing prompt',async t=>{
  const app=await mount(t,{signedIn:true,respond,platform:'android'});
  const {tap,has,screen,input,calls,back}=app;
  const before=calls.length;
  await tap('Saved verses');has('Tap the star');
  await tap('Search');await input('John 3:16');await tap('Find verses');await tap('John 3:16');
  has('For God so loved');await tap('Save John 3:16');await tap('Next chapter');has('John 4');
  await tap('History');has('John 3:16');await tap('Clear reading history');has('Chapters you read');
  await tap('Saved');has('John 3:16');await back();
  assert.equal(calls.length,before);
  await tap('You');await tap('Saved verses');has('John 3:16');await tap('John 3:16');
  await tap('Remove John 3:16');await tap('Saved');has('Tap the star');await back();
  await tap('Account settings');assert.doesNotMatch(screen(),/Plan and billing|Promises Pro|everything free/i);
  await tap('Done');await tap('today');await tap('Check in');await tap('Use voice');has('Tap to speak');
});
test('Bible tab browses by book and chapter even with Pro limits enabled',async t=>{
  const app=await mount(t,{signedIn:true,respond:()=>Response.json({proEnabled:true,access:'free',adFree:false,history:[],profile:{},sync:true})});
  await app.tap('Bible');await app.tap('Browse the Bible');await app.tap('Genesis');await app.tap('1');
  app.has('In the beginning, God created');await app.tap('Next chapter');app.has('Genesis 2');
  await app.tap('Previous chapter');app.has('Genesis 1');assert.equal(app.calls.length,1);
});
