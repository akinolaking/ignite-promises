import {endpoint,readBody} from '../../shared/http.mjs';
import {bad} from '../../shared/errors.mjs';
export function todayRoutes(service,{authenticate,authenticateEditorial}){
  return {
    today:endpoint(['GET','POST'],async req=>{
      const publicRead=req.method==='GET'&&req.params.size===1&&req.params.get('scope')==='public';
      if(req.params.size&&!publicRead)bad();
      const principal=publicRead?null:await authenticate(req.headers,false);
      return req.method==='GET'?service.feed(principal):service.member(principal,readBody(req,['action','id']));
    }),
    todayEditorial:endpoint(['GET','POST'],async req=>{
      if(req.params.size)bad();
      const principal=await authenticateEditorial(req.headers);
      return service.editorial(principal,req.method==='POST'?readBody(req,['action','id','name','email','ministry','avatar','contributorId','title','days','start','isDefault','rights','reviewed']):null);
    })
  };
}
