import { endpoint, readBody } from '../../shared/http.mjs';
import { bad } from '../../shared/errors.mjs';

export function operationsRoutes({authenticate,service}) {
  function handle(run,fields) {
    return endpoint(['GET','POST'],async req=>{
      if (req.params?.size) bad();
      const principal=await authenticate(req.headers,false);
      return run(principal,req.method==='POST'?readBody(req,['action',...fields]):null);
    });
  }
  return {
    operations:handle(service.account,['version','accepted','privacy','training','id','consent','requestId',
      'minister','message','reason','ref','prayer','model']),
    cockpit:handle(service.cockpit,['reviewer','id','handle','reason','user','scope','name','ministry','verified',
      'checked','provider','enabled','status','category','priority']),
    ministry:handle(service.ministry,['id','reply','title','content'])
  };
}
