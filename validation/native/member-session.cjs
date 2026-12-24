const assert=require('node:assert/strict');
const {mount}=require('./harness.cjs');

// Exercise the same account lookup and consent gate as a returning member.
// Only the external requests are stubbed. A write needs explicit opt-in.
async function mountMember(t,{save=false,...options}={}) {
  const app=await mount(t,{...options,signedIn:true,respond:({url,method,body,headers})=>{
    if(/^\/v1\/media\?id=[a-z0-9-]+$/.test(url)){
      assert.equal(method,'GET');assert.equal(body,undefined);
      assert.equal(headers.authorization,undefined);
      return Response.json({},{status:503});
    }
    assert.equal(headers.authorization,'Bearer test-token');
    if(method==='GET'&&url==='/v1/me')return Response.json({
      sync:true,access:'free',adFree:false,profile:{name:'Ada',age:24,gender:'undisclosed'},history:[],journalLimit:140});
    if(method==='GET'&&url==='/v1/operations')return Response.json({
      version:'v1',consent:{version:'v1'},ministers:[],requests:[]});
    if(save&&url==='/v1/entries'&&method==='POST')return Response.json({...body,createdAt:new Date().toISOString()});
    assert.fail('Unexpected request '+method+' '+url);
  }});
  assert.deepEqual(app.calls.map(call=>call.url),['/v1/me','/v1/operations']);
  app.has('How are you feeling?');
  return app;
}

module.exports={mountMember};
