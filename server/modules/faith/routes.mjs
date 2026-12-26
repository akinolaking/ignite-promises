import {endpoint,readBody} from '../../shared/http.mjs';
import {bad} from '../../shared/errors.mjs';
export function faithRoutes(svc,{authenticate,authenticateEditorial}){
 return {
  faith:endpoint(['GET','POST'],async req=>{
   const publicRead=req.method==='GET'&&req.params.size===1&&req.params.get('scope')==='public';
   if(req.params.size&&!publicRead)bad();
   const p=publicRead?null:await authenticate(req.headers,false);
   return svc.member(p,req.method==='POST'?readBody(req,['action','id']):null)
  }),
  faithEditorial:endpoint(['GET','POST'],async req=>{
   if(req.params.size)bad();
   const p=await authenticateEditorial(req.headers);
   return svc.editorial(p,req.method==='POST'?readBody(req,['action','id','requestId','resource','reviewed','rights','slot']):null)
  })
 };
}
