import { endpoint, readBody } from '../../shared/http.mjs';
import { bad } from '../../shared/errors.mjs';

export function operationsRoutes({authenticate,authenticateApplicant,service}) {
  function handle(run,fields) {
    return endpoint(['GET','POST'],async req=>{
      if (req.params?.size) bad();
      const principal=await authenticate(req.headers,false);
      return run(principal,req.method==='POST'?readBody(req,['action',...fields]):null);
    });
  }
  return {
    ...(service.reviews?{reviews:endpoint(['GET','POST'],async req=>{
      const staff=req.method==='GET'&&req.params?.size===1&&req.params.get('scope')==='staff';
      if(req.params?.size&&!staff)bad();
      const principal=await authenticate(req.headers,false);
      const body=req.method==='POST'?readBody(req,['action','id','reviewer','reason','outcome']):null;
      return service.reviews(principal,body,staff);
    })}:{}),
    operations:handle(service.account,['version','accepted','privacy','training','id','consent','requestId',
      'minister','message','reason','ref','prayer','model','adult','language','window','evidence']),
    cockpit:handle(service.cockpit,['reviewer','id','handle','reason','user','scope','name','ministry','verified',
      'checked','provider','enabled','status','category','priority','trace','resolution','outcome','days','induction','rights','accessible','application']),
    ministry:authenticateApplicant?endpoint(['GET','POST'],async req=>{
      if(req.params?.size)bad();
      const body=req.method==='POST'?readBody(req,['action','id','reply','title','content','induction','proof','name','ministry','training','conduct']):null;
      const applicant=['application','apply','cancelApplication'].includes(body?.action);
      return service.ministry(await (applicant?authenticateApplicant(req.headers):authenticate(req.headers,false)),body);
    }):handle(service.ministry,['id','reply','title','content','induction','proof','name','ministry','training','conduct'])
  };
}
