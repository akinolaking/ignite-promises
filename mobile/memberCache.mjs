import {withBookmark} from './bookmark.mjs';
import {policyKey} from './deviceGate.mjs';

const lifetime=24*60*60000;
const valid=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(x);
const bounded=n=>Number.isInteger(n)&&n>0&&n<=96;
export function sessionCache(store,user,session,clock=Date.now) {
  if(!valid(user)||!valid(session?.id))return null;
  const prefix='promises.member.v1.'+policyKey(user+':'+session.id).split('.').pop();
  const options={keychainAccessible:store.WHEN_UNLOCKED_THIS_DEVICE_ONLY};
  let revoked=false;
  const read=k=>store.getItemAsync(k,options);
  const write=(k,v)=>store.setItemAsync(k,v,options);
  const remove=k=>store.deleteItemAsync(k,options);
  const queue=fn=>withBookmark(prefix,fn);
  const chunk=(slot,n)=>prefix+'.'+slot+'.'+n;
  async function header(){
    const value=await read(prefix);
    if(!value)return;
    const meta=JSON.parse(value);
    if(!bounded(meta?.count)||!['a','b'].includes(meta.slot))throw Error('Invalid snapshot');
    return meta;
  }
  async function clear(meta){
    if(meta)await Promise.all(Array.from({length:meta.count},(_,i)=>remove(chunk(meta.slot,i))));
  }
  return {
    discard(){
      revoked=true;
      return queue(async()=>{const old=await header().catch(()=>null);await remove(prefix);await clear(old);});
    },
    save({profile,rows,draft,enabled,version,issued,entryRevisions,included,proEnabled}){
      if(revoked||!version||!profile?.name||!Number.isFinite(issued))return Promise.resolve();
      const data={profile,version,issued,included:included===true,proEnabled:proEnabled===true,entryRevisions:!!entryRevisions,enabled,
        history:enabled?rows.slice(0,7):[],draft:enabled?draft:null};
      const parts=JSON.stringify(data).match(/[\s\S]{1,430}/gu);
      if(!bounded(parts?.length))return Promise.reject(Error('Snapshot too large'));
      return queue(async()=>{
        if(revoked)return;
        const old=await header().catch(()=>null);
        const slot=old?.slot==='a'?'b':'a';
        const meta={slot,count:parts.length};
        try{
          await Promise.all(parts.map((piece,i)=>write(chunk(slot,i),piece)));
          if(revoked){await clear(meta);return;}
          await write(prefix,JSON.stringify(meta));
        }catch(error){await clear(meta).catch(()=>{});throw error;}
        await clear(old);
      });
    },
    restore(){
      return queue(async()=>{
        if(revoked)return;
        const meta=await header();
        if(!meta)return;
        const parts=await Promise.all(Array.from({length:meta.count},(_,i)=>read(chunk(meta.slot,i))));
        if(revoked||parts.some(s=>typeof s!=='string'))return;
        const data=JSON.parse(parts.join(''));
        if(!data?.version||!data.profile?.name||!Array.isArray(data.history)||!Number.isFinite(data.issued))return;
        return data;
      });
    },
    allowed(data){
      const now=clock(),age=now-data?.issued;
      return !revoked&&session.status==='active'&&+session.expireAt>now&&
        (session.abandonAt==null||+session.abandonAt>now)&&age>=0&&age<lifetime;
    }
  };
}
