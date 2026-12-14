// Local-only Android Publisher contract. Uses ephemeral RSA keys, no Play account.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync, randomBytes, verify } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { processPlayUpdates } from './scripts/billing-play-updates.mjs';
import { createBilling } from './server/modules/billing/index.mjs';

const require = createRequire(new URL('./validation/native/package.json',import.meta.url));
let PGlite;
try { ({PGlite} = require('@electric-sql/pglite')); }
catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }

const principal = userId => ({userId,adFree:false,access:'free'});
const authenticate = async ({authorization}) => principal(authorization);
function submit(billing,authorization,body) {
  let code,data;
  return billing.routes.billing({method:body?'POST':'GET',body,headers:{authorization,'content-type':'application/json'}},
    {setHeader(){},status(value){code=value;return this;},json(value){data=value;}}).then(()=>({code,data}));
}
const owner='user_test_1234';
const intent={action:'playIntent'};
const receipt={action:'playVerify',purchaseToken:'fixture.token_v1_123456789'};
const random=()=>randomBytes(24).toString('hex');
const key=generateKeyPairSync('rsa',{modulusLength:2048});
const env={
  VERCEL_ENV:'preview', VERCEL_URL:'promises.preview.test', VERCEL_GIT_COMMIT_REF:'feature/promises-edge-checkin',
  PROMISES_PLAY_TEST_ENABLED:'true', PLAY_ACCOUNT_BINDING_SECRET:random(),
  PLAY_SERVICE_ACCOUNT_EMAIL:'billing@promises-fixture.iam.gserviceaccount.com',
  PLAY_SERVICE_ACCOUNT_PRIVATE_KEY:key.privateKey.export({type:'pkcs8',format:'pem'}),
  STRIPE_SECRET_KEY:'sk_test_'+random(), STRIPE_WEBHOOK_SECRET:'whsec_'+random(),
  PROMISES_STRIPE_RECEIVER_VERIFIED:'true'
};

test('no native receipt route on public Expo, production or an unconfigured preview',async ()=>{
  const noCall=()=>assert.fail('unexpected network or storage access');
  for (const blocked of [{PROMISES_PLAY_TEST_ENABLED:''},{VERCEL_ENV:'production'},{PLAY_ACCOUNT_BINDING_SECRET:''},
    {PLAY_SERVICE_ACCOUNT_PRIVATE_KEY:'invalid'},{VERCEL_GIT_COMMIT_REF:'other'}]) {
    const billing=createBilling({env:{...env,...blocked},authenticate,connect:noCall,fetcher:noCall});
    assert.equal((await submit(billing,owner,intent)).code,503);
    assert.equal((await submit(billing,owner,receipt)).code,503);
  }
  const publicApp=createBilling({env:{...env,VERCEL_ENV:'production',
    VERCEL_PROJECT_PRODUCTION_URL:'ignite-promises-testing.vercel.app'},authenticate});
  assert.equal((await submit(publicApp,owner,receipt)).code,405);
  const billing=createBilling({env,authenticate,connect:noCall,fetcher:noCall});
  for (const body of [{...receipt,amount:1},{...intent,purchaseToken:'malformed'},
    {...receipt,provider:'googleplay'},{...receipt,purchaseToken:'invalid/?'}, {provider:'googleplay'}]) {
    assert.equal((await submit(billing,owner,body)).code,400);
  }
});

