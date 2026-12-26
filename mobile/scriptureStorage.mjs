import {scriptureKey,withBookmark} from './bookmark.mjs';
// The private library lives in SecureStore, not plaintext files. Chunks are
// bounded to 400 Unicode code points (at most 1,600 UTF-8 bytes).
const MAX=240,CHUNK=400;
const chunkKey=(key,slot,index)=>key+'.'+slot+'.'+index;
const slotOk=slot=>slot==='A'||slot==='B';
const countOk=count=>Number.isSafeInteger(count)&&count>=1&&count<=MAX;
function decodeManifest(raw){
  if(!raw)return null;
  const value=JSON.parse(raw);
  if(!slotOk(value.slot)||!countOk(value.count))throw Error('Unreadable Scripture library');
  return value;
}
export async function readChunks(key,{get}){
  const record=decodeManifest(await get(key));
  if(!record)return null;
  const chunks=[];
  for(let i=0;i<record.count;i++){
    const value=await get(chunkKey(key,record.slot,i));
    if(typeof value!=='string')throw Error('Unreadable Scripture library');
    chunks.push(value);
  }
  return JSON.parse(chunks.join(''));
}
async function removeSlot(key,record,{remove}){
  if(record)for(let i=0;i<record.count;i++)await remove(chunkKey(key,record.slot,i));
}
export async function saveChunks(key,state,storage){
  const {get,set,remove}=storage;
  const previous=decodeManifest(await get(key));
  const pending=decodeManifest(await get(key+'.pending'));
  const slot=previous?.slot==='A'?'B':'A';
  const chars=Array.from(JSON.stringify(state)),chunks=[];
  for(let i=0;i<chars.length;i+=CHUNK)chunks.push(chars.slice(i,i+CHUNK).join(''));
  if(chunks.length>MAX)throw Error('Scripture library is full');
  // Record the new slot length before writing so interrupted chunks can be
  // recovered/erased. The old complete manifest stays valid until commit.
  if(pending&&pending.slot!==previous?.slot)await removeSlot(key,pending,storage);
  await set(key+'.pending',JSON.stringify({slot,count:chunks.length}));
  // Keep the old slot known for deletion even if process exits after commit.
  if(previous)await set(key+'.previous',JSON.stringify(previous));
  for(let i=0;i<chunks.length;i++)await set(chunkKey(key,slot,i),chunks[i]);
  await set(key,JSON.stringify({slot,count:chunks.length}));
  await removeSlot(key,previous,storage);
  await remove(key+'.previous');await remove(key+'.pending');
}
export async function eraseScriptureLibrary(userId,storage){
  const key=scriptureKey(userId);if(!key)return;
  return withBookmark(key,async k=>{
    // Fixed namespace scan also covers an interrupted overwrite or malformed
    // manifest. Run deletion in bounded groups and retry on failure upstream.
    for(const slot of ['A','B'])for(let i=0;i<MAX;i+=20)await Promise.all(Array.from({length:Math.min(20,MAX-i)},(_,j)=>storage.remove(chunkKey(k,slot,i+j))));
    await Promise.all([k,k+'.pending',k+'.previous'].map(storage.remove));
  });
}
