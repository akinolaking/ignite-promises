import { endpoint } from '../../shared/http.mjs';
import { bad } from '../../shared/errors.mjs';

export function mediaRoutes(service) {
  return {
    media: endpoint(['GET'], ({ params }) => {
      if (params.size !== 1 || !params.has('id')) bad('Choose a known theme');
      return service.resolve(params.get('id'));
    })
  };
}
