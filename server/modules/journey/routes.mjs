import { endpoint, readBody } from '../../shared/http.mjs';

export function journeyRoutes({ service, authenticate }) {
  return {
    me: endpoint(['GET', 'PUT'], async req => {
      const principal = await authenticate(req.headers, req.method === 'GET');
      if (req.method === 'GET') return service.get(principal, req.params.get('access') === '1');
      const { profile } = readBody(req, ['profile']);
      return service.update(principal.userId, profile);
    }),
    entries: endpoint(['POST', 'DELETE'], async req => {
      const { userId } = await authenticate(req.headers);
      if (req.method === 'DELETE') return service.clear(userId);
      const body = readBody(req, ['moodId', 'day', 'ref', 'reflection']);
      return service.save(userId, body);
    })
  };
}
