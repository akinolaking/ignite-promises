import { operationsRoutes } from './routes.mjs';
import { operationsService } from './service.mjs';
import { operationsRepository } from './repository.mjs';

export function createOperations({connect,authenticate,env=process.env,gateways}) {
  const repository=operationsRepository(connect);
  const service=operationsService(repository,env,gateways);
  return {async proEnabled(){
    const flags=await repository.policy();
    return flags.pro===true;
  },routes:operationsRoutes({authenticate,service}), requireConsent:service.requireConsent,
    recordRequest:service.recordRequest,mediaPolicy:service.mediaPolicy};
}
