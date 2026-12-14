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
  async function api(path, body) {
    const result = await request(fetcher, 'paystack', key, path, body ? {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify(body)
    } : {});
    verify(result.status === true && result.data != null);
    return result;
  }
  async function findOrCreate() {
    let page = 1;
    while (true) {
      const {data, meta} = await api('/plan?interval=monthly&amount=' + price + '&perPage=100&page=' + page);
      verify(Array.isArray(data));
      const existing = data.find(p => p.name === product && validPlan(p));
      if (existing) return existing.plan_code;
      if (!(page < Number(meta?.pageCount))) break;
      verify(++page <= 10);
    }
    const {data} = await api('/plan', {
      name:product, amount:price, interval:'monthly', currency:'USD', send_invoices:false, send_sms:false
    });
    verify(validPlan(data));
    return data.plan_code;
  }
  async function validatePlan(code) {
    verify(planCode(code));
    const {data} = await api('/plan/' + code);
    verify(data.plan_code === code && validPlan(data));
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
      const code = env.PAYSTACK_PLAN_CODE || await store.plan(row.attempt_id, findOrCreate);
      await validatePlan(code);
      const ref = reference(row.attempt_id);
      const {data} = await api('/transaction/initialize', {
        email:testEmail(row.attempt_id), reference:ref, currency:'USD', amount:price, plan:code,
        callback_url:origin + '/Promises.html?checkout=return', channels:['card'],
        metadata:JSON.stringify({cancel_action:origin + '/Promises.html?checkout=cancel'})
      });
      verify(data.reference === ref);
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
    webhook(raw, headers) {
      const {event, data} = signedJSON(raw, headers, 'paystack', env.PAYSTACK_WEBHOOK_SECRET, key);
      if (data?.domain !== 'test' || !['charge.success','refund.processed'].includes(event)) return;
      const refund = event === 'refund.processed';
      const ref = refund ? data.transaction_reference : data.reference;
      if (!validRef(ref)) return;
      const id = /^promises-([a-f0-9-]{36})$/.exec(ref)?.[1] ||
        (refund ? ref : data.customer?.customer_code);
      if (id) return { id, event:event + ':' + ref, reference:ref, refund };
    }
  };
}
