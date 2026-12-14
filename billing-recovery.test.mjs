import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { createBilling } from './server/modules/billing/index.mjs';
import { reviewPayments } from './scripts/billing-reconcile.mjs';
import { processPlayUpdates } from './scripts/billing-play-updates.mjs';

const require=createRequire(new URL('./validation/native/package.json',import.meta.url));
let PGlite;
try { ({PGlite}=require('@electric-sql/pglite')); }
catch (error) {if (error.code!=='MODULE_NOT_FOUND') throw error;}

const env={
  VERCEL_ENV:'preview',VERCEL_URL:'promises.preview.test',VERCEL_GIT_COMMIT_REF:'feature/promises-edge-checkin',
  STRIPE_SECRET_KEY:'sk_test_'+randomBytes(24).toString('hex'),
  STRIPE_WEBHOOK_SECRET:'whsec_'+randomBytes(24).toString('hex'),
  PROMISES_STRIPE_RECEIVER_VERIFIED:'true', PROMISES_BILLING_RECONCILE:'test'
};
const noCall=()=>assert.fail('Disabled workers must not use storage or provider APIs');

test('workers reject missing switches, wrong environment, the public Expo host and unconfigured queues',async()=>{
  for (const check of [{PROMISES_BILLING_RECONCILE:''},{PROMISES_BILLING_RECONCILE:'live'},
    {VERCEL_ENV:'production'},{VERCEL_GIT_COMMIT_REF:'other'},
    {VERCEL_PROJECT_PRODUCTION_URL:'ignite-promises-testing.vercel.app'}]) {
    await assert.rejects(reviewPayments({env:{...env,...check},connect:noCall,fetcher:noCall}),/disabled/);
  }
  await assert.rejects(processPlayUpdates({env,connect:noCall,fetcher:noCall}),/disabled/);
});

