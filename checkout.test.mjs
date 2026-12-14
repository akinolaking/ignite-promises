// HTTP responses below are synthetic provider fixtures. The actual route,
// provider, signature, reconciliation, SQL and row policies run in this suite.
// npm ci --prefix validation/native installs the optional PostgreSQL harness.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createBilling } from './server/modules/billing/index.mjs';
import { Problem } from './server/shared/errors.mjs';

const random = () => randomBytes(20).toString('hex');
const env = {
  VERCEL_ENV:'preview', VERCEL_URL:'promises.preview.test',
  STRIPE_SECRET_KEY:'sk_test_' + random(), STRIPE_WEBHOOK_SECRET:'whsec_' + random(),
  PAYSTACK_SECRET_KEY:'sk_test_' + random(), PAYSTACK_WEBHOOK_SECRET:'whsec_' + random()
};
const principal = userId => ({ userId, adFree:false, access:'free' });
const authenticate = async ({authorization}) => {
  if (!authorization) throw new Problem(401, 'Sign in');
  return principal(authorization);
};
function call({routes}) {
  return async (key, method, body, userId, headers = {}) => {
    let code, data;
    await routes[key]({
      method, body, rawBody:() => body,
      headers:{'content-type':'application/json', authorization:userId, ...headers}
    }, {
      setHeader() {}, status(status) {code = status; return this;}, json(result) {data = result;}
    });
    return {code, data};
  };
}
function signature(provider, raw, time = Math.floor(Date.now()/1000)) {
  const stripe = provider === 'stripe';
  const method = stripe ? 'sha256':'sha512';
  const key = stripe ? env.STRIPE_WEBHOOK_SECRET:env.PAYSTACK_WEBHOOK_SECRET;
  const sig = createHmac(method,key).update(time + '.').update(raw).digest('hex');
  return {[provider+'-signature']:'t='+time+',v1='+(stripe?'':'whk_fixture:')+sig};
}

test('checkout fails closed on missing migration, live keys, production, and client prices', async () => {
  const options = { authenticate, connect:() => {throw new Error('private');} };
  const req = call(createBilling({ ...options, env }));
  assert.equal((await req('billing','GET')).code,401);
  assert.equal((await req('billing','GET',null,'u')).data.ready,false);
  assert.equal((await req('billing','POST',{provider:'stripe',amount:1},'u')).code,400);
  assert.equal((await req('billing','POST',{provider:'invalid'},'u')).code,400);
  for (const disabled of [
    {...env,VERCEL_ENV:'production'},
    {...env,APP_ORIGIN:'https://mypromises.xyz'},
    {...env,STRIPE_SECRET_KEY:'sk_live_'+random(),PAYSTACK_SECRET_KEY:''}
  ]) {
    const request = call(createBilling({...options,env:disabled}));
    assert.equal((await request('billing','POST',{provider:'stripe'},'u')).code,503);
    assert.deepEqual((await request('billing','GET',null,'u')).data.providers,[]);
  }
});

test('webhooks require the original body, correct signature and fresh timestamp', async () => {
  const req = call(createBilling({env,authenticate}));
  const raw = Buffer.from('{ "type": "unknown" }');
  for (const provider of ['stripe','paystack']) {
    const request = (body, headers) => req(provider+'Webhook','POST',body,null,headers);
    const good = signature(provider,raw);
    assert.equal((await request(raw,good)).code,200);
    assert.equal((await request(raw,signature(provider,raw,1e9))).code,400);
    assert.equal((await request(JSON.parse(raw),good)).code,400);
    assert.equal((await request(raw.toString().trim()+' ',good)).code,400);
    assert.equal((await request(raw,{})).code,400);
  }
  const legacy = {'x-paystack-signature':createHmac('sha512',env.PAYSTACK_SECRET_KEY).update(raw).digest('hex')};
  assert.equal((await req('paystackWebhook','POST',raw,null,legacy)).code,400);
  const old = call(createBilling({env:{...env,PAYSTACK_WEBHOOK_SECRET:null},authenticate}));
  assert.equal((await old('paystackWebhook','POST',raw,null,legacy)).code,200);
});

