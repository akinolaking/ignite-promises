// Clerk IDs are safe for SecureStore keys. Never share a fallback bucket.
export const bookmarkKey = id => typeof id==='string' && /^[A-Za-z0-9_-]{1,128}$/.test(id)
  ? 'promises.bookmark.ps56.'+id : null;

// Read, write and erase in the same order as taps, including across remounts.
// A late write must never recreate a bookmark after an account was deleted.
export const libraryKey=id=>bookmarkKey(id)?'promises.reading.v1.'+id:null;
export const scriptureKey=id=>bookmarkKey(id)?'promises.reading.v2.'+id:null;
const pending=new Map();
export function withBookmark(key,action){
  if(!key)return Promise.reject(new Error('Bookmark unavailable.'));
  const operation=(pending.get(key)||Promise.resolve()).then(()=>action(key));
  const settled=operation.catch(()=>{}).finally(()=>{
    if(pending.get(key)===settled)pending.delete(key);
  });
  pending.set(key,settled);
  return operation;
}
