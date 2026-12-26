import { bad,Problem } from '../../shared/errors.mjs';
const idPattern=/^[a-f0-9]{64}$/;
const pageSize=25;
const label={
  boardPrayer:{title:'Someone prayed for you',detail:'Open your private prayer request.',destination:'prayerBoard'},
  checkin:{title:'Check-in saved',detail:'Your check-in is saved in Journey.',destination:'journey'},
  care:{title:'Prayer request update',detail:'Open Requests to see the latest response.',destination:'requests'},
  partnerShare:{title:'Prayer partner check-in',detail:'Your prayer partner shared a check-in. Open Prayer partners.',destination:'partners'},
  partnerCheck:{title:'Prayer partner update',detail:'Your prayer partner asked to check in with you.',destination:'partners'},
  partnerCall:{title:'Prayer partner call request',detail:'Your prayer partner requested a call. Review the request.',destination:'partners'},
  partnerPrayer:{title:'Prayer partner update',detail:'Your prayer partner indicated they prayed for you.',destination:'partners'}
};

function pack(rows,cursor) {
  const index=cursor?rows.findIndex(row=>row.id===cursor):-1;
  if(cursor&&index<0)throw new Problem(409,'The inbox changed. Refresh to continue.');
  const page=rows.slice(index+1,index+1+pageSize);
  return {items:page.map(row=>({id:row.id,kind:row.kind,at:row.at,read:row.read,...label[row.kind],...(row.kind==='boardPrayer'?{thread:row.thread}:{})})),
    unread:rows.filter(row=>!row.read).length,
    next:rows.length>index+1+pageSize?page.at(-1).id:null};
}
export function notificationService(store) {
  return async (owner,params,body)=>{
    const board=params.get('board')==='1';
    if(params.has('board')&&(!board||params.getAll('board').length!==1))bad();
    params.delete('board');
    const list=async()=>(await store.list(owner)).filter(row=>board||row.kind!=='boardPrayer');
    if(!body) {
      if([...params].some(([key,value])=>key!=='before'||!idPattern.test(value)||params.getAll(key).length!==1))bad();
      return pack(await list(),params.get('before'));
    }
    if(params.size)bad();
    const {action,id}=body;
    if(!['read','unread','readAll'].includes(action)||
      (action==='readAll'?id!==undefined:typeof id!=='string'||!idPattern.test(id)))bad();
    const rows=await list();
    if(action==='readAll')await store.read(owner,rows.filter(r=>!r.read).map(r=>r.id));
    else {
      if(!rows.some(row=>row.id===id))throw new Problem(404,'Notification not found.');
      if(action==='read')await store.read(owner,[id]);
      else await store.unread(owner,id);
    }
    return pack(await list(),null);
  };
}
