import { operationsRoutes } from './routes.mjs';
import { operationsService } from './service.mjs';
import { operationsRepository } from './repository.mjs';

export function createOperations({connect,authenticate,env=process.env}) {
  const service=operationsService(operationsRepository(connect),env);
  return {routes:operationsRoutes({authenticate,service}), requireConsent:service.requireConsent,
    recordRequest:service.recordRequest,mediaPolicy:service.mediaPolicy};
}
