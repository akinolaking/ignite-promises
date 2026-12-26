import {bookmarkKey,libraryKey,withBookmark} from './bookmark.mjs';
import {books,valid,label} from './webu/index.mjs';

// Read legacy WEB refs only when Journey insights has been enabled. No
// scripture note text or history is returned; legacy refs have no date.
export async function legacySavedPassageMetadata(userId,storage){
  const key=libraryKey(userId),dailyKey=bookmarkKey(userId);
  if(!key||!dailyKey)return [];
  const [raw,savedDaily]=await Promise.all([withBookmark(key,k=>storage.get(k)),withBookmark(dailyKey,k=>storage.get(k))]);
  const state=raw?JSON.parse(raw):{};
  const saved=Array.isArray(state?.saved)?state.saved.filter(valid):[];
  if(savedDaily==='saved')saved.push([books.indexOf('Psalms'),55,3]);
  return normalizeSavedPassages(saved.map(ref=>({ref:label(ref),edition:'WEB'})));
}
export function normalizeSavedPassages(rows){
  if(!Array.isArray(rows))return [];
  const unique=new Map();
  for(const item of rows){
    if(typeof item?.ref!=='string'||!item.ref.trim()||typeof item.edition!=='string'||!item.edition.trim())continue;
    const ref=item.ref.trim(),edition=item.edition.trim();
    if(ref.length>100||edition.length>40)continue;
    unique.set(ref+'|'+edition,{ref,edition});
  }
  return [...unique.values()].slice(0,100);
}
