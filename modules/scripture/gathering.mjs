import {books,bookCodes,editions,passage,validEdition,verseSearch} from './index.mjs';

// Store stable edition + canonical book code, chapter and verse range in the
// existing text cue identifier. Caller-supplied text never enters Scripture.
export function gatheringPassageId(edition,book,chapter,start,end=start){
  const code=typeof book==='number'?bookCodes[book]:book;
  if(!validEdition(edition)||!bookCodes.includes(code)||!Number.isSafeInteger(chapter)||
      !Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end-start>19)return null;
  if(!passage(edition,{book:code,chapter,start,end}))return null;
  return 'scripture:'+edition+':'+code+':'+chapter+':'+start+':'+end;
}
export function gatheringPassage(id){
  const match=typeof id==='string'&&/^scripture:(WEB|BSB|LSV|FBV):([1-3A-Z]{3}):(\d{1,3}):(\d{1,3}):(\d{1,3})$/.exec(id);
  if(!match)return null;
  const [,edition,book,c,a,b]=match,[chapter,start,end]=[c,a,b].map(Number);
  if(gatheringPassageId(edition,book,chapter,start,end)!==id)return null;
  const result=passage(edition,{book,chapter,start,end});
  return {id,ref:result.reference,verse:result.verses.map(([v,text])=>start===end?text:v+' '+text).join('\n'),
    version:editions[edition].name,edition,attribution:result.attribution};
}
export const gatheringEditions=Object.values(editions).map(({id,name,kind})=>Object.freeze({id,name,kind}));
export function gatheringPassageSearch(query,edition='BSB'){
  if(typeof query!=='string'||query.length>120||!validEdition(edition))return [];
  const q=query.trim(),range=/^(.+?)\s+(\d+):(\d+)\s*[-–]\s*(\d+)$/u.exec(q);
  if(range){
    const idx=books.findIndex(name=>name.toLowerCase()===range[1].toLowerCase().replace(/^psalm$/,'psalms'));
    const id=gatheringPassageId(edition,idx,Number(range[2]),Number(range[3]),Number(range[4]));
    return id?[gatheringPassage(id)]:[];
  }
  return verseSearch(edition,q,30).slice(0,30).map(([b,c,v])=>gatheringPassage(gatheringPassageId(edition,b,c+1,v))).filter(Boolean);
}
