import {createClient} from 'redis';
const acquire=`redis.call('ZREMRANGEBYSCORE',KEYS[3],'-inf',ARGV[3]); if redis.call('EXISTS',KEYS[1])==1 or redis.call('ZCARD',KEYS[3])>=tonumber(ARGV[4]) then return 0 end; redis.call('PSETEX',KEYS[1],ARGV[2],ARGV[1]); redis.call('ZADD',KEYS[3],tonumber(ARGV[3])+tonumber(ARGV[2]),ARGV[5]); redis.call('PEXPIRE',KEYS[3],tonumber(ARGV[2])*2); return 1`;
const heartbeat=`if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end; redis.call('PEXPIRE',KEYS[1],ARGV[2]); redis.call('PSETEX',KEYS[2],ARGV[3],ARGV[4]); redis.call('ZADD',KEYS[3],tonumber(ARGV[5])+tonumber(ARGV[2]),ARGV[6]); redis.call('PEXPIRE',KEYS[3],tonumber(ARGV[2])*2); return 1`;
const publish=`if redis.call('GET',KEYS[1])~=ARGV[1] or redis.call('EXISTS',KEYS[2])~=1 then return 0 end; redis.call('PUBLISH',KEYS[3],ARGV[2]); return 1`;
const release=`if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end; redis.call('DEL',KEYS[1],KEYS[2]); redis.call('ZREM',KEYS[3],ARGV[2]); redis.call('PUBLISH',KEYS[4],ARGV[3]); return 1`;
const admit=`local raw=redis.call('GET',KEYS[1]); if not raw then return 0 end; local meta=cjson.decode(raw); if not meta.ready then return 0 end; for _,v in ipairs(meta.revoked) do if v==ARGV[1] then return 0 end end; redis.call('ZREMRANGEBYSCORE',KEYS[3],'-inf',ARGV[3]); if redis.call('EXISTS',KEYS[2])==1 then return 2 end; if redis.call('ZCARD',KEYS[3])>=tonumber(ARGV[5]) then return 3 end; redis.call('PSETEX',KEYS[2],ARGV[4],ARGV[2]); redis.call('ZADD',KEYS[3],tonumber(ARGV[3])+tonumber(ARGV[4]),ARGV[1]); redis.call('PEXPIRE',KEYS[3],tonumber(ARGV[4])*2); return 1`;
const renew=`local raw=redis.call('GET',KEYS[1]); if not raw or redis.call('GET',KEYS[2])~=ARGV[2] then return 0 end; local meta=cjson.decode(raw); for _,v in ipairs(meta.revoked) do if v==ARGV[1] then return 0 end end; redis.call('PEXPIRE',KEYS[2],ARGV[4]); redis.call('ZADD',KEYS[3],tonumber(ARGV[3])+tonumber(ARGV[4]),ARGV[1]); redis.call('PEXPIRE',KEYS[3],tonumber(ARGV[4])*2); return raw`;
const depart=`if redis.call('GET',KEYS[1])~=ARGV[2] then return 0 end; redis.call('DEL',KEYS[1]); redis.call('ZREM',KEYS[2],ARGV[1]); return 1`;
export async function connectCoordinator({url,environment,maxPublishers=1,maxListeners=6,lease=12000,stateTTL=10000}){
  const redis=createClient({url,socket:{connectTimeout:3000,reconnectStrategy:false},disableOfflineQueue:true});redis.on('error',()=>{});await redis.connect();
  const prefix='{promises-relay-'+environment+'}',global=prefix+':pubs',scope=(code,stream)=>prefix+':'+code+':'+stream,keys=(id)=>[id+':lock',id+':state',global,id+':audio'],listener=(id,idVisitor)=>[id+':state',id+':seat:'+idVisitor,id+':seats'];
  const run=(script,keys,args)=>redis.eval(script,{keys,arguments:args.map(String)});
  const meta=async id=>{const v=await redis.get(id+':state');return v?JSON.parse(v):null;};
  return {scope,meta,ping:()=>redis.ping(),
    acquire:(id,owner)=>run(acquire,keys(id).slice(0,3),[owner,lease,Date.now(),maxPublishers,id]),
    heartbeat:(id,owner,state)=>run(heartbeat,keys(id).slice(0,3),[owner,lease,stateTTL,JSON.stringify(state),Date.now(),id]),
    publish:(id,owner,data)=>run(publish,[id+':lock',id+':state',id+':audio'],[owner,JSON.stringify({type:'audio',owner,data:data.toString('base64')})]),
    release:(id,owner,reason)=>run(release,keys(id),[owner,id,JSON.stringify({type:'end',owner,reason})]),
    admit:(id,visitor,owner)=>run(admit,listener(id,visitor),[visitor,owner,Date.now(),lease,maxListeners]),
    renew:async(id,visitor,owner)=>{const v=await run(renew,listener(id,visitor),[visitor,owner,Date.now(),lease]);return v?JSON.parse(v):null;},
    depart:(id,visitor,owner)=>run(depart,listener(id,visitor).slice(1),[visitor,owner]),
    async subscribe(id,callback,failed){const sub=redis.duplicate();sub.on('error',failed);try{await sub.connect();await sub.subscribe(id+':audio',callback);}catch(e){sub.destroy();throw e;}return ()=>{try{sub.destroy();}catch{}};},
    close:()=>redis.destroy()
  };
}
