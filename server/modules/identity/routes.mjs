import { endpoint, readBody } from '../../shared/http.mjs';
import { bad } from '../../shared/errors.mjs';

export function identityRoutes(service) {
  return {
    staffMembers:endpoint(['GET','POST'],req=>service.members(req.headers,req.params,req.method==='POST'?readBody(req,['action','id','confirmation']):null)),
    staffMfa:endpoint(['GET'],req=>{if(req.params?.size)bad();return service.staffMfa(req.headers);}),
    account: endpoint(['POST'], req => {
      if (req.params?.size) bad();
      const body = readBody(req, ['action','confirmation','challenge']);
      if (body.action === 'deleteConfirm') return service.erase(req.headers, body);
      if (Object.keys(body).length !== 1) bad();
      if (body.action === 'deleteRequest') return service.erase(req.headers, body);
      return service.changeStatus(req.headers, body.action);
    }),
    config: endpoint(['GET'], () => service.config()) };
}
