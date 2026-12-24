import { createHmac, timingSafeEqual } from 'node:crypto';

const origin='https://media.mypromises.xyz';
function sign(key, text) {
  return createHmac('sha256',Buffer.from(key,'hex')).update('promises-live-v1/'+text).digest('base64url');
}

// Publisher and probe credentials are never used in URLs. A listener receives
// only a short-lived, visitor-scoped playback capability for a single stream.
export function grant(key, purpose, code, stream, visitor='-', now=Date.now()) {
  const seconds=purpose==='publish'?600:purpose==='listen'?45:purpose==='phone'?20:15;
  const expires=Math.floor(now/1000)+seconds;
  const payload=[purpose,code,stream,visitor,expires].join('/');
  return [visitor,expires,sign(key,payload)].join('.');
}

export function verify(key,purpose,code,stream,ticket,now=Date.now()) {
  if (typeof ticket!=='string' || ticket.length>110) return null;
  const parts=ticket.split('.');
  if (parts.length!==3) return null;
  const [visitor,expires,mac]=parts;
  if ((purpose==='listen'?!/^[0-9a-f-]{36}$/.test(visitor):visitor!=='-') ||
      !/^\d{10}$/.test(expires) || !/^[A-Za-z0-9_-]{43}$/.test(mac) ||
      Number(expires)<=now/1000 || Number(expires)>now/1000+610) return null;
  const expected=sign(key,[purpose,code,stream,visitor,expires].join('/'));
  return timingSafeEqual(Buffer.from(expected),Buffer.from(mac))?visitor:null;
}

export function createRelay({LIVE_RELAY_KEY:key,LIVE_PHONE_RELAY_ENABLED:phoneEnabled}={}) {
  if (!/^[a-f0-9]{64}$/i.test(key||'')) return null;
  const url=(code,stream)=>origin+'/v1/'+code+'/'+stream+'.mp3';
  return {
    publisher:(code,stream)=>({code,url:url(code,stream),password:grant(key,'publish',code,stream)}),
    ...(phoneEnabled==='true'&&{
      phonePublisher:(code,stream)=>({code,url:'wss://media.mypromises.xyz/v1/'+code+'/'+stream+'.pcm',
        password:grant(key,'phone',code,stream)})
    }),
    listener:(code,stream,visitor)=>url(code,stream)+'?ticket='+grant(key,'listen',code,stream,visitor),
    probe:(code,stream,token)=>verify(key,'probe',code,stream,token)
  };
}
