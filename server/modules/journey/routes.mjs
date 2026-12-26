import { endpoint, readBody } from '../../shared/http.mjs';
import { bad, Problem } from '../../shared/errors.mjs';

export function journeyRoutes({ service, authenticate }) {
  return {
    me: endpoint(['GET', 'PUT'], async req => {
      const principal = await authenticate(req.headers, req.method === 'GET');
      if (req.method === 'GET') {
        const { params, headers } = req;
        for (const [key, value] of params) {
          if (!['access', 'export', 'before'].includes(key) || params.getAll(key).length !== 1 ||
              (key !== 'before' && value !== '1')) bad('Invalid history request');
        }
        if (params.has('access') && params.size !== 1) bad('Invalid access request');
        return service.get(principal, {
          accessOnly: params.has('access'), exporting: params.has('export'),
          before: params.get('before'), timeZone: headers['x-time-zone']
        });
      }
      const { profile } = readBody(req, ['profile']);
      return service.update(principal.userId, profile);
    }),
    entries: endpoint(['POST', 'DELETE'], async req => {
      const principal = await authenticate(req.headers, req.method === 'POST');
      if (req.method === 'DELETE') return service.clear(principal.userId);
      const body = readBody(req, ['moodId', 'day', 'ref', 'reflection', 'context', 'expectedRevision']);
      return service.save(principal, body, req.headers['x-time-zone']);
    })
  };
}

export function spiritualRoutes({service,authenticate,requireConsent,enabled=false}){
  return {spiritualState:endpoint(['GET','POST','DELETE'],async req=>{
    const {userId}=await authenticate(req.headers,false);
    if(req.method==='DELETE')return service.revoke(userId);
    if(!enabled)throw new Problem(404,'Private activity sync is not available.');
    if(requireConsent)await requireConsent(userId);
    if(req.method==='GET')return service.load(userId);
    return service.save(userId,readBody(req,['expectedRevision','data']));
  })};
}
