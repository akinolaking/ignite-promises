import {sha256} from '@noble/hashes/sha256';
import {bytesToHex} from '@noble/hashes/utils';

export const lockIntervals=Object.freeze([0,1,5,15]);
export const policyKey=id=>'promises.lock.v1.'+bytesToHex(sha256('member:'+id));
export const initialGate=Object.freeze({phase:'loading',active:false,minutes:null,pending:false,mounted:false,message:''});
const failed='Couldn’t check app lock. Your information stays hidden. Try again.';
const absent='Set up a screen lock in your phone settings. Some phones need fingerprint or face unlock.';
function decode(value){
  if(value===null)return null;
  const policy=JSON.parse(value);
  if(policy?.v!==1||policy.minutes!==null&&!lockIntervals.includes(policy.minutes))throw Error('Invalid lock policy');
  return policy.minutes;
}
function feedback(reason){
  if(['user_cancel','app_cancel','system_cancel'].includes(reason))return 'Check cancelled.';
  if(['not_enrolled','not_available','passcode_not_set'].includes(reason))return absent;
  if(reason==='lockout')return 'Your phone has paused biometric checks. Try again later.';
  return 'Your phone couldn’t confirm it was you. Try again.';
}

// Each controller belongs to a single mounted account. A cold start never
// trusts an old timestamp or an in-progress challenge from another account.
export function createProtection({userId,initial,read,write,shield,authenticate,cancel,commit,
    now=Date.now,schedule=setTimeout,unschedule=clearTimeout}){
  const key=policyKey(userId);
  let state={...initialGate,active:initial==='active'};
  let alive=true,task=null,timer,last=now(),wake=null;
  const update=change=>{
    if(!alive)return;
    state={...state,...change};commit(state);
  };
  const current=attempt=>alive&&task===attempt;
  const elapsed=()=>{
    const age=now()-last;
    return age<0||age>=state.minutes*60000;
  };
  function arm(){
    unschedule(timer);
    if(!alive||!state.active||state.phase!=='open'||!state.minutes||task)return;
    const check=()=>{
      if(!alive||state.phase!=='open')return;
      if(elapsed())lock();else arm();
    };
    timer=schedule(check,Math.max(1,last+state.minutes*60000-now()));
  }
  function open(minutes,message=''){
    last=now();
    update({phase:'open',mounted:true,pending:false,minutes,message});
    arm();
  }
  function invalidate(){
    const old=task;
    task=null;
    if(wake)wake(false);
    if(old?.prompt)cancel();
  }
  function lock(){
    if(!alive||state.minutes===null||state.phase!=='open')return;
    invalidate();
    unschedule(timer);
    update({phase:'locked',message:'',pending:false});
  }
  function touched(){
    if(!alive||!state.active||state.phase!=='open'||!state.minutes||task)return;
    if(elapsed()){lock();return true;}
    last=now();
    // The current timer checks the refreshed deadline without allocating a
    // new timer for every frame of a scroll gesture.
    if(!timer)arm();
  }
  async function restore(){
    if(!alive||task)return;
    const attempt=task={};
    update({phase:'loading',message:'',pending:false});
    try{
      const minutes=decode(await read(key));
      if(!current(attempt))return;
      await shield(minutes!==null);
      if(!current(attempt))return;
      task=null;
      if(minutes===null)open(null);
      else update({phase:'locked',minutes});
    }catch{
      if(!current(attempt))return;
      task=null;
      update({phase:'failed',message:failed});
    }
  }
  function change(next){
    if(!alive)return;
    const active=next==='active';
    if(!active){
      unschedule(timer);
      if(next==='background'&&task)task.wasAway=true;
      if(next==='background'&&task?.prompt){
        invalidate();update({pending:false,message:'Check cancelled.'});
      }
      update({active:false});
      if(!task&&state.minutes===0)lock();
      return;
    }
    if(!state.active&&state.phase==='open'&&state.minutes!==null&&!task&&elapsed())lock();
    update({active:true});
    if(wake)wake(true);
    arm();
  }
  async function confirm(minutes){
    const unlock=minutes===undefined;
    if(!alive||task||!state.active||state.phase!==(unlock?'locked':'open'))return;
    if(!unlock&&minutes!==null&&!lockIntervals.includes(minutes))return;
    if(!unlock&&minutes===state.minutes)return;
    const attempt=task={prompt:true};
    unschedule(timer);
    update({pending:true,message:''});
    try{
      const result=await authenticate(unlock?'Unlock Promises':minutes===null?'Turn off app lock':'Confirm app lock',
        ()=>current(attempt)&&state.active);
      if(!current(attempt))return;
      // iOS can deliver a Face ID response just before the active event.
      if(result?.success===true&&!state.active){
        const returned=await new Promise(resolve=>{
          const timeout=schedule(()=>wake?.(false),4000);
          wake=value=>{wake=null;unschedule(timeout);resolve(value);};
        });
        if(!current(attempt))return;
        if(!returned){cancelCheck();return;}
      }
      attempt.prompt=false;
      if(result?.success!==true||!state.active){
        task=null;
        update({pending:false,message:feedback(result?.error)});
        if(state.minutes===0&&!state.active)lock();
        arm();
        return;
      }
      if(unlock){
        task=null;open(state.minutes);return;
      }
      if(minutes!==null&&state.minutes===null)await shield(true);
      if(!current(attempt))return;
      await write(key,JSON.stringify({v:1,minutes}));
      if(!current(attempt))return;
      if(minutes===null)await shield(false);
      if(!current(attempt))return;
      task=null;
      if((!state.active||attempt.wasAway)&&minutes!==null)update({phase:'locked',minutes,pending:false});
      else open(minutes,minutes===null?'App lock is off.':'App lock saved.');
    }catch{
      if(!current(attempt))return;
      task=null;
      if(attempt.prompt){
        update({pending:false,message:feedback('unknown')});
        arm();
      }else{
        // A failed write can leave the native and stored policies at odds.
        // Re-read storage behind the privacy curtain before showing content.
        update({phase:'failed',pending:false,message:failed});
      }
    }
  }
  function cancelCheck(){
    if(!task?.prompt)return;
    invalidate();
    update({pending:false,message:'Check cancelled.'});
    arm();
  }
  function dispose(){
    alive=false;
    invalidate();unschedule(timer);
    void shield(false).catch(()=>{});
  }
  return {restore,confirm,cancelCheck,lock,change,touched,dispose};
}
