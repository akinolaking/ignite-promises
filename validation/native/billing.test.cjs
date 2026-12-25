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
        return Response.json({proEnabled:true,access:'subscription',adFree:true,history:[],profile:{name:'Ella'},sync:true});
      }
      assert.equal(url,'/v1/billing/checkout');
      return Response.json(billing);
    };
    const {tap,has,screen,calls,links}=await mount(t,{signedIn:true,respond,platform});
    await tap('you');await tap('Account settings');
    await tap('Plan and billing');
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
    has('Check both subscriptions');
    assert.ok(!screen().includes('<script>'));
    assert.ok(!screen().includes('Manage with Google Play'));
    await tap('Refresh access');
    assert.ok(!screen().includes('Check both subscriptions'));
  });
}

test('a stale paid response cannot re-open access after the end of the paid period',async t=>{
  const respond=()=>Response.json({proEnabled:true,access:'subscription',adFree:true,history:[],profile:{name:'Ella'},
    sync:true,proUntil:new Date(Date.now()-60000).toISOString()});
  const {tap,has}=await mount(t,{signedIn:true,respond,platform:'android'});
  await tap('you');await tap('Account settings');
  await tap('Plan and billing');
  has('Free plan');
  await tap('Refresh access');
  has('Free plan');
});

test('Free comparison and Pro feature details never start purchases or claim a restore',async t=>{
  const {tap,has,screen,calls,links}=await mount(t,{signedIn:true,platform:'android',width:320,fontScale:1.6,
    respond:({url})=>{
      if(url==='/v1/billing/checkout')return Response.json({plan:'free',ready:true,providers:['stripe'],
        amount:99999,currency:'USD',url:'https://unrelated.invalid/pay'});
      assert.ok(['/v1/me','/v1/me?access=1'].includes(url));
      return Response.json({proEnabled:true,access:'free',adFree:false,history:[],profile:{},sync:true});
    }});
  await tap('you');await tap('Account settings');
  await tap('Plan and billing');
  await tap('Plan details');
  for(const feature of ['Promises Free','30 days','All days','140','2,000','Text or voice','Recaps'])has(feature);
  assert.match(screen(),/Check-in Text Text or voice/);
  await tap('Explore Promises Pro');
  has('Revisit any day');
  has('Write a longer reflection');
  has('Speak your check-in');
  assert.doesNotMatch(screen(),/Read the full chapter/);
  assert.doesNotMatch(screen(),/check in by voice|voice check-in|upgrade for voice/i);
  assert.doesNotMatch(screen(),/checkout|continue to google play|99999|stripe|restor|unrelated/i);
  await tap('Compare with Free');
  has('Promises Free');
  await tap('Explore Promises Pro');
  await tap('Refresh access');
  assert.equal(calls.at(-1).url,'/v1/me?access=1');
  has('Free plan');
  assert.doesNotMatch(screen(),/Pro is active|Revisit any day/);
  assert.ok(calls.every(c=>c.method==='GET'));
  assert.deepEqual(links,[]);
});

test('pending, reversed, mismatched and expired plans never grant access from the billing summary',async t=>{
  let billing={plan:'free',pending:true,manager:'paystack'};
  const {tap,has,screen,calls,links}=await mount(t,{signedIn:true,platform:'android',
    respond:({url})=>{
      if(url==='/v1/billing/checkout')return Response.json(billing);
      assert.ok(['/v1/me','/v1/me?access=1'].includes(url));
      return Response.json({proEnabled:true,access:'free',adFree:false,history:[],profile:{},sync:true});
    }});
  await tap('you');await tap('Account settings');
  await tap('Plan and billing');
  await tap('Plan details');
  has('Payment pending');
  has('Managed with Paystack');
  for(const [data,message] of [
    [{plan:'free',state:'revoked',pending:true},'Payment reversed'],
    [{plan:'free',retry:true},'Verification is delayed'],
    [{plan:'free',awaitingEvent:true},'Please don’t pay again'],
    [{plan:'pro',manager:'stripe'},'Check your access'],
    [{plan:'pro',until:new Date(Date.now()-86400000).toISOString()},'Check your access'],
    [{plan:'unknown',manager:'googleplay'},'Couldn’t verify your plan']
  ]){
    billing=data;
    await tap('Check plan again');
    has(message);
    assert.doesNotMatch(screen(),/Pro is active|Open my Journey|Manage with Google Play|Explore Promises Pro/);
  }
  await tap('Back to account');
  has('Plan details');
  assert.ok(calls.every(c=>c.method==='GET'));
  assert.deepEqual(links,[]);
});

test('active access shows the confirmed end date and never labels a quote as a renewal',async t=>{
  const until=new Date(Date.now()+86400000).toISOString();
  let billing={plan:'pro',manager:'stripe',state:'active',until,endsAtPeriod:true,amount:88888};
  const {tap,has,screen,links}=await mount(t,{signedIn:true,platform:'android',respond:({url})=>{
    if(url==='/v1/billing/checkout')return Response.json(billing);
    assert.equal(url,'/v1/me');
    return Response.json({proEnabled:true,access:'subscription',adFree:true,history:[],profile:{},sync:true,proUntil:until});
  }});
  await tap('you');await tap('Account settings');
  await tap('Plan and billing');
  await tap('Plan details');
  has('Promises Pro is active');
  has('Managed with Stripe');
  has('Access through');
  has('Your subscription ends after this period.');
  assert.doesNotMatch(screen(),/88888|renewal|Manage with Google Play/);
  billing={...billing,until:new Date(Date.now()-1000).toISOString()};
  await tap('Check plan again');
  has('Check your access');
  assert.doesNotMatch(screen(),/Pro is active|Open my Journey|Access through|ends after this period/);
  assert.deepEqual(links,[]);
});