test('Play verifies the member, product, monthly plan, price and test marker before acknowledging or restoring',{
  skip:PGlite?false:'Install validation/native dependencies for PostgreSQL tests'
},async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  for (const name of ['schema','live','production','billing']) {
    await db.exec(await readFile(new URL('./db/'+name+'.sql',import.meta.url),'utf8'));
  }
  await db.exec('SET ROLE promises_runtime');
  const connect=({userId})=>(parts,...values)=>db.transaction(async tx=>{
    await tx.query("SELECT public.promises_set_context($1, '', '')",[userId]);
    return (await tx.query(parts.map((part,n)=>n?'$'+n+part:part).join(''),values)).rows;
  });
  const id=user=>createHmac('sha256',env.PLAY_ACCOUNT_BINDING_SECRET).update('promises-play-v1:'+user).digest('hex');
  const line={productId:'promises_pro',offerDetails:{basePlanId:'monthly'},
    autoRenewingPlan:{recurringPrice:{currencyCode:'USD',units:'2',nanos:990000000}},
    latestSuccessfulOrderId:'GPA.1234-5678-9012-34567',expiryTime:new Date(Date.now()+3600000).toISOString()};
  const good={kind:'androidpublisher#subscriptionPurchaseV2',testPurchase:{},
    externalAccountIdentifiers:{obfuscatedExternalAccountId:id(owner)},lineItems:[line],
    acknowledgementState:'ACKNOWLEDGEMENT_STATE_PENDING',subscriptionState:'SUBSCRIPTION_STATE_ACTIVE'};
  let response=good, ackCount=0, ackFailure=true, validAssertion=false;
  const fetcher=async (url,options)=>{
    assert.equal(options.redirect,'error');
    if (url==='https://oauth2.googleapis.com/token') {
      const [header,payload,signature]=options.body.get('assertion').split('.');
      const claims=JSON.parse(Buffer.from(payload,'base64url'));
      assert.equal(claims.iss,env.PLAY_SERVICE_ACCOUNT_EMAIL);
      assert.equal(claims.aud,url);
      assert.equal(claims.exp-claims.iat,300);
      assert.equal(claims.scope,'https://www.googleapis.com/auth/androidpublisher');
      validAssertion=verify('RSA-SHA256',Buffer.from(header+'.'+payload),key.publicKey,Buffer.from(signature,'base64url'));
      assert.equal(validAssertion,true);
      return Response.json({access_token:'fixture_google_oauth'});
    }
    const prefix='https://androidpublisher.googleapis.com/androidpublisher/v3/applications/com.onenetservers.ignitepromises/purchases/';
    assert.equal(options.headers.Authorization,'Bearer fixture_google_oauth');
    if (options.method==='POST') {
      assert.equal(url,prefix+'subscriptions/promises_pro/tokens/'+receipt.purchaseToken+':acknowledge');
      if (ackFailure) return new Response(null,{status:503});
      ackCount++;
      response={...response,acknowledgementState:'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED'};
      return new Response(null,{status:204});
    }
    assert.ok(url.startsWith(prefix+'subscriptionsv2/tokens/'));
    return Response.json(response);
  };
  const module=createBilling({env,authenticate,fetcher,connect});
  const call=(body,who=owner)=>submit(module,who,body);
  const access=async who=>(await module.access(principal(who||owner))).adFree;
  const {data}=await call(intent);
  assert.deepEqual(data,{productId:'promises_pro',basePlanId:'monthly',obfuscatedAccountId:id(owner)});
  assert.equal((await call({provider:'stripe'})).code,409);
  assert.equal((await call(receipt,'stranger')).code,400);
  assert.equal(validAssertion,true);
  for (const wrong of [{testPurchase:undefined},{linkedPurchaseToken:'replacement'},
    {lineItems:[{...line,autoRenewingPlan:{}}]}, {lineItems:[{...line,productId:'other'}]},{lineItems:[{...line,offerDetails:{basePlanId:'annual'}}]},
    {lineItems:[{...line,autoRenewingPlan:{recurringPrice:{currencyCode:'USD',units:'1'}}}]},
    {lineItems:[{...line,latestSuccessfulOrderId:null}]}]) {
    response={...good,...wrong};
    assert.equal((await call(receipt)).code,400);
  }
  response={...good,subscriptionState:'SUBSCRIPTION_STATE_PENDING'};
  assert.equal((await call(receipt)).code,409);
  await connect({userId:owner})`UPDATE promises_test_checkouts SET changed_at=now()-interval '16 minutes'`;
  assert.equal((await call({provider:'stripe'})).code,409);
  assert.equal((await call(intent)).code,409);
  assert.equal(ackCount,0);
  response=good;
  assert.equal((await call(receipt)).code,503);
  assert.equal(await access(),false);
  assert.equal((await call({provider:'stripe'})).code,409);
  ackFailure=false;
  const restored=await call(receipt);
  assert.deepEqual(restored,{code:200,data:{plan:'pro',state:'active',until:line.expiryTime,acknowledged:true}});
  assert.equal((await call(receipt)).data.plan,'pro');
  assert.equal((await call()).data.manager,'googleplay');
  assert.equal(ackCount,1);
  assert.equal(await access(),true);
  assert.equal(await access('stranger'),false);
  const stored=await connect({userId:owner})`SELECT * FROM promises_test_checkouts`;
  assert.equal(stored.length,1);
  assert.match(stored[0].session_id,/^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(stored).includes(receipt.purchaseToken));
  assert.ok(!JSON.stringify(stored).includes(line.latestSuccessfulOrderId));
  assert.equal((await call({...receipt,purchaseToken:receipt.purchaseToken+'x'})).code,409);
  response={...response,subscriptionState:'SUBSCRIPTION_STATE_CANCELED'};
  assert.equal((await call(receipt)).data.plan,'pro');
  response.subscriptionState='SUBSCRIPTION_STATE_ON_HOLD';
  assert.equal((await call(receipt)).data.plan,'free');
  assert.equal(await access(),false);
  response.subscriptionState='SUBSCRIPTION_STATE_EXPIRED';
  assert.equal((await call(receipt)).data.state,'expired');
  assert.equal((await call()).data.ready,true);
  // A different account restores on a replacement device without a previous intent.
  const second='user_restored';
  response={...good,externalAccountIdentifiers:{obfuscatedExternalAccountId:id(second)},
    lineItems:[{...line,latestSuccessfulOrderId:'GPA.9876-5432-1098-76543'}],
    acknowledgementState:'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED'};
  const other=await call({...receipt,purchaseToken:receipt.purchaseToken+'new'},second);
  assert.equal(other.data.plan,'pro');
  assert.equal(await access(second),true);
  assert.equal(await access(),false);
  assert.equal(ackCount,1);
  // Only a verified predecessor on this account can be replaced.
  const oldToken=receipt.purchaseToken+'new', token=receipt.purchaseToken+'replacement';
  const replaced={...response,linkedPurchaseToken:oldToken,
    lineItems:[{...response.lineItems[0],latestSuccessfulOrderId:'GPA.4433-2211-3333-77777'}]};
  response={...replaced,linkedPurchaseToken:receipt.purchaseToken};
  assert.equal((await call({...receipt,purchaseToken:token},second)).code,400);
  response=replaced;
  assert.equal((await call({...receipt,purchaseToken:token},second)).data.plan,'pro');
  assert.equal((await call({...receipt,purchaseToken:oldToken},second)).code,400);
  const storedAgain=await connect({userId:second})`SELECT * FROM promises_test_checkouts`;
  assert.ok(!JSON.stringify(storedAgain).includes(token));
  const queue='projects/promises-demo/subscriptions/promises-test';
  const updates={...env,PLAY_TEST_PUBSUB_SUBSCRIPTION:queue,PROMISES_PLAY_TEST_NOTIFICATIONS:'enabled'};
  const android='com.onenetservers.ignitepromises';
  const deliveries=[],acks=[];
  const add=(ackId,purchaseToken,notificationType,packageName=android)=>{
    const data=Buffer.from(JSON.stringify({packageName,subscriptionNotification:{purchaseToken,notificationType}})).toString('base64');
    deliveries.push({ackId,message:{data}});
  };
  const fake=async(url,options)=>{
    if (url==='https://oauth2.googleapis.com/token') {
      const [header,payload,signature]=options.body.get('assertion').split('.');
      const claims=JSON.parse(Buffer.from(payload,'base64url'));
      if (claims.scope==='https://www.googleapis.com/auth/pubsub') {
        assert.equal(claims.iss,env.PLAY_SERVICE_ACCOUNT_EMAIL);
        assert.equal(claims.aud,url);
        assert.equal(verify('RSA-SHA256',Buffer.from(header+'.'+payload),key.publicKey,Buffer.from(signature,'base64url')),true);
        return Response.json({access_token:'fixture_pubsub_oauth'});
      }
    }
    if (url.startsWith('https://pubsub.googleapis.com/v1/'+queue)) {
      assert.equal(options.headers.Authorization,'Bearer fixture_pubsub_oauth');
      if (url.endsWith(':pull')) {
        assert.equal(JSON.parse(options.body).maxMessages,5);
        return Response.json({receivedMessages:deliveries.splice(0)});
      }
      assert.ok(url.endsWith(':acknowledge'));
      acks.push(...JSON.parse(options.body).ackIds);
      return Response.json({});
    }
    return fetcher(url,options);
  };
  const process=()=>processPlayUpdates({env:updates,connect,fetcher:fake});
  for (const bad of [{VERCEL_ENV:'production'},{PLAY_TEST_PUBSUB_SUBSCRIPTION:queue+'?extra'},
    {PLAY_TEST_PUBSUB_SUBSCRIPTION:'https://example.com'}, {PROMISES_PLAY_TEST_NOTIFICATIONS:''}]) {
    await assert.rejects(processPlayUpdates({env:{...updates,...bad},connect:noCalls,fetcher:noCalls}),/disabled/);
  }
  function noCalls(){assert.fail('disabled worker called dependency');}
  add('unknown','never_bound_token_1234',4);
  add('foreign',token,12,'invalid.package.name');
  add('revoke_early',token,12);
  assert.deepEqual(await process(),{received:3,verified:0,ignored:1,retry:2});
  assert.deepEqual(acks,['foreign']);
  assert.equal(await access(second),true);
  response={...replaced,subscriptionState:'SUBSCRIPTION_STATE_ON_HOLD'};
  add('hold',token,5);
  assert.equal((await process()).verified,1);
  assert.equal(await access(second),false);
  response=replaced;
  add('recovered',token,1);
  assert.equal((await process()).verified,1);
  assert.equal(await access(second),true);
  response={...replaced,subscriptionState:'SUBSCRIPTION_STATE_EXPIRED'};
  add('revoke',token,12);
  add('revoke-again',token,12);
  assert.equal((await process()).verified,2);
  assert.equal(await access(second),false);
  assert.deepEqual(acks,['foreign','hold','recovered','revoke','revoke-again']);
});
