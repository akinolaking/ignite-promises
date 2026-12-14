import * as clerk from './providers/clerk.mjs';
import { identityService } from './service.mjs';
import { identityRoutes } from './routes.mjs';
import { privacyRepository } from './repository.mjs';

export function createIdentity(provider = clerk, { readOnlyTest = false, connect, env = process.env, policy } = {}) {
  const service = identityService(
    readOnlyTest ? { ...provider, billingEnabled:() => false } : provider,
    { privacy:privacyRepository(connect), policy, env }
  );
  return { authenticate: service.authenticate, routes: identityRoutes(service) };
}