test('claim leases, original signed events, owner-specific recovery and a delayed reversal', {
  skip: PGlite ? false : 'Install validation/native to test PostgreSQL'
},async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec('CREATE ROLE billing_owner CREATEROLE; GRANT CREATE ON SCHEMA public TO billing_owner; SET ROLE billing_owner');
  for (const name of ['schema','live','production','billing','billing']) {
    await db.exec(await readFile('db/'+name+'.sql','utf8'));
  }
  await db.exec('RESET ROLE; SET ROLE promises_runtime');
  const sql=userId=>(parts,...values)=>db.transaction(async tx=>{
    await tx.query("SELECT public.promises_set_context($1,'','')",[userId]);
    return (await tx.query(parts.map((part,n)=>n?'$'+n+part:part).join(''),values)).rows;
  });
  const connect=({userId})=>sql(userId);
  const owner='synthetic_owner', attempt=randomUUID(),customer='cus_synthetic',payment='ch_example';
  const end=Math.floor(Date.now()/1000)+86400,until=new Date(end*1000).toISOString();
  const charge={id:payment,livemode:false,customer,amount:299,status:'succeeded',paid:true,currency:'usd'};
  const invoice={id:'in_example',livemode:false,status:'paid',subscription:'sub_example',customer,charge,
    amount_paid:299,currency:'usd'};
  const subscription={id:invoice.subscription,metadata:{promises_attempt:attempt},livemode:false,status:'active',
    customer,current_period_end:end,items:{data:[{quantity:1,price:{currency:'usd',unit_amount:299,
      recurring:{interval:'month',interval_count:1}}}]},latest_invoice:invoice};
  const session={id:'cs_test_synthetic',status:'complete',amount_total:299,customer,subscription,livemode:false,
    payment_status:'paid',currency:'usd',mode:'subscription',client_reference_id:attempt};
  const fetcher=async (url,options)=>{
    assert.equal(options.method,'GET');
    assert.ok(url.includes('/checkout/sessions/'+session.id));
    return Response.json(session);
  };
  const free={userId:owner,access:'free',adFree:false,billingEnabled:false};
  const authenticate=async ({authorization})=>authorization==='legacy'?{...free,access:'subscription',adFree:true}:
    authorization==='unavailable'?{...free,access:'unavailable'}:free;
  const warnings=[];
  t.mock.method(console,'warn',x=>warnings.push(JSON.parse(x)));
  const mod=createBilling({env,connect,fetcher,authenticate});
  const run=async (route,opts)=>{
    let code,data;
    await mod.routes[route](opts,{setHeader(){},status(s){code=s;return this;},json(result){data=result;}});
    return {code,data};
  };
  const bill=(authorization,body)=>run('billing',{method:body?'POST':'GET',
    headers:{authorization,'content-type':'application/json'},body});
  const hook=body=>{
    const rawBody=Buffer.from(JSON.stringify(body)),t=Math.floor(Date.now()/1000);
    const sig=createHmac('sha256',env.STRIPE_WEBHOOK_SECRET).update(t+'.').update(rawBody).digest('hex');
    return run('stripeWebhook',{method:'POST',rawBody,headers:{'stripe-signature':'t='+t+',v1='+sig}});
  };
  const purchase={id:'evt_first',type:'invoice.paid',livemode:false,data:{object:{...invoice,charge:payment,
    subscription_details:{metadata:{promises_attempt:attempt}}}}};
  assert.equal((await hook(purchase)).code,503,'Explicit attempt missing, request redelivery');
  assert.equal((await hook({...purchase,data:{object:{...invoice,customer:'cus_other'}}})).code,200);
  assert.ok(warnings.some(w=>w.reason==='unmatched'));
  assert.equal((await bill('unavailable',{provider:'stripe'})).code,503);
  assert.equal((await bill('legacy',{provider:'stripe'})).code,409);
  await sql(owner)`INSERT INTO promises_test_checkouts(owner_id,provider,state,attempt_id,session_id)
    VALUES(${owner},'stripe','open',${attempt}::uuid,${session.id})`;
  // Test and paid schedules never share a claim.
  await sql(owner)`INSERT INTO promises_paid_checkouts(owner_id,provider,state,attempt_id,session_id)
    VALUES(${owner},'stripe','open',${randomUUID()}::uuid,'cs_live_synthetic')`;
  assert.deepEqual(await sql(owner)`SELECT * FROM public.promises_claim_test_checkouts()`,[]);
  assert.deepEqual(await sql('sweep:billing:test')`SELECT * FROM promises_test_checkouts`,[]);
  assert.deepEqual(await sql('sweep:billing:test')`SELECT * FROM public.promises_claim_paid_checkouts()`,[]);
  const scheduled=()=>reviewPayments({env,connect,fetcher});
  const [a,b]=await Promise.all([scheduled(),scheduled()]);
  assert.equal(a.claimed+b.claimed,1);
  assert.equal(a.awaiting+b.awaiting,1);
  assert.equal(a.checked+b.checked,1);
  assert.equal((await mod.access(free)).adFree,false);
  assert.equal((await bill('free')).data.awaitingEvent,true);
  const wrong={...purchase,id:'evt_wrong',data:{object:{...purchase.data.object,charge:'ch_other'}}};
  assert.equal((await hook(wrong)).code,200);
  assert.equal((await mod.access(free)).adFree,false);
  assert.equal((await hook(purchase)).code,200);
  assert.equal((await hook(purchase)).code,200);
  assert.equal((await mod.access(free)).adFree,true);
  assert.equal((await mod.access(free)).billingEnabled,true);
  assert.equal((await mod.access(free)).proUntil,until);
  const legacy=(await bill('legacy')).data;
  assert.equal(legacy.plan,'pro');
  assert.equal(legacy.manager,'stripe');
  assert.equal(legacy.secondaryManager,'clerk');
  assert.equal(legacy.conflict,true);
  assert.equal(legacy.ready,false);
  assert.equal(legacy.until,until);
  subscription.cancel_at_period_end=true;
  assert.equal((await bill('free')).data.endsAtPeriod,true);
  subscription.status='past_due';
  assert.equal((await bill('free')).data.plan,'pro','Keep a valid previous payment period');
  subscription.status='active';
  const reversed={id:'evt_dispute',type:'charge.dispute.created',livemode:false,data:{object:{charge:payment}}};
  assert.equal((await hook(reversed)).code,503,'Fresh lookup still disagrees, request retry');
  charge.disputed=true;
  await sql(owner)`UPDATE promises_test_checkouts SET next_review_at=now()`;
  assert.equal((await scheduled()).checked,1,'scheduled check detects reversal without delivery');
  assert.equal((await mod.access(free)).adFree,false);
  assert.equal((await hook(reversed)).code,200);
  charge.disputed=false;
  assert.equal((await hook(purchase)).code,200);
  assert.equal((await bill('free')).data.state,'revoked');
  assert.equal((await mod.access(free)).adFree,false);
  assert.ok(warnings.some(w=>w.reason==='receipt_missing'));
  assert.ok(warnings.some(w=>w.reason==='delivery_retry'));
  for(const w of warnings) {
    assert.deepEqual(Object.keys(w).sort(),['event','mode','provider','reason']);
    for (const secret of [attempt,customer,payment,owner,session.id]) assert.ok(!JSON.stringify(w).includes(secret));
  }
});
