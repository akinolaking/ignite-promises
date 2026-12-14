import * as clerk from './providers/clerk.mjs';
import { identityService } from './service.mjs';
import { identityRoutes } from './routes.mjs';

export function createIdentity(provider = clerk, { readOnlyTest = false } = {}) {
  const service = identityService(readOnlyTest ? { ...provider, billingEnabled:() => false } : provider);
  return { authenticate: service.authenticate, routes: identityRoutes(service) };
}
