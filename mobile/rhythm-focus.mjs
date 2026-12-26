// No native focus is assumed. Calls are scoped to a given, currently-mounted
// screen; asynchronous starts cannot outlive a cancelled session/account.
export function focusController(native,platform){
  let seq=0,tail=Promise.resolve(),current=null;
  const enqueue=task=>{const next=tail.then(task,task);tail=next.catch(()=>{});return next;};
  const status=()=>platform==='ios'?'system':!native?'unavailable':native.status();
  return {
    status,
    settings:()=>native?.openSettings(),
    async start(context,minutes){
      const rev=++seq;
      return enqueue(async()=>{
        if(rev!==seq||platform!=='android'||!native)return platform==='ios'?'system':'unavailable';
        if(current)await native.stop();
        const result=await native.start(Math.max(1,Math.min(15,minutes)));
        if(rev!==seq){if(result==='active')await native.stop();return 'ended';}
        current=result==='active'?context:null;
        return result;
      });
    },
    end(){
      seq++;
      return enqueue(async()=>{current=null;if(platform==='android'&&native)return await native.stop()!==false;return true;});
    },
    current:()=>current
  };
}
