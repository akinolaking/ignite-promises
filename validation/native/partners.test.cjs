const test=require('node:test');
const assert=require('node:assert/strict');
const {mount}=require('./harness.cjs');
const linkId='ae863456-654b-43ca-925d-03274a8ec30c';
const visibleLink={owner:true,linkId,name:'Ava',pending:false,unverified:true,expiresAt:new Date(Date.now()+86400000)};
function fixture(link) {
  const version='2026-12-14.2',actions=[];
  let quiet=false;
  async function respond({url,headers,body,method}){
    if(url.startsWith('/v1/media'))return Response.json({}, {status:503});
    assert.equal(headers.authorization,'Bearer test-token');
    if(url.startsWith('/v1/me'))return Response.json({adFree:true,access:'subscription',sync:true,profile:{name:'Ada',age:32,gender:'undisclosed'},history:[],journalLimit:2000});
    if(url==='/v1/operations')return Response.json({version,consent:{version,training:false},requests:[],ministers:[]});
    assert.equal(url,'/v1/partners');
    if(method==='GET')return Response.json({links:quiet?[]:[link],quiet});
    actions.push(body);
    if(body.action==='verify')link.unverified=false;
    if(body.action==='quiet')quiet=true;
    return Response.json({updated:true});
  }
  return {respond,actions};
}
async function manualFeeling({tap},label) {
  await tap('Choose feelings');
  await tap(label);
  await tap('Review my feelings');
}

test('mobile claimant requires eight characters and explicit verification before Ghost Mode is offered',async t=>{
  const {respond,actions}=fixture({...visibleLink});
  const app=await mount(t,{signedIn:true,respond});
  await app.tap('you');await app.tap('Account settings');await app.tap('Prayer partner and Ghost Mode');
  app.has('Is this Ava');
  assert.equal(app.screen().includes('Turn on Ghost Mode'),false);
  await app.input('abc');
  assert.ok(app.disabled('Confirm this friend'));
  await app.input('a1b2c3d4');
  await app.tap('Confirm this friend');
  assert.deepEqual(actions,[{action:'verify',id:linkId,code:'a1b2c3d4'}]);
  app.has('Turn on Ghost Mode');
  await app.tap('End all connections quietly');
  assert.equal(actions.at(-1).action,'quiet');
  app.has('Nobody was notified.');
  assert.equal(app.screen().includes('Ava'),false);
});
test('mobile seven-day permission is optional and skipping sends nothing to the partner',async t=>{
  const {respond,actions}=fixture({...visibleLink,unverified:false});
  const app=await mount(t,{signedIn:true,respond,confirm:false});
  await app.tap('Check in');await manualFeeling(app,'Sad');await app.tap('Open my Promise');
  await app.tap('Share with my prayer partner');
  await app.tap('Agree and share for 7 days');
  assert.match(app.alerts.at(-1).message,/skip any check-in/);
  await app.tap('Skip this check-in');
  assert.equal(typeof app.root.findByProps({accessibilityLabel:'Make a card'}).props.onPress,'function');
  assert.deepEqual(actions,[]);
});
