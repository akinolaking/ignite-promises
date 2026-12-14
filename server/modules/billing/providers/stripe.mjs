import { price, request, signedJSON, verify } from './shared.mjs';

export function stripeProvider({ env, fetcher, live = false }) {
  const key = env.STRIPE_SECRET_KEY;
  const api = (path, body, attempt) => request(fetcher, 'stripe', key, path, {
    method: body ? 'POST' : 'GET',
    body: body ? new URLSearchParams(body) : undefined,
    headers: {
      'Stripe-Version': '2025-02-24.acacia',
      ...(attempt && { 'Idempotency-Key': 'promises-' + attempt })
    }
  }, undefined, live);
  return {
    async start(row, origin) {
      const id = row.attempt_id;
      const result = await api('/checkout/sessions', {
        mode: 'subscription',
        // A localised price can differ from the amount the entitlement verifies.
        'adaptive_pricing[enabled]': 'false',
        success_url: origin + '/Promises.html?checkout=return',
        cancel_url: origin + '/Promises.html?checkout=cancel',
        client_reference_id: id,
        'metadata[promises_attempt]': id,
        'subscription_data[metadata][promises_attempt]': id,
        'line_items[0][quantity]': '1',
        'line_items[0][price_data][currency]': 'usd',
        'line_items[0][price_data][unit_amount]': String(price),
        'line_items[0][price_data][recurring][interval]': 'month',
        'line_items[0][price_data][product_data][name]': 'Promises Pro'
      }, id);
      verify(result.livemode === live && (live ? /^cs_live_\w+$/ : /^cs_test_\w+$/).test(result.id) &&
        result.mode === 'subscription' && result.client_reference_id === id);
      return { id:result.id, url:result.url };
    },
    async manage(row, origin) {
      // Each Stripe subscription checkout creates a new customer. The
      // provider customer ID comes only from verified checkout details.
      const session = await api('/checkout/sessions/' + encodeURIComponent(row.session_id));
      verify(session.id === row.session_id && session.livemode === live &&
        session.client_reference_id === row.attempt_id && session.mode === 'subscription' &&
        session.status === 'complete' && session.customer === row.customer_id);
      const result = await api('/billing_portal/sessions', {
        customer:row.customer_id, return_url:origin + '/Promises.html?checkout=return'
      });
      verify(result.livemode === live && result.customer === row.customer_id &&
        result.object === 'billing_portal.session');
      return result.url;
    },
    async status(row, event) {
      const session = await api('/checkout/sessions/' + encodeURIComponent(row.session_id) +
        '?expand[]=subscription.latest_invoice.charge');
      verify(session.livemode === live && session.id === row.session_id &&
        session.client_reference_id === row.attempt_id && session.mode === 'subscription');
      if (session.status === 'expired') return {state:'expired'};
      if (session.status === 'open') return {state:'open'};
      const sub = session.subscription;
      verify(session.status === 'complete' && session.amount_total === price && session.currency === 'usd' &&
        sub?.livemode === live && sub.metadata?.promises_attempt === row.attempt_id &&
        /^cus_\w+$/.test(session.customer) && sub.customer === session.customer &&
        (!row.customer_id || session.customer === row.customer_id));
      // Retain the last paid period during a failed renewal, unless its
      // original charge has since been reversed. A late event for a previous
      // invoice cannot be used to revoke an independently paid renewal.
      if (row.state==='active' && row.payment_id &&
          (event?.reversal===row.payment_id || sub.status==='past_due')) {
        const prior = sub.latest_invoice?.charge;
        const verified = prior?.id===row.payment_id ? prior :
          await api('/charges/'+encodeURIComponent(row.payment_id));
        verify(verified?.livemode===live && verified.id===row.payment_id &&
          verified.amount===price && verified.currency==='usd' && verified.customer===row.customer_id);
        if (verified.refunded || verified.amount_refunded>0 || verified.disputed) {
          return {state:'revoked',customer:session.customer,payment:verified.id,until:row.paid_until};
        }
        // A negative notification can reach us before the charge lookup
        // reflects its new state. Do not acknowledge the delivery yet.
        if (event?.reversal===row.payment_id) verify(false);
        if (sub.status==='past_due' && new Date(row.paid_until).getTime()>Date.now()) return;
      }
      if (sub.status === 'canceled' || sub.status === 'incomplete_expired') return {state:'expired'};
      if (sub.status !== 'active' || session.payment_status !== 'paid') return {state:'paused',customer:session.customer};
      const item = sub.items?.data?.[0];
      const invoice = sub.latest_invoice, charge = invoice?.charge;
      verify(/^sub_\w+$/.test(sub.id) && sub.items?.data?.length === 1 &&
        sub.items.has_more!==true && item.quantity === 1 && item.price?.currency === 'usd' &&
        item.price.unit_amount === price && item.price.recurring?.interval === 'month' &&
        item.price.recurring.interval_count === 1 &&
        invoice?.livemode === live && /^in_\w+$/.test(invoice.id) && invoice.subscription === sub.id && invoice.customer === session.customer &&
        invoice.status === 'paid' && invoice.amount_paid === price && invoice.currency === 'usd' &&
        charge?.livemode === live && charge.amount === price && charge.currency === 'usd' &&
        charge.status === 'succeeded' && charge.paid === true && charge.customer === session.customer &&
        /^ch_\w+$/.test(charge.id) && Number.isSafeInteger(sub.current_period_end));
      if (charge.refunded || charge.amount_refunded > 0 || charge.disputed) {
        return {state:'revoked',customer:session.customer,payment:charge.id};
      }
      const until = sub.current_period_end * 1000;
      if (until <= Date.now()) return {state:'paused'};
      verify(until <= Date.now() + 33 * 86400000);
      return {state:'active', cancels:sub.cancel_at_period_end===true, payment:charge.id, invoice:invoice.id, subscription:sub.id,
        customer:session.customer, until:new Date(until).toISOString()};
    },
    confirms(row, status, event) {
      if (!event?.paid || event.customer !== status.customer ||
          (event.attempt && event.attempt!==row.attempt_id) ||
          (event.subscription && event.subscription!==status.subscription) ||
          (event.charge && event.charge!==status.payment)) return false;
      if (event.session) {
        // A replay of the original checkout must never extend a later period.
        return event.session === row.session_id && event.attempt === row.attempt_id &&
          event.subscription === status.subscription && event.invoice === status.invoice && !row.paid_until &&
          (!row.payment_id || status.payment === row.payment_id) && row.state !== 'revoked';
      }
      return typeof status.invoice === 'string' && event.invoice === status.invoice;

    },
    webhook(raw, headers) {
      const event = signedJSON(raw, headers, 'stripe', env.STRIPE_WEBHOOK_SECRET, key);
      if (event.livemode !== live || !/^evt_\w+$/.test(event.id) ||
          !/^(checkout\.session\.(completed|expired|async_payment_succeeded)|customer\.subscription\.(updated|deleted)|invoice\.(paid|payment_failed)|charge\.(refunded|dispute\.created))$/.test(event.type)) return;
      const obj = event.data?.object;
      const attempt = obj?.metadata?.promises_attempt || obj?.subscription_details?.metadata?.promises_attempt ||
        obj?.parent?.subscription_details?.metadata?.promises_attempt;
      const id = attempt || obj?.customer || obj?.charge;
      if (!id) return;
      const detail = { id, event:event.id, customer:obj.customer, attempt };
      if (event.type==='charge.refunded' || event.type==='charge.dispute.created') {
        const charge=event.type==='charge.refunded'?obj.id:obj.charge;
        return {...detail,reversal:/^ch_\w+$/.test(charge||'')?charge:undefined};
      }
      const complete = ['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type);
      if (complete && obj.client_reference_id === attempt && obj.mode === 'subscription' &&
          obj.payment_status === 'paid' && obj.amount_total === price && obj.currency === 'usd') {
        return {...detail, paid:true, session:obj.id, subscription:obj.subscription, invoice:obj.invoice};
      }
      if (event.type === 'invoice.paid' && obj.status === 'paid' &&
          obj.amount_paid === price && obj.currency === 'usd') {
        return {...detail, paid:true, invoice:obj.id, charge:obj.charge?.id ?? obj.charge,
          subscription:obj.subscription?.id ?? obj.subscription ?? obj.parent?.subscription_details?.subscription};
      }
      return detail;
    }
  };
}
