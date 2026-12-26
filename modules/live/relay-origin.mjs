// Never accept a caller-supplied relay origin. Each trusted client context
// selects exactly one fixed host; legacy/development clients retain production.
export const productionRelayHost='media.mypromises.xyz';
export const testingRelayHost='media-testing.mypromises.xyz';
export const testingAPIHost='ignite-promises-testing.vercel.app';
export function browserRelayTarget(hostname){
  return hostname===testingAPIHost?'test':'production';
}
export function nativeRelayTarget(base,channel){
  if(channel==='testing')return base==='https://'+testingAPIHost?'test':null;
  if(channel==='production')return base==='https://api.mypromises.xyz'?'production':null;
  if(base==='https://'+testingAPIHost)return null;
  return 'production';
}
export function relayMount(url,code,kind,target='production'){
  const host=target==='production'?productionRelayHost:target==='test'?testingRelayHost:null;
  if(!host||typeof url!=='string'||!['phone','publish','listen'].includes(kind)||typeof code!=='string'||code.length!==6||!/^[A-Z0-9]{6}$/.test(code))return null;
  const prefix=(kind==='phone'?'wss://':'https://')+host+'/v1/'+code+'/';
  if(!url.startsWith(prefix))return null;
  const mount=url.slice(prefix.length);
  const stream='([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})';
  const suffix=kind==='phone'?'\\.pcm':kind==='publish'?'\\.mp3':'\\.mp3\\?ticket=[A-Za-z0-9_.-]{1,110}';
  const match=new RegExp('^'+stream+suffix+'$').exec(mount);
  return match?.[0]===mount?match[1]:null;
}
