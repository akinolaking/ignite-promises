import { endpoint, readBody } from '../../shared/http.mjs';
import { bad } from '../../shared/errors.mjs';

export function billingRoutes({ service, authenticate }) {
  const webhook = provider => endpoint(['POST'], async req => {
    const raw = typeof req.rawBody === 'function' ? await req.rawBody() : req.rawBody;
    return service.webhook(provider, req.headers, raw);
  });
  return {
    billing: endpoint(['GET','POST'], async req => {
      if (req.params?.size) bad();
      const principal = await authenticate(req.headers, true);
      if (req.method === 'GET') return service.summary(principal);
      const { provider, action } = readBody(req, ['provider','action']);
      if (action === 'manage' && provider === undefined) return service.manage(principal);
      if (action !== undefined) bad();
      return service.start(principal, provider);
    }),
    stripeWebhook:webhook('stripe'),
    paystackWebhook:webhook('paystack')
  };
}
