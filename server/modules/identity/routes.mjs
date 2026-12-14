import { endpoint, readBody } from '../../shared/http.mjs';

export function identityRoutes(service) {
  return {
    account: endpoint(['POST'], req => service.changeStatus(req.headers, readBody(req,['action']).action)),
    config: endpoint(['GET'], () => service.config()) };
}
