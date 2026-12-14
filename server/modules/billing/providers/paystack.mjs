import { Problem } from '../../../shared/errors.mjs';
import { price, request, signedJSON, verify } from './shared.mjs';

const product = 'Promises Pro (test USD monthly)';
const testEmail = attempt => 'promises-test-' + attempt + '@example.com';
const reference = attempt => 'promises-' + attempt;
const validRef = value => typeof value === 'string' && /^[\w.=-]{1,160}$/.test(value);
const planCode = value => typeof value === 'string' && /^PLN_[a-zA-Z0-9]+$/.test(value);
const validPlan = plan => plan?.domain === 'test' && planCode(plan.plan_code) &&
  plan.interval === 'monthly' && plan.amount === price && plan.currency === 'USD' &&
  !plan.is_archived && !plan.is_deleted && !plan.invoice_limit;
function periodEnd(date) {
  // Clamp January 31 to the last day in February, even in a leap year.
  const end = new Date(date), day = end.getUTCDate();
  end.setUTCMonth(end.getUTCMonth() + 2, 0);
  end.setUTCDate(Math.min(day, end.getUTCDate()));
  return end.toISOString();
}

export function paystackProvider({ env, fetcher, store }) {
  const key = env.PAYSTACK_SECRET_KEY;
  // Only fixed enums reach logs and callers. Never log a URL, payment
  // reference, upstream message, API credential or request/response body.
  function unavailable(stage, reason) {
    const code = 'paystack_' + reason;
    if (env.VERCEL === '1') console.warn(JSON.stringify({
      event:'billing.test_failure', provider:'paystack', stage, code
    }));
    const message = reason === 'usd_unsupported'
      ? 'Paystack cannot accept US dollars for this checkout.'
      : 'Paystack test checkout is unavailable.';
    throw new Problem(503, message, code);
  }
  async function api(path, body) {
    const stage = path === '/plan' ? 'plan_create' : path.startsWith('/plan?') ? 'plan_list'
      : path.startsWith('/plan/') ? 'plan_read' : path === '/transaction/initialize' ? 'initialize'
      : path.startsWith('/transaction/verify/') ? 'verify' : 'account';
    function reject(status, payload) {
      // Paystack can return either a non-2xx HTTP response or status:false.
      const reasons = [payload?.code, payload?.message, payload?.data?.message]
        .filter(v => typeof v === 'string').map(v => v.slice(0,512).replace(/[_-]+/g,' '));
      if (reasons.some(value =>
        /(?:currency|\bUSD\b).{0,70}(?:not (?:available|enabled|allowed|supported|activated)|unsupported|disabled)|(?:unsupported|not support|not enabled|cannot (?:accept|process)).{0,70}(?:currency|\bUSD\b)|\bE5015\b/i.test(value))) {
        unavailable(stage,'usd_unsupported');
      }
      if (status === 401 || status === 403) unavailable(stage,'access_denied');
      if (status === 429) unavailable(stage,'rate_limited');
      if (status >= 500) unavailable(stage,'unavailable');
      unavailable(stage,stage + '_rejected');
    }
    try {
      const result = await request(fetcher, 'paystack', key, path, body ? {
        method: 'POST',
        headers: {'Content-Type':'application/json'},
        body: JSON.stringify(body)
      } : {}, reject);
      if (result?.status !== true || result.data == null) reject(200,result);
      return result;
    } catch (error) {
      if (error instanceof Problem) throw error;
      unavailable(stage, error?.name === 'TimeoutError' ? 'timeout' : 'unavailable');
    }
  }
  async function findOrCreate() {
    let page = 1;
    while (true) {
      const {data, meta} = await api('/plan?interval=monthly&amount=' + price + '&perPage=100&page=' + page);
      if (!Array.isArray(data)) unavailable('plan_list','invalid_plan_list');
      const existing = data.find(p => p.name === product && validPlan(p));
      if (existing) return existing.plan_code;
      if (!(page < Number(meta?.pageCount))) break;
      if (++page > 10) unavailable('plan_list','plan_list_limit');
    }
    const {data} = await api('/plan', {
      name:product, amount:price, interval:'monthly', currency:'USD', send_invoices:false, send_sms:false
    });
    if (!validPlan(data)) unavailable('plan_create',data?.currency && data.currency !== 'USD'
      ? 'usd_unsupported' : 'invalid_plan');
    return data.plan_code;
  }
  async function validatePlan(code) {
    if (!planCode(code)) unavailable('plan_read','invalid_plan_code');
    const {data} = await api('/plan/' + code);
    if (data.plan_code !== code || !validPlan(data)) unavailable('plan_read',
      data?.currency && data.currency !== 'USD' ? 'plan_currency_mismatch' : 'invalid_plan');
    return data;
  }
  async function transaction(row, ref) {
    verify(validRef(ref));
    const {data} = await api('/transaction/verify/' + encodeURIComponent(ref));
    verify(data.reference === ref && data.domain === 'test' &&
      data.currency === 'USD' && data.amount === price &&
      data.customer?.email === testEmail(row.attempt_id) &&
      /^CUS_[a-zA-Z0-9]+$/.test(data.customer.customer_code) &&
      (!row.customer_id || data.customer.customer_code === row.customer_id));
    return data;
  }
  async function discoverRenewal(row) {
    // A Paystack renewal has a fresh reference. This test customer is unique
    // per checkout and never shares transactions with an actual email address.
    const {data} = await api('/customer/' + encodeURIComponent(row.customer_id));
    verify(data.customer_code === row.customer_id && data.email === testEmail(row.attempt_id));
    const recent = Array.isArray(data.transactions) ? data.transactions : [];
    const latest = recent.filter(x => x.status === 'success' && validRef(x.reference))
      .sort((a,b) => Date.parse(b.paid_at || b.paidAt) - Date.parse(a.paid_at || a.paidAt))[0];
    return latest?.reference || row.payment_id;
  }
  return {
    async start(row, origin) {
      let code = env.PAYSTACK_PLAN_CODE;
      if (!code) {
        try { code = await store.plan(row.attempt_id, findOrCreate); }
        catch (error) {
          if (error instanceof Problem) throw error;
          unavailable('plan_reserve', error?.code === 'plan_busy' ? 'plan_busy' : 'plan_storage');
        }
      }
      await validatePlan(code);
      const ref = reference(row.attempt_id);
      const {data} = await api('/transaction/initialize', {
        email:testEmail(row.attempt_id), reference:ref, currency:'USD', amount:price, plan:code,
        callback_url:origin + '/Promises.html?checkout=return', channels:['card'],
        metadata:JSON.stringify({cancel_action:origin + '/Promises.html?checkout=cancel'})
      });
      if (data.reference !== ref || URL.parse(data.authorization_url)?.origin !== 'https://checkout.paystack.com') {
        unavailable('initialize','invalid_checkout');
      }
      return {id:ref, plan:code, url:data.authorization_url};
    },
    async manage(row) {
      const {data:customer} = await api('/customer/' + encodeURIComponent(row.customer_id));
      verify(customer.customer_code === row.customer_id && customer.domain === 'test' &&
        customer.email === testEmail(row.attempt_id) && Number.isSafeInteger(customer.id));
      const plan = await validatePlan(row.plan_code);
      verify(Number.isSafeInteger(plan.id));
      const {data:list} = await api('/subscription?customer=' + customer.id + '&plan=' + plan.id);
      verify(Array.isArray(list));
      const matches = list.filter(item => item.domain === 'test' && item.customer?.customer_code === row.customer_id &&
        item.plan?.plan_code === row.plan_code && item.customer?.email === testEmail(row.attempt_id) &&
        /^SUB_[a-zA-Z0-9]+$/.test(item.subscription_code));
      verify(matches.length === 1);
      const {data} = await api('/subscription/' + matches[0].subscription_code + '/manage/link');
      return data.link;
    },
    async status(row, event) {
      const due = row.payment_id && Date.parse(row.paid_until) <= Date.now();
      const ref = event?.reference || (due ? await discoverRenewal(row) : row.payment_id || row.session_id);
      if (!row.customer_id && ref !== row.session_id) return;
      if (event?.refund && ref !== (row.payment_id || row.session_id)) return;
      const current = await transaction(row, ref);
      if (event?.refund || current.status === 'reversed') {
        if (ref === (row.payment_id || row.session_id)) {
          return {state:'revoked', payment:ref, customer:current.customer.customer_code, until:row.paid_until};
        }
        return;
      }
      if (current.status !== 'success') {
        // Never acknowledge an early renewal while its new reference is unresolved.
        if (event?.paid) throw new Problem(503,'Payment confirmation is still processing.');
        if (row.payment_id) return;
        return {state:current.status === 'failed' ? 'expired' : 'open'};
      }
      // Pages may represent the plan as an object, code or numeric ID.
      const plan = await validatePlan(row.plan_code);
      const claimed = current.plan_object?.plan_code || current.plan?.plan_code || current.plan;
      verify(claimed === row.plan_code || (Number.isSafeInteger(plan.id) && claimed === plan.id));
      const paid = Date.parse(current.paid_at || current.paidAt);
      verify(Number.isFinite(paid) && paid <= Date.now() + 300000);
      const until = periodEnd(paid);
      if (row.state === 'revoked' && row.payment_id === ref) return;
      if (row.paid_until && Date.parse(until) < Date.parse(row.paid_until)) return;
      return {state:Date.parse(until) > Date.now() ? 'active':'paused',
        customer:current.customer.customer_code, payment:ref, until};
    },
    confirms(_row,status,event) {
      return event?.paid === true && event.reference === status.payment;
    },
    webhook(raw, headers) {
      const {event, data} = signedJSON(raw, headers, 'paystack', env.PAYSTACK_WEBHOOK_SECRET, key);
      if (data?.domain !== 'test' || !['charge.success','refund.processed'].includes(event)) return;
      const refund = event === 'refund.processed';
      const ref = refund ? data.transaction_reference : data.reference;
      if (!validRef(ref)) return;
      const attempt = /^promises-([a-f0-9-]{36})$/.exec(ref)?.[1];
      const id = attempt ||
        (refund ? ref : data.customer?.customer_code);
      if (id) return { id, attempt, event:event + ':' + ref, reference:ref, refund, paid:!refund };
    }
  };
}
