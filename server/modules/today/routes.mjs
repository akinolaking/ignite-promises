import {endpoint,readBody} from '../../shared/http.mjs';
import {bad} from '../../shared/errors.mjs';
export function todayRoutes(service,{authenticate,authenticateEditorial}){
  return {
    today:endpoint(['GET','POST'],async req=>{
      const publicRead=req.method==='GET'&&req.params.size===1&&req.params.get('scope')==='public';
      const voteExport=req.method==='GET'&&req.params.getAll('scope').length===1&&req.params.get('scope')==='votes'&&req.params.size<=2&&[...req.params.keys()].every(k=>['scope','after'].includes(k))&&req.params.getAll('after').length<=1;
      if(req.params.size&&!publicRead&&!voteExport)bad();
      const principal=publicRead?null:await authenticate(req.headers,false);
      if(voteExport)return service.voteExport(principal,req.params.get('after'));
      return req.method==='GET'?service.feed(principal):service.member(principal,readBody(req,['action','id']));
    }),
    todayEditorial:endpoint(['GET','POST'],async req=>{
      if(req.params.size)bad();
      const principal=await authenticateEditorial(req.headers);
      return service.editorial(principal,req.method==='POST'?readBody(req,['action','id','name','email','ministry','avatar','contributorId','title','days','start','isDefault','rights','reviewed','expectedReflection','reflection']):null);
    })
  };
}
