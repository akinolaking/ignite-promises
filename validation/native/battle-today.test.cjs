const {mount}=require('./harness.cjs');
const test=require('node:test');
const assert=require('node:assert/strict');
const series=require('../../content/today/01.json');
test('Dashboard opens Battle Today, switches days, follows, saves and reopens a separate journal snapshot',async t=>{
 const make=(day,i)=>({...series.days[i],day,id:'card'+i,series:series.title,contributorId:'contributor1',contributor:'Test author',ministry:'Preview'});
 const slots=Array.from({length:7},(_,i)=>{const day='2027-01-0'+(i+1);return {day,locked:i>1,card:i>1?null:make(day,i)}});
 const feed={today:slots[1].day,start:slots[0].day,slots,contributors:[],saved:[],followed:[]};
 const actions=[];
 const app=await mount(t,{signedIn:true,todayEnabled:true,respond:({url,method,body,headers})=>{
  assert.equal(headers.authorization,'Bearer test-token');
  if(url==='/v1/me')return Response.json({sync:true,access:'free',adFree:false,profile:{name:'Ada',age:24,gender:'undisclosed'},history:[],journalLimit:140});
  if(url==='/v1/operations')return Response.json({version:'v1',consent:{version:'v1'},ministers:[],requests:[]});
  if(url==='/v1/today'){
   if(method==='POST'){
    actions.push(body);
    if(body.action==='follow')feed.followed=[body.id];
    if(body.action==='save')feed.saved=[slots[0].card];
   }
   return Response.json(feed);
  }
  assert.fail('Unexpected request '+method+' '+url);
 }});
 app.has('Battle Today');
 for(const label of ['Music','Go live','Pray','Prayer partners','Saved verses','Explore faith','Reminders','Your personal promise'])app.has(label);
 await app.tap('Read Battle Today, '+slots[1].card.title);
 app.has(slots[1].card.title);
 await app.tap('Previous day');
 app.has(slots[0].card.title);
 await app.tap('Subscribe to contributor');
 await app.tap('Read full scripture');
 await app.tap('Continue to prayer');
 await app.tap('Save to Journey');
 assert.deepEqual(actions,[{action:'follow',id:'contributor1'},{action:'save',id:'card0'}]);
 await app.tap('Close Battle Today');
 await app.tap('Journey');
 await app.tap('From Today');
 app.has(slots[0].card.title);
 assert.ok(!app.calls.some(c=>c.url==='/v1/entries'));
});
