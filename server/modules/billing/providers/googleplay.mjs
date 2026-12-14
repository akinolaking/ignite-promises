import { createHash, createHmac, createPrivateKey, sign } from 'node:crypto';
import { Problem, bad } from '../../../shared/errors.mjs';

// Closed-test receipts only. Package, product, base plan and routing are
// fixed here. No callback URLs, user IDs or prices supplied by a device.
const pkg = 'com.onenetservers.ignitepromises';
const productId = 'promises_pro', basePlanId = 'monthly';
const root = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/' + pkg + '/purchases/';
const audience = 'https://oauth2.googleapis.com/token';
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const digest = value => createHash('sha256').update(value).digest('hex');
const fail = () => { throw new Problem(503,'Couldn’t check Google Play. Try restoring again.','play_unavailable'); };
const requireMatch = ok => {
  if (!ok) throw new Problem(400,'This purchase does not match this account and plan.','play_unverified');
};

export function googlePlayProvider({env,fetcher}) {
  const issuer = env.PLAY_SERVICE_ACCOUNT_EMAIL;
  const binding = env.PLAY_ACCOUNT_BINDING_SECRET;
  if (!/^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(issuer || '') ||
      typeof binding !== 'string' || binding.length < 32) return null;
  let signingKey;
  try {
    signingKey = createPrivateKey(env.PLAY_SERVICE_ACCOUNT_PRIVATE_KEY);
    if (signingKey.asymmetricKeyType !== 'rsa' || signingKey.asymmetricKeyDetails.modulusLength < 2048) return null;
  } catch { return null; }
  const account = owner => createHmac('sha256',binding).update('promises-play-v1:' + owner).digest('hex');
  const intent = owner => ({productId,basePlanId,obfuscatedAccountId:account(owner)});
  async function request(url, options, empty=false) {
    try {
      const response = await fetcher(url,{...options,signal:AbortSignal.timeout(7000),redirect:'error'});
      if (!response.ok) fail();
      if (!empty) return await response.json();
    } catch { fail(); }
  }
  async function accessToken(scope='androidpublisher') {
    const iat = Math.floor(Date.now()/1000);
    const claims = {iss:issuer,scope:'https://www.googleapis.com/auth/'+scope,
      aud:audience,iat,exp:iat+300};
    const token = encode({alg:'RS256',typ:'JWT'})+'.'+encode(claims);
    const assertion = token+'.'+sign('RSA-SHA256',Buffer.from(token),signingKey).toString('base64url');
    const result = await request(audience,{method:'POST',body:new URLSearchParams({
      grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion
    })});
    if (!/^\S{12,4096}$/.test(result?.access_token || '')) fail();
    return 'Bearer '+result.access_token;
  }
  function validateToken(token) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9._~-]{12,2048}$/.test(token)) bad('Invalid Play purchase.');
  }
  async function verify(owner,token) {
    validateToken(token);
    const headers={Authorization:await accessToken()};
    const result = await request(root+'subscriptionsv2/tokens/'+encodeURIComponent(token),{headers});
    const item = result?.lineItems?.[0];
    requireMatch(result?.kind==='androidpublisher#subscriptionPurchaseV2' &&
      !!result.testPurchase && typeof result.testPurchase==='object' && !Array.isArray(result.testPurchase) &&
      result.externalAccountIdentifiers?.obfuscatedExternalAccountId===account(owner) &&
      result.lineItems?.length===1 && item?.productId===productId &&
      item.offerDetails?.basePlanId===basePlanId && !item.offerDetails.offerId && !!item.autoRenewingPlan);
    const prior=result.linkedPurchaseToken;
    if (prior!==undefined) requireMatch(typeof prior==='string' && /^[A-Za-z0-9._~-]{12,2048}$/.test(prior) && prior!==token);
    const amount=item.autoRenewingPlan.recurringPrice;
    if (amount) requireMatch(amount.currencyCode==='USD' && amount.units==='2' && amount.nanos===990000000);
    const name=result.subscriptionState;
    const active=['SUBSCRIPTION_STATE_ACTIVE','SUBSCRIPTION_STATE_IN_GRACE_PERIOD',
      'SUBSCRIPTION_STATE_CANCELED'].includes(name);
    const expired=['SUBSCRIPTION_STATE_EXPIRED','SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED'].includes(name);
    const inactive=['SUBSCRIPTION_STATE_ON_HOLD','SUBSCRIPTION_STATE_PAUSED'].includes(name);
    const pending=name==='SUBSCRIPTION_STATE_PENDING';
    requireMatch(active||expired||inactive||pending);
    const expires=Date.parse(item.expiryTime);
    const order=item.latestSuccessfulOrderId;
    const ack=result.acknowledgementState;
    if (active) requireMatch(!!amount && Number.isFinite(expires) && expires <= Date.now()+33*86400000 &&
      typeof order==='string' && /^GPA\.[\d.-]{4,100}$/.test(order) &&
      ['ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED','ACKNOWLEDGEMENT_STATE_PENDING'].includes(ack));
    const state=pending?'pending':expired?'expired':active&&expires>Date.now()?'active':'paused';
    const status={state,until:state==='active'?new Date(expires).toISOString():null,
      payment:state==='active'?digest(order):null};
    const fingerprint=digest(token);
    const acknowledged=ack==='ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED';
    async function acknowledge() {
      if (acknowledged || state!=='active') return acknowledged;
      await request(root+'subscriptions/'+productId+'/tokens/'+encodeURIComponent(token)+':acknowledge',
        {headers:{...headers,'Content-Type':'application/json'},method:'POST',body:'{}'},true);
      return true;
    }
    return {fingerprint,status,acknowledge,prior:prior?digest(prior):null};
  }
  // Consumers pull from one configured sandbox subscription. No public
  // webhook is exposed. The external message alone never grants a plan.
  const subscription=env.PLAY_TEST_PUBSUB_SUBSCRIPTION;
  const hasQueue=typeof subscription==='string' &&
    /^projects\/[a-z][a-z0-9-]{4,28}[a-z0-9]\/subscriptions\/[A-Za-z][A-Za-z0-9_.~-]{2,254}$/.test(subscription);
  async function consume(handle) {
    const Authorization=await accessToken('pubsub');
    const post=(action,body)=>request('https://pubsub.googleapis.com/v1/'+subscription+':'+action,{
      method:'POST',headers:{Authorization,'Content-Type':'application/json'},body:JSON.stringify(body)
    },action==='acknowledge');
    const batch=(await post('pull',{maxMessages:5}))?.receivedMessages ?? [];
    if (!Array.isArray(batch) || batch.length>5) fail();
    const counts={received:batch.length,verified:0,ignored:0,retry:0};
    for (const message of batch) {
      const data=message?.message?.data, ack=message?.ackId;
      if (typeof ack!=='string' || !ack || ack.length>4096 || typeof data!=='string' || data.length>16384) {
        counts.retry++;
        continue;
      }
      try {
        const body=JSON.parse(Buffer.from(data,'base64').toString('utf8'));
        const item=body?.subscriptionNotification, voided=body?.voidedPurchaseNotification;
        if (body?.packageName!==pkg || (!item && !voided)) {
          await post('acknowledge',{ackIds:[ack]});
          counts.ignored++;
          continue;
        }
        const token=(item||voided).purchaseToken;
        validateToken(token);
        const reversal=item?.notificationType===12 || Boolean(voided);
        await handle({token,digest:digest(token),reversal});
        // Acknowledge Pub/Sub delivery only after durable processing.
        await post('acknowledge',{ackIds:[ack]});
        counts.verified++;
      } catch {counts.retry++;}
    }
    return counts;
  }
  return {intent, verify, validateToken, ...(hasQueue ? { consume } : {})};
}
