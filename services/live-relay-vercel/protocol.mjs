import {createHmac,timingSafeEqual} from 'node:crypto';
// Byte-for-byte compatible with the app API's signed relay protocol.
// Local tests cross-check this independent deployment's implementation.
export const endpoints=Object.freeze({
  production:'https://api.mypromises.xyz/v1/live',
  test:'https://ignite-promises-testing.vercel.app/v1/live'
});
const contexts=Object.freeze({production:'prj_rdvLqOeH3i91SRlRtFPBGLEyzKDv',test:'prj_CDcoTuy288l08trCeuelWMoBxEcw'});
export const roomPattern=/^[A-Z0-9]{6}$/;
export const streamPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const kinds=new Set(['publish','listen','phone','probe']);
function mac(key,text,environment){
  return createHmac('sha256',Buffer.from(key,'hex')).update((environment==='test'?'promises-live-test-v1/':'promises-live-v1/')+text).digest('base64url');
}
export function signer(key,environment){
  if(!/^[a-f0-9]{64}$/i.test(key||'')||!Object.hasOwn(endpoints,environment))throw Error('Invalid relay configuration');
  return {
    issue(purpose,code,stream,visitor='-',now=Date.now()){
      if(!kinds.has(purpose)||!roomPattern.test(code)||!streamPattern.test(stream)||(purpose==='listen'?!streamPattern.test(visitor):visitor!=='-'))throw Error('Invalid relay scope');
      const ttl=purpose==='publish'?600:purpose==='listen'?45:purpose==='phone'?20:15;
      const expires=Math.floor(now/1000)+ttl,payload=[purpose,code,stream,visitor,expires].join('/');
      return [visitor,expires,mac(key,payload,environment)].join('.');
    },
    verify(purpose,code,stream,ticket,now=Date.now()){
      if(!kinds.has(purpose)||!roomPattern.test(code)||!streamPattern.test(stream)||typeof ticket!=='string'||ticket.length>110)return null;
      const parts=ticket.split('.');
      if(parts.length!==3)return null;
      const [visitor,expires,signature]=parts;
      if((purpose==='listen'?!streamPattern.test(visitor):visitor!=='-')||!/^\d{10}$/.test(expires)||!/^[A-Za-z0-9_-]{43}$/.test(signature)||Number(expires)<=now/1000||Number(expires)>now/1000+610)return null;
      const expected=mac(key,[purpose,code,stream,visitor,expires].join('/'),environment);
      return timingSafeEqual(Buffer.from(signature),Buffer.from(expected))?visitor:null;
    }
  };
}
export function deployedConfig(env){
  const environment=env.LIVE_RELAY_ENV;
  // Never enable a different project, preview host or production alias with
  // a testing key. Runtime health is unavailable until securely configured.
  if(!Object.hasOwn(contexts,environment)||env.VERCEL_PROJECT_ID!==contexts[environment]||env.VERCEL_ENV!=='production'||env.LIVE_RELAY_ENABLED!=='true')return null;
  if(environment==='production'&&env.PROMISES_VERCEL_RELAY_PRODUCTION!=='true')return null;
  if(!/^[a-f0-9]{64}$/i.test(env.LIVE_RELAY_KEY||''))return null;
  let url;
  try{url=new URL(env.LIVE_RELAY_REDIS_URL||(env.LIVE_RELAY_MARKETPLACE_REDIS==='true'&&(environment==='test'||env.PROMISES_VERCEL_RELAY_PRODUCTION==='true')?env.REDIS_URL:undefined));if(url.protocol!=='rediss:'||!url.password||!['','/'].includes(url.pathname)||url.search||url.hash)return null;}
  catch{return null;}
  const number=(value,fallback,limit)=>{const n=value===undefined?fallback:Number(value);return Number.isInteger(n)&&n>0&&n<=limit?n:null};
  // Conservative limits until actual remote load/usage approval.
  const maxPublishers=number(env.LIVE_RELAY_CAPACITY,1,4),maxListeners=number(env.LIVE_RELAY_LISTENER_CAPACITY,6,50);
  if(!maxPublishers||!maxListeners)return null;
  return {environment,key:env.LIVE_RELAY_KEY,redisURL:url.href,maxPublishers,maxListeners,
    phoneEnabled:env.LIVE_PHONE_RELAY_ENABLED==='true'};
}
