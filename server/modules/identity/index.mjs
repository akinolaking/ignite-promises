import {validCountry} from '../../../modules/journey/index.mjs';
import * as clerk from './providers/clerk.mjs';
import { identityService } from './service.mjs';
import { identityRoutes } from './routes.mjs';
import { createStaffMfa } from './staff-mfa.mjs';
import { privacyRepository,staffMfaRepository } from './repository.mjs';

export function createIdentity(provider = clerk, { readOnlyTest = false, connect, env = process.env, policy } = {}) {
  const service = identityService(
    readOnlyTest ? { ...provider, billingEnabled:() => false } : provider,
    { privacy:privacyRepository(connect,env.PROMISES_PRAYER_BOARD_V3==='true'), staffMfa:createStaffMfa(staffMfaRepository(connect),env), policy, env, validCountry }
  );
  return { authenticate: service.authenticate, authenticateApplicant:service.authenticateApplicant, authenticateEditorial:service.authenticateEditorial, syncFirstName:service.syncFirstName,syncCountry:service.syncCountry, routes: identityRoutes(service) };
}
