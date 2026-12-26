// Only editions independently redistributable in offline packs are listed.
// No YouVersion online-only editions are included in this registry.
import {bible as webBible,books} from './webu/index.mjs';
import bsb from './packs/bsb/index.mjs';
import lsv from './packs/lsv/index.mjs';
import fbv from './packs/fbv/index.mjs';
import manifest from './packs/manifest.mjs';

export {bible,books,valid,step,search,label} from './webu/index.mjs';
export const bookCodes=Object.freeze('GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV'.split(' '));
const CC='https://creativecommons.org/licenses/by-sa/4.0/';
export const editions=Object.freeze({
  BSB:Object.freeze({id:'BSB',name:manifest.BSB.name,kind:'Balanced',revision:manifest.BSB.revision,offline:true,attribution:'Berean Standard Bible · Public domain · BSB Publishing, LLC · https://berean.bible/terms.htm'}),
  WEB:Object.freeze({id:'WEB',name:'World English Bible Updated',kind:'Formal',revision:'Original Promises WEB Updated bundle',offline:true,attribution:'World English Bible Updated · Public domain · https://ebible.org/webu/'}),
  LSV:Object.freeze({id:'LSV',name:manifest.LSV.name,kind:'Literal',revision:manifest.LSV.revision,offline:true,attribution:'Literal Standard Version · © 2020 Covenant Press · CC BY-SA 4.0 · https://www.lsvbible.com/ · '+CC}),
  FBV:Object.freeze({id:'FBV',name:manifest.FBV.name,kind:'Meaning-focused',revision:manifest.FBV.revision,offline:true,attribution:'Free Bible Version · © 2018 Dr. Jonathan Gallagher · CC BY-SA 4.0 · https://www.freebibleversion.org/ · '+CC})
});
export const defaultEdition='BSB';
const data=Object.freeze({WEB:Object.fromEntries(bookCodes.map((code,i)=>[code,webBible[books[i]]])),BSB:bsb,LSV:lsv,FBV:fbv});
export const validEdition=id=>typeof id==='string'&&Object.hasOwn(editions,id);
export function editionBible(id){return validEdition(id)?data[id]:null;}
export function chapterRows(edition,[bookIndex,chapterIndex]){
  return editionBible(edition)?.[bookCodes[bookIndex]]?.[chapterIndex]??[];
}
// The source may number adjacent verses with a gap. Only the UI inserts a
// clearly labelled omission row; raw source data and lookup remain unchanged.
export function displayChapterRows(edition,position){
  const rows=chapterRows(edition,position),out=[];let previous=0;
  for(const row of rows){for(let n=previous+1;n<row[0];n++)out.push([n,'']);out.push(row);previous=row[0];}
  return out;
}
export function chapterCount(edition,bookIndex){return editionBible(edition)?.[bookCodes[bookIndex]]?.length??0;}
export function validVerse(edition,[bookIndex,chapterIndex,verse]){
  return [bookIndex,chapterIndex,verse].every(Number.isSafeInteger)&&chapterRows(edition,[bookIndex,chapterIndex]).some(([n,text])=>n===verse&&!!text);
}
export function passage(edition,{book,chapter,start,end=start}={}){
  const idx=bookCodes.indexOf(book);
  if(idx<0||![chapter,start,end].every(Number.isSafeInteger)||chapter<1||start<1||end<start||end>176||end-start>49||!validEdition(edition))return null;
  const verses=chapterRows(edition,[idx,chapter-1]).filter(([n])=>n>=start&&n<=end);
  // Never silently present missing or omitted verses as text from this edition.
  if(verses.length!==end-start+1||verses.some(([n,text],i)=>n!==start+i||!text))return null;
  return {reference:books[idx]+' '+chapter+':'+start+(start===end?'':'–'+end),text:verses.map(([,text])=>text).join(' '),verses,edition,attribution:editions[edition].attribution};
}
export function verseSearch(edition,term,limit=60){
  if(!validEdition(edition)||typeof term!=='string'||term.trim().length<2)return [];
  const q=term.toLowerCase().trim().replace(/^psalm /,'psalms ');
  const exact=/^(.+?)\s+(\d+)(?::(\d+))?$/.exec(q);
  const out=[];
  if(exact){
    const i=books.findIndex(name=>name.toLowerCase()===exact[1]);
    const c=Number(exact[2])-1;
    return chapterRows(edition,[i,c]).filter(([v,text])=>text&&(!exact[3]||Number(exact[3])===v)).map(([v])=>[i,c,v]);
  }
  for(let i=0;i<books.length;i++)for(let c=0;c<chapterCount(edition,i);c++)for(const [v,text] of chapterRows(edition,[i,c])){
    if(text.toLowerCase().includes(q))out.push([i,c,v]);
    if(out.length>=limit)return out;
  }
  return out;
}
export function nextChapter(edition,[b,c],delta){
  if(!validEdition(edition)||![-1,1].includes(delta)||!chapterRows(edition,[b,c]).length)return null;
  if(chapterRows(edition,[b,c+delta]).length)return [b,c+delta];
  if(!bookCodes[b+delta])return null;
  return [b+delta,delta===1?0:chapterCount(edition,b-1)-1];
}
export function verseRef(edition,ref){
  return validVerse(edition,ref)?{edition,revision:editions[edition].revision,book:bookCodes[ref[0]],chapter:ref[1]+1,verse:ref[2]}:null;
}
// An older saved reference may outlive its locally installed pack revision.
// Keep its annotation and address, but never resolve it using different text.
export function storedReference(ref){
  return !!ref&&validEdition(ref.edition)&&typeof ref.revision==='string'&&ref.revision.length>0&&ref.revision.length<=100&&
    /^[A-Za-z0-9 ._-]+$/.test(ref.revision)&&bookCodes.includes(ref.book)&&Number.isSafeInteger(ref.chapter)&&ref.chapter>=1&&ref.chapter<=150&&Number.isSafeInteger(ref.verse)&&ref.verse>=1&&ref.verse<=176;
}
export function referenceArray(ref){
  if(!storedReference(ref)||ref.revision!==editions[ref.edition].revision)return null;
  const row=[bookCodes.indexOf(ref.book),ref.chapter-1,ref.verse];
  return validVerse(ref.edition,row)?row:null;
}
export function referenceText(ref){return storedReference(ref)?books[bookCodes.indexOf(ref.book)]+' '+ref.chapter+':'+ref.verse:'';}
export function referenceVerse(ref){const row=referenceArray(ref);return row?chapterRows(ref.edition,row).find(([n])=>n===row[2])?.[1]||'':'';}
