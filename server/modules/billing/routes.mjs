import { endpoint, readBody } from '../../shared/http.mjs';
import { bad } from '../../shared/errors.mjs';

export function billingRoutes({ service, authenticate, restricted = false }) {
  if (restricted) {
    // No callbacks, purchase initiation, gateway metadata or portal links.
    return { billing: endpoint(['GET'], async req => {
      if (req.params?.size) bad();
      const access = await service.access(await authenticate(req.headers, true));
      return { plan:access.adFree ? 'pro' : 'free', readOnly:true };
    }) };
  }
  const webhook = provider => endpoint(['POST'], async req => {
    const raw = typeof req.rawBody === 'function' ? await req.rawBody() : req.rawBody;
    return service.webhook(provider, req.headers, raw);
  });
  return {
    billing: endpoint(['GET','POST'], async req => {
      if (req.params?.size) bad();
      const principal = await authenticate(req.headers, true);
      if (req.method === 'GET') return service.summary(principal);
      const { provider, action, purchaseToken } = readBody(req, ['provider','action','purchaseToken']);
      if (action === 'playVerify' && provider === undefined) return service.playVerify(principal,purchaseToken);
      if (purchaseToken !== undefined) bad();
      if (action === 'playIntent' && provider === undefined) return service.playIntent(principal);
      if (action === 'manage' && provider === undefined) return service.manage(principal);
      if (action !== undefined) bad();
      return service.start(principal, provider);
    }),
    stripeWebhook:webhook('stripe'),
    paystackWebhook:webhook('paystack')
  };
}
