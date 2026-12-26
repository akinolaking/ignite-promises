import { createHmac, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';

// This map is shared with contract checks. The old /api/* paths still work
// for installed mobile apps. No dynamic handler name comes from a payload.
export const versions=Object.freeze({
  config:'config', me:'me', entries:'entries', spiritualState:'spiritualState', live:'live', media:'media',
  'billing/checkout':'billing', 'webhooks/stripe':'stripeWebhook',
  'webhooks/paystack':'paystackWebhook', partners:'partners', prayerShares:'prayerShares', account:'account',
  operations:'operations', cockpit:'cockpit', ministry:'ministry', reviews:'reviews', faith:'faith',faithEditorial:'faithEditorial',today:'today', todayEditorial:'todayEditorial',staffMfa:'staffMfa',staffMembers:'staffMembers',notifications:'notifications',feedback:'feedback',feedbackStaff:'feedbackStaff',prayerBoard:'prayerBoard',prayerBoardStaff:'prayerBoardStaff'
});
export const appSites=['https://mypromises.xyz','https://app.mypromises.xyz',
  'https://live.mypromises.xyz','https://console.mypromises.xyz','https://cockpit.mypromises.xyz'];
export function acceptedOrigins(env) {
  const hosts=env.APP_ORIGIN ? env.APP_ORIGIN.split(',').map(s=>s.trim()) :
    [env.VERCEL_URL,env.VERCEL_PROJECT_PRODUCTION_URL,env.VERCEL_ENV==='preview'&&env.VERCEL_BRANCH_URL].filter(Boolean).map(host=>'https://'+host);
  if(env.VERCEL_ENV==='production' && env.VERCEL_PROJECT_PRODUCTION_URL!=='ignite-promises-testing.vercel.app') {
    return hosts.length && hosts.every(h=>appSites.includes(h))?hosts:[];
  }
  return hosts.filter(h=>URL.parse(h)?.origin===h&&h.startsWith('https://'));
}
const buckets={account:10,partners:35,prayerShares:35,billing:15,media:90,me:90,entries:35,spiritualState:35,
  live:360,operations:70,cockpit:90,ministry:70,reviews:40,faith:60,faithEditorial:35,today:60,todayEditorial:35,staffMfa:12,staffMembers:20,notifications:60,feedback:8,feedbackStaff:40,prayerBoard:45,prayerBoardStaff:45,config:90};
const hooks=new Set(['stripeWebhook','paystackWebhook']);
const allowedMethods=['GET','POST','DELETE','PUT','OPTIONS'];
export function transport({env,connect,recordRequest}) {
  const hosted=env.VERCEL==='1';
  return async function guarded(name,handle,input,req,res){
    const start=Date.now(),requestId=randomUUID();
    let livePoll;
    // Flush operational metadata before ending a serverless response. Buffer
    // the response only for this request. Never include the body in the log.
    let finish;
    if(hosted&&recordRequest) {
      const target=res;
      res={
        setHeader:(key,value)=>target.setHeader(key,value),
        status(n){this.statusCode=n;return this},
        json(data){finish=()=>target.status(this.statusCode).json(data)},
        end(){finish=()=>target.status(this.statusCode).end()}
      };
    }
    const method=allowedMethods.includes(req.method)?req.method:'OTHER';
    const reject=(status,error)=>res.status(status).json({error});
    if(hosted){
      res.setHeader('X-Request-Id',requestId);
      res.setHeader('Vary','Origin');
    }
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    try {
      const origin=req.headers?.origin;
      if(hosted && origin!==undefined){
        if(hooks.has(name)||!acceptedOrigins(env).includes(origin))return reject(403,'Origin not allowed');
        res.setHeader('Access-Control-Allow-Origin',origin);
        res.setHeader('Access-Control-Expose-Headers','X-Request-Id, Retry-After');
        if(method==='OPTIONS'){
          res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type, X-Time-Zone, X-Promises-Staff-Mfa');
          res.setHeader('Access-Control-Allow-Methods','GET, POST, PUT, DELETE');
          res.setHeader('Access-Control-Max-Age','600');
          return res.status(204).end();
        }
      }
      if(method==='OTHER'||method==='OPTIONS')return reject(405,'Method not allowed');
      if(req.url.length>4096)return reject(414,'URL too long');
      if(!hooks.has(name)){
        const bytes=Number(req.headers?.['content-length']??0);
        if(!Number.isSafeInteger(bytes)||bytes<0||bytes>131072)return reject(413,'Request too large');
        if(method==='POST'||method==='PUT'){
          let body;
          try{body=input.body;}catch{return reject(400,'Invalid request');}
          if(name==='live'&&body?.action==='join'&&typeof body.token==='string'&&/^[a-f0-9-]{32,128}$/i.test(body.token))livePoll=body.token;
          if(body!=null && Buffer.byteLength(typeof body==='string'?body:JSON.stringify(body))>131072)
            return reject(413,'Request too large');
        }
        // Only trust ingress metadata on Vercel. One-way identifiers rotate
        // every minute and are never included in the operational log.
        if(hosted && env.DATABASE_URL && buckets[name]){
          const ip=String(req.headers?.['x-vercel-forwarded-for']||req.headers?.['x-real-ip']||'').split(',')[0].trim();
          // A venue often shares a single IP. Bound admission refreshes
          // to sixteen keyed lanes per IP without persisting guest tokens.
          const secret=env.PROMISES_RATE_SECRET||env.DATABASE_URL;
          const lane=livePoll ? 'poll-'+(createHmac('sha256',secret).update(livePoll).digest()[0]%16) : 'default';
          const key=createHmac('sha256',secret)
            .update(['transport-v1',Math.floor(start/60000),name,method,lane,isIP(ip)?ip:'unattributed'].join('|')).digest('hex');
          try{
            const sql=await connect({userId:'rate:'+key});
            const [result]=await sql`SELECT public.promises_charge_request(${key},${buckets[name]}::integer) AS allowed`;
            if(result?.allowed!==true){
              res.setHeader('Retry-After',String(60-Math.floor(start/1000)%60));
              return reject(429,'Too many requests. Please wait a minute.');
            }
          }catch{return reject(503,'Request protection unavailable. Try again shortly.');}
        }
      }
      return await handle(input,res);
    } finally {
      if(hosted){
        const detail={requestId,route:name,method,status:res.statusCode||500,elapsedMs:Date.now()-start};
        console.info(JSON.stringify({event:'api.request',...detail}));
        if(method!=='OPTIONS'&&recordRequest){
          try{await recordRequest(detail);}
          catch{console.warn(JSON.stringify({event:'telemetry.missing',requestId}));}
        }
        if(finish)return finish();
      }
    }
  };
}
