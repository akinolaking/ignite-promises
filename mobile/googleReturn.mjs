// OAuth belongs to a specific device-side Clerk attempt. Never persist a callback URL or token.
export const googleReturnUrl='ignitepromises://auth-callback';
const key='promises.google.pending.v1';
const cancelled=()=>Object.assign(new Error('Sign-in interrupted'),{code:'cancelled'});
const incomplete=()=>Object.assign(new Error('Additional verification needed'),{code:'additional_step'});

function nonce(url) {
  if(typeof url!=='string'||!/^ignitepromises:\/\/auth-callback\/?\?/.test(url))return null;
  try {
    const u=new URL(url);
    const values=u.searchParams.getAll('rotating_token_nonce');
    if(u.hash||values.length!==1||!values[0]||values[0].length>2048)return null;
    return values[0];
  }catch{return null;}
}
export const isGoogleReturn=url=>!!nonce(url);

// On Android, the foreground notification can precede the custom-tab URL.
// Listen before opening the tab, then allow the matching return intent to arrive.
export async function waitForGoogle(linking,open,grace=2400){
  let receive,timer;
  const incoming=new Promise(resolve=>{receive=resolve;});
  const subscription=linking.addEventListener('url',({url})=>{if(nonce(url))receive(url);});
  try {
    const result=await Promise.race([incoming.then(url=>({type:'success',url})),open()]);
    if(result?.type==='success'&&nonce(result.url))return result.url;
    const late=await Promise.race([incoming,new Promise(resolve=>{timer=setTimeout(resolve,grace);})]);
    if(!late)throw result?.type==='success'?incomplete():cancelled();
    return late;
  }finally{clearTimeout(timer);subscription.remove();}
}

export function googleFlow({clerk,store,linking,browser,native,active,now=Date.now}){
  const requireOwner=()=>{if(!active()||clerk.session)throw cancelled();};
  async function finish(url,id){
    const challenge=nonce(url), {signIn,signUp}=clerk.client;
    requireOwner();
    if(!challenge||!id||signIn.id!==id)throw cancelled();
    await signIn.reload({rotatingTokenNonce:challenge});
    requireOwner();
    if(signIn.id!==id)throw cancelled();
    const transfer=signIn.firstFactorVerification?.status==='transferable';
    if(transfer)await signUp.create({transfer:true});
    requireOwner();
    const resource=transfer?signUp:signIn;
    if(resource.status!=='complete'||!resource.createdSessionId)throw incomplete();
    return {signIn,signUp,createdSessionId:resource.createdSessionId,
      setActive:args=>clerk.setActive(args)};
  }
  async function forget(){
    await store.deleteItemAsync(key).catch(()=>{});
  }
  async function resume(url){
    if(!nonce(url))return;
    const raw=await store.getItemAsync(key);
    if(!raw)return;
    await forget();
    let saved;
    try{saved=JSON.parse(raw);}catch{throw cancelled();}
    const age=now()-saved?.at;
    if(!(age>=0&&age<600000))throw cancelled();
    return finish(url,saved.id);
  }
  async function launch(options,browserOnly=false){
    requireOwner();
    await forget();
    requireOwner();
    if(native&&!browserOnly){
      try{
        const result=await native();
        requireOwner();
        if(result?.createdSessionId)return result;
        if(result?.signIn?.status==='needs_second_factor'||result?.signUp?.status==='missing_requirements')throw incomplete();
        throw cancelled();
      }catch(err){
        // User dismissal must not reopen a provider. Unsupported phones and
        // installations without matching Play credentials can still use OAuth.
        if(['cancelled','SIGN_IN_CANCELLED','ERR_CANCELED','additional_step'].includes(err?.code)||err?.errors?.length)throw err;
        requireOwner();
      }
    }
    const {signIn}=clerk.client;
    await signIn.create({...options,redirectUrl:googleReturnUrl});
    requireOwner();
    const url=signIn.firstFactorVerification?.externalVerificationRedirectURL?.toString();
    const id=signIn.id;
    if(!id||!url?.startsWith('https://'))throw incomplete();
    await store.setItemAsync(key,JSON.stringify({id,at:now()}),{keychainAccessible:store.WHEN_UNLOCKED_THIS_DEVICE_ONLY});
    try{
      requireOwner();
      const callback=await waitForGoogle(linking,()=>browser.openAuthSessionAsync(url,googleReturnUrl));
      return await finish(callback,id);
    }finally{await forget();}
  }
  return {launch,resume,forget};
}
