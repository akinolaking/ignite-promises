import { endpoint, readBody } from '../../shared/http.mjs';
import { bad } from '../../shared/errors.mjs';

export function liveRoutes({ service, authenticate }) {
  return endpoint(['GET', 'POST'], req => {
    const params = req.params ?? new URL(req.url, 'https://promises.invalid').searchParams;
    if (req.method === 'GET') {
      if (params.size !== 1) bad('Provide only the session code.');
      return service.view(params.get('code'));
    }
    if (params.size) bad();
    const body = readBody(req, ['action', 'code', 'title', 'moodId', 'requestId', 'token', 'theme', 'stream', 'listener', 'sdp', 'mayEnd', 'seat', 'startsAt', 'reason', 'licensed', 'pass', 'hostLabel', 'caption', 'queue', 'metrics', 'mayCue', 'mode']);
    return service.change(body, () => authenticate(req, ['broadcast','create','openRelay','renewRelay'].includes(body.action)));
  });
}
