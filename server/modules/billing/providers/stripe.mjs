import { price, request, signedJSON, verify } from './shared.mjs';

export function stripeProvider({ env, fetcher }) {
  const key = env.STRIPE_SECRET_KEY;
  const api = (path, body, attempt) => request(fetcher, 'stripe', key, path, {
    method: body ? 'POST' : 'GET',
    body: body ? new URLSearchParams(body) : undefined,
    headers: {
      'Stripe-Version': '2025-02-24.acacia',
      ...(attempt && { 'Idempotency-Key': 'promises-' + attempt })
    }
  });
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
      verify(result.livemode === false && /^cs_test_[\w]+$/.test(result.id) &&
        result.mode === 'subscription' && result.client_reference_id === id);
      return { id:result.id, url:result.url };
    },
    async manage(row, origin) {
      // Each Stripe subscription checkout creates a new customer. The
      // provider customer ID comes only from verified checkout details.
      const session = await api('/checkout/sessions/' + encodeURIComponent(row.session_id));
      verify(session.id === row.session_id && session.livemode === false &&
        session.client_reference_id === row.attempt_id && session.mode === 'subscription' &&
        session.status === 'complete' && session.customer === row.customer_id);
      const result = await api('/billing_portal/sessions', {
        customer:row.customer_id, return_url:origin + '/Promises.html?checkout=return'
      });
      verify(result.livemode === false && result.customer === row.customer_id &&
        result.object === 'billing_portal.session');
      return result.url;
    },
    async status(row) {
      const session = await api('/checkout/sessions/' + encodeURIComponent(row.session_id) +
        '?expand[]=subscription.latest_invoice.charge');
      verify(session.livemode === false && session.id === row.session_id &&
        session.client_reference_id === row.attempt_id && session.mode === 'subscription');
      if (session.status === 'expired') return {state:'expired'};
      if (session.status === 'open') return {state:'open'};
      const sub = session.subscription;
      verify(session.status === 'complete' && session.amount_total === price && session.currency === 'usd' &&
        sub?.livemode === false && sub.metadata?.promises_attempt === row.attempt_id &&
        /^cus_\w+$/.test(session.customer) && sub.customer === session.customer &&
        (!row.customer_id || session.customer === row.customer_id));
      if (sub.status === 'canceled' || sub.status === 'incomplete_expired') return {state:'expired'};
      if (sub.status !== 'active' || session.payment_status !== 'paid') return {state:'paused'};
      const item = sub.items?.data?.[0];
      const invoice = sub.latest_invoice, charge = invoice?.charge;
      verify(sub.items?.data?.length === 1 && item.quantity === 1 && item.price?.currency === 'usd' &&
        item.price.unit_amount === price && item.price.recurring?.interval === 'month' &&
        item.price.recurring.interval_count === 1 &&
        invoice?.livemode === false && invoice.subscription === sub.id && invoice.customer === session.customer &&
        invoice.status === 'paid' && invoice.amount_paid === price && invoice.currency === 'usd' &&
        charge?.livemode === false && charge.amount === price && charge.currency === 'usd' &&
        charge.status === 'succeeded' && charge.paid === true && charge.customer === session.customer &&
        /^ch_\w+$/.test(charge.id) && Number.isSafeInteger(sub.current_period_end));
      if (charge.refunded || charge.amount_refunded > 0 || charge.disputed) return {state:'revoked'};
      const until = sub.current_period_end * 1000;
      if (until <= Date.now()) return {state:'paused'};
      verify(until <= Date.now() + 33 * 86400000);
      return {state:'active', payment:charge.id, customer:session.customer, until:new Date(until).toISOString()};
    },
    webhook(raw, headers) {
      const event = signedJSON(raw, headers, 'stripe', env.STRIPE_WEBHOOK_SECRET, key);
      if (event.livemode !== false || !/^evt_\w+$/.test(event.id) ||
          !/^(checkout\.session\.(completed|expired|async_payment_succeeded)|customer\.subscription\.(updated|deleted)|invoice\.(paid|payment_failed)|charge\.(refunded|dispute\.created))$/.test(event.type)) return;
      const obj = event.data?.object;
      const id = obj?.metadata?.promises_attempt || obj?.customer || obj?.charge;
      if (id) return { id, event:event.id };
    }
  };
}
