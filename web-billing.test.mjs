import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { mountCheckout } from './web/billing/index.mjs';

const ready = { plan:'free', mode:'test', amount:299, currency:'USD', interval:'month',
  providers:['stripe','paystack'], ready:true };
const flush = () => new Promise(resolve => setImmediate(resolve));
function render(t,api,props,url='https://preview.example/') {
  const {window} = new JSDOM('<div id="picker"></div>',{url});
  const picker = window.document.querySelector('#picker');
  const dispose = mountCheckout({ picker, api, account:{userId:'u',access:'free'}, ...props });
  t.after(() => {dispose();window.close();});
  return {picker,dispose,window};
}

test('a single provider action disables both and rejects an off-site redirect', async t => {
  const calls = [];
  let respond;
  const {picker} = render(t,async (path,method,body) => {
    calls.push({path,method,body});
    if (method === 'GET') return ready;
    return new Promise(resolve => {respond = resolve;});
  });
  await flush();
  assert.match(picker.textContent,/US\$2\.99/);
  assert.match(picker.textContent,/Test checkout/);
  assert.equal(picker.querySelector('[data-act]'),null);
  const [stripe,paystack] = picker.querySelectorAll('button');
  stripe.click();
  paystack.click();
  assert.ok(stripe.disabled && paystack.disabled);
  assert.equal(calls.length,2);
  assert.deepEqual(calls[1],{path:'/api/billing',method:'POST',body:{provider:'stripe'}});
  respond({url:'https://checkout.stripe.com.attacker.invalid/redirect'});
  await flush();
  assert.match(picker.querySelector('[role=status]').textContent,/couldn’t open/);
  assert.ok(!stripe.disabled && !paystack.disabled);
});

test('a pending attempt can only resume its provider and history restores the picker', async t => {
  let counter = 0;
  const {picker,window} = render(t,async () => ++counter === 1 ?
    {...ready, pending:true,pendingProvider:'paystack'} : ready);
  await flush();
  assert.equal(picker.querySelectorAll('button').length,1);
  assert.equal(picker.querySelector('button').textContent,'Resume with Paystack');
  const restored = new window.Event('pageshow');
  Object.defineProperty(restored,'persisted',{value:true});
  window.dispatchEvent(restored);
  await flush();
  assert.equal(picker.querySelectorAll('button').length,2);
});

test('checkout never renders for guests, active plans, wrong prices or live payments', async t => {
  const refresh = t.mock.fn();
  for (const result of [{...ready,plan:'pro'},{...ready,amount:1},{...ready,mode:'live'},
      {...ready,providers:['__proto__','<img onerror=alert()>']},{...ready,ready:false}]) {
    const {picker} = render(t,async () => result,{refresh});
    await flush();
    assert.equal(picker.querySelector('button,img'),null);
  }
  assert.equal(refresh.mock.callCount(),1);
  const api = t.mock.fn();
  render(t,api,{account:{}});
  assert.equal(api.mock.callCount(),0);
});

test('a late request cannot reopen or replace a discarded subscription view', async t => {
  let respond;
  const {picker,dispose} = render(t,() => new Promise(resolve => {respond = resolve;}));
  dispose();
  picker.textContent='Next page';
  respond(ready);
  await flush();
  assert.equal(picker.textContent,'Next page');
});

test('a subscriber manages the original provider without exposing account or customer IDs', async t => {
  const sent = [];
  const {picker} = render(t,async (_path,method,body) => {
    if (method === 'GET') return {...ready,plan:'pro',manager:'paystack'};
    sent.push(body);
    return {url:'https://billing.stripe.com/p/session'};
  },{account:{userId:'u',adFree:true,access:'subscription'}});
  await flush();
  assert.equal(picker.querySelector('button').textContent,'Manage with Paystack');
  picker.querySelector('button').click();
  await flush();
  assert.deepEqual(sent,[{action:'manage'}]);
  assert.match(picker.textContent,/settings couldn’t open/);
});

test('Paystack USD rejection offers Stripe by choice and never starts a second checkout automatically', async t => {
  for (const code of ['paystack_usd_unsupported','paystack_unavailable']) {
    const attempts = [];
    const {picker} = render(t,async (_path,method,body) => {
      if (method === 'GET') return ready;
      attempts.push(body.provider);
      throw Object.assign(new Error('sensitive provider error'),{code});
    });
    await flush();
    const [stripe,paystack] = picker.querySelectorAll('button');
    paystack.click();
    await flush();
    assert.deepEqual(attempts,['paystack']);
    assert.equal(stripe.disabled,false);
    assert.equal(stripe.ownerDocument.activeElement,stripe);
    assert.match(picker.textContent,/continue with Stripe/);
    assert.doesNotMatch(picker.textContent,/sensitive/);
    assert.match(picker.textContent,code === 'paystack_usd_unsupported' ? /US dollars/ : /temporarily unavailable/);
    assert.equal(paystack.isConnected,code !== 'paystack_usd_unsupported');
  }
});

test('no alternate gateway is offered when only Paystack was eligible', async t => {
  const {picker} = render(t,async (_path,method) => {
    if (method === 'GET') return {...ready,providers:['paystack']};
    throw Object.assign(new Error('provider error'),{code:'paystack_usd_unsupported'});
  });
  await flush();
  picker.querySelector('button').click();
  await flush();
  assert.doesNotMatch(picker.textContent,/Stripe/);
  assert.match(picker.textContent,/Refresh access/);
});

test('delayed signed confirmation blocks checkout but preserves management', async t => {
  const {picker} = render(t,async () => ({...ready,manager:'stripe',awaitingEvent:true}));
  await flush();
  assert.match(picker.textContent,/payment confirmation/);
  assert.equal(picker.querySelectorAll('button').length,1);
  assert.equal(picker.querySelector('button').textContent,'Manage with Stripe');
});

test('live checkout needs the exact app origin and an explicit server release gate', async t => {
  const app = 'https://app.mypromises.xyz';
  const live = {...ready,mode:'live',liveCheckout:true};
  for (const [response,url] of [[live,app+'.example'],[{...live,liveCheckout:false},app],[ready,app]]) {
    const {picker} = render(t,async () => response,{},url);
    await flush();
    assert.equal(picker.querySelector('button'),null);
  }
  const {picker} = render(t,async () => live,{},app);
  await flush();
  assert.match(picker.textContent,/Renews automatically/);
  assert.equal(picker.querySelectorAll('button').length,1);
  assert.equal(picker.querySelector('button').textContent,'Continue with Stripe');
  const pause = render(t,async () => ({...live,liveCheckout:false,manager:'stripe',plan:'pro'}),{},app);
  await flush();
  assert.equal(pause.picker.querySelector('button').textContent,'Manage with Stripe');
});

test('Google Play manages its own subscription without exposing receipt IDs', async t => {
  const {picker} = render(t,async () => ({...ready,manager:'googleplay',plan:'pro'}));
  await flush();
  assert.equal(picker.querySelector('button'),null);
  assert.equal(picker.querySelector('a').href,
    'https://play.google.com/store/account/subscriptions?sku=promises_pro&package=com.onenetservers.ignitepromises');
});
