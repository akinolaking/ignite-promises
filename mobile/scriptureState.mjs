import {withBookmark,libraryKey,scriptureKey,bookmarkKey} from './bookmark.mjs';
import {readChunks,saveChunks} from './scriptureStorage.mjs';
import {defaultEdition,validEdition,verseRef,storedReference,referenceArray,referenceText,referenceVerse,editions} from '../modules/scripture/index.mjs';

export const colours=Object.freeze({amber:'Warm amber',rose:'Soft rose',mint:'Mint green',sky:'Sky blue',lavender:'Lavender'});
export const emojis=Object.freeze({'🙏':'Prayer','❤️':'Love','✨':'Inspiration','🕊️':'Peace','🌱':'Growth'});
const same= (a,b)=>a.edition===b.edition&&a.revision===b.revision&&a.book===b.book&&a.chapter===b.chapter&&a.verse===b.verse;
export const refKey=ref=>[ref.edition,ref.revision,ref.book,ref.chapter,ref.verse].join('.');
export const equalRef=same;
const cleanText=value=>typeof value==='string'?Array.from(value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g,'')).slice(0,500).join('').trim():'';
function markOf(row){
  if(!row||!storedReference(row.ref))return null;
  const mark={ref:row.ref,saved:row.saved===true,note:cleanText(row.note),colour:Object.hasOwn(colours,row.colour)?row.colour:'',emoji:Object.hasOwn(emojis,row.emoji)?row.emoji:''};
  return mark.saved||mark.note||mark.colour||mark.emoji?mark:null;
}
export function normalizeState(raw={}){
  const unique=(rows,key)=>Array.from(new Map(rows.map(r=>[key(r),r])).values());
  const marks=Array.isArray(raw.marks)?unique(raw.marks.map(markOf).filter(Boolean),m=>refKey(m.ref)):[];
  return {version:2,edition:raw.editionChosen===true&&validEdition(raw.edition)?raw.edition:defaultEdition,editionChosen:raw.editionChosen===true,onlinePreferred:raw.onlinePreferenceChosen!==true||raw.onlinePreferred===true,onlinePreferenceChosen:raw.onlinePreferenceChosen===true,theme:['system','light','dark'].includes(raw.theme)?raw.theme:'system',
    marks:marks.slice(0,150),recent:Array.isArray(raw.recent)?unique(raw.recent.filter(storedReference),refKey).slice(0,30):[]};
}
export function migrateLegacy(raw={}){
  // Existing WEB references stay tied to the exact edition rather than being
  // assigned a different verse number in BSB or LSV.
  const saved=Array.isArray(raw.saved)?raw.saved.map(r=>verseRef('WEB',Array.isArray(r)?r:[])).filter(Boolean):[];
  const recent=Array.isArray(raw.recent)?raw.recent.map(r=>verseRef('WEB',Array.isArray(r)?r:[])).filter(Boolean):[];
  return normalizeState({edition:defaultEdition,marks:saved.map(ref=>({ref,saved:true})),recent});
}
export function marksFor(state,ref){return state?.marks?.find(m=>same(m.ref,ref))||{ref,saved:false,note:'',colour:'',emoji:''};}
export function updateMarks(state,refs,patch){
  if(!Array.isArray(refs)||!refs.length||refs.length>30||!refs.every(referenceArray))return {state,error:'Choose up to 30 available verses.'};
  const marks=state.marks.filter(m=>!refs.some(ref=>same(m.ref,ref)));
  for(const ref of refs){const m=markOf({...marksFor(state,ref),...patch,ref});if(m)marks.push(m);}
  if(marks.length>150)return {state,error:'Remove a mark before adding another (150 maximum).'};
  if(marks.filter(m=>m.note).length>50)return {state,error:'Remove a note before adding another (50 maximum).'};
  return {state:{...state,marks}};
}
export function addRecent(state,ref){
  if(!referenceArray(ref))return state;
  const other=state.recent.filter(r=>r.edition!==ref.edition||r.book!==ref.book||r.chapter!==ref.chapter);
  return {...state,recent:[ref,...other].slice(0,30)};
}
export function shareMessage(refs){
  if(!Array.isArray(refs)||!refs.length||refs.length>30||!refs.every(referenceArray)||refs.some(ref=>ref.edition!==refs[0].edition))return '';
  return refs.map(ref=>referenceText(ref)+' ('+ref.edition+')\n'+referenceVerse(ref)).join('\n\n')+'\n\n'+editions[refs[0].edition].attribution;
}

// All storage operations use the account-level queue; no global fallback.
export function makeScriptureStore(id,storage){
  const key=scriptureKey(id),legacy=libraryKey(id);
  if(!key){let session=normalizeState();return {load:async()=>session,save:async value=>{session=normalizeState(value);}};}
  return {
    load(){return withBookmark(key,async k=>{
      const value=await readChunks(k,storage);
      if(value===null){const old=await withBookmark(legacy,l=>storage.get(l));return migrateLegacy(old?JSON.parse(old):{});}
      if(value?.version!==2||!Array.isArray(value.marks)||!Array.isArray(value.recent))throw Error('Unreadable Scripture library');
      return normalizeState(value);
    });},
    save(state){return withBookmark(key,k=>saveChunks(k,state,storage));}
  };
}

// Read-only metadata for the user's private Journey insights. No note text,
// emoji, highlights, or reading history leaves this boundary.
export async function savedPassageMetadata(userId,storage){
  if(!scriptureKey(userId))return [];
  const state=await makeScriptureStore(userId,storage).load();
  const refs=state.marks.filter(mark=>mark.saved).map(mark=>mark.ref);
  const daily=await withBookmark(bookmarkKey(userId),key=>storage.get(key));
  if(daily==='saved'){
    const ref=verseRef('WEB',[18,55,3]);if(!refs.some(other=>equalRef(other,ref)))refs.push(ref);
  }
  return refs.map(ref=>({ref:referenceText(ref),edition:ref.edition}));
}
