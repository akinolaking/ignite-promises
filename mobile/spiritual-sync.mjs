// Only explicitly enabled private activity is synced. Focus is always device-
// local. The caller owns the authenticated account API and encrypted vault.
const syncDefault=()=>({enabled:false,revision:'new',dirty:false,revokePending:false});
export const syncStatus=state=>({...syncDefault(),...state.sync});
export const sharedPayload=state=>({prayers:state.prayers,
  plans:state.plans.map(p=>({...p,remind:false,paused:false,snoozedUntil:null})),activity:state.activity,insights:state.insights});
// Notification permission and opt-in are always per phone, even when a
// private goal's days/time synchronize to another signed-in device.
function restorePayload(prev,remote){
  return {...remote,plans:remote.plans.map(p=>{
    const local=prev.plans.find(x=>x.practice===p.practice);
    return {...p,remind:!!local?.remind,paused:!!local?.paused,snoozedUntil:local?.snoozedUntil??null};
  })};
}
const canonical=value=>Array.isArray(value)?'['+value.map(canonical).join(',')+']':
  value&&typeof value==='object'?'{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}':JSON.stringify(value);
const same=(one,two)=>canonical(one)===canonical(two);
const empty=data=>!data.prayers.length&&!data.plans.length&&!data.activity.length&&!data.insights;
const validResponse=remote=>remote&&typeof remote.revision==='string'&&
  (remote.revision==='new'||/^[a-f0-9-]{36}$/i.test(remote.revision))&&
  (remote.data===null||remote.data&&Array.isArray(remote.data.prayers)&&Array.isArray(remote.data.plans)&&
    Array.isArray(remote.data.activity)&&typeof remote.data.insights==='boolean');
function response(value){if(!validResponse(value))throw Error('Invalid private backup response');return value;}

export function spiritualSync({vault,api,current=()=>true,online=()=>true}){
  let ending=Promise.resolve();
  const run=task=>{const next=ending.then(task,task);ending=next.catch(()=>{});return next;};
  const can=()=>current()&&online();
  const state=()=>vault.load();
  const request=async(method='GET',body)=>{
    if(!can())throw Error('Offline');
    const result=response(await api('/api/spiritualState',method,body));
    if(!current())throw Error('Account changed');
    return result;
  };
  async function mutate(fn){
    if(!current())return null;
    return vault.change(prev=>current()?fn(prev):prev);
  }
  async function ack(remote,sent){
    const saved=await mutate(prev=>{
      const meta=syncStatus(prev);
      if(!meta.enabled||meta.revokePending)return prev;
      // Another local edit may have arrived while a POST was in-flight. Mark
      // its new snapshot dirty without losing it or the server acknowledgement.
      return {...prev,sync:{...meta,revision:remote.revision,dirty:!same(sharedPayload(prev),sent)}};
    });
    return saved&&syncStatus(saved).dirty?'queued':'synced';
  }
  async function reconcile(){
    const local=await state(),meta=syncStatus(local);
    if(!current())return 'off';
    if(meta.revokePending){
      if(!can())return 'revocation-pending';
      try{
        const revoked=await request('DELETE');
        await mutate(prev=>({...prev,sync:{...syncDefault(),revision:revoked.revision}}));
        return 'off';
      }catch{return 'revocation-pending';}
    }
    if(!meta.enabled)return 'off';
    if(!can())return meta.dirty?'queued':'offline';
    try{
      const remote=await request(),payload=sharedPayload(local);
      if(!current())return 'off';
      if(remote.data&&same(remote.data,payload))return ack(remote,payload);
      if(meta.dirty){
        if(remote.revision!==meta.revision)return 'conflict';
        const acknowledged=await request('POST',{expectedRevision:meta.revision,data:payload});
        return ack(acknowledged,payload);
      }
      if(remote.revision===meta.revision)return 'synced';
      if(remote.data===null){
        await mutate(prev=>{
          // Another device revoked the backup. Local activity stays private;
          // never automatically recreate it or re-enable sync.
          return {...prev,sync:{...syncDefault(),revision:remote.revision}};
        });
        return 'revoked';
      }
      const updated=await mutate(prev=>{
        const latest=syncStatus(prev);
        if(latest.dirty||!latest.enabled||latest.revokePending||latest.revision!==meta.revision)return prev;
        return {...prev,...restorePayload(prev,remote.data),sync:{enabled:true,revision:remote.revision,dirty:false,revokePending:false}};
      });
      return updated&&syncStatus(updated).dirty?'queued':'synced';
    }catch(error){return error?.status===409?'conflict':meta.dirty?'queued':'offline';}
  }
  return {
    refresh:()=>run(reconcile),
    enable:()=>run(async()=>{
      if(!current())return 'off';
      const previous=await state();
      if(syncStatus(previous).revokePending)return 'revocation-pending';
      // User consent is recorded before any network write. Offline enable
      // does not assume a blank cloud revision; a later read resolves it.
      if(!can()){
        await mutate(prev=>({...prev,sync:{...syncStatus(prev),enabled:true,dirty:true}}));
        return 'queued';
      }
      try{
        const remote=await request();
        const updated=await mutate(prev=>{
          const data=sharedPayload(prev);
          if(remote.data!==null&&(empty(data)||same(data,remote.data))){
            return {...prev,...restorePayload(prev,remote.data),sync:{enabled:true,revision:remote.revision,dirty:false,revokePending:false}};
          }
          return {...prev,sync:{...syncStatus(prev),enabled:true,dirty:true,revokePending:false,
            // Present a conflict when two different nonempty copies exist.
            revision:remote.data===null?remote.revision:'new'}};
        });
        return updated?reconcile():'off';
      }catch{return 'offline';}
    }),
    resolve:choice=>run(async()=>{
      if(!['cloud','local'].includes(choice)||!can())return 'offline';
      try{
        const remote=await request();
        if(choice==='cloud'){
          await mutate(prev=>remote.data===null?{...prev,sync:{...syncDefault(),revision:remote.revision}}:
            {...prev,...restorePayload(prev,remote.data),sync:{enabled:true,revision:remote.revision,dirty:false,revokePending:false}});
          return remote.data===null?'revoked':'synced';
        }
        // Choosing this phone is a new explicit decision after seeing conflict.
        await mutate(prev=>({...prev,sync:{enabled:true,revision:remote.revision,dirty:true,revokePending:false}}));
        return reconcile();
      }catch{return 'offline';}
    }),
    exportCloud:()=>run(async()=>{
      const local=await state();
      if(!syncStatus(local).enabled&&!syncStatus(local).revokePending)throw Error('Backup not enabled');
      return (await request()).data;
    }),
    disable:()=>run(async()=>{
      await mutate(prev=>({...prev,sync:{...syncStatus(prev),enabled:false,dirty:false,revokePending:true}}));
      return reconcile();
    })
  };
}
