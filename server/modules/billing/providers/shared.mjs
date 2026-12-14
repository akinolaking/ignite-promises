import { createHmac, timingSafeEqual } from 'node:crypto';
import { Problem } from '../../../shared/errors.mjs';

export const price = 299;
export function sandbox(key) {
  return typeof key === 'string' && /^sk_test_[\w]{10,}$/.test(key);
}

export function verify(condition) {
  if (!condition) throw new Problem(503, 'Could not verify this payment.', 'unverified_payment');
}

export async function request(fetcher, provider, key, path, options = {}, rejectResponse, live = false) {
  verify(live ? provider === 'stripe' && /^sk_live_[\w]{20,}$/.test(key) : sandbox(key));
  const host = provider === 'stripe' ? 'https://api.stripe.com/v1' : 'https://api.paystack.co';
  const response = await fetcher(host + path, {
    ...options,
    signal: AbortSignal.timeout(9000),
    redirect: 'error',
    headers: { ...options.headers, Authorization: 'Bearer ' + key }
  });
  if (!response.ok) {
    if (rejectResponse) rejectResponse(response.status, await response.json().catch(() => null));
    throw new Problem(503, 'This payment provider is unavailable.', 'provider_unavailable');
  }
  return response.json();
}

// A raw byte buffer is required. Never reconstruct a signed payload from JSON.
export function signedJSON(raw, headers, provider, secret, apiKey) {
  function reject() { throw new Problem(400, 'Invalid webhook'); }
  if (!Buffer.isBuffer(raw) && typeof raw !== 'string') reject();
  const bytes = Buffer.from(raw);
  if (bytes.length > 256 * 1024) throw new Problem(413, 'Webhook too large');
  const stripe = provider === 'stripe';
  const header = headers[provider + '-signature'];
  const legacy = !stripe && !secret && !header;
  if (!legacy && !/^whsec_[\w-]+$/.test(secret || '')) {
    throw new Problem(503, 'Webhook verification is not configured.');
  }
  const hmac = createHmac(stripe ? 'sha256' : 'sha512', legacy ? apiKey : secret);
  let signatures;
  if (legacy) {
    signatures = [headers['x-paystack-signature']];
  } else {
    if (typeof header !== 'string' || header.length > 4096) reject();
    const fields = header.split(',').map(x => x.trim());
    const timestamps = fields.filter(x => x.startsWith('t='));
    const t = timestamps[0]?.slice(2);
    if (timestamps.length !== 1 || !/^\d{10}$/.test(t) ||
        Math.abs(Math.floor(Date.now()/1000) - Number(t)) > 300) reject();
    hmac.update(t + '.');
    const pattern = stripe ? /^v1=([a-f0-9]{64})$/ : /^v1=whk_[\w-]+:([a-f0-9]{128})$/;
    signatures = fields.map(x => pattern.exec(x)?.[1]);
  }
  const expected = hmac.update(bytes).digest();
  if (!signatures.some(s => typeof s === 'string' && s.length === expected.length * 2 &&
      /^[0-9a-f]+$/.test(s) && timingSafeEqual(Buffer.from(s, 'hex'), expected))) reject();
  try {
    const parsed = JSON.parse(bytes.toString('utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {}
  return reject();
}
