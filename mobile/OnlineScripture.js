import {useEffect,useRef,useState} from 'react';
import {parseOnlineReference,approvedOnlineResponse,validOnlinePassage} from './scriptureOnline.mjs';

export function useOnlinePassage({api,offline=false,enabled=false,preferred=true,reference,userId}){
  const parsed=parseOnlineReference(reference);
  const id=parsed?.id;
  const request=useRef(api);request.current=api;
  const [display,setDisplay]=useState(null);
  const ready=!!enabled&&!!preferred&&!offline&&!!id&&!!userId&&!!api;
  useEffect(()=>{
    setDisplay(null);
    if(!ready)return;
    const task=new AbortController(),run=request.current;
    (async()=>{
      try{
        const access=await run('/api/media?edition=NKJV&access=1','GET',undefined,task.signal);
        if(task.signal.aborted||!approvedOnlineResponse(access))return;
        const value=await run('/api/media?edition=NKJV&passage='+encodeURIComponent(id),'GET',undefined,task.signal);
        const passage=validOnlinePassage(value,id);
        if(!task.signal.aborted&&passage)setDisplay({userId,passage});
      }catch{}
    })();
    return ()=>task.abort();
  },[ready,id,userId]);
  // A changed verse, account, preference or connection immediately removes
  // the protected display, even before its in-flight request is cancelled.
  return ready&&display?.userId===userId&&display.passage.id===id?display.passage:null;
}
