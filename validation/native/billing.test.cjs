const test=require('node:test');
const assert=require('node:assert/strict');
const {mount}=require('./harness.cjs');

for (const platform of ['android','ios']) {
  test(platform+' plan details are opt-in and never use a destination supplied by the network',async t=>{
    let billing={plan:'pro',manager:'googleplay',until:new Date(Date.now()+86400000).toISOString(),
      url:'https://unrelated.invalid/pay',state:'active'};
    const respond=({url,headers,method})=>{
      assert.equal(headers.authorization,'Bearer test-token');
      assert.equal(method,'GET');
      if (url==='/v1/me' || url==='/v1/me?access=1') {
        return Response.json({access:'subscription',adFree:true,history:[],profile:{name:'Ella'},sync:true});
      }
      assert.equal(url,'/v1/billing/checkout');
      return Response.json(billing);
    };
    const {tap,has,screen,calls,links}=await mount(t,{signedIn:true,respond,platform});
    await tap('Your account');
    has('Plan details');
    assert.equal(calls.filter(r=>r.url==='/v1/billing/checkout').length,0);
    await tap('Plan details');
    has('Managed with Google Play');
    has('Access through');
    if (platform==='android') {
      await tap('Manage with Google Play');
      assert.deepEqual(links,['https://play.google.com/store/account/subscriptions?sku=promises_pro&package=com.onenetservers.ignitepromises']);
    } else assert.ok(!screen().includes('Manage with Google Play'));
    billing={plan:'pro',manager:'<script>',conflict:true};
    await tap('Check plan again');
    has('Two sources');
    assert.ok(!screen().includes('<script>'));
    assert.ok(!screen().includes('Manage with Google Play'));
    await tap('Refresh access');
    assert.ok(!screen().includes('Two sources'));
  });
}

test('a stale paid response cannot re-open access after the end of the paid period',async t=>{
  const respond=()=>Response.json({access:'subscription',adFree:true,history:[],profile:{name:'Ella'},
    sync:true,proUntil:new Date(Date.now()-60000).toISOString()});
  const {tap,has}=await mount(t,{signedIn:true,respond,platform:'android'});
  await tap('Your account');
  has('Free plan');
  await tap('Refresh access');
  has('Free plan');
});
