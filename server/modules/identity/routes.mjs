import { endpoint } from '../../shared/http.mjs';

export function identityRoutes(service) {
  return { config: endpoint(['GET'], () => service.config()) };
}