const other = createRequire(new URL('./validation/native/package.json',import.meta.url));
let PGlite;
try { ({PGlite} = other('@electric-sql/pglite')); }
catch (error) {if (error.code !== 'MODULE_NOT_FOUND') throw error;}

test('isolated PostgreSQL checkouts and signed provider events', {
  skip: PGlite ? false : 'Install validation/native dependencies to exercise the PostgreSQL policies'
}, async t => {
  const db = new PGlite();
  t.after(() => db.close());
  for (const name of ['schema','live','production','billing','billing']) {
    await db.exec(await readFile(new URL('./db/'+name+'.sql',import.meta.url),'utf8'));
  }
  await db.exec('SET ROLE promises_runtime');
  const connect = ({userId}) => (parts,...values) => db.transaction(async tx => {
    await tx.query("SELECT public.promises_set_context($1, '', '')",[userId]);
    const sql = parts.map((p,i) => i?'$'+i+p:p).join('');
    return (await tx.query(sql,values)).rows;
  });
  const user = 'user_fixture_app';
  const stripe = {provider:'stripe'}, paystack = {provider:'paystack'};
  let starts = 0, plans = 0, stripeSession, tx, paid = false, blocked = false;
  const plan = {domain:'test',amount:299,currency:'USD',interval:'monthly',id:27,plan_code:'PLN_example'};
  const pay = data => Response.json({status:true,data});
  const fetcher = async (url, options) => {
    const path = new URL(url).pathname;
    assert.ok(!String(options.body).includes(user));
    if (path === '/v1/checkout/sessions') {
      starts++;
      const id = options.body.get('client_reference_id');
      assert.equal(options.body.get('line_items[0][price_data][unit_amount]'),'299');
      assert.equal(options.body.get('adaptive_pricing[enabled]'),'false');
      assert.equal(options.headers['Stripe-Version'],'2025-02-24.acacia');
      assert.equal(options.body.get('success_url'),'https://promises.preview.test/Promises.html?checkout=return');
      assert.equal(options.headers['Idempotency-Key'],'promises-'+id);
      stripeSession = {
        id:'cs_test_fixture',livemode:false,mode:'subscription',client_reference_id:id,
        status:'open',url:'https://checkout.stripe.com/c/pay/fixture',customer:'cus_one',
        amount_total:299,currency:'usd',payment_status:'paid',
        subscription:{
          id:'sub_one',customer:'cus_one',livemode:false,status:'active',
          metadata:{promises_attempt:id},current_period_end:Math.floor(Date.now()/1000)+86400,
          items:{data:[{quantity:1,price:{currency:'usd',unit_amount:299,recurring:{interval:'month',interval_count:1}}}]},
          latest_invoice:{
            customer:'cus_one',subscription:'sub_one',status:'paid',livemode:false,amount_paid:299,currency:'usd',
            charge:{id:'ch_one',customer:'cus_one',status:'succeeded',paid:true,livemode:false,amount:299,currency:'usd'}
          }
        }
      };
      return Response.json(stripeSession);
    }
    if (path === '/v1/checkout/sessions/cs_test_fixture') return Response.json(stripeSession);
    if (path === '/v1/billing_portal/sessions') {
      assert.equal(options.body.get('customer'),'cus_one');
      return Response.json({livemode:false,object:'billing_portal.session',customer:'cus_one',
        url:'https://billing.stripe.com/p/session?secret=demo'});
    }
    if (path === '/customer/CUS_two') return pay({...tx.customer,id:55,domain:'test'});
    if (path === '/subscription') {
      assert.equal(new URL(url).searchParams.get('customer'),'55');
      assert.equal(new URL(url).searchParams.get('plan'),'27');
      return pay([{customer:tx.customer,plan,domain:'test',subscription_code:'SUB_fake'}]);
    }
    if (path === '/subscription/SUB_fake/manage/link') return pay({link:'https://paystack.com/manage/subscriptions/demo'});
    if (path === '/plan' && options.method === 'POST') { plans++; return pay(plan); }
    if (path === '/plan') return pay([]);
    if (path === '/plan/PLN_example') return pay(blocked ? {...plan,currency:'NGN'} : plan);
    if (path === '/transaction/initialize') {
      const {email,reference,amount,currency,plan:code} = JSON.parse(options.body);
      assert.equal(code,'PLN_example');
      assert.equal(currency,'USD');
      assert.equal(amount,299);
      assert.ok(email.endsWith('@example.com'));
      tx = {
        email,reference,amount,currency,domain:'test',
        plan:27,customer:{email,customer_code:'CUS_two'},paid_at:new Date().toISOString()
      };
      return pay({reference,authorization_url:'https://checkout.paystack.com/fixture'});
    }
    if (path === '/transaction/verify/'+tx?.reference) return pay({...tx,status:paid?'success':'ongoing'});
    throw new Error('Unexpected provider request');
  };
  const mod = createBilling({env,authenticate,connect,fetcher});
  const req = call(mod), read = async who => (await req('billing','GET',null,who)).data;
  const start = (who, detail) => req('billing','POST',detail,who);
  const event = async (provider,body) => {
    const raw = Buffer.from(JSON.stringify(body));
    const reply = await req(provider+'Webhook','POST',raw,null,signature(provider,raw));
    assert.equal(reply.code,200,JSON.stringify(reply.data));
  };
  await t.test('the first pending checkout excludes a simultaneous second provider', async () => {
    assert.deepEqual((await read(user)).providers,['stripe','paystack']);
    const [first,second] = await Promise.all([start(user,stripe),start(user,paystack)]);
    assert.equal(first.code,200,JSON.stringify(first.data));
    assert.equal(second.code,409);
    assert.deepEqual(await start(user,stripe),first);
    assert.equal(starts,1);
    assert.equal((await read(user)).pendingProvider,'stripe');
    assert.equal((await read('other')).pending,false);
    assert.equal((await connect({userId:'other'})`SELECT owner_id FROM promises_test_checkouts`).length,0);
    assert.equal((await mod.access(principal(user))).adFree,false);
  });
  await t.test('Stripe API status grants access once, then verified refund revokes access', async () => {
    stripeSession.status = 'complete';
    stripeSession.amount_total = 1;
    assert.equal((await read(user)).plan,'free');
    stripeSession.amount_total = 299;
    assert.equal((await read(user)).plan,'pro');
    assert.equal((await mod.access(principal(user))).adFree,true);
    assert.equal((await mod.access(principal('other'))).adFree,false);
    assert.equal((await start(user,stripe)).code,409);
    assert.equal((await read(user)).manager,'stripe');
    assert.equal((await start('other',{action:'manage'})).code,404);
    assert.equal((await start('other',{action:'manage',customer:'cus_one'})).code,400);
    assert.equal((await start(user,{action:'manage'})).data.url,'https://billing.stripe.com/p/session?secret=demo');
    // A scheduled cancellation preserves access until the final paid day.
    stripeSession.subscription.cancel_at_period_end = true;
    await event('stripe',{id:'evt_cancel',livemode:false,type:'customer.subscription.updated',
      data:{object:{customer:'cus_one'}}});
    assert.equal((await mod.access(principal(user))).adFree,true);
    stripeSession.subscription.cancel_at_period_end = false;
    stripeSession.subscription.current_period_end += 28 * 86400;
    stripeSession.subscription.latest_invoice.charge.id = 'ch_renewal';
    await event('stripe',{id:'evt_renew',livemode:false,type:'invoice.paid',
      data:{object:{customer:'cus_one'}}});
    const [newer] = await connect({userId:user})`SELECT payment_id FROM promises_test_checkouts`;
    assert.equal(newer.payment_id,'ch_renewal');
    const refund = {id:'evt_refund',livemode:false,type:'charge.refunded',data:{object:{customer:'cus_one'}}};
    stripeSession.subscription.latest_invoice.charge.refunded = true;
    await event('stripe',refund);
    await event('stripe',refund);
    assert.equal((await mod.access(principal(user))).adFree,false);
    assert.equal((await connect({userId:user})`SELECT event_id FROM promises_test_billing_events WHERE event_id='evt_refund'`).length,1);
    assert.equal((await connect({userId:'other'})`SELECT * FROM promises_test_billing_events`).length,0);
  });
  await t.test('Paystack errors use fixed diagnostics and never leak upstream data into logs or JSON', async () => {
    const privateText = 'personal@example.com / gateway-reference-sensitive';
    const warnings = [];
    const warn = t.mock.method(console,'warn',line => warnings.push(JSON.parse(line)));
    try {
      for (const [http,reply,code] of [
        [400,{message:'Currency not supported by merchant '+privateText},'paystack_usd_unsupported'],
        [200,{status:false,code:'currency_not_enabled',message:privateText},'paystack_usd_unsupported'],
        [400,{message:'Merchant '+privateText+' does not support currency [USD]'},'paystack_usd_unsupported'],
        [401,{message:privateText},'paystack_access_denied'],
        [429,{message:privateText},'paystack_rate_limited'],
        [400,{message:privateText},'paystack_plan_create_rejected'],
        [502,{message:privateText},'paystack_unavailable']
      ]) {
        const fake = async url => url.includes('/plan?') ? pay([]) : Response.json(reply,{status:http});
        const request = call(createBilling({env:{...env,VERCEL:'1'},authenticate,connect,fetcher:fake}));
        const attempt = await request('billing','POST',paystack,'plan-check');
        assert.equal(attempt.code,503);
        assert.equal(attempt.data.code,code);
        assert.deepEqual(warnings.at(-1),{event:'billing.test_failure',provider:'paystack',stage:'plan_create',code});
        assert.equal(JSON.stringify(attempt).includes(privateText),false);
        assert.equal((await read('plan-check')).pending,false);
      }
    } finally {
      warn.mock.restore();
    }
  });
  await t.test('Paystack verifies the exact plan, test payer and charge, with replay-safe refunds', async () => {
    const who = 'user_b';
    blocked = true;
    const failed = await start(who,paystack);
    assert.equal(failed.code,503);
    assert.equal(failed.data.code,'paystack_plan_currency_mismatch');
    blocked = false;
    assert.equal((await start(who,paystack)).code,200);
    assert.equal(plans,1);
    assert.equal((await read(who)).pending,true);
    paid = true;
    tx.customer.email = 'unrelated@example.com';
    assert.equal((await read(who)).plan,'free');
    tx.customer.email = tx.email;
    const purchase = {event:'charge.success',data:{domain:'test',reference:tx.reference}};
    await event('paystack',purchase);
    await event('paystack',purchase);
    assert.equal((await read(who)).plan,'pro');
    assert.equal((await read(who)).manager,'paystack');
    assert.equal((await start(who,{action:'manage'})).data.url,'https://paystack.com/manage/subscriptions/demo');
    // A subsequent charge uses the same verified customer, a new reference,
    // and the same plan. A refund for the earlier payment must not erase it.
    const old = tx.reference;
    tx.reference = 'renewal-example';
    tx.paid_at = new Date(Date.now()+1000).toISOString();
    await event('paystack',{event:'charge.success',data:{domain:'test',reference:tx.reference,
      customer:{customer_code:'CUS_two'}}});
    const [renewed] = await connect({userId:who})`SELECT payment_id FROM promises_test_checkouts`;
    assert.equal(renewed.payment_id,tx.reference);
    await event('paystack',{event:'refund.processed',data:{domain:'test',transaction_reference:old}});
    assert.equal((await mod.access(principal(who))).adFree,true);
    const refund = {event:'refund.processed',data:{domain:'test',transaction_reference:tx.reference}};
    await event('paystack',refund);
    await event('paystack',{event:'charge.success',data:{domain:'test',reference:tx.reference,
      customer:{customer_code:'CUS_two'}}});
    assert.equal((await read(who)).plan,'free');
    assert.equal((await mod.access(principal(who))).adFree,false);
  });
});
