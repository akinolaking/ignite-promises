import { createHmac, timingSafeEqual } from 'node:crypto';

const productionOrigin='https://media.mypromises.xyz',testingOrigin='https://media-testing.mypromises.xyz';
const productionProject='prj_6qKsWAFTiH3G1nUNEvK6qFQudtTk';
const testingProject='prj_tmpdz7K6wMb7018FhHJ84eKOAO4b',testingHost='ignite-promises-testing.vercel.app',testingDB='rough-queen-87958143';
function sign(key, text,environment) {
  if(!['production','test'].includes(environment))throw Error('Unknown relay environment');
  // Keep production's existing v1 MAC; test tickets cannot authenticate even
  // if someone accidentally configures the same key in both environments.
  return createHmac('sha256',Buffer.from(key,'hex')).update((environment==='test'?'promises-live-test-v1/':'promises-live-v1/')+text).digest('base64url');
}

// Publisher and probe credentials are never used in URLs. A listener receives
// only a short-lived, visitor-scoped playback capability for a single stream.
export function grant(key, purpose, code, stream, visitor='-', now=Date.now(),environment='production') {
  const seconds=purpose==='publish'?600:purpose==='listen'?45:purpose==='phone'?20:15;
  const expires=Math.floor(now/1000)+seconds;
  const payload=[purpose,code,stream,visitor,expires].join('/');
  return [visitor,expires,sign(key,payload,environment)].join('.');
}

export function verify(key,purpose,code,stream,ticket,now=Date.now(),environment='production') {
  if (!['production','test'].includes(environment)||typeof ticket!=='string' || ticket.length>110) return null;
  const parts=ticket.split('.');
  if (parts.length!==3) return null;
  const [visitor,expires,mac]=parts;
  if ((purpose==='listen'?!/^[0-9a-f-]{36}$/.test(visitor):visitor!=='-') ||
      !/^\d{10}$/.test(expires) || !/^[A-Za-z0-9_-]{43}$/.test(mac) ||
      Number(expires)<=now/1000 || Number(expires)>now/1000+610) return null;
  const expected=sign(key,[purpose,code,stream,visitor,expires].join('/'),environment);
  return timingSafeEqual(Buffer.from(expected),Buffer.from(mac))?visitor:null;
}

export function createRelay(env={}) {
  const {LIVE_RELAY_KEY:key,LIVE_PHONE_RELAY_ENABLED:phoneEnabled,LIVE_RELAY_ENV:requested}=env;
  if (!/^[a-f0-9]{64}$/i.test(key||'')) return null;
  const isolated=env.VERCEL_ENV==='production'&&env.VERCEL_PROJECT_ID===testingProject&&
    env.VERCEL_PROJECT_PRODUCTION_URL===testingHost&&env.NEON_PROJECT_ID===testingDB&&
    /^pk_test_/.test(env.CLERK_PUBLISHABLE_KEY||'')&&/^sk_test_/.test(env.CLERK_SECRET_KEY||'');
  const testMarker=env.VERCEL_PROJECT_ID===testingProject||env.VERCEL_PROJECT_PRODUCTION_URL===testingHost||env.NEON_PROJECT_ID===testingDB;
  if(requested==='test'&&!isolated||testMarker&&requested!=='test'||requested&& !['test','production'].includes(requested))return null;
  // Existing legacy production grants remain compatible with gate off. New
  // distributed relay renewal requires exact production API identity and a
  // deliberate second release switch in addition to the normal enable flag.
  const production=env.VERCEL_ENV==='production'&&env.VERCEL_PROJECT_ID===productionProject&&
    env.APP_ORIGIN?.split(',')[0]==='https://app.mypromises.xyz'&&
    !!env.NEON_PROJECT_ID&&env.NEON_PROJECT_ID!==testingDB&&
    URL.parse(env.DATABASE_URL||'')?.username==='promises_runtime'&&
    /^pk_live_/.test(env.CLERK_PUBLISHABLE_KEY||'')&&/^sk_live_/.test(env.CLERK_SECRET_KEY||'');
  const productionRenew=env.PROMISES_VERCEL_RELAY_PRODUCTION==='true';
  if(productionRenew&&(requested!=='production'||!production))return null;
  const environment=requested==='test'?'test':'production',origin=environment==='test'?testingOrigin:productionOrigin;
  const url=(code,stream)=>origin+'/v1/'+code+'/'+stream+'.mp3';
  const token=(purpose,code,stream,visitor='-')=>grant(key,purpose,code,stream,visitor,Date.now(),environment);
  return {
    renewPhone:(environment==='test'||productionRenew&&production)&&env.PROMISES_VERCEL_RELAY_RESUME==='true'&&phoneEnabled==='true',
    publisher:(code,stream)=>({code,url:url(code,stream),password:token('publish',code,stream)}),
    ...(phoneEnabled==='true'&&{
      phonePublisher:(code,stream)=>({code,url:origin.replace('https:','wss:')+'/v1/'+code+'/'+stream+'.pcm',
        password:token('phone',code,stream)})
    }),
    listener:(code,stream,visitor)=>url(code,stream)+'?ticket='+token('listen',code,stream,visitor),
    probe:(code,stream,token)=>verify(key,'probe',code,stream,token,Date.now(),environment)
  };
}
