import { endpoint,readBody } from '../../shared/http.mjs';
export function partnerRoutes({service,authenticate}) {
  return {partners:endpoint(['GET','POST'], async req => {
    const principal=await authenticate(req.headers,req.method==='POST');
    return service(principal,req.method==='POST'?readBody(req,['action','name','token','moodId','ownerId','id']):null);
  })};
}
