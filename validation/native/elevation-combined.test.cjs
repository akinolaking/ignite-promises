const test=require('node:test');
const assert=require('node:assert/strict');
const {act}=require('react-test-renderer');
const {mount}=require('./harness.cjs');
const profileEnv=require('../../mobile/eas.json').build['elevation-device'].env;
const environment={...profileEnv,EXPO_PUBLIC_BUILD_CHANNEL:undefined,EXPO_PUBLIC_API_URL:'https://promises.invalid',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake'};
test('all non-AI elevation flags coexist at the real entry point; Bible bookmarks feed only private Journey facts', async t=>{
 let profile={name:'Ada',age:35,gender:'undisclosed',country:'GB'},unread=1;
 const notification={id:'a'.repeat(64),kind:'checkin',at:'2026-12-25T12:00:00Z',read:false,title:'Check-in saved',detail:'Your check-in is saved in Journey.',destination:'journey'};
 const respond=({url,method,body,headers})=>{
  if(url.startsWith('/v1/me')){
   if(method==='PUT'){profile={...profile,...body.profile};return Response.json({profile});}
   return Response.json({sync:true,adFree:true,access:'included',proEnabled:false,profile,profileCountry:true,history:[],journalLimit:2000});
  }
  if(url==='/v1/operations')return Response.json({version:'v1',consent:{version:'v1'},ministers:[],requests:[]});
  if(url==='/v1/notifications'){
   assert.equal(headers.authorization,'Bearer test-token');
   if(method==='POST')unread=0;
   return Response.json({items:[{...notification,read:!unread}],unread,next:null});
  }
  if(url==='/v1/media?edition=NKJV&access=1')return Response.json({edition:'NKJV',available:false,onlineOnly:true});
  if(url.startsWith('/v1/today')||url.startsWith('/v1/media'))return Response.json({}, {status:503});
  if(url==='/v1/partners')return Response.json({links:[]});
  if(url==='/v1/prayerShares')return Response.json({shares:[]});
  throw Error('Unexpected '+method+' '+url);
 };
 const app=await mount(t,{signedIn:true,environment,respond});
 for(const label of ['Music','Go live','Pray','Prayer partners','Saved verses','Explore faith','Reminders','Your personal promise','Quiet time','Spiritual rhythms','Psalm 56:3 · BSB']) app.has(label);
 await app.tap('Notifications · 1 unread');await app.tap('Mark all read');await app.tap('Back');
 await app.tap('Saved verses');await app.tap('Search');await app.input('John 3:16');await app.tap('Find verses');await app.tap('John 3:16 · BSB');
 await app.tap('John 3:16');await app.tap('Save');await app.tap('Note');await app.input('Private Bible note must not enter Journey summary');await app.tap('Save note');for(let i=0;i<4&&!app.screen().includes('Your personal promise');i++)await app.back();
 await app.tap('journey');await app.tap('Journey insights');
 const toggle=app.root.findAllByType('Switch').find(n=>n.props.accessibilityLabel==='Show private Journey insights');
 await act(async()=>toggle.props.onValueChange(true));await act(async()=>{await new Promise(r=>setImmediate(r));});
 app.has('John 3:16 · BSB');assert.doesNotMatch(app.screen(),/Private Bible note must not enter Journey summary/);
 await app.tap('Open saved Bible verses');app.has('John 3:16');for(let i=0;i<4&&app.screen().includes('My Scripture');i++)await app.back();
 await app.changeIdentity('other');await app.tap('journey');await app.tap('Journey insights');
 const next=app.root.findAllByType('Switch').find(n=>n.props.accessibilityLabel==='Show private Journey insights');await act(async()=>next.props.onValueChange(true));await act(async()=>{await new Promise(r=>setImmediate(r));});
 assert.doesNotMatch(app.screen(),/John 3:16|Private Bible note/);
});
