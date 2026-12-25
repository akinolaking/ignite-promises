import { endpoint } from '../../shared/http.mjs';
import { bad, Problem } from '../../shared/errors.mjs';

export function mediaRoutes(service, authenticate) {
  return {
    media: endpoint(['GET'], async ({ params, headers }) => {
      if (params.size === 2 && params.has('id') && params.get('chapter') === 'WEB') {
        if (!authenticate) throw new Problem(401, 'Sign in to read a chapter');
        const principal = await authenticate(headers, false);
        return service.chapter(params.get('id'), principal);
      }
      if (params.size !== 1 || !params.has('id')) bad('Choose a known theme');
      return service.resolve(params.get('id'));
    })
  };
}
